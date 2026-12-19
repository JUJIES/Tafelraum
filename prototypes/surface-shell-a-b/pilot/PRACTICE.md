# Practice sessions for Tafelraum

Proposed implementation sequence. The [pilot](README.md) is the accepted interaction reference. Desktop integration and the services below remain proposals.

## One archive format, three distinct lifetimes

- **Personal archive.** The teacher host retains its archive, selection and pending work. Enter only after the normal persistence guard succeeds. If writing fails or a presentation or assistant job cannot safely continue, stay in the teacher view. Never redirect its live server or save queues to practice.
- **Sample archive.** Maintain one immutable collection of synthetic classes, subjects, series, lessons and assets. Grow it only as lessons require. Build it with normal archive tools and validate links. Stable sample identifiers resolve to actual entries within a copy. Avoid positional lookups or global text replacements. Never offer the sample in the archive picker.
- **Practice session.** Create a writable, disposable instance in a dedicated temporary directory. Give it its own archive middleware, browser storage and request lifetime. Use ordinary catalogue, board, material and trash operations. Even deleting everything affects only this instance. Start small with the current example. Consider optimising copies only after measurement.

## Ownership

| Owner | Responsibility |
|---|---|
| Teacher host | Protect pending work, open practice, retain return context, recover on failure. Pass only approved display preferences and the selected tutorial ID. |
| Practice session service | Prepare the copy and bind its storage, limit services, report readiness, retire requests and jobs, dispose and recover abandoned copies. Never accept an archive path from lesson content. |
| Shared lesson player | Own the bar, audio clock, pointer, highlights, pauses, input policy, handoff and completion checks. Reuse the teacher UI and its actions. |
| Individual tutorial | Declare the learning goal, sample references, starting selection, chapter entry conditions, cues, allowed actions and observable success. Keep example-specific selectors, narration, timings and assets here. |

Tutorial IDs and chapter IDs are independent of archive IDs and list order. Use ordinary typed lesson modules first. Extract shared operations when a second real lesson needs them. Avoid a new scripting language, duplicate catalogue or separate mock editor.

## Session rules

1. Keep the parent visible until a usable practice workspace is ready. A failed or cancelled launch disposes any partial copy. When advancing normally, keep edits. An explicit jump or restart rebuilds the destination from the sample and deterministic local actions. Never replay a paid or external request. A jump is not completion.
2. Scope each generation to its own files, requests and browser state. Retire the old generation before accepting new work. Late saves must still belong to the old copy or be rejected. Check local storage, IndexedDB, draft recovery and caches even when an origin or sample ID is reused. Keep preferences local to practice. Do not clear the teacher's storage.
3. On confirmed exit stop playback, revoke access, cancel jobs and drain writes against their original copy. Remove the owned temporary data, release the host and restore the previous teacher context. Cleanup is idempotent. Retry abandoned instances on startup only under the dedicated practice root with verified ownership and no active session. Never reopen practice after a crash.
4. Start offline with the minimum required operations. Keep archive switching, backup, restore, Room, mobile capture, native file access and agent services unavailable at their service boundaries. Scope permitted input per step including shortcuts, menus and drops. Do not rely on dimming for isolation.
5. Later, recorded examples render reviewed synthetic results locally. Live exercises reuse an authorised connection only through a scoped service with separate history, threads, tools, jobs and output paths. Require availability and disclose usage before submitting. Local disposal cannot guarantee provider deletion.

## First implementation slice

Keep the browser pilot and its single lesson. Separate sample creation and session lifetime from `start.mjs`. Replace the current string substitution, three-key reset in `guide.tsx` and idle-only exit cleanup with explicit ownership. Reuse `initializeEmptyArchive` and `createArchiveMiddleware`. Do not launch the full desktop service set for a practice copy.

Acceptance uses two synthetic archives. Save a distinct parent board. In practice create a class, subject, series and lesson, place material, delete entries and empty the trash. Verify normal progression preserves edits, while seek and restart recover the expected sample. Exercise late writes, repeated exits, cancelled startup, recovery after interruption and reuse of the same sample IDs. Check parent files, drafts, settings, active lesson and sample integrity. Require a working first lesson and no remaining active practice service after exit.

Next, prove reuse with one small archive tutorial. Then verify desktop hosting, storage isolation and native permissions in a dedicated integration slice. Choose the desktop rendering boundary only after verifying these properties. No desktop installation or archive migration follows from this proposal.
