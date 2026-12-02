#import "room_displays.h"
#import <ColorSync/ColorSync.h>

static void onMain(dispatch_block_t action) {
    if (NSThread.isMainThread) action(); else dispatch_sync(dispatch_get_main_queue(), action);
}

static NSArray<NSNumber *> *connected(void) {
    uint32_t count = 0;
    CGDirectDisplayID ids[32];
    if (CGGetOnlineDisplayList(32, ids, &count) != kCGErrorSuccess || count == 32) return @[];
    NSMutableArray *result = [NSMutableArray array];
    for (uint32_t i = 0; i < count; ++i) {
        if (!CGDisplayIsAsleep(ids[i]) && (CGDisplayIsActive(ids[i]) || CGDisplayIsInMirrorSet(ids[i])))
            [result addObject:@(ids[i])];
    }
    return result;
}

static NSString *identity(CGDirectDisplayID display) {
    CFUUIDRef uuid = CGDisplayCreateUUIDFromDisplayID(display);
    if (!uuid) return nil;
    NSString *value = CFBridgingRelease(CFUUIDCreateString(NULL, uuid));
    CFRelease(uuid);
    return value;
}

static NSString *preferenceKey(NSString *a, NSString *b) {
    if (!a || !b || [a isEqual:b]) return nil;
    NSArray *keys = [@[a,b] sortedArrayUsingSelector:@selector(compare:)];
    return [@"RoomDisplay." stringByAppendingString:[keys componentsJoinedByString:@"."]];
}

static CGDirectDisplayID screenID(NSScreen *screen) {
    return [screen.deviceDescription[@"NSScreenNumber"] unsignedIntValue];
}

static NSScreen *screenFor(CGDirectDisplayID display) {
    for (NSScreen *screen in NSScreen.screens) if (screenID(screen) == display) return screen;
    return nil;
}

static bool samePair(RoomDisplays p) {
    NSArray *ids = connected();
    return ids.count == 2 && [ids containsObject:@(p.source)] && [ids containsObject:@(p.target)] &&
        identity(p.source).hash == p.sourceIdentity && identity(p.target).hash == p.targetIdentity;
}

// Sample live Quartz/AppKit state until both layers have caught up.
static bool waitUntil(NSTimeInterval seconds, bool (^check)(void)) {
    NSTimeInterval end = NSProcessInfo.processInfo.systemUptime + seconds;
    do {
        if (check()) return true;
        [NSThread sleepForTimeInterval:0.06];
    } while (NSProcessInfo.processInfo.systemUptime < end);
    return check();
}

static void displayChanged(CGDirectDisplayID display, CGDisplayChangeSummaryFlags flags, void *signal) {
    if (!(flags & kCGDisplayBeginConfigurationFlag))
        dispatch_semaphore_signal((__bridge dispatch_semaphore_t)signal);
}

// Always read the current topology after registration. AppKit can publish its
// matching NSScreens slightly later than Quartz, so also recheck on a deadline.
static bool waitForDisplays(NSTimeInterval seconds, bool (^check)(void)) {
    __attribute__((objc_precise_lifetime)) dispatch_semaphore_t signal = dispatch_semaphore_create(0);
    void *context = (__bridge void *)signal;
    if (CGDisplayRegisterReconfigurationCallback(displayChanged, context) != kCGErrorSuccess)
        return waitUntil(seconds,check);
    NSTimeInterval end = NSProcessInfo.processInfo.systemUptime + seconds;
    bool matched;
    while (!(matched = check()) && NSProcessInfo.processInfo.systemUptime < end)
        dispatch_semaphore_wait(signal, dispatch_time(DISPATCH_TIME_NOW, 80*NSEC_PER_MSEC));
    CGDisplayRemoveReconfigurationCallback(displayChanged, context);
    return matched;
}

static char *configure(CGDirectDisplayID follower, CGDirectDisplayID leader) {
    CGDisplayConfigRef config = NULL;
    if (CGBeginDisplayConfiguration(&config) != kCGErrorSuccess)
        return strdup("Die Displaykonfiguration ist gerade nicht verfügbar.");
    if (CGConfigureDisplayMirrorOfDisplay(config, follower, leader) != kCGErrorSuccess) {
        CGCancelDisplayConfiguration(config);
        return strdup("macOS konnte die Spiegelung nicht umstellen.");
    }
    if (CGCompleteDisplayConfiguration(config, kCGConfigureForSession) != kCGErrorSuccess)
        return strdup("macOS konnte den Bildschirmwechsel nicht übernehmen.");
    return NULL;
}

