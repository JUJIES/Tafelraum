#import "room_displays.h"
#import <ColorSync/ColorSync.h>
#import <IOKit/IOKitLib.h>

// Weak, main-thread-only reference for refreshing the live mirror route.
static __weak NSWindow *observedRoom;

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

// Keep existing keys. Only the exact set of devices owns a saved choice.
static NSString *topologyKey(NSArray<NSNumber *> *ids) {
    if (ids.count != 2 && ids.count != 3) return nil;
    NSMutableSet *keys = [NSMutableSet set];
    for (NSNumber *number in ids) {
        NSString *uuid = identity(number.unsignedIntValue);
        if (!uuid || CGDisplayIsAlwaysInMirrorSet(number.unsignedIntValue)) return nil;
        [keys addObject:uuid];
    }
    if (keys.count != ids.count) return nil;
    return [@"RoomDisplay." stringByAppendingString:[[keys.allObjects sortedArrayUsingSelector:@selector(compare:)] componentsJoinedByString:@"."]];
}

static CGDirectDisplayID knownTarget(NSArray<NSNumber *> *ids, NSString *key) {
    NSUserDefaults *defaults = NSUserDefaults.standardUserDefaults;
    NSString *saved = [defaults stringForKey:key];
    for (NSNumber *n in ids) if ([saved isEqual:identity(n.unsignedIntValue)]) return n.unsignedIntValue;
    return 0;
}

static CGDirectDisplayID screenID(NSScreen *screen) {
    return [screen.deviceDescription[@"NSScreenNumber"] unsignedIntValue];
}

static NSScreen *screenFor(CGDirectDisplayID display) {
    for (NSScreen *screen in NSScreen.screens) if (screenID(screen) == display) return screen;
    return nil;
}

// Online includes sleeping and mirrored displays. Spaces, resolution and order do not change ownership.
bool room_pair_missing(RoomDisplays pair) {
    if (!pair.target) return false;
    CGDirectDisplayID ids[32];
    uint32_t count = 0;
    if (CGGetOnlineDisplayList(32, ids, &count) != kCGErrorSuccess || !count || count >= 32) return false;
    bool target = false;
    for (uint32_t i = 0; i < count; ++i) {
        NSString *uuid = identity(ids[i]);
        if (!uuid) return false; // Incomplete enumeration during a reconfiguration.
        target |= uuid.hash == pair.targetIdentity;
    }
    return !target;
}

