#import "room_displays.h"

// Only a pair verified against both live windows can leave this transaction.
char *room_choose_displays(NSWindow *teacher, NSWindow *room, const char *question,
                           const char *cancel, RoomDisplays *confirmed) {
    RoomDisplays previous = *confirmed, next = {0};
    *confirmed = (RoomDisplays){0};
    bool canRestore = previous.target && room_verify_displays(teacher, room, previous);
    bool teacherFullscreen = canRestore && room_is_fullscreen(teacher);

    char *error = room_prepare_displays(teacher, true, question, cancel, &next);
    if (!error && !next.target) error = strdup("Der Zielbildschirm ist nicht mehr verfügbar.");
    if (!error) error = room_place_display(room, next);
    if (!error && !room_verify_displays(teacher, room, next))
        error = strdup("Die bestätigte Bildschirmzuordnung ist nicht mehr verfügbar.");
    if (!error) {
        *confirmed = next;
        room_remember_displays(next);
        return NULL;
    }

    if (next.selectionCancelled) { free(error); error = NULL; }
    if (next.changedMirroring) {
        char *restoreError = room_restore_displays(next);
        if (restoreError) { free(error); return restoreError; }
    }
    if (!canRestore) return error;
    if (!room_verify_displays(teacher, room, previous) || teacherFullscreen != room_is_fullscreen(teacher)) {
        char *restoreError = room_place_teacher(teacher, previous, teacherFullscreen);
        if (!restoreError) restoreError = room_place_display(room, previous);
        if (restoreError) { free(restoreError); return error; }
    }
    if (room_verify_displays(teacher, room, previous) && teacherFullscreen == room_is_fullscreen(teacher))
        *confirmed = previous;
    return error;
}