static char *mirror(RoomDisplays p, CGDirectDisplayID follower) {
    if (!samePair(p)) return strdup("Die angeschlossenen Bildschirme haben sich geändert.");
    CGDirectDisplayID leader = follower == p.target ? p.source : p.target;
    if (CGDisplayMirrorsDisplay(follower) == leader) return NULL;
    if (CGDisplayIsInMirrorSet(p.source) || CGDisplayIsInMirrorSet(p.target))
        return strdup("Die Spiegelrichtung wurde zwischenzeitlich geändert.");
    char *error = configure(follower, leader);
    if (error) return error;
    if (!waitForDisplays(3, ^bool{ return samePair(p) && CGDisplayMirrorsDisplay(follower) == leader; }))
        return strdup("Die Spiegelung wurde nicht bestätigt.");
    return NULL;
}

char *room_mirror_displays(RoomDisplays p) { return mirror(p, p.target); }
char *room_restore_displays(RoomDisplays p) {
    if (!p.changedMirroring || !samePair(p)) return NULL;
    return mirror(p, p.originalFollower);
}

static void positionWindow(NSWindow *window, NSScreen *screen) {
    NSRect area = screen.visibleFrame;
    NSRect frame = window.frame;
    frame.size.width = MIN(frame.size.width, area.size.width);
    frame.size.height = MIN(frame.size.height, area.size.height);
    frame.origin = NSMakePoint(NSMidX(area) - frame.size.width / 2, NSMidY(area) - frame.size.height / 2);
    [window setFrame:frame display:YES];
}

// A fullscreen request starts an asynchronous Spaces transition.
static bool toggleFullscreen(NSWindow *window, bool enter) {
    dispatch_semaphore_t finished = dispatch_semaphore_create(0);
    __block id observer;
    onMain(^{
        NSString *name = enter ? NSWindowDidEnterFullScreenNotification : NSWindowDidExitFullScreenNotification;
        observer = [NSNotificationCenter.defaultCenter addObserverForName:name object:window queue:nil
            usingBlock:^(NSNotification *event) { dispatch_semaphore_signal(finished); }];
        [window toggleFullScreen:nil];
    });
    bool completed = dispatch_semaphore_wait(finished, dispatch_time(DISPATCH_TIME_NOW, 5*NSEC_PER_SEC)) == 0;
    onMain(^{ [NSNotificationCenter.defaultCenter removeObserver:observer]; });
    return completed;
}

void room_finish_fullscreen(NSWindow *room) {
    __block bool active;
    onMain(^{ active = room.visible && (room.styleMask & NSWindowStyleMaskFullScreen); });
    if (active) toggleFullscreen(room, false);
}

// macOS can reserve the camera housing even in a native fullscreen Space.
static bool coversFullscreenArea(NSRect frame, NSRect screen, CGFloat safeTop) {
    return fabs(NSMinX(frame) - NSMinX(screen)) <= 1 &&
        fabs(NSMaxX(frame) - NSMaxX(screen)) <= 1 &&
        fabs(NSMinY(frame) - NSMinY(screen)) <= 1 &&
        (fabs(NSMaxY(frame) - NSMaxY(screen)) <= 1 ||
         fabs(NSMaxY(frame) - (NSMaxY(screen) - safeTop)) <= 1);
}

static bool fillsScreen(NSWindow *window) {
    NSScreen *screen = window.screen;
    CGFloat safeTop = 0;
    if (@available(macOS 12.0, *)) safeTop = screen.safeAreaInsets.top;
    return screen && window.visible && coversFullscreenArea(window.frame, screen.frame, safeTop);
}

bool room_verify_displays(NSWindow *teacher, NSWindow *room, RoomDisplays p) {
    if (!p.target) return true;
    if (!samePair(p) || CGDisplayIsInMirrorSet(p.target)) return false;
    __block bool valid;
    onMain(^{
        valid = screenID(teacher.screen) == p.source && screenID(room.screen) == p.target &&
            (room.styleMask & NSWindowStyleMaskFullScreen) && fillsScreen(room);
    });
    return valid;
}

