import AppKit
import WebKit

// XPC helpers can be launched by launchd. Restrict the cohort to new WebKit
// processes at startup and check their count before accepting a measurement.
func helpers() -> [pid_t: String] {
  var pids = [pid_t](repeating: 0, count: 16384)
  let count = proc_listallpids(&pids, Int32(pids.count * 4))
  var names = [pid_t: String]()
  for pid in pids.prefix(Int(count)) {
    var bytes = [CChar](repeating: 0, count: 128)
    if proc_name(pid, &bytes, 128) > 0 {
      let name = String(
        decoding: bytes.prefix { $0 != 0 }.map { UInt8(bitPattern: $0) }, as: UTF8.self)
      if name.hasPrefix("com.apple.WebKit.") { names[pid] = name }
    }
  }
  return names
}
let baseline = helpers()
let factor = Int(CommandLine.arguments[3])!
let url = URL(string: CommandLine.arguments[1])!
@MainActor final class Lab: NSObject, WKScriptMessageHandler {
  let store = WKWebsiteDataStore.nonPersistent()
  var windows = [NSWindow]()
  var cohort = [pid_t: String]()
  func open(_ target: URL) {
    let r = NSRect(x: 0, y: 0, width: 1160, height: 840)
    let w = NSWindow(contentRect: r, styleMask: .borderless, backing: .buffered, defer: false)
    let config = WKWebViewConfiguration()
    config.websiteDataStore = store
    config.userContentController.add(self, name: "meter")
    config.userContentController.addUserScript(
      WKUserScript(
        source: "const factor=\(factor);"
          + (try! String(contentsOfFile: "load.js", encoding: .utf8)),
        injectionTime: .atDocumentEnd, forMainFrameOnly: true))
    let view = WKWebView(frame: r, configuration: config)
    w.contentView = view
    let screen = NSScreen.main!.frame
    w.setFrameOrigin(NSPoint(x: windows.isEmpty ? screen.maxX - 12 : screen.minX - 1148, y: 30))
    w.orderFrontRegardless()
    windows.append(w)
    view.pageZoom = CGFloat(factor)
    view.load(URLRequest(url: target))
  }
  func sample() {
    var memory: UInt64 = 0
    var cpu: UInt64 = 0
    for pid in cohort.keys {
      var info = rusage_info_v2()
      let result = withUnsafeMutablePointer(to: &info) { ptr in
        ptr.withMemoryRebound(to: rusage_info_t?.self, capacity: 1) {
          proc_pid_rusage(pid, RUSAGE_INFO_V2, $0)
        }
      }
      guard result == 0 else {
        print("lost", pid, errno)
        exit(1)
      }
      memory += info.ri_phys_footprint
      cpu += info.ri_user_time + info.ri_system_time
    }
    var scale = mach_timebase_info_data_t()
    mach_timebase_info(&scale)
    print(
      "sample", ProcessInfo.processInfo.systemUptime, Double(memory) / 1_048_576,
      Double(cpu) * Double(scale.numer) / Double(scale.denom) / 1e9)
  }
  func userContentController(
    _ controller: WKUserContentController, didReceive message: WKScriptMessage
  ) {
    guard message.frameInfo.isMainFrame, let s = message.body as? String else { return }
    print(s)
    if s.hasPrefix("/room.html?"), windows.count == 1 {
      var parts = URLComponents(url: url, resolvingAgainstBaseURL: false)!
      parts.queryItems = [URLQueryItem(name: "room", value: s)]
      open(parts.url!)
    }
    if s == "ready" {
      cohort = helpers().filter { baseline[$0.key] == nil }
      print("helpers", cohort)
      let expected =
        ["com.apple.WebKit.GPU", "com.apple.WebKit.Networking"]
        + Array(repeating: "com.apple.WebKit.WebContent", count: windows.count)
      guard cohort.values.sorted() == expected.sorted() else {
        print("ambiguous helpers")
        exit(1)
      }
      cohort[getpid()] = "shell"
      sample()
      Timer.scheduledTimer(withTimeInterval: 0.25, repeats: true) { _ in
        MainActor.assumeIsolated { self.sample() }
      }
    }
    if s.hasPrefix("phase ") { sample() }
    if s == "done" {
      sample()
      exit(0)
    }
    if s.hasPrefix("error") { exit(1) }
  }
}
let app = NSApplication.shared
app.setActivationPolicy(.prohibited)
let lab = Lab()
lab.open(url)
DispatchQueue.main.asyncAfter(deadline: .now() + 50) {
  print("timeout")
  exit(1)
}
app.run()
