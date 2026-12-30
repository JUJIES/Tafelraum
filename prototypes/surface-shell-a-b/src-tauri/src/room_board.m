#import <AppKit/AppKit.h>
#import <IOKit/hid/IOHIDManager.h>
#import <IOKit/hidsystem/IOHIDLib.h>
#import <WebKit/WebKit.h>
#import <objc/runtime.h>

// Only known absolute pointer interfaces. The iSolution also exposes board keys.
static NSArray<NSDictionary *> *boardMatches(void) {
    return @[
        @{@"VendorID":@0x28e1, @"ProductID":@0xb006, @"Product":@"E75P29+000",
          @"PrimaryUsagePage":@65280, @"PrimaryUsage":@161, @"Transport":@"USB"},
        @{@"VendorID":@0x2200, @"ProductID":@0x3500, @"Product":@"Habilience T3k A Touch Sensor",
          @"PrimaryUsagePage":@1, @"PrimaryUsage":@2, @"Transport":@"USB"}
    ];
}

static BOOL acceptsDisplay(NSString *selection, NSString *identity, BOOL builtIn) {
    if (!identity.length) return NO;
    if ([selection isEqualToString:@"room"]) return !builtIn;
    return [selection isEqualToString:identity];
}

typedef NS_ENUM(uint8_t, BoardPointerReport) {
    BoardPointerISolution = 1,
    BoardPointerHabilience = 8,
};

@interface TRRoomBoard : NSObject {
    IOHIDDeviceRef _device;
    IOHIDManagerRef _returnMonitor;
    uint8_t _report[64];
    BOOL _pressed;
    BOOL _observing;
    BOOL _permissionBlocked;
}
@property(nonatomic) void (*changed)(void);
@property(nonatomic) BOOL permissionBlocked;
@property(nonatomic, weak) WKWebView *view;
@property(nonatomic) CGDirectDisplayID target;
@property(nonatomic, copy) NSString *displayUUID;
@property(nonatomic) BoardPointerReport pointerReport;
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