static char *moveWindow(NSWindow *window, CGDirectDisplayID target, bool fullscreen) {
    __block bool onTarget, inFull, ready;
    void (^read)(void) = ^{
        ready = screenFor(target) != nil;
        onTarget = screenID(window.screen) == target;
        inFull = (window.styleMask & NSWindowStyleMaskFullScreen) != 0;
    };
    onMain(read);
    if (!ready) return strdup("Der Zielbildschirm ist nicht mehr verfügbar.");
    if (!onTarget && inFull) {
        if (!toggleFullscreen(window, false))
            return strdup("Das Vollbild konnte nicht verlassen werden.");
    }
    onMain(^{
        NSScreen *screen = screenFor(target);
        if (!onTarget && screen) positionWindow(window, screen);
        if (window.isMiniaturized) [window deminiaturize:nil];
        if (fullscreen) [window makeKeyAndOrderFront:nil];
        else [window orderFront:nil];
    });
    if (!waitUntil(3, ^bool{ onMain(read); return ready && onTarget; }))
        return strdup("Das Fenster wurde auf dem Zielbildschirm nicht bestätigt.");
    if (fullscreen && !inFull) {
        // Window destruction and Space removal are separate AppKit transitions.
        // On a rapid restart macOS can ignore the first request. Re-read the
        // actual state before ever sending another toggle.
        if (!toggleFullscreen(window, true)) {
            onMain(read);
            if (ready && onTarget && !inFull) toggleFullscreen(window, true);
        }
    }
    if (fullscreen && !waitUntil(5, ^bool{
        __block bool fits;
        onMain(^{ read(); fits = fillsScreen(window); });
        return ready && onTarget && inFull && fits;
    })) return strdup("Room wurde auf dem Zielbildschirm nicht im Vollbild bestätigt.");
    return NULL;
}

char *room_place_display(NSWindow *room, RoomDisplays p) {
    if (!p.target) return NULL; // Explicit manual window mode.
    if (!samePair(p)) return strdup("Der Zielbildschirm wurde getrennt.");
    return moveWindow(room, p.target, true);
}

bool room_is_fullscreen(NSWindow *window) {
    __block bool fullscreen;
    onMain(^{ fullscreen = (window.styleMask & NSWindowStyleMaskFullScreen) != 0; });
    return fullscreen;
}

char *room_place_teacher(NSWindow *teacher, RoomDisplays p, bool fullscreen) {
    if (!samePair(p) || CGDisplayIsInMirrorSet(p.source) || CGDisplayIsInMirrorSet(p.target))
        return strdup("Die angeschlossenen Bildschirme haben sich geändert.");
    return moveWindow(teacher, p.source, fullscreen);
}

void room_remember_displays(RoomDisplays p) {
    if (p.rememberTarget && samePair(p)) {
        NSString *target = identity(p.target);
        NSString *key = preferenceKey(identity(p.source), target);
        if (key) [NSUserDefaults.standardUserDefaults setObject:target forKey:key];
    }
}

static NSMutableArray<NSWindow *> *identify(NSArray<NSNumber *> *ids) {
    NSMutableArray *windows = [NSMutableArray array];
    for (NSNumber *display in ids) {
        NSScreen *screen = screenFor(display.unsignedIntValue);
        if (!screen) continue;
        NSRect area = screen.visibleFrame;
        NSRect rect = NSMakeRect(NSMidX(area)-65, NSMaxY(area)-145, 130, 100);
        NSWindow *window = [[NSWindow alloc] initWithContentRect:rect styleMask:NSWindowStyleMaskBorderless backing:NSBackingStoreBuffered defer:NO];
        window.releasedWhenClosed = NO;
        NSTextField *label = [NSTextField labelWithString:@([ids indexOfObject:display]+1).stringValue];
        label.font = [NSFont boldSystemFontOfSize:64];
        label.alignment = NSTextAlignmentCenter;
        label.frame = window.contentView.bounds;
        [window.contentView addSubview:label];
        window.collectionBehavior = NSWindowCollectionBehaviorCanJoinAllSpaces|NSWindowCollectionBehaviorFullScreenAuxiliary;
        window.level = NSFloatingWindowLevel;
        [window orderFrontRegardless];
        [windows addObject:window];
    }
    return windows;
}

