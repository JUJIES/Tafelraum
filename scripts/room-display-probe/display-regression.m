// Exercise production Quartz transactions against a synthetic pair. No screen configuration is written.
#import "room_displays.h"
#import <ColorSync/ColorSync.h>
#import <assert.h>

static CGDirectDisplayID source = 11, target = 22, appliedFollower, appliedSource, pendingFollower, pendingSource;
static CGDirectDisplayID builtin = 11;
static uint32_t deviceCount = 2;
static NSTimeInterval plugTime;
static int commits, cancelled, delayReads;
static bool rejectRequest, rejectCommit, replaced;

static CGError online(uint32_t limit, CGDirectDisplayID *ids, uint32_t *count) {
    if (plugTime) {
        NSTimeInterval elapsed=NSProcessInfo.processInfo.systemUptime-plugTime;
        deviceCount = elapsed<0.15 ? 1 : elapsed<1.2 ? 2 : 3;
    }
    *count = MIN(limit, deviceCount);
    if (*count >= 1) ids[0] = source;
    if (*count >= 2) ids[1] = target;
    if (*count >= 3) ids[2] = 33;
    return kCGErrorSuccess;
}
static CFUUIDRef deviceUUID(uint32_t display) {
    return CFUUIDCreateWithBytes(NULL,0,0,0,0,0,0,0,0,0,0,0,0,0,0,replaced && display==target,display);
}
static CGDirectDisplayID mirrors(CGDirectDisplayID display) {
    if (delayReads > 0) { --delayReads; return 0; }
    return display == appliedFollower ? appliedSource : 0;
}
static CGError begin(CGDisplayConfigRef *config) { *config = (CGDisplayConfigRef)1; return kCGErrorSuccess; }
static CGError request(CGDisplayConfigRef config, CGDirectDisplayID follower, CGDirectDisplayID leader) {
    pendingFollower = follower; pendingSource = leader;
    return rejectRequest ? kCGErrorFailure : kCGErrorSuccess;
}
static CGError complete(CGDisplayConfigRef config, CGConfigureOption scope) {
    assert(scope == kCGConfigureForSession);
    if (rejectCommit) return kCGErrorFailure;
    ++commits; appliedFollower=pendingFollower; appliedSource=pendingSource; return kCGErrorSuccess;
}
static CGError cancel(CGDisplayConfigRef config) { ++cancelled; return kCGErrorSuccess; }

#define CGGetOnlineDisplayList online
#define CGDisplayIsAlwaysInMirrorSet(display) false
#define CGDisplayIsBuiltin(display) ((display)==builtin)
#define CGDisplayIsAsleep(display) false
#define CGDisplayIsActive(display) true
#define CGDisplayIsInMirrorSet(display) (appliedSource && ((display)==appliedSource || (display)==appliedFollower))
#define CGDisplayMirrorsDisplay mirrors
#define CGDisplayCreateUUIDFromDisplayID deviceUUID
#define CGBeginDisplayConfiguration begin
#define CGConfigureDisplayMirrorOfDisplay request
#define CGCompleteDisplayConfiguration complete
#define CGCancelDisplayConfiguration cancel
#import "room_displays.m"

// Use the production wait and observer registration without opening an AppKit window.
@interface SyntheticFullscreenWindow : NSObject
@property NSWindowStyleMask styleMask;
@property (getter=isVisible) BOOL visible;
@property (weak) NSScreen *screen;
@property (copy) void (^transition)(SyntheticFullscreenWindow *);
@end
@implementation SyntheticFullscreenWindow
- (void)toggleFullScreen:(id)sender {
    assert(self.transition); // Rejected retries must never reach AppKit.
    self.styleMask = NSWindowStyleMaskFullScreen;
    dispatch_async(dispatch_get_main_queue(), ^{ self.transition(self); });
}
@end

