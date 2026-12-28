import AppKit
import ScreenCaptureKit
import WebKit

// Sample only the first line of the synthetic worksheet. An aligned line
// keeps the same width and ink area. Blur produces more intermediate reds.
final class LineProbe: NSObject, SCStreamOutput {
  func stream(
    _ stream: SCStream, didOutputSampleBuffer sample: CMSampleBuffer, of type: SCStreamOutputType
  ) {
    guard let image = sample.imageBuffer,
      CVPixelBufferGetWidth(image) == 1160, CVPixelBufferGetHeight(image) == 840
    else { return }
    CVPixelBufferLockBaseAddress(image, .readOnly)
    defer { CVPixelBufferUnlockBaseAddress(image, .readOnly) }
    guard let bytes = CVPixelBufferGetBaseAddress(image) else { return }
    let stride = CVPixelBufferGetBytesPerRow(image)
    var ink = 0
    var soft = 0
    for y in [156, 170, 184, 199] {
      let row = bytes.advanced(by: y * stride).assumingMemoryBound(to: UInt8.self)
      for x in 60..<580 {
        let red = row[4 * x + 2]
        if red < 128 { ink += 1 }
        if red > 52 && red < 225 { soft += 1 }
      }
    }
    print("line", Int(sample.presentationTimeStamp.seconds * 1000), ink, soft)
  }
}
// Do not consume input while the web view hands off to the new scale.
final class StillFrame: NSImageView {
  override func hitTest(_ point: NSPoint) -> NSView? { nil }
}
// A mouse down can arrive after the inverse CSS transform but before
// pageZoom has reached WebKit. Keep original window points and timestamps
// through that handoff, replaying the complete sequence in order.
@MainActor final class BoardView: WKWebView {
  private var buffered: [NSEvent]? = nil
  func beginHandoff() { if buffered == nil { buffered = [] } }
  func endHandoff() {
    guard let events = buffered else { return }
    buffered = nil
    if let first = events.first {
      let delay = Int((ProcessInfo.processInfo.systemUptime - first.timestamp) * 1000)
      print("buffered", events.count, delay)
    }
    for event in events {
      switch event.type {
      case .leftMouseDown: super.mouseDown(with: event)
      case .leftMouseDragged: super.mouseDragged(with: event)
      case .leftMouseUp: super.mouseUp(with: event)
      default: break
      }
    }
  }
  override func mouseDown(with event: NSEvent) {
    if buffered != nil { buffered?.append(event) } else { super.mouseDown(with: event) }
  }
  override func mouseDragged(with event: NSEvent) {
    if buffered != nil { buffered?.append(event) } else { super.mouseDragged(with: event) }
  }
  override func mouseUp(with event: NSEvent) {
    if buffered != nil { buffered?.append(event) } else { super.mouseUp(with: event) }
  }
}
let factor = Int(CommandLine.arguments[3])!
let label = CommandLine.arguments[2]
@MainActor final class Meter: NSObject, WKScriptMessageHandler {
  var hold: NSImageView?
  var generation = 0
  let probe = LineProbe()
  var capture: SCStream?
  var win: NSWindow!
  var web: BoardView!
  var filter: SCContentFilter!
  func start() {
    let r = NSRect(x: 0, y: 0, width: 1160, height: 840)
    win = NSWindow(
      contentRect: r, styleMask: [.borderless, .nonactivatingPanel], backing: .buffered,
      defer: false)
    win.ignoresMouseEvents = true
    win.hasShadow = false
    win.title = "HTML Zoom Lab"
    let c = WKWebViewConfiguration()
    c.websiteDataStore = .nonPersistent()
    c.userContentController.add(self, name: "meter")
    c.userContentController.addUserScript(
      WKUserScript(
        source: "const factor=\(factor);"
          + (try! String(contentsOfFile: "input.js", encoding: .utf8))
          + (try! String(contentsOfFile: "measure.js", encoding: .utf8)),
        injectionTime: .atDocumentEnd, forMainFrameOnly: true))
    web = BoardView(frame: r, configuration: c)
    win.contentView = web
    win.acceptsMouseMovedEvents = true
    win.setFrameOrigin(NSPoint(x: (NSScreen.main?.frame.maxX ?? 1200) - 10, y: 30))
    win.orderFrontRegardless()
    Task {
      do {
        let content = try await SCShareableContent.excludingDesktopWindows(
          true, onScreenWindowsOnly: false)
        guard
          let w = content.windows.first(where: {
            $0.windowID == CGWindowID(win.windowNumber)
              && $0.owningApplication?.processID == ProcessInfo.processInfo.processIdentifier
          })
        else {
          print("no test window")
          exit(1)
        }
        filter = SCContentFilter(desktopIndependentWindow: w)
        web.load(URLRequest(url: URL(string: CommandLine.arguments[1])!))
      } catch {
        print(error)
        exit(1)
      }
    }
    DispatchQueue.main.asyncAfter(deadline: .now() + 100) {
      print("timeout")
      exit(1)
    }
  }
  func userContentController(
    _ userContentController: WKUserContentController, didReceive message: WKScriptMessage
  ) {
    guard message.frameInfo.isMainFrame, let name = message.body as? String else { return }
    print(name)
    fflush(stdout)
    if name == "startCapture" {
      let config = SCStreamConfiguration()
      config.width = 1160
      config.height = 840
      config.showsCursor = false
      config.ignoreShadowsSingleWindow = true
      config.pixelFormat = kCVPixelFormatType_32BGRA
      config.minimumFrameInterval = CMTime(value: 1, timescale: 120)
      let stream = SCStream(filter: filter, configuration: config, delegate: nil)
      capture = stream
      Task {
        do {
          try stream.addStreamOutput(
            probe, type: .screen, sampleHandlerQueue: DispatchQueue(label: "line-sample"))
          try await stream.startCapture()
          _ = try await web.evaluateJavaScript("window.resumeMeasurement()")
        } catch {
          print(error)
          exit(1)
        }
      }
      return
    }
    if name == "stopCapture" {
      Task {
        try await capture?.stopCapture()
        capture = nil
        _ = try await web.evaluateJavaScript("window.resumeMeasurement()")
      }
      return
    }
    if name.hasPrefix("endZoom") || name == "mag" || name == "reset" || name == "ready" {
      print("at", Int(CMClockGetTime(CMClockGetHostTimeClock()).seconds * 1000), name)
    }
    if name == "prepare" {
      generation += 1
      let token = generation
      if web.url?.path == "/input-lab" { web.beginHandoff() }
      web.takeSnapshot(with: nil) { image, error in
        guard token == self.generation else { return }
        guard let image else {
          print("Snapshot failed")
          exit(1)
        }
        let overlay = StillFrame(frame: self.web.bounds)
        overlay.image = image
        self.web.addSubview(overlay)
        self.hold = overlay
        self.web.evaluateJavaScript("window.commitScale()")
      }
      return
    }
    if name == "ready" {
      hold?.removeFromSuperview()
      hold = nil
      web.endHandoff()
      return
    }
    if name == "mag" {
      if web.url?.path == "/input-lab" {
        web.pageZoom = CGFloat(factor)
      } else {
        web.setMagnification(CGFloat(factor), centeredAt: NSPoint(x: 0, y: 840))
      }
      return
    }
    if name == "reset" {
      generation += 1
      hold?.removeFromSuperview()
      hold = nil
      if web.url?.path == "/input-lab" {
        web.pageZoom = 1
        web.endHandoff()
      } else {
        web.magnification = 1
      }
      return
    }
    if name == "done" { exit(0) }
    if name.hasPrefix("error") { exit(1) }
    if name.hasPrefix("drag ") {
      let coords = name.split(separator: " ").dropFirst().compactMap { Double($0) }
      guard coords.count == 4 else { exit(1) }
      Task {
        let start = NSPoint(x: coords[0], y: 840 - coords[1])
        guard let view = web.hitTest(start) else { exit(1) }
        for i in 0...13 {
          let t = min(1, Double(i) / 12)
          let point = NSPoint(
            x: start.x + (coords[2] - coords[0]) * t, y: start.y - (coords[3] - coords[1]) * t)
          let kind: NSEvent.EventType =
            i == 0 ? .leftMouseDown : i == 13 ? .leftMouseUp : .leftMouseDragged
          let ev = NSEvent.mouseEvent(
            with: kind, location: point, modifierFlags: [],
            timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: win.windowNumber,
            context: nil, eventNumber: i, clickCount: 1, pressure: kind == .leftMouseUp ? 0 : 1)!
          if i == 0 {
            view.mouseDown(with: ev)
          } else if i == 13 {
            view.mouseUp(with: ev)
          } else {
            view.mouseDragged(with: ev)
          }
          try await Task.sleep(for: .milliseconds(24))
        }
        _ = try await web.evaluateJavaScript("window.resumeMeasurement()")
      }
      return
    }
    if name == "tap" {
      let pt = NSPoint(x: 772, y: 410)
      if let view = web.hitTest(pt) {
        print("target", type(of: view))
        for kind: NSEvent.EventType in [.leftMouseDown, .leftMouseUp] {
          let ev = NSEvent.mouseEvent(
            with: kind, location: pt, modifierFlags: [],
            timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: win.windowNumber,
            context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
          if kind == .leftMouseDown { view.mouseDown(with: ev) } else { view.mouseUp(with: ev) }
        }
      }
      return
    }
    guard name == "shotbase" || name == "shotmag" else { return }
    let config = SCStreamConfiguration()
    config.width = 1160
    config.height = 840
    config.showsCursor = false
    config.ignoreShadowsSingleWindow = true
    Task {
      do {
        let cg = try await SCScreenshotManager.captureImage(
          contentFilter: filter, configuration: config)
        let png = NSBitmapImageRep(cgImage: cg).representation(using: .png, properties: [:])!
        try png.write(to: URL(fileURLWithPath: "\(label)-\(name).png"))
        _ = try await web.evaluateJavaScript("window.resumeMeasurement()")
      } catch {
        print(error)
        exit(1)
      }
    }
  }
}
let app = NSApplication.shared
app.setActivationPolicy(.prohibited)
let meter = Meter()
meter.start()
app.run()