static CGDirectDisplayID pick(NSArray<NSNumber *> *ids, NSString *question, NSString *cancel) {
    NSArray *labels = identify(ids);
    NSAlert *alert = [[NSAlert alloc] init];
    alert.messageText = question;
    for (NSNumber *display in ids) {
        NSString *name = screenFor(display.unsignedIntValue).localizedName ?: @"Bildschirm";
        [alert addButtonWithTitle:[NSString stringWithFormat:@"%lu · %@", (unsigned long)[ids indexOfObject:display]+1, name]];
    }
    [alert addButtonWithTitle:cancel];
    NSInteger index = [alert runModal] - NSAlertFirstButtonReturn;
    for (NSWindow *label in labels) [label close];
    return index >= 0 && index < (NSInteger)ids.count ? ids[index].unsignedIntValue : 0;
}

char *room_prepare_displays(NSWindow *teacher, bool choose, const char *question, const char *cancel, RoomDisplays *pair) {
    *pair = (RoomDisplays){0};
    waitForDisplays(1.8, ^bool{ return connected().count >= 2; });
    NSArray<NSNumber *> *ids = connected();
    if (ids.count != 2) return NULL;
    CGDirectDisplayID a = ids[0].unsignedIntValue, b = ids[1].unsignedIntValue;
    if (CGDisplayIsAlwaysInMirrorSet(a) || CGDisplayIsAlwaysInMirrorSet(b)) return NULL;
    NSString *ia = identity(a), *ib = identity(b);
    NSString *key = preferenceKey(ia, ib);
    if (!key) return NULL;
    NSString *saved = [NSUserDefaults.standardUserDefaults stringForKey:key];
    CGDirectDisplayID follower = CGDisplayMirrorsDisplay(a) == b ? a : CGDisplayMirrorsDisplay(b) == a ? b : 0;
    if (!follower && (CGDisplayIsInMirrorSet(a) || CGDisplayIsInMirrorSet(b))) return NULL;
    __block CGDirectDisplayID teacherID;
    onMain(^{ teacherID = screenID(teacher.screen); });
    CGDirectDisplayID target = 0;
    if ([saved isEqual:ia]) target = a;
    else if ([saved isEqual:ib]) target = b;
    else if (!follower && (teacherID == a || teacherID == b)) target = teacherID == a ? b : a;
    else if (CGDisplayIsBuiltin(a) != CGDisplayIsBuiltin(b)) target = CGDisplayIsBuiltin(a) ? b : a;
    *pair = (RoomDisplays){a,b,follower,ia.hash,ib.hash,false,false,false};
    if (follower) {
        char *error = configure(follower, kCGNullDirectDisplay);
        if (error) return error;
        pair->changedMirroring = true;
    }
    RoomDisplays original = *pair;
    if (!waitForDisplays(3, ^bool{
        __block bool screens;
        onMain(^{ screens = screenFor(a) && screenFor(b); });
        return samePair(original) && !CGDisplayIsInMirrorSet(a) && !CGDisplayIsInMirrorSet(b) && screens;
    })) return strdup("Die erweiterten Bildschirme wurden nicht bestätigt.");
    bool picked = !target || choose;
    if (picked) {
        __block CGDirectDisplayID selection;
        onMain(^{ selection = pick(ids, @(question), @(cancel)); });
        target = selection;
        if (!target) { pair->selectionCancelled = true; return strdup("Bildschirmauswahl abgebrochen."); }
    }
    if (!samePair(original)) return strdup("Die angeschlossenen Bildschirme haben sich geändert.");
    if (target == a) *pair = (RoomDisplays){b,a,follower,ib.hash,ia.hash,original.changedMirroring,false,false};
    pair->rememberTarget = picked;
    return room_place_teacher(teacher, *pair, false);
}

void *room_retain_window(void *window) { return (void *)CFRetain(window); }
void room_release_window(void *window) { onMain(^{ CFRelease(window); }); }