static bool samePair(RoomDisplays p) {
    NSArray *ids = connected();
    if (ids.count < 2 || ids.count > 3) return false;
    for (NSNumber *item in ids) {
        CGDirectDisplayID id = item.unsignedIntValue;
        if (id != p.source && id != p.target && CGDisplayIsInMirrorSet(id)) return false;
    }
    return [ids containsObject:@(p.source)] && [ids containsObject:@(p.target)] &&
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

// Inventory and start share the last observed device set. Merely moving a window
// or reordering Quartz IDs must not restart the settling interval.
static NSArray<NSNumber *> *observedDisplays(NSTimeInterval *age) {
    static NSSet *previous;
    static NSTimeInterval since;
    @synchronized (NSScreen.class) {
        NSArray *ids=connected();
        NSMutableSet *snapshot=[NSMutableSet set];
        for (NSNumber *n in ids) [snapshot addObject:@[n,identity(n.unsignedIntValue) ?: @""]];
        NSTimeInterval now=NSProcessInfo.processInfo.systemUptime;
        if (![previous isEqualToSet:snapshot]) { previous=[snapshot copy]; since=now; }
        if (age) *age=now-since;
        return ids;
    }
}

void room_observe_displays(void) { observedDisplays(NULL); }

// Only automatic placement shares this monotonic deadline. Explicit display
// changes, rollback and exiting fullscreen to recover remain independent.
static double remaining(double deadline, double limit) {
    if (!deadline) return limit;
    double left = deadline - NSProcessInfo.processInfo.systemUptime;
    return MAX(0, MIN(limit, left));
}

static NSArray<NSNumber *> *settledStartDisplays(double deadline) {
    __block NSArray *ids;
    NSTimeInterval start=NSProcessInfo.processInfo.systemUptime;
    bool settled=waitForDisplays(remaining(deadline, 6), ^bool{
        NSTimeInterval age;
        ids=observedDisplays(&age);
        if (ids.count < 2 && NSProcessInfo.processInfo.systemUptime-start < 2) return false;
        return age >= 2;
    });
    return settled ? ids : nil;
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
    NSString *devices = topologyKey(connected());
    if (!devices) return strdup("Die angeschlossenen Bildschirme haben sich geändert.");
    // Quartz can briefly publish the desired route before reverting to extended
    // mode. Only retry a witnessed rollback, never a conflicting mirror group.
    double deadline = NSProcessInfo.processInfo.systemUptime + 3;
    for (int attempt = 0; attempt < 2; ++attempt) {
        if (!samePair(p) || ![devices isEqual:topologyKey(connected())])
            return strdup("Die angeschlossenen Bildschirme haben sich geändert.");
        if (CGDisplayMirrorsDisplay(follower) != leader) {
            if (CGDisplayIsInMirrorSet(p.source) || CGDisplayIsInMirrorSet(p.target))
                return strdup("Die Spiegelrichtung wurde zwischenzeitlich geändert.");
            char *error = configure(follower, leader);
            if (error) return error;
        }
        __block double stableSince = 0;
        __block bool rolledBack = false, changed = false;
        bool settled = waitForDisplays(remaining(deadline, 3), ^bool{
            if (!samePair(p) || ![devices isEqual:topologyKey(connected())]) {
                changed = true;
                return true;
            }
            if (CGDisplayMirrorsDisplay(follower) == leader) {
                double now = NSProcessInfo.processInfo.systemUptime;
                if (!stableSince) stableSince = now;
                return now - stableSince >= 0.24;
            }
            if (stableSince && !CGDisplayIsInMirrorSet(p.source) && !CGDisplayIsInMirrorSet(p.target)) {
                rolledBack = true;
                return true;
            }
            stableSince = 0;
            return false;
        });
        if (changed) return strdup("Die angeschlossenen Bildschirme haben sich geändert.");
        if (!settled) break;
        if (!rolledBack) return NULL;
        if (remaining(deadline, 3) < 0.24) break;
    }
    return strdup("Die Spiegelung wurde nicht bestätigt.");
}

CGDirectDisplayID room_mirror_leader(RoomDisplays p) {
    // When teaching on the laptop, keep the external class display's aspect ratio.
    return CGDisplayIsBuiltin(p.source) ? p.target : p.source;
}
char *room_mirror_displays(RoomDisplays p) {
    return mirror(p, room_mirror_leader(p) == p.target ? p.source : p.target);
}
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
static bool toggleFullscreen(NSWindow *window, bool enter, CGDirectDisplayID retryTarget, double deadline) {
    if (!remaining(deadline, 5)) return false;
    dispatch_semaphore_t finished = dispatch_semaphore_create(0);
    __block id observer, spaceObserver, willEnterObserver;
    __block NSNotificationCenter *workspaceNotifications;
    __block bool didComplete = false, startedEntering = false, willEnter = false;
    onMain(^{
        if (!remaining(deadline, 5)) return;
        if (retryTarget && (!window.visible || (window.styleMask & NSWindowStyleMaskFullScreen) ||
                screenID(window.screen) != retryTarget || !screenFor(retryTarget))) return;
        NSString *name = enter ? NSWindowDidEnterFullScreenNotification : NSWindowDidExitFullScreenNotification;
        observer = [NSNotificationCenter.defaultCenter addObserverForName:name object:window queue:NSOperationQueue.mainQueue
            usingBlock:^(NSNotification *event) {
                didComplete = true;
                dispatch_semaphore_signal(finished);
            }];
        if (enter) {
            if (!retryTarget) {
                willEnterObserver = [NSNotificationCenter.defaultCenter
                    addObserverForName:NSWindowWillEnterFullScreenNotification object:window queue:NSOperationQueue.mainQueue
                    usingBlock:^(NSNotification *event) { willEnter = true; }];
            }
            workspaceNotifications = NSWorkspace.sharedWorkspace.notificationCenter;
            spaceObserver = [workspaceNotifications addObserverForName:NSWorkspaceActiveSpaceDidChangeNotification
                object:nil queue:NSOperationQueue.mainQueue usingBlock:^(NSNotification *event) {
                    // A Space change alone says nothing about this window. A lost
                    // fullscreen bit after the request indicates it rolled back.
                    if (startedEntering && !didComplete && !(window.styleMask & NSWindowStyleMaskFullScreen))
                        dispatch_semaphore_signal(finished);
                }];
        }
        [window toggleFullScreen:nil];
        startedEntering = enter && (window.styleMask & NSWindowStyleMaskFullScreen);
    });
    if (!observer) return false;
    dispatch_time_t end = dispatch_time(DISPATCH_TIME_NOW, (int64_t)(remaining(deadline, 5)*NSEC_PER_SEC));
    // AppKit sometimes ignores the first toggle on a rapid reopen. Only
    // advance the guarded retry if no transition has even started. A slow
    // animation, the retry itself and fullscreen exit keep their full wait.
    if (willEnterObserver && !startedEntering) {
        dispatch_time_t probe = dispatch_time(DISPATCH_TIME_NOW, 350 * NSEC_PER_MSEC);
        if (dispatch_semaphore_wait(finished, MIN(probe, end)) != 0) {
            __block bool pending;
            onMain(^{ pending = willEnter || (window.styleMask & NSWindowStyleMaskFullScreen); });
            if (pending) dispatch_semaphore_wait(finished, end);
        }
    } else {
        dispatch_semaphore_wait(finished, end);
    }
    __block bool confirmed;
    onMain(^{
        confirmed = didComplete;
        [NSNotificationCenter.defaultCenter removeObserver:observer];
        if (spaceObserver) [workspaceNotifications removeObserver:spaceObserver];
        if (willEnterObserver) [NSNotificationCenter.defaultCenter removeObserver:willEnterObserver];
    });
    return confirmed;
}

void room_finish_fullscreen(NSWindow *room) {
    __block bool active;
    onMain(^{ active = room.visible && (room.styleMask & NSWindowStyleMaskFullScreen); });
    if (active) toggleFullscreen(room, false, kCGNullDirectDisplay, 0);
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

static char *moveWindow(NSWindow *window, CGDirectDisplayID target, bool fullscreen, double deadline) {
    if (!remaining(deadline, 1)) return strdup("Zeit für die Bildschirmplatzierung abgelaufen.");
    __block bool onTarget, inFull, ready;
    void (^read)(void) = ^{
        ready = screenFor(target) != nil;
        onTarget = screenID(window.screen) == target;
        inFull = (window.styleMask & NSWindowStyleMaskFullScreen) != 0;
    };
    onMain(read);
    if (!ready) return strdup("Der Zielbildschirm ist nicht mehr verfügbar.");
    if (!onTarget && inFull) {
        if (!toggleFullscreen(window, false, kCGNullDirectDisplay, deadline))
            return strdup("Das Vollbild konnte nicht verlassen werden.");
    }
    onMain(^{
        NSScreen *screen = screenFor(target);
        if (!onTarget && screen) positionWindow(window, screen);
        if (window.isMiniaturized) [window deminiaturize:nil];
        if (fullscreen) [window makeKeyAndOrderFront:nil];
        else [window orderFront:nil];
    });
    if (!waitUntil(remaining(deadline, 3), ^bool{ onMain(read); return ready && onTarget; }))
        return strdup("Das Fenster wurde auf dem Zielbildschirm nicht bestätigt.");
    if (fullscreen && !inFull) {
        // Window destruction and Space removal are separate AppKit transitions.
        // On a rapid restart macOS can roll back the first request. Retry
        // once, rechecking the target and window on Main before toggling.
        if (!toggleFullscreen(window, true, kCGNullDirectDisplay, deadline))
            toggleFullscreen(window, true, target, deadline);
    }
    if (fullscreen && !waitUntil(remaining(deadline, 5), ^bool{
        __block bool fits;
        onMain(^{ read(); fits = fillsScreen(window); });
        return ready && onTarget && inFull && fits;
    })) return strdup("Room wurde auf dem Zielbildschirm nicht im Vollbild bestätigt.");
    return NULL;
}

char *room_place_manual(NSWindow *room) {
    if (room_is_fullscreen(room) && !toggleFullscreen(room, false, kCGNullDirectDisplay, 0)
        && room_is_fullscreen(room)) return strdup("Das Vollbild konnte nicht verlassen werden.");
    onMain(^{
        observedRoom = room;
        // The first screen owns the menu bar. mainScreen follows keyboard focus.
        NSScreen *primary = NSScreen.screens.firstObject;
        if (primary) positionWindow(room, primary);
        if (room.isMiniaturized) [room deminiaturize:nil];
        [room makeKeyAndOrderFront:nil];
    });
    return NULL;
}

// Do not take back a window the teacher has already placed. A reachable
// title bar on any remaining screen is enough, even across two displays.
char *room_recover_window(NSWindow *room) {
    __block bool reachable = false;
    onMain(^{
        if (room.isMiniaturized) { reachable = true; return; }
        if (!room.visible || (room.styleMask & NSWindowStyleMaskFullScreen)) return;
        NSRect bar = room.frame;
        bar.origin.y = NSMaxY(bar) - 24;
        bar.size.height = 24;
        for (NSScreen *screen in NSScreen.screens) {
            NSRect overlap = NSIntersectionRect(bar, screen.visibleFrame);
            if (overlap.size.width >= 80 && overlap.size.height >= 12) { reachable = true; break; }
        }
    });
    return reachable ? NULL : room_place_manual(room);
}

char *room_place_display(NSWindow *room, RoomDisplays p) {
    return room_place_start(room, p, 0);
}

char *room_place_start(NSWindow *room, RoomDisplays p, double deadline) {
    onMain(^{ observedRoom = room; });
    if (!p.target) return NULL; // Explicit manual window mode.
    if (!samePair(p)) return strdup("Der Zielbildschirm wurde getrennt.");
    return moveWindow(room, p.target, true, deadline);
}

bool room_is_fullscreen(NSWindow *window) {
    __block bool fullscreen;
    onMain(^{ fullscreen = (window.styleMask & NSWindowStyleMaskFullScreen) != 0; });
    return fullscreen;
}

static char *placeTeacher(NSWindow *teacher, RoomDisplays p, bool fullscreen, double deadline) {
    if (!samePair(p) || CGDisplayIsInMirrorSet(p.source) || CGDisplayIsInMirrorSet(p.target))
        return strdup("Die angeschlossenen Bildschirme haben sich geändert.");
    return moveWindow(teacher, p.source, fullscreen, deadline);
}

char *room_place_teacher(NSWindow *teacher, RoomDisplays p, bool fullscreen) {
    return placeTeacher(teacher, p, fullscreen, 0);
}

void room_remember_displays(RoomDisplays p) {
    if (!p.rememberTarget || !samePair(p)) return;
    NSString *key=topologyKey(connected());
    if (key && key.hash==p.topologyIdentity)
        [NSUserDefaults.standardUserDefaults setObject:identity(p.target) forKey:key];
}

static NSMutableArray<NSWindow *> *identify(NSArray<NSNumber *> *ids, NSArray<NSNumber *> *all) {
    NSMutableArray *windows = [NSMutableArray array];
    for (NSNumber *display in ids) {
        NSScreen *screen = screenFor(display.unsignedIntValue);
        if (!screen) continue;
        NSRect area = screen.visibleFrame;
        NSRect rect = NSMakeRect(NSMidX(area)-65, NSMaxY(area)-145, 130, 100);
        NSWindow *window = [[NSWindow alloc] initWithContentRect:rect styleMask:NSWindowStyleMaskBorderless backing:NSBackingStoreBuffered defer:NO];
        window.releasedWhenClosed = NO;
        NSTextField *label = [NSTextField labelWithString:@([all indexOfObject:display]+1).stringValue];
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

static CGDirectDisplayID pick(NSArray<NSNumber *> *ids, NSArray<NSNumber *> *all, NSString *question, NSString *cancel, NSWindow *currentRoom) {
    NSArray *labels = identify(ids,all);
    NSAlert *alert = [[NSAlert alloc] init];
    alert.messageText = question;
    NSUInteger current = [ids indexOfObject:@(screenID(currentRoom.screen))];
    for (NSNumber *display in ids) {
        NSString *name = screenFor(display.unsignedIntValue).localizedName ?: @"Bildschirm";
        [alert addButtonWithTitle:[NSString stringWithFormat:@"%lu · %@", (unsigned long)[all indexOfObject:display]+1, name]];
    }
    [alert addButtonWithTitle:cancel];
    if (current != NSNotFound) {
        NSButton *button = alert.buttons[current];
        button.title = [button.title stringByAppendingString:@"  ✓"];
        alert.buttons.firstObject.keyEquivalent = @"";
        button.keyEquivalent = @"\r";
        alert.window.defaultButtonCell = button.cell;
        alert.window.initialFirstResponder = button;
    }
    NSInteger index = [alert runModal] - NSAlertFirstButtonReturn;
    for (NSWindow *label in labels) [label close];
    return index >= 0 && index < (NSInteger)ids.count ? ids[index].unsignedIntValue : 0;
}

static NSString *displayName(CGDirectDisplayID id) {
    NSString *name = screenFor(id).localizedName;
    if (name.length) return name;
    // A mirrored follower may have no NSScreen. Resolve its EDID model from the framebuffer.
    io_iterator_t iter;
    if (IOServiceGetMatchingServices(kIOMainPortDefault, IOServiceMatching("IOMobileFramebufferShim"), &iter) == KERN_SUCCESS) {
        io_object_t entry;
        while ((entry = IOIteratorNext(iter))) {
            NSDictionary *attributes = CFBridgingRelease(IORegistryEntryCreateCFProperty(entry, CFSTR("DisplayAttributes"), NULL, 0));
            IOObjectRelease(entry);
            NSDictionary *product = attributes[@"ProductAttributes"];
            if ([product[@"LegacyManufacturerID"] unsignedIntValue] == CGDisplayVendorNumber(id) &&
                [product[@"ProductID"] unsignedIntValue] == CGDisplayModelNumber(id) &&
                [product[@"SerialNumber"] unsignedIntValue] == CGDisplaySerialNumber(id)) {
                name = product[@"ProductName"];
                if (name.length) break;
            }
        }
        IOObjectRelease(iter);
        if (name.length) return name;
    }
    CFUUIDRef uuid = CGDisplayCreateUUIDFromDisplayID(id);
    if (!uuid) return nil;
    NSDictionary *info = CFBridgingRelease(ColorSyncDeviceCopyDeviceInfo(kColorSyncDisplayDeviceClass,uuid));
    CFRelease(uuid);
    NSDictionary *names = info[(__bridge NSString *)kColorSyncDeviceDescriptions];
    return names[@"en_US"] ?: names.allValues.firstObject;
}

char *room_display_inventory(NSWindow *teacher, void (*changed)(void)) {
    __block NSData *data;
    onMain(^{
        static dispatch_once_t once;
        dispatch_once(&once, ^{
            for (NSString *name in @[NSWindowDidChangeScreenNotification,
                                     NSWindowDidEnterFullScreenNotification, NSWindowDidExitFullScreenNotification]) {
                [NSNotificationCenter.defaultCenter addObserverForName:name object:nil queue:NSOperationQueue.mainQueue
                    usingBlock:^(NSNotification *note) {
                        if (note.object == teacher || note.object == observedRoom) changed();
                    }];
            }
            [NSNotificationCenter.defaultCenter addObserverForName:NSApplicationDidChangeScreenParametersNotification
                object:nil queue:NSOperationQueue.mainQueue usingBlock:^(NSNotification *note){ observedDisplays(NULL); changed(); }];
        });
        NSArray<NSNumber *> *ids = observedDisplays(NULL);
        NSMutableArray *devices = [NSMutableArray array];
        NSString *key = topologyKey(ids);
        if (key) {
            for (NSNumber *item in ids) {
                [devices addObject:@{@"nativeID":item, @"name":displayName(item.unsignedIntValue) ?: @"Bildschirm"}];
            }
        }
        data = [NSJSONSerialization dataWithJSONObject:@{@"devices":devices} options:0 error:NULL];
    });
    return strndup(data.bytes,data.length);
}

static CGDirectDisplayID selectScreen(NSArray *choices, NSArray *ids, NSString *question, NSString *cancel,
                                      NSWindow *room, double *deadline) {
    __block CGDirectDisplayID selection;
    double start = NSProcessInfo.processInfo.systemUptime;
    onMain(^{ selection = pick(choices, ids, question, cancel, room); });
    if (*deadline) *deadline += NSProcessInfo.processInfo.systemUptime - start;
    return selection;
}

static char *prepare(NSWindow *teacher, NSWindow *currentRoom, bool choose, const char *question, const char *cancel,
                            NSArray<NSNumber *> *ids, RoomDisplays *pair, double *deadline) {
    NSString *key = topologyKey(ids);
    if (!key) return NULL;
    __block CGDirectDisplayID teacherID;
    onMain(^{ teacherID = screenID(teacher.screen); });
    CGDirectDisplayID a = ids[0].unsignedIntValue, b = ids[1].unsignedIntValue;
    CGDirectDisplayID target = knownTarget(ids,key);
    bool triple = ids.count == 3;
    bool pickedTriple = false;
    if (triple) {
        if (choose || !target) {
            CGDirectDisplayID selection = selectScreen(ids,ids,@(question),@(cancel),currentRoom, deadline);
            if (!selection) { pair->selectionCancelled=true; return strdup("Bildschirmauswahl abgebrochen."); }
            target=selection; pickedTriple=true;
        }
        b=target; a=teacherID;
        if (a==b) {
            // Moving Room onto the teacher screen requires another teacher screen.
            CGDirectDisplayID other=CGDisplayMirrorsDisplay(b);
            if (!other) for (NSNumber *n in ids) if (CGDisplayMirrorsDisplay(n.unsignedIntValue)==b) other=n.unsignedIntValue;
            if (!other) {
                NSMutableArray *choices=[ids mutableCopy]; [choices removeObject:@(b)];
                CGDirectDisplayID selection = selectScreen(choices,ids,@"Wo soll die Lehreransicht bleiben?",@(cancel),nil, deadline);
                if (!selection) { pair->selectionCancelled=true; return strdup("Bildschirmauswahl abgebrochen."); }
                other=selection;
            }
            a=other;
        }
        if (![ids containsObject:@(a)] || ![topologyKey(connected()) isEqual:key])
            return strdup("Die angeschlossenen Bildschirme haben sich geändert.");
    }
    NSString *ia=identity(a), *ib=identity(b);
    CGDirectDisplayID follower = CGDisplayMirrorsDisplay(a) == b ? a : CGDisplayMirrorsDisplay(b) == a ? b : 0;
    if (!follower && (CGDisplayIsInMirrorSet(a) || CGDisplayIsInMirrorSet(b)))
        return strdup("Die bestehende Spiegelgruppe lässt sich nicht eindeutig zuordnen.");
    if (!samePair((RoomDisplays){a,b,follower,ia.hash,ib.hash,false,false,false,0}))
        return strdup("Die angeschlossenen Bildschirme haben sich geändert.");
    *pair = (RoomDisplays){a,b,follower,ia.hash,ib.hash,false,false,false,0};
    if (follower) {
        char *error = configure(follower, kCGNullDirectDisplay);
        if (error) return error;
        pair->changedMirroring = true;
    }
    RoomDisplays original = *pair;
    if (!waitForDisplays(remaining(*deadline, 3), ^bool{
        __block bool screens;
        onMain(^{ screens = screenFor(a) && screenFor(b); });
        return samePair(original) && !CGDisplayIsInMirrorSet(a) && !CGDisplayIsInMirrorSet(b) && screens;
    })) return strdup("Die erweiterten Bildschirme wurden nicht bestätigt.");
    bool picked = !triple && (!target || choose);
    if (picked) {
        CGDirectDisplayID selection = selectScreen(ids, ids, @(question), @(cancel), currentRoom, deadline);
        target = selection;
        if (!target) { pair->selectionCancelled = true; return strdup("Bildschirmauswahl abgebrochen."); }
    }
    if (!samePair(original)) return strdup("Die angeschlossenen Bildschirme haben sich geändert.");
    if (target == a) *pair = (RoomDisplays){b,a,follower,ib.hash,ia.hash,original.changedMirroring,false,false,0};
    if (![topologyKey(connected()) isEqual:key]) return strdup("Die angeschlossenen Bildschirme haben sich geändert.");
    pair->topologyIdentity=key.hash;
    pair->rememberTarget = picked || pickedTriple;
    return placeTeacher(teacher, *pair, false, *deadline);
}

char *room_prepare_start(NSWindow *teacher, const char *question, const char *cancel,
                         const char *noDisplay, const char *openWindow, RoomDisplays *pair, double *deadline) {
    *pair = (RoomDisplays){0};
    *deadline = NSProcessInfo.processInfo.systemUptime + 8;
    NSArray *ids = settledStartDisplays(*deadline);
    if (!ids) return strdup("Die Bildschirme werden noch erkannt. Bitte erneut starten.");
    if (ids.count < 2) {
        __block BOOL open = NO;
        onMain(^{
            NSAlert *alert = [NSAlert new];
            alert.messageText = @(noDisplay);
            [alert addButtonWithTitle:@(openWindow)];
            [alert addButtonWithTitle:@(cancel)].keyEquivalent = @"\033";
            open = [alert runModal] == NSAlertFirstButtonReturn;
        });
        if (!open) {
            pair->selectionCancelled = true;
            return strdup("Bildschirmauswahl abgebrochen.");
        }
        return NULL; // Explicit manual start. Never guess a display after the dialog.
    }
    return prepare(teacher,nil,false,question,cancel,ids,pair,deadline);
}

char *room_prepare_displays(NSWindow *teacher, NSWindow *currentRoom, const char *question, const char *cancel, RoomDisplays *pair) {
    *pair = (RoomDisplays){0};
    double deadline = 0;
    return prepare(teacher,currentRoom,true,question,cancel,connected(),pair,&deadline);
}

void *room_retain_window(void *window) { return (void *)CFRetain(window); }
void room_release_window(void *window) { onMain(^{ CFRelease(window); }); }

bool room_current_route(NSWindow *teacher, NSWindow *room, RoomDisplays *p) {
    if (!p->target || identity(p->target).hash != p->targetIdentity) return false;
    __block CGDirectDisplayID source;
    onMain(^{ source=screenID(teacher.screen); });
    if (!source || source==p->target) return false;
    RoomDisplays live=*p;
    live.source=source; live.sourceIdentity=identity(source).hash;
    if (!room_verify_displays(teacher,room,live)) return false;
    *p=live;
    return true;
}

bool room_start_devices_unchanged(RoomDisplays p) { return !p.target || topologyKey(connected()).hash == p.topologyIdentity; }
