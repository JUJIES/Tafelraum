// Run the production choice transaction against two synthetic AppKit windows.
#import "room_displays.h"
#import <assert.h>

static const RoomDisplays previous = {.source=11, .target=22};
static const RoomDisplays requested = {.source=22, .target=11, .rememberTarget=true};
static CGDirectDisplayID teacherScreen, roomScreen, preferred;
static bool teacherFull, roomFull, connected, failFullscreen, unplug, rejectFinalCheck, cancelChoice;
static unsigned saved, restored;

bool room_is_fullscreen(NSWindow *window) { return teacherFull; }
bool room_verify_displays(NSWindow *teacher, NSWindow *room, RoomDisplays p) {
    return connected && teacherScreen == p.source && roomScreen == p.target && roomFull &&
        !(rejectFinalCheck && p.target == requested.target);
}
void room_remember_displays(RoomDisplays p) {
    assert(room_verify_displays(nil, nil, p));
    preferred = p.target;
    ++saved;
}
char *room_prepare_displays(NSWindow *teacher, NSWindow *currentRoom, const char *q, const char *c, RoomDisplays *p) {
    assert(currentRoom == (NSWindow *)@42);
    *p = requested;
    if (cancelChoice) { p->selectionCancelled = true; return strdup("Abbrechen"); }
    teacherScreen = p->source;
    teacherFull = false;
    return NULL;
}
char *room_place_display(NSWindow *room, RoomDisplays p) {
    assert(teacherScreen == p.source);
    roomScreen = p.target;
    if (failFullscreen && p.target == requested.target) {
        roomFull = false;
        if (unplug) { connected = false; teacherScreen = roomScreen = previous.source; }
        return strdup("Vollbild abgelehnt");
    }
    roomFull = true;
    return NULL;
}
char *room_place_teacher(NSWindow *teacher, RoomDisplays p, bool fullscreen) {
    ++restored;
    if (!connected) return strdup("Gerät fehlt");
    teacherScreen = p.source;
    teacherFull = fullscreen;
    return NULL;
}
char *room_restore_displays(RoomDisplays p) { assert(false); return NULL; }

static void checkFailure(bool disconnect, bool finalCheck) {
    RoomDisplays confirmed = previous;
    teacherScreen = previous.source; roomScreen = preferred = previous.target;
    connected = roomFull = teacherFull = true;
    saved = restored = 0;
    failFullscreen = !finalCheck; unplug = disconnect; rejectFinalCheck = finalCheck;
    char *error = room_choose_displays(nil, (NSWindow *)@42, "Ziel", "Abbrechen", &confirmed);
    assert(error && !saved && preferred == previous.target && restored == 1);
    free(error);
    if (disconnect) {
        assert(!confirmed.target && teacherScreen == previous.source && roomScreen == teacherScreen && !roomFull);
    } else {
        assert(confirmed.target == previous.target && teacherScreen == previous.source);
        assert(roomScreen == previous.target && roomFull && teacherFull);
    }
    connected = true; failFullscreen = rejectFinalCheck = false;
    assert(!room_choose_displays(nil, (NSWindow *)@42, "Ziel", "Abbrechen", &confirmed));
    assert(confirmed.source == requested.source && confirmed.target == requested.target);
    assert(teacherScreen == requested.source && roomScreen == preferred && roomFull && saved == 1);
    assert(preferred == requested.target);
}

int main(void) {
    @autoreleasepool {
        checkFailure(false, false);
        checkFailure(true, false);
        checkFailure(false, true); // Both windows moved but joint verification was refused.
        RoomDisplays confirmed = requested;
        unsigned before = restored;
        cancelChoice = true;
        assert(!room_choose_displays(nil, (NSWindow *)@42, "Ziel", "Abbrechen", &confirmed));
        assert(room_verify_displays(nil,nil,confirmed) && restored == before && saved == 1);
        puts("Bildschirmwahl: Fenster, Rücknahme, Geräteverlust, Vollbild, Gerätepräferenz und erneute Wahl geprüft.");
    }
    return 0;
}
