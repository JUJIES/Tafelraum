# Browser tests

From `prototypes/surface-shell-a-b/`, install the app dependencies and the pinned Playwright browsers:

```sh
npm ci
npm run test:browser:install
npm run test:browser
```

The suite uses its own temporary archives, browser profiles and loopback servers. The app’s npm scripts resolve Playwright from the app lockfile. Installing npm packages alone does not download Chromium and WebKit. After changing Playwright versions, reinstall its browsers.

| Check | What it exercises |
| --- | --- |
| `test:storage-material-browser` | Archive writes, the browser cache, lesson switching and material recovery. Chromium runs by default. Use `npm run test:storage-material-browser -- webkit` for WebKit. Its reports are separate under `output/storage-material-regression/webkit/`. |
| [Concurrent agent and teacher lesson switches](agent-lesson-switch-browser-test.mjs) | Holds a real archive acknowledgement and checks teacher navigation, the CLI response and Room presentation guards in Chromium and WebKit. `npm run test:agent-switch-browser`. |
| [Agent canvas selection and removal](agent-canvas-edit-browser-test.mjs) | Real teacher engine, archive and Room with a synthetic board. Checks a selection while a save is pending, atomic removal, stale revisions, separate teacher and Room histories, and reopening in a clean browser context. From the repository root, run `node scripts/agent-canvas-edit-browser-test.mjs chromium` and repeat with `webkit`. |
| [File import during a lesson switch](device-import-navigation-browser-test.mjs) | Drops a file before switching and picks a device file before or during a switch. Chromium and WebKit check saved image IDs, rendered pixels after reload, the destination lesson, failure and timeout. Run `npm run test:device-import-browser`. |
| [Trash the active lesson](archive-trash-browser-test.mjs) | Checks lessons and units with or without a visible fallback, failed saves, a disappearing destination, saved strokes, restoration and delayed acknowledgement across writers in Chromium and WebKit. The standard CI command `npm run test:browser` runs this check after archive copy and before device import. Run it separately with `npm run test:archive-trash-browser`. |
| `test:archive-copy-browser` | Duplicate through the teacher menu and check the rendered images in a fresh browser context. Also covers conflicting image IDs, local files, links, HTML packages, restored sources and material changes during a copy. Pass `-- webkit` for WebKit. |
| [Image clipboard](image-clipboard-browser-test.mjs) | Built app, isolated archive and simulated system clipboard. Covers external PNGs, same-lesson paste, cross-lesson asset write failure and retry, and reload without a browser cache. After `npm run build`, run `node scripts/image-clipboard-browser-test.mjs [chromium\|webkit]` from the repository root. |
| `test:hardening-browser` | Public settings, direct Room start without an output picker, draft recovery and simulated native save. Check legacy titles and browser-only lessons against the UI and archive file. A second window can save another title while the first owns a failed rename. A delayed startup also leaves that draft intact. Reloading the owner recovers it. On desktop exit, chat drafts must finish before the final snapshot. |
| `test:public-welcome` | Build and stage the Public desktop resources. Check welcome-only sample selection, teacher and demo top bar parity, chapter replacement, offline requests and teacher persistence in Chromium and WebKit. |
| `test:developer-start` | A clean source checkout, explicit development start, Vite dev/preview, staged desktop server with both HTML entries, versioned PDF decoders, lesson/class navigation, material rendering, saving and reload. The [restored lesson check](restored-lesson-switch.browser.mjs) holds the outgoing board GET in Chromium and WebKit in dev and production preview. Dev also covers timeout, a rejected read and a target moved to the trash. |
| `test:source-browser` | Real `npm start`, including the production build and normal local archive server, UI objects/image import, full server restart, restoration in a fresh profile and Room Canvas. Rejects a development-client entry page. Optional argument `msedge` or `chrome` selects an installed browser channel; port 5173 must be free. |
| `test:agent-onboarding` | The local agent kit, real command-line tools, material validation, canvas changes and Room input using synthetic lessons. Verify the agent revision after teacher undo and redo of a clip. Checks two pages rendered with the PDF worker, uninterrupted MP4 playback during an agent edit, recovery from a failed board save without replay, and rejection of expired work. |
| `test:ui-language`, `test:ui-settings`, `test:button-states` | Language switching, settings, keyboard and pointer behaviour, and teacher/Room controls. Check wordmark visibility against the 28 px clearance on both sides. Font metrics can put a 1024 px window on either side of that threshold. The deletion check uses one archive entry across both engines. Wait for a confirmed board write with the expected number of images before reloading. A viewport save can finish first. Reuse it through the duplicate dialog to test the plural warning. A second upload is not a second placement of that entry. |
| `test:room-input-browser` | Room pen and touch input in Chromium, plus note editing and worksheet input in Chromium and WebKit. Checks painted list text, scroll and rotation, reopening a note and drawing next to it. Included in the core browser suite. |
| `test:room-video-browser` | Room video handoff, delayed MP4 and simulated YouTube startup with rapid seek, pause and volume commands, fullscreen, clip changes and lease expiry in Chromium. The repository includes the H.264/AAC fixture. FFmpeg is only needed to regenerate it. |
| [Room presentation](room-presentation-browser-test.mjs) | `npm run test:room-presentation-browser` checks clip preselection, the waiting screen, live board and preview, and HTML cover and reveal within the same clip, including legacy cover bounds. Waiting releases raster URLs and showing the clip again restores the image. Reloading the popup requires fresh frame confirmation and restores the raster. Closing ends the session. Chromium runs in the core suite. Pass `-- webkit` for a targeted WebKit run. |
| [Embedded app replay](room-app-mirror-browser-test.mjs) | `npm run test:room-app-mirror-browser` checks an idle replay, connection status, cache and sequence-gap recovery, stale packets and closure with a synthetic sender. Chromium runs in the core suite. Pass `-- webkit` for a targeted WebKit run. |
| `test:sentence-approval-browser` | Teacher approval, input origin and replay protection for sentence checks in Chromium and WebKit. Uses a local archive, simulated native bridge and stub provider. No credentials required. |
| `test:room-displays` | macOS display selection tests compiled with Xcode's command-line tools, plus simulated host transitions in Chromium. Run separately from the portable browser suite. Physical displays and adapters have their own acceptance checks. |
| [Timer and wheel](widget-browser-test.mjs) | Run `node scripts/widget-browser-test.mjs` with Chrome installed or set `CHROME_EXECUTABLE`. Checks timer controls, separate alarm and ticking settings, zoom, rotation, Room and reload, then the wheel. |
| [Calculator](calculator-widget-browser-test.mjs) | From the repository root run `node scripts/calculator-widget-browser-test.mjs chromium` and repeat with `webkit`. Checks Room taps, presentation, key focus and reload. Repeat both with `--mouse` to check clicks and compare the entire calculator before and during hover in both views. The mouse run also checks a held → key for local 2D movement and stable LCD and neighbouring key pixels through release. |
| [Clip history](room-clip-edit-browser-test.mjs) | From the app directory run `node ../../scripts/room-clip-edit-browser-test.mjs`. Verify interleaved image and clip edits, redo invalidation and live Room geometry. Repeat when upgrading Excalidraw. Its 0.18 action context supplies the internal history recorder used by the adapter. The history is local to the editor and only the resulting clip list is saved. |
| `test:browser:clips` | Check clip-only undo and redo against the saved board, stable drawing identity, keyboard routing, zoom and touch targets. Run separately when changing clip behaviour. |
| [Explanations](explanation-browser-test.mjs) | Run `npm run test:browser:explanation`. Tests archived PNG decoding, synthetic audio, Room seek, reload, replay and lease expiry in both engines. |
| [A4 print preflight](worksheet-print-browser-test.mjs) | After building the kit, run `node scripts/worksheet-print-browser-test.mjs` from the repo root with Chromium and Poppler. Checks every reference plus extra, blank and margin-violating pages. Native print acceptance stays separate. |
| [Covered HTML inputs](html-cover-input-browser-test.mjs) | Run `node scripts/html-cover-input-browser-test.mjs` from the repository root. Runs Chromium and WebKit against teacher and Room frames over a synthetic canvas. Checks masked fields, keyboard focus, hit testing and reveal. The Room presentation test separately checks visible cover and reveal through the teacher controls. |
| [HTML state](html-state-browser-test.mjs) | Chromium and WebKit check repeated fields, independent instances, initial reads, reset, shortcuts, retention and lesson switches. Delayed Room projections and teacher replies exercise rapid edits, concurrent fields, focus and reload against the board API and stored scene. |
| [Text and shape formatting](canvas-formatting-browser-test.mjs) | Context menu dismissal on selection changes or target deletion, multi-selection copy/delete and undo, Detached text toolbar after resizing, hit-tested grip and swatch, text color and note position, Chromium two-contact player drag with a copied note and one-step undo, Copied note at 50% and 200% zoom, including scroll anchor and binding after cancellation, Image rotation preview at 13° with Shift, cancellation and undo/redo with an off-centre note, Text move threshold, pointer cancellation and one-step undo/redo, Escape during crop measurement, a left trim-handle click followed by a right drag (canvas and source-image edges), cancelling and applying a rectangular selection, exact 25-pixel trim distance, enhancement and original switching with a simulated service and local contrast processing, stale response after moving the image, text size and color, shape fill and docking, pen position and switching to the marker on rotated paper (activation count, first stroke color, width and position). Außerdem Rechtsklick auf einen YouTube-Player mit gruppierter Notiz, Kopieren, Wiedereinfügen und Verschieben der Kopie samt Notiz bei unveränderten Originalpositionen. Für HTML-Blattkopien prüft derselbe Ablauf Rahmenzug, Pfeiltaste und die einmalige Anzeige einer Notiz an ihrer Bezugszeile beim unabhängigen Scrollen. Beim einzelnen Ziehen der Notiz auf der Kopie prüft er alle vier sichtbaren Positionen während der Geste und nach dem Loslassen. Die Auswahl im geöffneten Kontextmenü wird für Notiz, Rahmen und Mehrfachauswahl auf Original und Kopie geprüft. The test also covers two images in quick succession and reveals them separately with both motion preferences. A fully covered image keeps both element IDs through drag cancellation, Undo and Redo. Undo and Redo also move the copied player and its note together. Resizing and moving a partial cover check the cover ID, bounds and image geometry through Undo and Redo, including cancellation during a drag. `npm run test:canvas-formatting-browser` runs both engines as part of the core suite. |