static void postSpaceChange(void) {
    // Deliver in this test process without performing a Space change.
    NSWorkspace *workspace = NSWorkspace.sharedWorkspace;
    [workspace.notificationCenter postNotificationName:NSWorkspaceActiveSpaceDidChangeNotification object:workspace];
}

static void postFullscreenConfirmation(SyntheticFullscreenWindow *window) {
    [NSNotificationCenter.defaultCenter postNotificationName:NSWindowDidEnterFullScreenNotification object:window];
}

static void checkFullscreenWait(bool expected, void (^transition)(SyntheticFullscreenWindow *)) {
    SyntheticFullscreenWindow *window = [SyntheticFullscreenWindow new];
    window.transition = transition;
    dispatch_semaphore_t done = dispatch_semaphore_create(0);
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
        assert(toggleFullscreen((NSWindow *)window, true, kCGNullDirectDisplay) == expected);
        dispatch_semaphore_signal(done);
    });
    NSTimeInterval deadline = NSProcessInfo.processInfo.systemUptime + 3;
    while (dispatch_semaphore_wait(done, DISPATCH_TIME_NOW) != 0) {
        assert(NSProcessInfo.processInfo.systemUptime < deadline);
        CFRunLoopRunInMode(kCFRunLoopDefaultMode, 0.01, false);
    }
}

