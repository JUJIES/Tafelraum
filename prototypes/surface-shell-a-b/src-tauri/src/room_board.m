#import <AppKit/AppKit.h>
#import <IOKit/hid/IOHIDManager.h>
#import <WebKit/WebKit.h>
#import <objc/runtime.h>

// Display-specific opt-in. This composite interface also exposes board keys.
// Never seize it solely because a second screen was connected.
@interface TRRoomBoard : NSObject {
    IOHIDDeviceRef _device;
    uint8_t _report[64];
    BOOL _pressed;
}
@property(nonatomic, weak) WKWebView *view;
@property(nonatomic) CGDirectDisplayID target;
@end

static char boardKey;

static WKWebView *roomView(NSView *view) {
    if ([view isKindOfClass:WKWebView.class]) return (WKWebView *)view;
    for (NSView *child in view.subviews) {
        WKWebView *found = roomView(child);
        if (found) return found;
    }
    return nil;
}

@implementation TRRoomBoard
- (BOOL)ready {
    NSWindow *window = self.view.window;
    NSURL *url = self.view.URL;
    return window.visible && !window.miniaturized && window.onActiveSpace &&
        (window.styleMask & NSWindowStyleMaskFullScreen) &&
        [window.screen.deviceDescription[@"NSScreenNumber"] unsignedIntValue] == self.target &&
        !CGDisplayIsInMirrorSet(self.target) && [url.host isEqual:@"127.0.0.1"] &&
        [url.path isEqual:@"/room.html"] && !self.view.hiddenOrHasHiddenAncestor;
}

- (void)stop {
    if (!_device) return;
    [NSNotificationCenter.defaultCenter removeObserver:self];
    IOHIDDeviceUnscheduleFromRunLoop(_device, CFRunLoopGetMain(), kCFRunLoopCommonModes);
    IOReturn result = IOHIDDeviceClose(_device, kIOHIDOptionsTypeSeizeDevice);
    CFRelease(_device);
    _device = NULL;
    NSLog(@"Room board released: %x", result);
}

- (void)dealloc { [self stop]; }

- (void)receive:(const uint8_t *)bytes {
    if (![self ready]) { [self stop]; return; }
    BOOL down = (bytes[1] & 1) != 0;
    if (!down && !_pressed) return;
    unsigned x = bytes[2] | (bytes[3] << 8);
    unsigned y = bytes[4] | (bytes[5] << 8);
    if (x > 32767 || y > 32767) return;
    WKWebView *view = self.view;
    NSRect bounds = view.bounds;
    NSPoint p = NSMakePoint(x / 32767.0 * (bounds.size.width - 1),
                            y / 32767.0 * (bounds.size.height - 1));
    if (!view.flipped) p.y = bounds.size.height - 1 - p.y;
    NSEventType type = !down ? NSEventTypeLeftMouseUp :
        (_pressed ? NSEventTypeLeftMouseDragged : NSEventTypeLeftMouseDown);
    _pressed = down;
    // Direct delivery keeps the global event queue, cursor and key window at the desk.
    NSEvent *event = [NSEvent mouseEventWithType:type location:[view convertPoint:p toView:nil]
        modifierFlags:0 timestamp:NSProcessInfo.processInfo.systemUptime
        windowNumber:view.window.windowNumber context:nil eventNumber:0 clickCount:1 pressure:down ? 1 : 0];
    if (type == NSEventTypeLeftMouseDown) [view mouseDown:event];
    else if (type == NSEventTypeLeftMouseDragged) [view mouseDragged:event];
    else [view mouseUp:event];
}

static void input(void *context, IOReturn result, void *sender __unused, IOHIDReportType type __unused,
                  uint32_t reportID, uint8_t *bytes, CFIndex length) {
    TRRoomBoard *board = (__bridge TRRoomBoard *)context;
    if (result != kIOReturnSuccess) { [board stop]; return; }
    if (reportID == 1 && length == 6 && bytes[0] == 1) [board receive:bytes];
}

static void removed(void *context, IOReturn result __unused, void *sender __unused) {
    [(__bridge TRRoomBoard *)context stop];
}

- (void)start {
    if (![self ready]) return;
    IOHIDManagerRef manager = IOHIDManagerCreate(NULL, 0);
    if (!manager) return;
    NSDictionary *match = @{@"VendorID":@0x28e1, @"ProductID":@0xb006,
        @"PrimaryUsagePage":@65280, @"PrimaryUsage":@161, @"Product":@"E75P29+000",
        @"Transport":@"USB"};
    IOHIDManagerSetDeviceMatching(manager, (__bridge CFDictionaryRef)match);
    NSSet *devices = CFBridgingRelease(IOHIDManagerCopyDevices(manager));
    CFRelease(manager);
    if (devices.count != 1) return;
    IOHIDDeviceRef device = (__bridge IOHIDDeviceRef)devices.anyObject;
    if (IOHIDDeviceOpen(device, kIOHIDOptionsTypeSeizeDevice) != kIOReturnSuccess) return;
    _device = (IOHIDDeviceRef)CFRetain(device);
    IOHIDDeviceRegisterInputReportCallback(device, _report, sizeof(_report), input, (__bridge void *)self);
    IOHIDDeviceRegisterRemovalCallback(device, removed, (__bridge void *)self);
    IOHIDDeviceScheduleWithRunLoop(device, CFRunLoopGetMain(), kCFRunLoopCommonModes);
    NSNotificationCenter *center = NSNotificationCenter.defaultCenter;
    for (NSString *name in @[NSWindowWillCloseNotification, NSWindowWillExitFullScreenNotification,
                              NSWindowWillMiniaturizeNotification, NSWindowDidChangeScreenNotification]) {
        [center addObserver:self selector:@selector(stopForWindow:) name:name object:self.view.window];
    }
    [center addObserver:self selector:@selector(stopForWindow:) name:NSApplicationDidChangeScreenParametersNotification object:nil];
    NSLog(@"Room board connected");
}
- (void)stopForWindow:(NSNotification *)note { [self stop]; }
@end

void room_connect_board(NSWindow *window, CGDirectDisplayID target) {
    NSString *selected = NSProcessInfo.processInfo.environment[@"TAFELRAUM_BOARD_DISPLAY_UUID"];
    if (!selected) selected = [NSUserDefaults.standardUserDefaults stringForKey:@"RoomBoardDisplayUUID"];
    if (!selected.length) return;
    dispatch_sync(dispatch_get_main_queue(), ^{
        TRRoomBoard *previous = objc_getAssociatedObject(window, &boardKey);
        [previous stop];
        objc_setAssociatedObject(window, &boardKey, nil, OBJC_ASSOCIATION_RETAIN_NONATOMIC);
        if (!target) return;
        CFUUIDRef uuid = CGDisplayCreateUUIDFromDisplayID(target);
        if (!uuid) return;
        NSString *identity = CFBridgingRelease(CFUUIDCreateString(NULL, uuid));
        CFRelease(uuid);
        if (![identity isEqualToString:selected]) return;
        TRRoomBoard *board = [TRRoomBoard new];
        board.view = roomView(window.contentView);
        board.target = target;
        objc_setAssociatedObject(window, &boardKey, board, OBJC_ASSOCIATION_RETAIN_NONATOMIC);
        [board start];
    });
}