static NSString *displayUUID(CGDirectDisplayID display) {
    CFUUIDRef uuid = CGDisplayCreateUUIDFromDisplayID(display);
    if (!uuid) return nil;
    NSString *identity = CFBridgingRelease(CFUUIDCreateString(NULL, uuid));
    CFRelease(uuid);
    return identity;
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

- (void)setPermissionBlocked:(BOOL)blocked {
    if (_permissionBlocked == blocked) return;
    _permissionBlocked = blocked;
    if (self.changed) self.changed();
}

- (void)disconnect {
    self.permissionBlocked = NO;
    if (_pressed) {
        _pressed = NO;
        // A synthesized mouseUp would commit unfinished edits in the web view.
        [self.view evaluateJavaScript:@"window.dispatchEvent(new Event('tafelraum-board-disconnect'))"
                    completionHandler:nil];
    }
    if (!_device) return;
    IOHIDDeviceUnscheduleFromRunLoop(_device, CFRunLoopGetMain(), kCFRunLoopCommonModes);
    IOReturn result = IOHIDDeviceClose(_device, kIOHIDOptionsTypeSeizeDevice);
    CFRelease(_device);
    _device = NULL;
    NSLog(@"Room board released: %x", result);
}

- (void)stop {
    _observing = NO;
    if (_returnMonitor) {
        IOHIDManagerUnscheduleFromRunLoop(_returnMonitor, CFRunLoopGetMain(), kCFRunLoopCommonModes);
        CFRelease(_returnMonitor);
        _returnMonitor = NULL;
    }
    [NSObject cancelPreviousPerformRequestsWithTarget:self];
    [NSNotificationCenter.defaultCenter removeObserver:self];
    [NSWorkspace.sharedWorkspace.notificationCenter removeObserver:self];
    [self disconnect];
}

- (void)dealloc { [self stop]; }

- (BOOL)connected { return _device != NULL; }

- (void)reconcile {
    if (!_observing) return;
    if (![self ready] || ![self.displayUUID isEqualToString:displayUUID(self.target)]) {
        [self disconnect];
        return;
    }
    if (![self connected]) [self connect];
}

- (void)scheduleReconcile {
    [NSObject cancelPreviousPerformRequestsWithTarget:self selector:@selector(reconcile) object:nil];
    [self performSelector:@selector(reconcile) withObject:nil afterDelay:0.6 inModes:@[NSRunLoopCommonModes]];
}

// The teacher leaving fullscreen also generates display notifications.
// Only the confirmed Room window determines whether the board stays attached.
- (void)displayChanged:(NSNotification *)note {
    [self reconcile];
    if (!_observing || [self connected]) return;
    [self scheduleReconcile];
}

- (void)receive:(const uint8_t *)bytes {
    if (![self ready]) { [self displayChanged:nil]; return; }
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

static void matched(void *context, IOReturn result, void *sender __unused, IOHIDDeviceRef device __unused) {
    if (result == kIOReturnSuccess) [(__bridge TRRoomBoard *)context displayChanged:nil];
}

- (void)watchForReturn {
    if (_returnMonitor) return;
    // Observe matching devices without opening or scheduling their input reports.
    _returnMonitor = IOHIDManagerCreate(NULL, kIOHIDManagerOptionIndependentDevices);
    if (!_returnMonitor) return;
    IOHIDManagerSetDeviceMatchingMultiple(_returnMonitor, (__bridge CFArrayRef)boardMatches());
    IOHIDManagerRegisterDeviceMatchingCallback(_returnMonitor, matched, (__bridge void *)self);
    IOHIDManagerScheduleWithRunLoop(_returnMonitor, CFRunLoopGetMain(), kCFRunLoopCommonModes);
}

- (void)deviceLost {
    if (!_observing || !self.connected) return;
    [self disconnect];
    [self watchForReturn];
    // A transient report failure may not be followed by a new device match.
    [self scheduleReconcile];
}

static void input(void *context, IOReturn result, void *sender __unused, IOHIDReportType type __unused,
                  uint32_t reportID, uint8_t *bytes, CFIndex length) {
    TRRoomBoard *board = (__bridge TRRoomBoard *)context;
    if (!board.connected) return;
    if (result != kIOReturnSuccess) { [board deviceLost]; return; }
    // Both send buttons and little-endian absolute X/Y. T3k appends a wheel byte.
    CFIndex expectedLength = board.pointerReport == BoardPointerHabilience ? 7 : 6;
    if (reportID == board.pointerReport && length == expectedLength && bytes[0] == reportID)
        [board receive:bytes];
}

static void removed(void *context, IOReturn result __unused, void *sender __unused) {
    [(__bridge TRRoomBoard *)context deviceLost];
}

- (void)connect {
    IOHIDManagerRef manager = IOHIDManagerCreate(NULL, 0);
    if (!manager) return;
    IOHIDManagerSetDeviceMatchingMultiple(manager, (__bridge CFArrayRef)boardMatches());
    NSSet *devices = CFBridgingRelease(IOHIDManagerCopyDevices(manager));
    CFRelease(manager);
    if (devices.count != 1) { self.permissionBlocked = NO; return; }
    IOHIDDeviceRef device = (__bridge IOHIDDeviceRef)devices.anyObject;
    NSNumber *vendor = (__bridge NSNumber *)IOHIDDeviceGetProperty(device, CFSTR("VendorID"));
    self.pointerReport = [vendor isEqual:@0x2200] ? BoardPointerHabilience : BoardPointerISolution;
    // Opening the HID device already requests access on first use. A busy
    // board with permission granted must never send the teacher to Settings.
    if (IOHIDDeviceOpen(device, kIOHIDOptionsTypeSeizeDevice) != kIOReturnSuccess) {
        self.permissionBlocked = IOHIDCheckAccess(kIOHIDRequestTypeListenEvent) == kIOHIDAccessTypeDenied;
        return;
    }
    self.permissionBlocked = NO;
    _device = (IOHIDDeviceRef)CFRetain(device);
    IOHIDDeviceRegisterInputReportCallback(device, _report, sizeof(_report), input, (__bridge void *)self);
    IOHIDDeviceRegisterRemovalCallback(device, removed, (__bridge void *)self);
    IOHIDDeviceScheduleWithRunLoop(device, CFRunLoopGetMain(), kCFRunLoopCommonModes);
    NSLog(@"Room board connected, pointer report %u", self.pointerReport);
}

- (void)start {
    NSWindow *window = self.view.window;
    if (!window || _observing) return;
    _observing = YES;
    NSNotificationCenter *center = NSNotificationCenter.defaultCenter;
    [center addObserver:self selector:@selector(stopForWindow:) name:NSWindowWillCloseNotification object:window];
    for (NSString *name in @[NSWindowWillExitFullScreenNotification, NSWindowWillMiniaturizeNotification]) {
        [center addObserver:self selector:@selector(suspendForWindow:) name:name object:window];
    }
    for (NSString *name in @[NSWindowDidEnterFullScreenNotification, NSWindowDidDeminiaturizeNotification,
                              NSWindowDidChangeScreenNotification, NSWindowDidChangeOcclusionStateNotification]) {
        [center addObserver:self selector:@selector(displayChanged:) name:name object:window];
    }
    [center addObserver:self selector:@selector(displayChanged:) name:NSApplicationDidChangeScreenParametersNotification object:nil];
    [center addObserver:self selector:@selector(displayChanged:) name:NSApplicationDidBecomeActiveNotification object:nil];
    [NSWorkspace.sharedWorkspace.notificationCenter addObserver:self selector:@selector(displayChanged:)
        name:NSWorkspaceActiveSpaceDidChangeNotification object:nil];
    [self displayChanged:nil];
}
- (void)suspendForWindow:(NSNotification *)note {
    [NSObject cancelPreviousPerformRequestsWithTarget:self];
    [self disconnect];
}
- (void)stopForWindow:(NSNotification *)note { [self stop]; }
@end

bool room_board_permission_blocked(NSWindow *window) {
    __block BOOL blocked = NO;
    dispatch_sync(dispatch_get_main_queue(), ^{
        TRRoomBoard *board = objc_getAssociatedObject(window, &boardKey);
        blocked = board.permissionBlocked && [board ready];
    });
    return blocked;
}

bool room_open_board_settings(NSWindow *window) {
    __block BOOL opened = NO;
    dispatch_sync(dispatch_get_main_queue(), ^{
        TRRoomBoard *board = objc_getAssociatedObject(window, &boardKey);
        [board reconcile];
        if (!board.permissionBlocked) return;
        NSURL *url = [NSURL URLWithString:@"x-apple.systempreferences:com.apple.preference.security?Privacy_ListenEvent"];
        opened = [NSWorkspace.sharedWorkspace openURL:url];
    });
    return opened;
}

void room_connect_board(NSWindow *window, CGDirectDisplayID target, void (*changed)(void)) {
    NSString *selected = NSProcessInfo.processInfo.environment[@"TAFELRAUM_BOARD_DISPLAY_UUID"];
    if (!selected) selected = [NSUserDefaults.standardUserDefaults stringForKey:@"RoomBoardDisplayUUID"];
    dispatch_sync(dispatch_get_main_queue(), ^{
        TRRoomBoard *previous = objc_getAssociatedObject(window, &boardKey);
        [previous stop];
        objc_setAssociatedObject(window, &boardKey, nil, OBJC_ASSOCIATION_RETAIN_NONATOMIC);
        if (!target || !selected.length) return;
        NSString *identity = displayUUID(target);
        if (!acceptsDisplay(selected, identity, CGDisplayIsBuiltin(target))) return;
        TRRoomBoard *board = [TRRoomBoard new];
        board.view = roomView(window.contentView);
        board.changed = changed;
        board.target = target;
        board.displayUUID = identity;
        objc_setAssociatedObject(window, &boardKey, board, OBJC_ASSOCIATION_RETAIN_NONATOMIC);
        [board start];
    });
}
