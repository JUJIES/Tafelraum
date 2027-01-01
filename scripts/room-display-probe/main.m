#import "room_displays.h"
#import <stdlib.h>

// Standalone hardware probe. Only synthetic AppKit windows, no archive or service.
@interface Probe : NSObject <NSApplicationDelegate,NSWindowDelegate>
@property NSWindow *teacher, *room;
@property NSTextField *status;
@property NSButton *start, *mirror;
@property RoomDisplays pair;
@property BOOL busy;
@property NSInteger runs;
@end

@implementation Probe
- (BOOL)applicationShouldTerminateAfterLastWindowClosed:(NSApplication *)app { return YES; }
- (NSWindow *)window:(NSString *)title color:(NSColor *)color {
    NSWindow *window = [[NSWindow alloc] initWithContentRect:NSMakeRect(100, 100, 560, 320)
        styleMask:NSWindowStyleMaskTitled|NSWindowStyleMaskClosable|NSWindowStyleMaskResizable
        backing:NSBackingStoreBuffered defer:NO];
    window.title = title; window.backgroundColor = color; window.releasedWhenClosed = NO; window.delegate = self;
    return window;
}
- (NSButton *)button:(NSString *)title action:(SEL)action x:(CGFloat)x y:(CGFloat)y in:(NSWindow *)window {
    NSButton *button = [NSButton buttonWithTitle:title target:self action:action];
    [button sizeToFit]; [button setFrameOrigin:NSMakePoint(x,y)]; [window.contentView addSubview:button]; return button;
}
- (void)field:(NSString *)text in:(NSWindow *)window {
    NSTextField *title = [NSTextField labelWithString:text];
    title.font = [NSFont boldSystemFontOfSize:32]; title.textColor = NSColor.whiteColor;
    [title sizeToFit]; [title setFrameOrigin:NSMakePoint(24,240)]; [window.contentView addSubview:title];
}
- (void)applicationDidFinishLaunching:(NSNotification *)n {
    room_observe_displays();
    self.teacher = [self window:@"Room-Hub-Test" color:NSColor.systemIndigoColor];
    [self field:@"Monitor · Kreis ●" in:self.teacher];
    self.start = [self button:@"Starten" action:@selector(begin:) x:20 y:144 in:self.teacher];
    self.mirror = [self button:@"Beenden und Monitor spiegeln" action:@selector(end:) x:130 y:144 in:self.teacher];
    self.mirror.enabled = NO;
    self.status = [NSTextField wrappingLabelWithString:@""];
    self.status.frame = NSMakeRect(20,25,515,95);
    [self.teacher.contentView addSubview:self.status]; [self.teacher makeKeyAndOrderFront:nil];
    [NSApp activateIgnoringOtherApps:YES];
    if ([NSProcessInfo.processInfo.arguments containsObject:@"--smoke-recovery"]) {
        // Test an already extended desktop only. Let the initial observation settle.
        if (NSScreen.screens.count != 2) exit(2);
        [self performSelector:@selector(begin:) withObject:nil afterDelay:2.1];
    } else if ([NSProcessInfo.processInfo.arguments containsObject:@"--smoke"]) [self begin:nil];
}
- (void)begin:(id)sender {
    if (self.busy) return;
    self.busy = YES; self.start.enabled = NO;
    NSWindow *room = [self window:@"Room-Testfläche" color:NSColor.systemTealColor];
    self.room = room;
    [self field:@"Raum · Quadrat ■" in:room];
    [self button:@"Touchziel antippen" action:@selector(touch:) x:24 y:120 in:room];
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED,0), ^{
        RoomDisplays pair;
        double deadline, start = NSProcessInfo.processInfo.systemUptime;
        char *error = room_prepare_start(self.teacher, "Wo soll die Klasse Room sehen?", "Abbrechen", "Kein zweiter Bildschirm erkannt", "Als neues Fenster öffnen", &pair, &deadline);
        if (!error) {
            // Match the native builder. Placement must reveal the hidden window.
            if (!pair.target) error = room_place_manual(room);
            else error = room_place_start(room, pair, deadline);
            if (!error && !room_verify_displays(self.teacher, room, pair))
                error = strdup("Die bestätigte Bildschirmzuordnung ist nicht mehr verfügbar.");
            if (!error) room_remember_displays(pair);
        }
        if ([NSProcessInfo.processInfo.arguments containsObject:@"--smoke-recovery"]) {
            if (error || !pair.target) { fprintf(stderr, "%s\n", error ?: "Missing target"); exit(1); }
            double elapsed = NSProcessInfo.processInfo.systemUptime - start;
            if (room_recover_window(room)) exit(3);
            dispatch_sync(dispatch_get_main_queue(), ^{
                if (!room.visible || (room.styleMask & NSWindowStyleMaskFullScreen) ||
                    room.screen != NSScreen.screens.firstObject) exit(4);
                NSRect area = room.screen.visibleFrame;
                [room setFrameOrigin:NSMakePoint(NSMinX(area)+32, NSMinY(area)+32)];
                printf("Confirmed fullscreen %.3fs, recovered on primary, ", elapsed);
            });
            __block NSRect original;
            dispatch_sync(dispatch_get_main_queue(), ^{ original = room.frame; });
            if (room_recover_window(room)) exit(5);
            dispatch_async(dispatch_get_main_queue(), ^{
                if (!NSEqualRects(room.frame, original)) exit(6);
                puts("manual position preserved."); fflush(stdout);
                [room close]; self.busy = NO;
                if (++self.runs < 3) {
                    NSScreen *other = NSScreen.screens.lastObject;
                    NSRect frame = other.visibleFrame;
                    [self.teacher setFrameOrigin:NSMakePoint(NSMinX(frame)+40, NSMinY(frame)+40)];
                    [self begin:nil];
                } else [NSApp terminate:nil];
            });
            return;
        }
        __block BOOL current;
        dispatch_sync(dispatch_get_main_queue(), ^{ current = self.room == room; });
        if (error && current) free(room_restore_displays(pair));
        dispatch_async(dispatch_get_main_queue(), ^{
            self.busy = NO; self.pair = pair;
            self.status.stringValue = error ? @(error) : pair.target ? @"Vollbild auf dem Ziel bestätigt." : @"Fenster manuell platzieren.";
            if (error && self.room == room) [room close];
            self.start.enabled = self.room == nil;
            self.mirror.enabled = !error && pair.target && room.visible;
            if ([NSProcessInfo.processInfo.arguments containsObject:@"--smoke"]) {
                puts(self.status.stringValue.UTF8String);
                if (error || !pair.target) exit(1);
                [room close]; [NSApp terminate:nil];
            }
            free(error);
        });
    });
}
- (void)touch:(NSButton *)sender {
    sender.title = @"Treffer im Raumfenster"; self.status.stringValue = @"Eingabe im Raumfenster empfangen.";
}
- (void)windowWillClose:(NSNotification *)note {
    if (note.object == self.teacher) { [NSApp terminate:nil]; return; }
    self.room = nil; self.mirror.enabled = NO; self.start.enabled = !self.busy;
}
- (void)end:(id)sender {
    if (self.busy || !self.room) return;
    self.busy = YES; RoomDisplays pair = self.pair;
    NSWindow *room = self.room;
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED,0), ^{
        room_finish_fullscreen(room);
        __block BOOL intentional;
        dispatch_sync(dispatch_get_main_queue(), ^{
            intentional = self.room == room && room.visible;
            if (intentional) [room close];
        });
        char *error = intentional ? room_mirror_displays(pair) : strdup("Gewöhnlich geschlossen.");
        dispatch_async(dispatch_get_main_queue(), ^{
            self.status.stringValue = error ? @(error) : @"Spiegelrichtung bestätigt.";
            free(error); self.busy = NO; self.start.enabled = YES;
        });
    });
}
@end
int main(int argc, const char **argv) {
    @autoreleasepool {
        NSApplication *app = NSApplication.sharedApplication;
        [app setActivationPolicy:NSApplicationActivationPolicyRegular];
        Probe *probe = [Probe new]; app.delegate = probe; [app run]; (void)probe;
    }
    return 0;
}
