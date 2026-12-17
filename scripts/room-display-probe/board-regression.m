// Exercise the native report path with synthetic contacts, without opening a device.
#import "room_board.m"
#import <assert.h>

static unsigned permissionChanges;
static void boardChanged(void) { permissionChanges++; }

@interface TestBoard : TRRoomBoard
@property(nonatomic) BOOL denied;
@property(nonatomic) BOOL available;
@property(nonatomic) BOOL attached;
@property(nonatomic) unsigned opens;
@property(nonatomic) BOOL watching;
@property(nonatomic) unsigned closes;
@end
@implementation TestBoard
- (void)watchForReturn { self.watching = YES; }
- (BOOL)ready { return self.available; }
- (BOOL)connected { return self.attached; }
- (void)connect {
    self.permissionBlocked = self.denied;
    if (!self.denied) { self.attached = YES; self.opens++; }
}
- (void)disconnect {
    if (self.attached) self.closes++;
    self.attached = NO;
    [super disconnect];
}
@end

@interface TestView : NSView
@property(nonatomic) unsigned cancellations;
@property(nonatomic) NSMutableArray<NSEvent *> *events;
@end
@implementation TestView
- (void)evaluateJavaScript:(NSString *)script completionHandler:(id)unused {
    assert([script containsString:@"tafelraum-board-disconnect"]);
    self.cancellations++;
}
- (BOOL)isFlipped { return YES; }
- (void)mouseDown:(NSEvent *)event { [self.events addObject:event]; }
- (void)mouseDragged:(NSEvent *)event { [self.events addObject:event]; }
- (void)mouseUp:(NSEvent *)event { [self.events addObject:event]; }
@end

