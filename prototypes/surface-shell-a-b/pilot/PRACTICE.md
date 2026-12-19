# Practice sessions for Tafelraum

The [browser preview](README.md) runs two copies of the normal teacher UI with synthetic data. The desktop entry remains unchanged. Never supply a personal archive to this launcher.

## Implemented ownership

- `start.mjs` verifies local recordings, builds the preview once and starts a loopback launcher. The outer board **Meine Tafel** stays mounted while a child frame runs. Reloading the preview starts over.
- `practice-archive.mjs` prepares one read-only source by convention under a private temporary run directory. It uses the normal empty archive, validates the starting hierarchy and adds the two images to **Tag und Nacht**. Only writable copies are served through the normal archive middleware. The archive ID `lesson-start` and the tutorial ID `materials` have independent lifetimes.
- `practice-server.mjs` owns the ports and files. Each session has a unique generation, origin and middleware. The parent requests a child through `/new-lesson` and releases it through `/end-lesson`. Closing drains requests before disposal. The preview retires idle sessions after an hour. At startup only verified run directories belonging to dead processes are reclaimed.
- `bootstrap.ts` installs per-document memory storage before importing the shell and maps the canvas to a dedicated practice IndexedDB database. Reset precedes startup and cleanup is requested on page hide. A blocked reset fails startup.
- `lessons.tsx` controls launch, readiness, cancellation, replacement and return. Ordinary progression preserves edits. Explicit jumps, repeats and restarts use fresh copies. The destination reconstructs prerequisites locally. Confirmed exit discards changes. Guided exercises may allow free exploration inside the copy after completion. A demonstration keeps the app inert through exit.
- `registry.ts` discovers typed modules. `guide.tsx`, `timeline.ts`, `controls.tsx` and `voice.ts` share interaction and playback. The tutorial owns targets, chapter entry, permitted learner actions and observable success. Input guards provide guidance. Service isolation comes from the separate host and storage.

- The welcome example adds a second class and a seeded lesson. Only a child session can serve the in-memory snapshot of bundled HTML, JS and CSS to referrer-free sandboxed frames. The playback adapter is appended to the served response. Mutable archive files remain behind the normal session checks. The teacher shell exposes an optional practice callback for camera and placement only when mounted by the guide.

See [checks and boundaries](README.md#checks-and-boundaries) for regression coverage.

## Desktop and assistant boundaries

The following work remains outside this browser implementation.

1. Protect pending teacher saves, presentations and assistant jobs before entering. Stay in the teacher view if the transition is unsafe. Keep the parent visible until a usable practice workspace is ready. A failed or cancelled launch disposes any partial copy. When advancing normally, keep edits. An explicit jump or restart rebuilds the destination from the sample and deterministic local actions. Never replay a paid or external request. A jump is not completion.
2. Scope each generation to its own files, requests and browser state. Retire the old generation before accepting new work. Late saves must still belong to the old copy or be rejected. Check local storage, IndexedDB, draft recovery and caches even when an origin or sample ID is reused. Keep preferences local to practice. Do not clear the teacher's storage.
3. On confirmed exit stop playback, revoke access, cancel jobs and drain writes against their original copy. Remove the owned temporary data, release the host and restore the previous teacher context. Cleanup is idempotent. Retry abandoned instances on startup only under the dedicated practice root with verified ownership and no active session. Never reopen practice after a crash.
4. Start offline with the minimum required operations. Keep archive switching, backup, restore, Room, mobile capture, native file access and agent services unavailable at their service boundaries. Scope permitted input per step including shortcuts, menus and drops. Do not rely on dimming for isolation.
5. Later, recorded examples render reviewed synthetic results locally. Live exercises reuse an authorised connection only through a scoped service with separate history, threads, tools, jobs and output paths. Require availability and disclose usage before submitting. Local disposal cannot guarantee provider deletion.
