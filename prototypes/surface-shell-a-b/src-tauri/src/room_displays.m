#import "room_displays.h"
#import <ColorSync/ColorSync.h>
#import <IOKit/IOKitLib.h>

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

// Keep existing two-device keys. A three-device preference takes precedence over
// a uniquely matching preference from a connected pair.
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
    if (ids.count != 3) return 0;
    NSMutableSet *matches = [NSMutableSet set];
    for (NSUInteger i=0;i<ids.count;i++) for (NSUInteger j=i+1;j<ids.count;j++) {
        NSString *a=identity(ids[i].unsignedIntValue), *b=identity(ids[j].unsignedIntValue);
        NSString *pairKey=preferenceKey(a,b);
        if (!pairKey) continue;
        NSString *choice=[defaults stringForKey:pairKey];
        if ([choice isEqual:a]) [matches addObject:ids[i]];
        if ([choice isEqual:b]) [matches addObject:ids[j]];
    }
    return matches.count==1 ? [matches.anyObject unsignedIntValue] : 0;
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

static NSArray<NSNumber *> *settledStartDisplays(void) {
    __block NSArray *ids;
    NSTimeInterval start=NSProcessInfo.processInfo.systemUptime;
    bool settled=waitForDisplays(6, ^bool{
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
    if (CGDisplayMirrorsDisplay(follower) == leader) return NULL;
    if (CGDisplayIsInMirrorSet(p.source) || CGDisplayIsInMirrorSet(p.target))
        return strdup("Die Spiegelrichtung wurde zwischenzeitlich geändert.");
    NSSet *before = [NSSet setWithArray:connected()];
    char *error = configure(follower, leader);
    if (error) return error;
    if (!waitForDisplays(3, ^bool{ return samePair(p) && [before isEqualToSet:[NSSet setWithArray:connected()]] && CGDisplayMirrorsDisplay(follower) == leader; }))
        return strdup("Die Spiegelung wurde nicht bestätigt.");
    return NULL;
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
static bool toggleFullscreen(NSWindow *window, bool enter, CGDirectDisplayID retryTarget) {
    dispatch_semaphore_t finished = dispatch_semaphore_create(0);
    __block id observer, spaceObserver;
    __block NSNotificationCenter *workspaceNotifications;
    __block bool didComplete = false, startedEntering = false;
    onMain(^{
        if (retryTarget && (!window.visible || (window.styleMask & NSWindowStyleMaskFullScreen) ||
                screenID(window.screen) != retryTarget || !screenFor(retryTarget))) return;
        NSString *name = enter ? NSWindowDidEnterFullScreenNotification : NSWindowDidExitFullScreenNotification;
        observer = [NSNotificationCenter.defaultCenter addObserverForName:name object:window queue:NSOperationQueue.mainQueue
            usingBlock:^(NSNotification *event) {
                didComplete = true;
                dispatch_semaphore_signal(finished);
            }];
        if (enter) {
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
    bool signalled = dispatch_semaphore_wait(finished, dispatch_time(DISPATCH_TIME_NOW, 5*NSEC_PER_SEC)) == 0;
    __block bool confirmed;
    onMain(^{
        confirmed = didComplete;
        [NSNotificationCenter.defaultCenter removeObserver:observer];
        if (spaceObserver) [workspaceNotifications removeObserver:spaceObserver];
    });
    return signalled && confirmed;
}

void room_finish_fullscreen(NSWindow *room) {
    __block bool active;
    onMain(^{ active = room.visible && (room.styleMask & NSWindowStyleMaskFullScreen); });
    if (active) toggleFullscreen(room, false, kCGNullDirectDisplay);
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
        if (!toggleFullscreen(window, false, kCGNullDirectDisplay))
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
        // On a rapid restart macOS can roll back the first request. Retry
        // once, rechecking the target and window on Main before toggling.
        if (!toggleFullscreen(window, true, kCGNullDirectDisplay))
            toggleFullscreen(window, true, target);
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

static CGDirectDisplayID suggested(CGDirectDisplayID a, CGDirectDisplayID b, CGDirectDisplayID teacherID, bool mirrored) {
    if (CGDisplayIsBuiltin(a) == CGDisplayIsBuiltin(b)) return 0;
    if (!mirrored && (teacherID == a || teacherID == b)) return teacherID == a ? b : a;
    return CGDisplayIsBuiltin(a) ? b : a;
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
            [NSNotificationCenter.defaultCenter addObserverForName:NSWindowDidChangeScreenNotification object:teacher queue:NSOperationQueue.mainQueue usingBlock:^(NSNotification *note){ changed(); }];
            [NSNotificationCenter.defaultCenter addObserverForName:NSApplicationDidChangeScreenParametersNotification
                object:nil queue:NSOperationQueue.mainQueue usingBlock:^(NSNotification *note){ observedDisplays(NULL); changed(); }];
        });
        NSArray<NSNumber *> *ids = observedDisplays(NULL);
        NSMutableArray *devices = [NSMutableArray array];
        NSString *key = topologyKey(ids);
        CGDirectDisplayID teacherID = screenID(teacher.screen), target = 0;
        if (key) {
            for (NSNumber *item in ids) {
                [devices addObject:@{@"id":identity(item.unsignedIntValue), @"nativeID":item,
                                     @"name":displayName(item.unsignedIntValue) ?: @"Bildschirm"}];
            }
            target = knownTarget(ids,key);
            if (!target && ids.count == 2) {
                CGDirectDisplayID a=ids[0].unsignedIntValue,b=ids[1].unsignedIntValue;
                target=suggested(a,b,teacherID,CGDisplayIsInMirrorSet(a)||CGDisplayIsInMirrorSet(b));
            }
        }
        data = [NSJSONSerialization dataWithJSONObject:@{@"pair":key ?: @"", @"devices":devices,
            @"teacher":teacherID ? identity(teacherID) ?: @"" : @"", @"selected":target ? identity(target) ?: @"" : @""} options:0 error:NULL];
    });
    return strndup(data.bytes,data.length);
}

static char *prepare(NSWindow *teacher, NSWindow *currentRoom, bool choose, const char *question, const char *cancel,
                            const char *expected, const char *selected, RoomDisplays *pair) {
    *pair = (RoomDisplays){0};
    NSArray<NSNumber *> *ids = choose ? connected() : settledStartDisplays();
    if (!ids) return strdup("Die Bildschirme werden noch erkannt. Bitte erneut starten.");
    NSString *key = topologyKey(ids);
    if (!key) return *expected ? strdup("Der Zielbildschirm ist nicht mehr verfügbar.") : NULL;
    if (*expected && ![key isEqual:@(expected)]) return strdup("Die angeschlossenen Bildschirme haben sich geändert.");
    __block CGDirectDisplayID teacherID;
    onMain(^{ teacherID = screenID(teacher.screen); });
    CGDirectDisplayID a = ids[0].unsignedIntValue, b = ids[1].unsignedIntValue;
    CGDirectDisplayID target = knownTarget(ids,key);
    if (*selected) {
        target=0;
        for (NSNumber *item in ids) if ([identity(item.unsignedIntValue) isEqual:@(selected)]) target=item.unsignedIntValue;
        if (!target) return strdup("Der Zielbildschirm ist nicht mehr verfügbar.");
    }
    bool triple = ids.count == 3;
    bool pickedTriple = false;
    if (triple) {
        if (choose || !target || (*expected && !*selected)) {
            __block CGDirectDisplayID selection;
            onMain(^{ selection=pick(ids,ids,@(question),@(cancel),currentRoom); });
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
                __block CGDirectDisplayID selection;
                onMain(^{ selection=pick(choices,ids,@"Wo soll die Lehreransicht bleiben?",@(cancel),nil); });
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
    if (!triple && !target) target=suggested(a,b,teacherID,follower!=0);
    if (!samePair((RoomDisplays){a,b,follower,ia.hash,ib.hash,false,false,false}))
        return strdup("Die angeschlossenen Bildschirme haben sich geändert.");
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
    bool picked = !triple && (!target || choose || (*expected && !*selected));
    if (picked) {
        __block CGDirectDisplayID selection;
        onMain(^{ selection = pick(ids, ids, @(question), @(cancel), currentRoom); });
        target = selection;
        if (!target) { pair->selectionCancelled = true; return strdup("Bildschirmauswahl abgebrochen."); }
    }
    if (!samePair(original)) return strdup("Die angeschlossenen Bildschirme haben sich geändert.");
    if (target == a) *pair = (RoomDisplays){b,a,follower,ib.hash,ia.hash,original.changedMirroring,false,false};
    if (![topologyKey(connected()) isEqual:key]) return strdup("Die angeschlossenen Bildschirme haben sich geändert.");
    pair->topologyIdentity=key.hash;
    pair->rememberTarget = picked || pickedTriple || *selected;
    return room_place_teacher(teacher, *pair, false);
}

char *room_prepare_selected(NSWindow *teacher, bool choose, const char *question, const char *cancel,
                            const char *expected, const char *selected, RoomDisplays *pair) {
    return prepare(teacher,nil,choose,question,cancel,expected,selected,pair);
}

char *room_prepare_displays(NSWindow *teacher, NSWindow *currentRoom, const char *question, const char *cancel, RoomDisplays *pair) {
    return prepare(teacher,currentRoom,currentRoom != nil,question,cancel,"","",pair);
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