int main(void) {
    @autoreleasepool {
        [NSApplication sharedApplication];
        assert(!acceptsDisplay(nil, @"projector", NO));
        assert(!acceptsDisplay(@"room", nil, NO));
        assert(!acceptsDisplay(@"room", @"laptop", YES));
        assert(acceptsDisplay(@"room", @"projector", NO));
        assert(acceptsDisplay(@"board", @"board", NO));
        assert(!acceptsDisplay(@"board", @"projector", NO));
        NSWindow *window = [[NSWindow alloc] initWithContentRect:NSMakeRect(0, 0, 800, 600)
            styleMask:NSWindowStyleMaskBorderless backing:NSBackingStoreBuffered defer:NO];
        TestView *view = [[TestView alloc] initWithFrame:window.contentView.bounds];
        window.contentView = view;
        view.events = [NSMutableArray array];
        TestBoard *board = [TestBoard new];
        board.pointerReport = BoardPointerISolution;
        board.view = (WKWebView *)view;
        board.available = YES;
        board.target = CGMainDisplayID();
        board.displayUUID = displayUUID(board.target);
        [board start];
        assert(board.attached && board.opens == 1);
        NSNotificationCenter *center = NSNotificationCenter.defaultCenter;
        NSWindow *teacher = [[NSWindow alloc] initWithContentRect:NSMakeRect(0, 0, 400, 300)
            styleMask:NSWindowStyleMaskTitled backing:NSBackingStoreBuffered defer:NO];
        [center postNotificationName:NSWindowWillMiniaturizeNotification object:teacher];
        [center postNotificationName:NSApplicationDidChangeScreenParametersNotification object:NSApp];
        [center postNotificationName:NSWindowDidChangeScreenNotification object:window];
        assert(board.attached && board.opens == 1 && board.closes == 0);
        void *context = (__bridge void *)board;
        uint8_t report[] = {1, 0, 0, 0, 0, 0};
        input(context, 0, NULL, kIOHIDReportTypeInput, 1, report, 6);
        report[1] = 1;
        input(context, 0, NULL, kIOHIDReportTypeInput, 15, report, 6);
        input(context, 0, NULL, kIOHIDReportTypeInput, 1, report, 5);
        assert(view.events.count == 0);
        input(context, 0, NULL, kIOHIDReportTypeInput, 1, report, 6);
        report[2] = report[4] = 255;
        report[3] = report[5] = 127;
        input(context, 0, NULL, kIOHIDReportTypeInput, 1, report, 6);
        report[1] = 0;
        input(context, 0, NULL, kIOHIDReportTypeInput, 1, report, 6);
        assert(view.events.count == 3);
        assert(view.events[0].type == NSEventTypeLeftMouseDown);
        assert(view.events[1].type == NSEventTypeLeftMouseDragged);
        assert(view.events[2].type == NSEventTypeLeftMouseUp);
        assert(NSEqualPoints([view convertPoint:view.events[0].locationInWindow fromView:nil], NSZeroPoint));
        assert(NSEqualPoints([view convertPoint:view.events[2].locationInWindow fromView:nil], NSMakePoint(799,599)));
        board.available = NO;
        report[1] = 1;
        input(context, 0, NULL, kIOHIDReportTypeInput, 1, report, 6);
        assert(!board.attached && board.closes == 1 && view.events.count == 3);
        board.available = YES;
        [NSRunLoop.currentRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.8]];
        assert(board.attached && board.opens == 2);
        board.available = NO;
        [center postNotificationName:NSWindowWillMiniaturizeNotification object:window];
        assert(!board.attached);
        board.available = YES;
        [center postNotificationName:NSWindowDidDeminiaturizeNotification object:window];
        assert(board.attached && board.opens == 3);
        board.displayUUID = @"different-display";
        [center postNotificationName:NSApplicationDidChangeScreenParametersNotification object:NSApp];
        assert(!board.attached);
        [center postNotificationName:NSWindowWillCloseNotification object:window];
        board.displayUUID = displayUUID(board.target);
        [center postNotificationName:NSApplicationDidBecomeActiveNotification object:NSApp];
        [NSRunLoop.currentRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.8]];
        assert(!board.attached && board.opens == 3);
        board.changed = boardChanged;
        board.denied = YES;
        [board start];
        [board displayChanged:nil];
        assert(board.permissionBlocked && !board.attached && permissionChanges == 1);
        board.denied = NO;
        [center postNotificationName:NSApplicationDidBecomeActiveNotification object:NSApp];
        assert(!board.permissionBlocked && board.attached && permissionChanges == 2);
        [board stop];
        board.pointerReport = BoardPointerHabilience;
        [board start];
        [view.events removeAllObjects];
        uint8_t t3k[] = {8, 1, 0xff, 0x7f, 0, 0, 0};
        input(context, 0, NULL, kIOHIDReportTypeInput, 1, report, 6);
        input(context, 0, NULL, kIOHIDReportTypeInput, 8, t3k, 6);
        input(context, 0, NULL, kIOHIDReportTypeInput, 8, t3k, 7);
        t3k[2] = t3k[3] = 0;
        t3k[4] = 0xff;
        t3k[5] = 0x7f;
        input(context, 0, NULL, kIOHIDReportTypeInput, 8, t3k, 7);
        t3k[1] = 0;
        input(context, 0, NULL, kIOHIDReportTypeInput, 8, t3k, 7);
        assert(view.events.count == 3);
        assert(view.events[0].type == NSEventTypeLeftMouseDown);
        assert(view.events[1].type == NSEventTypeLeftMouseDragged);
        assert(view.events[2].type == NSEventTypeLeftMouseUp);
        assert(NSEqualPoints([view convertPoint:view.events[0].locationInWindow fromView:nil], NSMakePoint(799,0)));
        assert(NSEqualPoints([view convertPoint:view.events[2].locationInWindow fromView:nil], NSMakePoint(0,599)));
        t3k[1] = 1;
        input(context, 0, NULL, kIOHIDReportTypeInput, 8, t3k, 7);
        removed(context, 0, NULL);
        assert(!board.attached && view.events.count == 4 && view.cancellations == 1);
        assert(board.watching);
        matched(context, kIOReturnSuccess, NULL, NULL);
        assert(board.attached);
        input(context, 0, NULL, kIOHIDReportTypeInput, 8, t3k, 7);
        assert(view.events[4].type == NSEventTypeLeftMouseDown);
        input(context, kIOReturnNoDevice, NULL, kIOHIDReportTypeInput, 8, t3k, 7);
        assert(!board.attached && view.cancellations == 2);
        [board stop];
        matched(context, kIOReturnSuccess, NULL, NULL);
        assert(!board.attached);
        puts("Room board: disconnect cancels contact, rematch reconnects only while observing.");
        puts("Room board: fixed and automatic display selection, iSolution and Habilience reports passed.");
        puts("Room board: teacher minimize, transient display change, recovery, wrong display and close passed.");
    }
}