Use `npm run test:browser:check` to diagnose missing browsers. The tests write reports under `output/`. Run one instance of a test at a time because individual tests use fixed report directories. See [CI coverage](../docs/CI.md) for runner allocation and failure diagnostics.

CI also runs `test:source-browser` as a separate step. Locally, that check requires
port 5173 to be free; the core browser suite retains its existing port requirements.

Set `TAFELRAUM_AGENT_BROWSER_PRODUCTION=1` when running `test:agent-onboarding` to
exercise the same reference flow against a fresh production build and the normal
desktop HTTP/archive server, instead of Vite. It writes a separate report under
`output/source-agent-onboarding/`. Invoke it through npm. Pass `-- chromium` or
`-- webkit` to run a single engine, or `-- chromium msedge` to use installed Edge.
The default mode covers development startup in both pinned browsers.

Specialised media, performance and hardware tests have additional requirements described in their script headers. Results from a browser fixture do not establish physical pen, projector, audio, print or native installer behaviour. Use synthetic data for testing.

### Archive writes from an external browser fixture

Before navigating, bind a writing Playwright context with `bindBrowserTestArchive`. A supported fixture host creates a temporary archive with `createBrowserTestArchive` and registers `browserTestArchiveMiddleware`. Requests use an address specific to that run. An ordinary preview or a replacement host on the same port cannot handle those writes. View-only fixtures block archive access. Tests that launch their own isolated archive server can continue to use it directly.

