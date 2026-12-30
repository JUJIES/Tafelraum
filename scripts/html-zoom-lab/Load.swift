import AppKit
import ScreenCaptureKit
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
      guard name.hasPrefix("com.apple.WebKit.") else { continue }
      // Playwright runs a separate WebKit build. proc_name truncates its
      // Development suffix. Keep unknown paths in the ambiguity check.
      var path = [CChar](repeating: 0, count: 4096)
      if proc_pidpath(pid, &path, UInt32(path.count)) > 0 {
        let executable = String(decoding: path.prefix { $0 != 0 }.map { UInt8(bitPattern: $0) }, as: UTF8.self)
        if executable.contains("/ms-playwright/webkit-") && executable.hasSuffix(".Development") { continue }
      }
      names[pid] = name
    }
  }
  return names
}
let baseline = helpers()
let requestedFactor = Int(CommandLine.arguments[3])!
let url = URL(string: CommandLine.arguments[1])!
let options = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? []
let clips = options.contains { $0.name == "clips" && $0.value == "1" }
let teacherTrial = options.contains { $0.name == "teacher" && $0.value == "1" }
let nativeRoom = teacherTrial || (clips && requestedFactor == 2)
@MainActor final class Lab: NSObject, WKScriptMessageHandler {
  let store = WKWebsiteDataStore.nonPersistent()
  var windows = [NSWindow]()
  var cohort = [pid_t: String]()
  func open(_ target: URL) {
    // Vary one window at a time. Teacher trials always use the shipping Room surface.
    let factor = windows.isEmpty ? (clips ? 1 : requestedFactor) : (nativeRoom ? 2 : requestedFactor)
    let r = NSRect(x: 0, y: 0, width: 1160, height: 840)
    let w = NSWindow(contentRect: r, styleMask: .borderless, backing: .buffered, defer: false)
    let config = WKWebViewConfiguration()
    if nativeRoom && !windows.isEmpty {
      config.userContentController.addUserScript(WKUserScript(
        source: "window.__TAFELRAUM_ROOM_DENSITY__ = 2;",
        injectionTime: .atDocumentStart, forMainFrameOnly: true))
    }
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
    if s.hasPrefix("check "), let web = message.webView, let win = web.window {
      let args = s.split(separator: " ")
      guard args.count == 6, args[1].allSatisfy({ $0.isLetter || $0 == "-" }),
        let x = Double(args[2]), let y = Double(args[3]), let sx = Double(args[4]),
        let sy = Double(args[5])
      else { exit(1) }
      let pt = NSPoint(x: x, y: 840 - y)
      let start = NSPoint(x: sx, y: 840 - sy)
      Task {
        do {
          if let view = web.hitTest(start) {
            for i in 0...6 {
              let point = NSPoint(x: start.x + CGFloat(i) * 8, y: start.y - CGFloat(i) * 6)
              let kind: NSEvent.EventType =
                i == 0 ? .leftMouseDown : i == 6 ? .leftMouseUp : .leftMouseDragged
              let ev = NSEvent.mouseEvent(
                with: kind, location: point, modifierFlags: [],
                timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: win.windowNumber,
                context: nil, eventNumber: i, clickCount: 1, pressure: kind == .leftMouseUp ? 0 : 1)!
              if i == 0 {
                view.mouseDown(with: ev)
              } else if i == 6 {
                view.mouseUp(with: ev)
              } else {
                view.mouseDragged(with: ev)
              }
              try await Task.sleep(for: .milliseconds(20))
            }
          }
          if let target = web.hitTest(pt) {
            for kind: NSEvent.EventType in [.leftMouseDown, .leftMouseUp] {
              let event = NSEvent.mouseEvent(
                with: kind, location: pt, modifierFlags: [],
                timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: win.windowNumber,
                context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
              if kind == .leftMouseDown {
                target.mouseDown(with: event)
              } else {
                target.mouseUp(with: event)
              }
            }
          }
          let content = try await SCShareableContent.excludingDesktopWindows(
            true, onScreenWindowsOnly: false)
          guard
            let window = content.windows.first(where: {
              $0.windowID == CGWindowID(win.windowNumber)
                && $0.owningApplication?.processID == getpid()
            })
          else { exit(1) }
          let config = SCStreamConfiguration()
          config.width = 1160
          config.height = 840
          config.showsCursor = false
          config.ignoreShadowsSingleWindow = true
          let cg = try await SCScreenshotManager.captureImage(
            contentFilter: SCContentFilter(desktopIndependentWindow: window), configuration: config)
          let png = NSBitmapImageRep(cgImage: cg).representation(using: .png, properties: [:])!
          try png.write(to: URL(fileURLWithPath: CommandLine.arguments[2] + "-" + args[1] + ".png"))
          _ = try await web.evaluateJavaScript("window.captured()")
        } catch {
          print(error)
          exit(1)
        }
      }
    }
    if s.hasPrefix("/room.html?"), windows.count == 1 {
      var parts = URLComponents(url: url, resolvingAgainstBaseURL: false)!
      parts.queryItems = [URLQueryItem(name: "room", value: s)]
      if nativeRoom {
        open(URL(string: s, relativeTo: url)!.absoluteURL)
      } else {
        open(parts.url!)
      }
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
