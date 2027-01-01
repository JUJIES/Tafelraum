#import <AppKit/AppKit.h>
#import <CoreGraphics/CoreGraphics.h>

// Transition calls run on a serial worker. They return a caller-owned error string.
typedef struct {
    CGDirectDisplayID source, target, originalFollower;
    uint64_t sourceIdentity, targetIdentity;
    bool changedMirroring;
    bool selectionCancelled, rememberTarget;
    uint64_t topologyIdentity;
} RoomDisplays;
void room_observe_displays(void);
char *room_prepare_start(NSWindow *teacher, const char *question, const char *cancel,
                            const char *noDisplay, const char *openWindow, RoomDisplays *pair, double *deadline);
char *room_place_start(NSWindow *room, RoomDisplays pair, double deadline);
char *room_recover_window(NSWindow *room);
char *room_prepare_displays(NSWindow *teacher, NSWindow *currentRoom, const char *question, const char *cancel, RoomDisplays *pair);
char *room_place_manual(NSWindow *room);
char *room_place_display(NSWindow *room, RoomDisplays pair);
char *room_place_teacher(NSWindow *teacher, RoomDisplays pair, bool fullscreen);
char *room_choose_displays(NSWindow *teacher, NSWindow *room, const char *question, const char *cancel, RoomDisplays *confirmed);
void room_remember_displays(RoomDisplays pair);
bool room_is_fullscreen(NSWindow *window);
void room_finish_fullscreen(NSWindow *room);
bool room_verify_displays(NSWindow *teacher, NSWindow *room, RoomDisplays pair);
CGDirectDisplayID room_mirror_leader(RoomDisplays pair);
char *room_mirror_displays(RoomDisplays pair);
char *room_restore_displays(RoomDisplays pair);
void room_release_window(void *window);
void *room_retain_window(void *window);
