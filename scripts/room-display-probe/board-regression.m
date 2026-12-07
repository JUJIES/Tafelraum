// Exercise the native report path with synthetic contacts, without opening a device.
#import "room_board.m"
#import <assert.h>

@interface TestBoard : TRRoomBoard
@property(nonatomic) BOOL available;
@property(nonatomic) BOOL stopped;
@end
@implementation TestBoard
- (BOOL)ready { return self.available; }
- (void)stop { self.stopped = YES; }
@end

@interface TestView : NSView
@property(nonatomic) NSMutableArray<NSEvent *> *events;
@end
@implementation TestView
- (BOOL)isFlipped { return YES; }
- (void)mouseDown:(NSEvent *)event { [self.events addObject:event]; }
- (void)mouseDragged:(NSEvent *)event { [self.events addObject:event]; }
- (void)mouseUp:(NSEvent *)event { [self.events addObject:event]; }
@end

int main(void) {
    @autoreleasepool {
        [NSApplication sharedApplication];
        NSWindow *window = [[NSWindow alloc] initWithContentRect:NSMakeRect(0, 0, 800, 600)
            styleMask:NSWindowStyleMaskBorderless backing:NSBackingStoreBuffered defer:NO];
        TestView *view = [[TestView alloc] initWithFrame:window.contentView.bounds];
        window.contentView = view;
        view.events = [NSMutableArray array];
        TestBoard *board = [TestBoard new];
        board.view = (WKWebView *)view;
        board.available = YES;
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
        assert(board.stopped && view.events.count == 3);
    }
}
