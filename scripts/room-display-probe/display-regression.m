// Exercise production Quartz transactions against a synthetic pair. No screen configuration is written.
#import "room_displays.h"
#import <ColorSync/ColorSync.h>
#import <assert.h>

static CGDirectDisplayID source = 11, target = 22, appliedFollower, appliedSource, pendingFollower, pendingSource;
static uint32_t deviceCount = 2;
static int commits, cancelled, delayReads;
static bool rejectRequest, rejectCommit, replaced;

static CGError online(uint32_t limit, CGDirectDisplayID *ids, uint32_t *count) {
    *count = MIN(limit, deviceCount);
    if (*count >= 1) ids[0] = source;
    if (*count >= 2) ids[1] = target;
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

static void failed(char *error) { assert(error); free(error); }
int main(void) {
    @autoreleasepool {
        RoomDisplays pair = {source,target,source,identity(source).hash,identity(target).hash,false,false,false};
        NSRect screen = NSMakeRect(0,0,1470,956);
        assert(coversFullscreenArea(NSMakeRect(0,0,1470,923), screen, 32));
        assert(coversFullscreenArea(screen, screen, 32));
        assert(!coversFullscreenArea(NSMakeRect(0,45,1470,878), screen, 32));
        assert(!coversFullscreenArea(NSMakeRect(0,0,1470,923), screen, 0));
        assert(!coversFullscreenArea(NSMakeRect(0,0,1280,800), screen, 32));
        screen = NSMakeRect(-2560,100,2560,1440);
        assert(coversFullscreenArea(screen, screen, 0));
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
        puts("Displayrichtung, verzögerte Bestätigung, Rücknahme, Gerätewechsel und Retry geprüft.");
    }
    return 0;
}