Run `npm run test:browser:archive-guard` in the app directory to exercise a successful write, an ordinary host and a host replacement in Chromium. Both archives used by the check are disposable.

## Integration checks on the development server

- [Basic shapes and shadows](../docs/ENGINE_LAB.md#native-basic-shapes) covers the isolated production zoom runner. Include the bitmap control, repeated and varied scenes and the 12x shadow mask check in both browsers. Check the two sides of an overlap after reordering, changing fill alpha, rotating and batching. At 20x check that trimming the clear interior preserves the visible shadow. The anchored ten-shape stack checks that edges stay visible through 20x and that settling restores pan tiles without shifting the blur. In timing comparisons verify the visible count at the final scale. Synthetic wheel coordinates alone do not guarantee this. An opaque cover should release the rear mask and reducing opacity should restore it. The zoom settle test also moves a box into and out of a neighbouring box to verify recovery of the CSS group. The formatting suite covers both fill menus, independent border colours, automatic reset and docking.

- `npm run test:canvas-formatting-browser` includes [selection and widget controls](canvas-formatting-controls.mjs) and the marker worker failure test. Check list edits, native text metrics, reload and a drag starting on an annotated shape’s text. The marker fixture also checks fast erasure through a queued move and release in the same frame, including a return sweep and single Undo.
  - While drawing, wait for the canvas to apply the new scroll position before calling `flushPersistence()`. Read the archive immediately after the flush so a later autosave cannot mask a failed write.
  - For the long text box, wait for the selection frame to enclose the rendered text before measuring the corner. The first font load can move the handle after the toolbar appears. Check the font size after dragging and again after recoloring.
- `npm run test:html-state-browser` checks entry from the exact viewport edge, covering and zoom on the teacher and logical Room surfaces. `npm run test:room-presentation-browser` delays a returning worksheet to check readiness and the restored scroll position.
- Run `npm run test:storage-material-browser` and `npm run test:hardening-browser` together for delayed board reads, recovery decisions, the failed editor, retry and navigation. The latter uses a synthetic desktop close request and checks retry at 960 × 640 with a long error path.

## Camera stress test

From the repository root run `node scripts/ink-performance-production-server.mjs`.
With that temporary production fixture running, use
`node scripts/canvas-camera-performance.mjs webkit` or replace `webkit` with
`chromium`. Stop the fixture with Ctrl+C. Both commands honor
`TAFELRAUM_INK_PERF_PORT`. Set `TAFELRAUM_CAMERA_DPR=2` on the test
command for double-density layout. The default browser scale is 1. The
fixture also forces a minimum canvas raster ratio of 2. At the end of each
gesture the test checks shadow alignment for visible image centres.

The test places 20, 50 and 100 copies of one image with shadows alongside
100, 500 and 2,000 synthetic 32-point strokes. Each fresh board runs a
programmatic pan or synthetic Ctrl-wheel gesture. JSON lines report frame
intervals in milliseconds for 60 frames after 10 warmup frames. Compare
repeated runs on the same machine and engine with similar final zoom.
These are animation callback intervals, not input latency or hardware FPS.
No fixed timing threshold applies.

With the same isolated production server, run
`node scripts/canvas-zoom-settle.mjs chromium mouse` and
`node scripts/canvas-zoom-settle.mjs webkit pen`. Both engines accept
either input mode and the same port and scale variables. The mouse route
uses Playwright's mouse. The pen route taps the toolbar, then sends
synthetic pen samples at the hit-tested canvas position. Both use a
synthetic wheel gesture. Check 768 rotated and translucent rectangles
through zoom, interruption, a change in the last group, final sharp
paint, a fractional pan and an immediate stroke after another zoom.
Check that the 13 px translation outlives the temporary compositor
hint. The test checks geometry, settled pixels,
undo, redo and the saved stroke. It has no frame-time threshold.

## Static edits on dense boards

Start the same production fixture as the camera check. Run
`node scripts/canvas-static-edits.mjs webkit` and
`node scripts/canvas-static-edits.mjs chromium`. The test taps the
tools and dispatches synthetic pointer events. It moves a translucent
rotated rectangle, adds a pen line and a marker, erases both and checks
undo, redo and the saved board. The marker must unlock and relock during
the sweep without changing its ID, version, version nonce or update time
before release. Two moves within one frame cover both the regular frame and
the early pointer release. Each action must issue a local paint.
Compare the same static bitmap after moving the camera away and back.
Allow one channel level for raster rounding. This check waits for renders
and reads pixels. Use separate runs for timing.