static void failed(char *error) { assert(error); free(error); }
int main(void) {
    @autoreleasepool {
        SyntheticFullscreenWindow *retry = [SyntheticFullscreenWindow new];
        assert(!toggleFullscreen((NSWindow *)retry, true, target)); // Closed.
        retry.visible = YES;
        retry.styleMask = NSWindowStyleMaskFullScreen;
        assert(!toggleFullscreen((NSWindow *)retry, true, target)); // Already entered.
        retry.styleMask = 0;
        assert(!toggleFullscreen((NSWindow *)retry, true, target)); // Lost its screen.

        checkFullscreenWait(false, ^(SyntheticFullscreenWindow *window) {
            window.styleMask = 0;
            postSpaceChange();
        });
        checkFullscreenWait(true, ^(SyntheticFullscreenWindow *window) {
            postSpaceChange(); // A change elsewhere must leave this attempt waiting.
            dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 100 * NSEC_PER_MSEC), dispatch_get_main_queue(), ^{
                postFullscreenConfirmation(window);
            });
        });
        checkFullscreenWait(true, ^(SyntheticFullscreenWindow *window) {
            window.styleMask = 0;
            postSpaceChange();
            postFullscreenConfirmation(window); // Confirmation before observer cleanup wins.
        });
        puts("Vollbild: Rückfall, fremder Space-Wechsel und Vorrang für DidEnter geprüft.");

        RoomDisplays pair = {source,target,source,identity(source).hash,identity(target).hash,false,false,false};
        RoomDisplays candidate;
        NSString *pairKey = preferenceKey(identity(source),identity(target));
        // A stale preselection must fail before changing mirroring or moving any window.
        failed(room_prepare_selected(nil,false,"Ziel","Abbrechen","anderer Raum",
            identity(target).UTF8String,&candidate));
        failed(room_prepare_selected(nil,false,"Ziel","Abbrechen",pairKey.UTF8String,
            "fehlendes Gerät",&candidate));
        assert(commits == 0 && !candidate.target);
        assert(!room_pair_missing(pair));
        deviceCount=1;
        assert(room_pair_missing(pair));
        assert(!room_pair_missing((RoomDisplays){0}));
        deviceCount=0;
        assert(!room_pair_missing(pair));
        deviceCount=2; replaced=true;
        assert(room_pair_missing(pair));
        replaced=false;
        NSRect screen = NSMakeRect(0,0,1470,956);
        assert(coversFullscreenArea(NSMakeRect(0,0,1470,923), screen, 32));
        assert(coversFullscreenArea(screen, screen, 32));
        assert(!coversFullscreenArea(NSMakeRect(0,45,1470,878), screen, 32));
        assert(!coversFullscreenArea(NSMakeRect(0,0,1470,923), screen, 0));
        assert(!coversFullscreenArea(NSMakeRect(0,0,1280,800), screen, 32));
        screen = NSMakeRect(-2560,100,2560,1440);
        assert(coversFullscreenArea(screen, screen, 0));
        assert(room_mirror_leader(pair)==target);
        assert(room_mirror_displays(pair)==NULL && appliedFollower==source && appliedSource==target);
        appliedFollower=appliedSource=0; commits=0;
        builtin=33; // Teacher and class are external, laptop independent.
        assert(room_mirror_leader(pair)==source);
        delayReads=3;
        assert(room_mirror_displays(pair)==NULL && appliedFollower==target && appliedSource==source);
        assert(room_mirror_displays(pair)==NULL && commits==1);
        appliedFollower=appliedSource=0;
        assert(room_restore_displays(pair)==NULL && commits==1);
        pair.changedMirroring=true;
        assert(room_restore_displays(pair)==NULL && appliedFollower==source && appliedSource==target);
        failed(room_mirror_displays(pair)); // user already changed direction
        appliedFollower=appliedSource=0;
        deviceCount=1;
        failed(room_mirror_displays(pair));
        assert(room_restore_displays(pair)==NULL && commits==2);
        deviceCount=2; replaced=true;
        assert(room_restore_displays(pair)==NULL && commits==2);
        replaced=false; rejectRequest=true;
        failed(room_mirror_displays(pair)); assert(cancelled==1 && commits==2);
        rejectRequest=false; rejectCommit=true; failed(room_mirror_displays(pair));
        rejectCommit=false; assert(room_mirror_displays(pair)==NULL && commits==3);
        deviceCount=1;
        RoomDisplays lidClosed={.source=33,.target=source,.targetIdentity=identity(source).hash};
        assert(!room_pair_missing(lidClosed));
        deviceCount=3;
        assert(samePair(pair));
        assert(room_mirror_displays(pair)==NULL && appliedFollower==target && appliedSource==source);
        assert(!CGDisplayIsInMirrorSet(33));
        appliedFollower=33; appliedSource=source;
        failed(room_mirror_displays(pair));
        appliedSource=appliedFollower=0;
        NSString *triple=topologyKey(connected());
        assert(triple && ![triple isEqual:pairKey]);
        NSUserDefaults *defaults=NSUserDefaults.standardUserDefaults;
        [defaults setObject:identity(target) forKey:pairKey];
        assert(knownTarget(connected(),triple)==target);
        NSString *otherKey=preferenceKey(identity(33),identity(source));
        [defaults setObject:identity(source) forKey:otherKey];
        assert(!knownTarget(connected(),triple));
        [defaults setObject:identity(33) forKey:triple];
        assert(knownTarget(connected(),triple)==33);
        builtin=source;
        assert(!suggested(target,33,target,false)); // Unknown external pair, even with teacher on it.
        assert(suggested(source,target,source,false)==target);
        plugTime=NSProcessInfo.processInfo.systemUptime;
        NSArray *settled=settledStartDisplays();
        assert(settled.count==3 && knownTarget(settled,topologyKey(settled))==33);
        NSTimeInterval stableStart=NSProcessInfo.processInfo.systemUptime;
        assert(settledStartDisplays().count==3 && NSProcessInfo.processInfo.systemUptime-stableStart<0.5);
        plugTime=0;
        pair.topologyIdentity=triple.hash;
        assert(room_start_devices_unchanged(pair));
        deviceCount=2;
        assert(!room_start_devices_unchanged(pair));
        puts("Gestaffelter Start: Laptop → Philips → Beamer. Gespeichertes Dreierziel gewählt; stabiler Folgestart ohne Wartefenster.");
        for (NSString *key in @[pairKey,otherKey,triple]) [defaults removeObjectForKey:key];
        puts("Displayrichtung, verzögerte Bestätigung, Rücknahme, Gerätewechsel und Retry geprüft.");
    }
    return 0;
}
