# Public edition decisions

## 2027-01-02 · Mac backup packaging for 1.1.0

Keep the desktop and backup lab on the same locked ZIP implementation.
The local archive container shares the project licence. Validate its exact
manifest and licence path when collecting Mac notices. Other unreviewed
path dependencies still fail packaging.

## 2027-01-02 · Focus overlay and lesson transfer errors

Round shared focus panel edges to device pixels before calculating widths.
Refresh the density when the display scale changes. Keep rotated targets on
the SVG path. Lesson transfer errors use the server message as the translation
key in `src/i18n/en.json`. Check import and export errors in English.

## 2027-01-02 · Desktop teacher window zoom

App zoom uses native page zoom in the main window. Keep the preferred percentage
in the device cache across lessons and archives. Limit the applied level to the
available window size and restore the preference when space returns. Canvas
camera commands, wheel gestures and the Room window keep their own zoom.
Browser builds continue to use browser zoom.

## 2027-01-02 · Teaching archives, backups and lesson exchange

Keep one active archive per desktop process. Register the legacy root in place
and scope new stores, drafts and chat data by archive. On Mac, switch by
restarting and confirm only after loading the catalogue. Restore an encrypted
backup as a separate archive. Only inactive archives can move to macOS Trash.
Use [lesson packages](../LESSON_EXCHANGE.md) or a ZIP of selected lessons for
exchange. Neither includes private chats or replaces a [backup](../DATA_AND_PRIVACY.md#how-do-i-back-up-and-restore).
The class tree resolves selection across unmounted rows. Retry uncertain
copy writes with their original IDs. See [architecture](../ARCHITECTURE.md).

## 2027-01-02 · Shape annotation order

Native annotation groups define ownership but do not determine paint order.
During scene preparation and stroke commit, keep a marked shape, its bound
label and its pen/marker strokes together at the shape's position. Preserve
stroke order. Let the engine reindex displaced children. Never infer ownership
of old ink from its current location. See `shape-annotation-order.ts` and D-179.

## 2027-01-02 · Zoomed shape stacks

Keep the existing per-shape blur and cutout order. Crop the working area
during zoom because the next scale invalidates pan tiles. Restore the
wider tiles for panning. Verify that a stack stays in view throughout
the benchmark, including its final scale. See the
[shadow rendering notes](../ENGINE_LAB.md#native-basic-shapes).

## 2027-01-02 · Shape shadow reuse

Reuse each mounted shadow during shared translations and omit clear
interiors at high zoom. Keep blur, stroke sampling and layer order unchanged.
The cache lives only for the lifetime of the canvas. See the
[reuse conditions](../ENGINE_LAB.md#native-basic-shapes).

## 2027-01-02 · Overlapping shapes

Respect the order of filled shapes in the teacher's shadow overlay.
A foreground shape masks lower shadows while retaining its own shadow
on the shape behind it. Keep this in Tafelraum's display layer so the
editor package, saved scenes and exports stay unchanged. See
[shape masks and batching](../ENGINE_LAB.md#native-basic-shapes).

## 2027-01-02 · Shape shortcut

The teacher toolbar maps F to the current shape. Keep the hidden editor
frame shortcut suppressed. The toolbar and keyboard help share the same
mapping in `tool-shortcuts.ts`.

## 2027-01-02 · Native shapes and independent borders

[Editor R30](../ENGINE_LAB.md#native-basic-shapes) supersedes the R29
experiment on the development branch. Share one native contour with
export and the decorative mask to prevent a circular shadow separating
from a quadratic corner. Batch repeated small shadows only. A single
canvas for arbitrary unique masks regressed WebKit. Both shape palettes
write the existing scene fields and keep the default border behaviour.
Verify real desktop hardware before release.

## 2027-01-02 · Direct shape experiment

[Editor R29](../ENGINE_LAB.md#native-basic-shapes) adds an opt-in display path for plain shapes. Compare it with the R28 bitmap path in a lab build. Retain the shipped default until real-device checks cover dense scenes, Room and long editing sessions.

## 2027-01-02 · Close-up shadow performance

Even a clipped SVG blur stalled WebKit during camera motion near ellipses and diamonds. Use the existing viewport geometry with [bounded canvas shadows](../ENGINE_LAB.md#dense-zoom). Keep rectangle grouping, R28 smoothing, scene data, export and Room projection unchanged.

## 2027-01-02 · Basic shapes and editor R28

Both shape palettes edit native stroke properties. New rectangles use an adaptive corner cap of 48 scene units. Existing scenes retain their saved geometry. Shadow cutouts include the stroke. Tafelraum enables [R28](../ENGINE_LAB.md) interpolation for upscaled basic shape caches without increasing bitmap sizes. Below 2 dppx both views use browser interpolation to preserve the existing supersampling.
## 2027-01-02 · Room roller motion in WebKit

During a pull, reuse the last complete public drawing. Send only public IDs
and rectangle geometry for unchanged mounts. Reject the entire preview if
any position fails validation. The viewer can reuse restored native elements
while ink and assets are unchanged. A full projection settles the gesture,
even when the last sampled position matches the commit. This changes neither
archive data nor undo history. Draw identical winding rows together and keep
compositing hints scoped to moving fabric.

## 2027-01-02 · Roller interaction and Room projection

A moving roller finishes before a new gesture or history command. A retracted
free roller follows its native tab even during a mixed selection move.
Room keeps covers attached to notes in material view and blocks opening even
partly hidden notes. Docking a covered YouTube player would reveal it, so
check the free cloth intersection too. Keep rendering and ink protection in
sync with HTML scrolling. Stress coverage uses mixed widths, 120 native
strokes and a second window. Check intermediate motion as well as end poses.

## 2027-01-02 · Roller-only covers and lesson connectors

Retire all previous Jade masks, free tabs and their stored memories when a
board opens. This deliberately reveals their contents. Preserve the underlying
objects and every roller marked with version 1. Normal board saves persist
the result. No archive-wide rewrite. Selected objects without rollers get
closed top rollers, edge placement stays open. Use the outer frame of a
drawing group and one undo operation per batch.

The muted archive line ends at the final lesson title. The active path owns
the final turn, including in single-lesson lists.

## 2027-01-02 · Roller protection for ink

Stop pen and highlighter at the first roller edge in both views. Preserve
partly hidden strokes in full because the eraser deletes complete strokes.
Temporarily isolate erasable ink from every engine group to prevent deletion
of locked owners and siblings. Persist the original bindings and locks.
Room checks the current material and scroll position again before applying edits.

## 2027-01-01 · Mac Room startup and recovery

Use a single start button. The native picker owns the choice for a new
display set. Remember it only after successful placement and first frame.
On display loss recheck the route, disconnect board input and recover the
session in a movable window. Only a verified pair allows explicit mirroring,
including during a clip change. Keep rehearsal inside the welcome lesson.
See the [display checks](22_NATIVE_APP_UPDATE_0_1_20_ROOM_CANVAS.md#room-am-mac-hub).

## 2027-01-01 · Optional Mac media connection test

Only an explicit request in the native dialog sends the entered key to
OpenAI to list models. Saving stays local. Editing or closing cancels
the check. The result says nothing about speech access or billing.

## 2026-12-31 · Shared welcome lesson and Room startup

The guided session and [static demo](../../preview/README.md) share the
[welcome seed](../../prototypes/surface-shell-a-b/pilot/tutorials/welcome/seed.mjs),
materials and transcripts. The isolated player always uses `lesson-water`.
The English demo uses `lesson-water-en` for its board, materials and chat links.
Only the English static preview adds the lesson query when opening Room.
Room also runs outside Vite, where `import.meta.env` is absent.

## 2026-12-31 · Teacher-only feedback drafts

Give the main window a dedicated feedback capability on every desktop channel.
Room retains its existing shared commands. Validate the window and delivery
origin at build and startup, and check the caller again in the native command.
See [desktop channel boundaries](65_DESKTOP_RELEASE_CHANNELS.md#fixed-boundaries).

## 2026-12-31 · Two fixed display themes

Keep Warm for light and Graphite for dark. Ignore the retired variant preference
without rewriting local storage or migrating boards. Room recognises older dark
backgrounds. The link renderer recognises historical default colour triples only
to retain the existing adaptive behaviour. Custom styles remain independent.

## 2026-12-31 · Private Codex usage limits

Show only reported Codex windows in teacher settings. Read them through the
verified ChatGPT session and pass only an invalidation counter in chat status.
Keep quota failures independent of sign-in, turn execution and lesson data.
Show remaining percentages beside compact bars. Expand for reset times and
refresh. The colour thresholds apply per window and never gate a turn.
See [lesson chat](../../experiments/agent-integration/LESSON_CHAT.md).

## 2026-12-31 · Offline release history

About uses the same versioned notes as GitHub and the updater, starting with
the unified 1.0.0 release. The [release agent](../RELEASE_WORKFLOW.md#teacher-facing-release-notes)
writes the copy before the build. No network request or archive write is needed.

## 2026-12-31 · Shared teacher dialogs

[Teacher dialog styles](../design/00_UI_UX_STYLEGUIDE.md#teacher-dialogs-and-popovers)
own surfaces and action hierarchy. Reuse the toolbar icon tint for close controls.
About and lesson notes now focus the close button on entry. Feature owners keep
their positioning, dismissal and save behaviour.

## 2026-12-31 · About Tafelraum

Keep version, channel-specific update controls and project links in the existing settings dialog. Feedback opens a draft addressed to mail@jujies.app with the subject `Tafelraum Feedback <running version> (<OS>)` in both languages. The dialog and draft share the installed app version and a local OS label (macOS product version, Windows build and update revision, or Linux distribution release when available). Browsers use the app build version and only the recognised OS family. GitHub opens the repository. Both languages read the same unmodified licence texts from the local web bundle. The native runtime notices remain accessible through the desktop menu.

## 2026-12-31 · Welcome follows the app language

Keep one [guided lesson](../../prototypes/surface-shell-a-b/pilot/README.md) with shared actions and chapter IDs. Bind the UI language at launch and isolate the corresponding sample, narration and captions for the session. The hosted browser sample and teacher archives remain unchanged.

## 2026-12-31 · Project licence

Use [GPL-3.0-or-later](../../LICENSE) for original Tafelraum contributions.
The [scope](55_PROJECT_LICENSE_AND_PUBLIC_IDENTITY.md) and [media provenance](../../ASSET_PROVENANCE.md)
distinguish project work from third-party material. The licence line in the
worksheet reference record changes the Agent Kit material fingerprint.
Existing releases retain their original notices. No version or update change.

## 2026-12-31 · ChatGPT sign-in disclosure

Explain private history and lesson sharing before either sign-in method in
the existing chooser. Link to the [account guide](../CHATGPT.md) on GitHub
in the current UI language without starting sign-in. Publish both guides
on main before shipping the link. Keep technical sources in a collapsible section.
Distinguish local logout from best-effort token revocation.
Only the wording changed in the session host. No new consent or permissions.

## 2026-12-31 · Tutorial voice and Mac source links

Label AI narration before playback in the lesson picker. Keep [media evidence](../../ASSET_PROVENANCE.md) separate from rights clearance.
Compare [Mac build inputs](../MAC_BUILD_INPUTS.md), test [library replacement](../MAC_LIBRARY_CHECKS.md) on copies and link public packages to the exact source ZIP. Keep legacy school downloads separate.

## 2026-12-31 · Isolated Mac development builds

[Build from public inputs](../DEVELOPMENT_MAC.md) with a dedicated identity, archive, teacher host and Keychain service. Keep official updates off. Check native paths before vendor re-signing and ship dependency notices and selected sources with the app. This build decision preceded the licensing change.

## 2026-12-30 · One public preview lesson

Build only the condensation lesson shared with the welcome tour. Older lesson links now open the same board. Both guide URLs share one source. The preview no longer allows external video frames. Hosting remains a separate deployment.

## 2026-12-30 · Browser lifetime in lesson chat

Share one Chromium instance per verified connection to avoid duplicate Dock
icons. Keep approved origins in separate browser contexts. Each turn closes
its own contexts on completion or cancellation. Only an explicit teacher
handoff keeps a window open until the last tab or connection closes.
See [lesson chat](../../experiments/agent-integration/LESSON_CHAT.md).

## 2026-12-30 · Optional worksheet solution

Keep the checked student sheet and answer key as the default. Explicit
single-sheet requests use the same staging, proof and handoff tools with
`withoutSolution: true`. Reserve `live-kit-single-<uuid>` for this shape.
A missing member of an older pair still blocks revision. This requires
no archive migration and keeps the digital-only import gate intact.

## 2026-12-30 · Continue the welcome lesson online

Reuse the desktop welcome seed at build time. The static preview opens the revealed board with empty answers and a worksheet clip. The teacher can still open the answer key separately. Only the preview arranges these materials for small windows. The original preview also offered an English lesson. HTML stays sandboxed and changes stay in the tab. The regular assistant rail replaces the need for a separate demo banner. Only the matching lesson shows the read-only transcript. The hosted preview has no composer or chat connection.

## 2026-12-30 · Welcome rehearsal and narration

Demonstrate Start, clip selection and End with the normal Room controls. Keep the receiver inside the exercise and leave the external host inactive. Time sentence changes against the narration so they follow pauses independently of the pointer. Localize effort labels in the shared model picker while retaining the original API values.

## 2026-12-30 · Tutorial controls and covers

Centre playback on the visible board as sidebars slide. Floating panels leave that centre unchanged. Fade the overlapping edge and restore it during interaction. The introduction demonstrates the direct click on each cover in selection mode.

## 2026-12-29 · Toolbar focus and scrolling

Anchor pen and marker options at the scroll position measured on click.
A deferred focus scroll at that position keeps the options open. Moving the
strip away from that position dismisses them.

## 2026-12-29 · Public introduction and reproducible editor installation

Public Mac and Windows include the isolated welcome lesson. Stage only its sample and retain the existing desktop capability boundaries. The previous offline-practice decision still applies to the exercise.

The source now includes the [R27 editor dependency and patch](../ENGINE_LAB.md). This adds about 31 MB but keeps a fresh npm install independent of local build outputs and private repositories. The editor build excludes the upstream hosted application configuration.

## 2026-12-29 · Offline practice services

Practice uses the local archive and scripted chat only. Do not register live
agent hosts or poll mobile capture. Advertise the personal assistant only with
a native approval bridge. Explicit Excalidraw font roots are authoritative
in fork revision 26. Keep the existing CSP and release channel selection.
See [practice isolation](../../prototypes/surface-shell-a-b/pilot/PRACTICE.md).

## 2026-12-29 · Selection edges at fractional display scales

Keep R25 pixel alignment in the renderer. The teacher interactive canvas
uses automatic image filtering because nearest-neighbour scaling can drop
a whole row or column after painting. The scene bitmap keeps its existing
filter. Run `node scripts/widget-browser-test.mjs` to check the timer source
pixels and the composited wheel outline in WebKit and Chromium.

## 2026-12-29 · Native HTML and SVG by default

Supersedes the mandatory shared v1 viewport below. Use plain DOM and SVG
for new digital materials, charts and films. Only bitmap canvases need
a redraw contract. Preserve opt-in v1 packages, print validation and player
controls. The local frame bridge owns zoomed Mac WebKit scrolling in teacher
and Room, including existing packages. Keep this out of generated lessons.
Check actual window captures because internal WebKit snapshots may look sharp
while composited text is pixelated.

## 2026-12-29 · Shared interactive viewport

New digital HTML offers and generated film players share one v1 surface.
The host supplies logical viewport lengths, local zoom and scroll reporting.
Keep paginated print, old materials and third-party frames on their existing
contracts. Local audio and video controls share the existing surface scale.
Media sources and playback state stay independent of zoom.

## 2026-12-29 · Validate chart worksheet zoom at handoff

The HTML skill owns the authoring contract. Check marked A4 diagram pages
in the existing browser and print workflows, including single digital offers.
A manifest flag alone cannot prove that the page redraws. Keep ordinary
forms, interactive SVG controls and archived playback on their existing paths.
See [lesson chat](../../experiments/agent-integration/LESSON_CHAT.md).

## 2026-12-29 · Full-page zoom for new fixed A4 charts

Use the existing v1 signal for the chart starter. Scale once and preserve
logical size including resized answers. Verify line breaks, field geometry
and input across density changes. Keep legacy packages, ordinary forms
and print unchanged. See the [zoom lab](../../scripts/html-zoom-lab/README.md).

## 2026-12-29 · Passive detail in newly authored HTML

Prefer the existing v1 display bridge for bounded passive text and SVG.
The kit adds a printable chart with a model-backed canvas and shared answers.
Keep native forms and flowing text available. No zoom or archive changes.
Only replacement can accept the preceding kit without both chart files.

## 2026-12-29 · Confirmed material in Room

Derive the teacher's live outline and monitor glow from the active, ready
Room material ID in `useLiveCanvas`. A cue ID identifies a numbered selection
and can be absent or preselected. Reuse the matching material frame or draw
a temporary unnumbered outline in `ClipLayer`. Widgets use their full
rectangle. Keep the indication out of the scene, history and projection.

## 2026-12-29 · Widget placement at fractional zoom

Centre widgets in layout before rotation and scaling. A percentage translation
can soften the entire widget in macOS WKWebView, even at constant Jade
buffer density. Keep the scene centre and pointer coordinates unchanged.

## 2026-12-29 · Teacher toolbar paging during resize

Keep the page width local to the dock observer. Commit both pagers and
their layout mode together in React. A forced commit could apply a pending
assistant width inside WebKit resize delivery. When more slots fit, keep
the current page. Scrolling to the selected tool can cancel a press on
another command. Check both cases in `lesson-chat-shell.browser.mjs`.

## 2026-12-29 · Teacher toolbar edge transfers

Keep the existing preview, confirmation and folding behaviour. During a
transfer, move the [canvas clip and origin](../DESKTOP_PERFORMANCE.md#moving-the-teacher-toolbar-between-edges)
on compositor layers. Keep the workspace for input and fit. Wait for
replacement transitions before releasing the full bitmap. Room stays independent.

## 2026-12-29 · Jade edge rendering

Scale [tick and glass edge smoothing](../design/21_TIMER_WIDGET_UI_BRIEF.md#jade-edges--2026-12-29)
with the existing timer and wheel buffer density. Keep the lighting profile,
animation and memory limits unchanged.

## 2026-12-29 · Calculator press feedback

Animate one numeric CSS property per key for depth, shade and light.
A perspective transform softened the whole calculator while held in macOS
WKWebView. Direct 2D transform transitions still softened it during motion.
Check the [calculator](../design/35_CALCULATOR_WIDGET_UI_BRIEF.md) on a
1× Mac display by holding → at the end of 888. Compare the LCD and other
keys through release. Browser screenshots can miss this effect.

## 2026-12-28 · Opening saved conversations

Keep the latest requested row separate from the confirmed conversation.
Flush the draft once, serialize selection writes and only show matching
messages and drafts. Delay the local status by 120 ms, never the result.
A warm profile reader can check for context filenames under the usual
store lock. It receives no file contents. Keep context validation, all
conversation access and writes in their one-shot helpers.
See [selection measurements](../DESKTOP_PERFORMANCE.md#opening-a-conversation).

## 2026-12-28 · Selection and timer rendering

[Fork revision 25](../ENGINE_LAB.md#selection) aligns solid axis-aligned
selection outlines to device pixels. Keep scene and input coordinates exact.
Timer hover colours the caption and fixed-size halos. Reserve movement of
scale labels for press and keyboard focus.

## 2026-12-28 · Integration review

The combined development branch uses [fork revision 24](../ENGINE_LAB.md).
Refresh the display density on monitor changes. Sample each eraser segment
uniformly through pointer release. Restore a failed marker preview from
its live points.

Before adopting a board, recheck pending drafts. On failure, leave the
board closed until retry or a lesson switch. The engine’s empty fallback
must never become an autosave. The archive format is unchanged.

Share the selection rule for object controls. Preserve formatting when
toggling lists on a selected text. Widget menus target the visible widget.
Room restores scroll after each mounted document reports ready. Keep the
2× macOS Room surface and opt-in HTML density. In chat, respect scrolling
away from a growing answer and reveal the focused conversation.

## 2026-12-28 · Shared development checkpoint

Use codex/gesamt-28 with the adjacent tafelraum/gesamt-28 fork pinned in
[ENGINE_LAB](../ENGINE_LAB.md). Revision 21 combines the R20 ink and static
edit path with individual selection, zoom settling and small Room rasters.
Keep the macOS Room 2× bridge, prepared scene saves, chat layout reuse and
the independent timer pulse and alarm. This checkpoint does not advance
a release or install anything.

Text selection opens a single toolbar. Drag the text itself to move it.
Keep drag cancellation, the first pointer and one undo entry. Cache text
renders with the alphabetic baseline version. Tool cursors share the icon
geometry and use the existing teacher-only restore_pan_cursor command.
Keep marker eligibility aligned with the engine's frame and release samples.
Test with synthetic boards in Chromium and WebKit before packaging.

## 2026-12-28 · Room clip rasters

Use the [revision 17 element cache](../ENGINE_LAB.md#room-clip-changes)
for small text and geometry rasters in WebKit Room. Keep the existing
clip camera and immediate full-resolution pass. Measure cold switches
separately from repeated ones. On macOS Desktop only, the outer Room
window uses fixed 2× page zoom. The inverse iframe keeps the Room viewport
in logical pixels. Fullscreen, board disconnect and the worksheet approval
bridge remain owned by the native host. Keep teacher and browser zoom unchanged.

## 2026-12-28 · Interactive HTML at high zoom

Room follows the camera without a separate transform transition. Position
remote focus markers in document coordinates to avoid a WebKit layer that
can blur the entire iframe. Keep the iframe viewport stable for input and
annotations. See [native checks](../DESKTOP_PERFORMANCE.md#interactive-html).

## 2026-12-28 · Timer and wheel controls

Use the shared icon row only for widget footers. The timer plays the
locally generated “Sanft” pulse when ticking is enabled. The scale fades
against the ring using the same reversible phase. The [wheel](../design/34_WHEEL_WIDGET_UI_BRIEF.md)
removes drawn tickets from the current round while keeping the saved list.
Keep the final angle, remaining sectors and labels in one layout update.

## 2026-12-28 · Independent timer sounds

New timers enable the end alarm and leave ticking off. Preserve the existing
`timerSoundEnabled` alarm flag. Missing `timerTickEnabled` means silent ticks.
Only the teacher schedules sounds, with no tick messages or per-second saves.
[Timer brief (German)](../design/21_TIMER_WIDGET_UI_BRIEF.md).

## 2026-12-28 · Widget and local video zoom

Use layout zoom for enlargement so animated widget layers have full-size
text. Keep rotation and reduction in the transform. WebKit double-scales
container units under zoom, so calculator geometry uses the base sprite
grid. Local video uses the same scale split and resets zoom in fullscreen.
Normalize pointer geometry when the native view reports pre-zoom bounds.
Timer and wheel glass share bounded resolution steps. The wheel sends
premultiplied pixels to the native compositor. See the [native check](../DESKTOP_PERFORMANCE.md#native-overlay-sharpness).

## 2026-12-28 · Canvas selection

Keep the marquee visible across the first text. Loose selections move together from a selected item and have no shared transform box. A single real group keeps its controls. [Engine revision 15](../ENGINE_LAB.md#selection) owns rendering and hit testing.
## 2026-12-28 · Extend both edges of a live D stroke

Revision 20 stores settled edge vertices with the filtered centerline.
Keep the moving end reversible and fill one closed path to preserve
coverage at overlaps. Verify against the full library contour before
changing profile D. See [R20](../ENGINE_LAB.md#live-pen-outline-in-revision-20).

## 2026-12-28 · Use one board encoding for draft, PUT and retry

A second drag could mutate the elements of a waiting save, so the first
PUT included an intermediate position absent from its local draft. Capture
the full [prepared scene](../ARCHITECTURE.md#data-and-command-flow) on
acceptance. Keep the text until replacement or confirmation instead of
serializing mutable editor objects at dispatch. Preserve the existing
archive format, IndexedDB version, timers and conflict handling.

## 2026-12-28 · Confirm local drafts without cloning the board

Use the [paired IndexedDB stores](../ARCHITECTURE.md#data-and-command-flow)
for JSON boards and their acknowledgement state. WebKit spent two frames
cloning large scenes after editing, including once just to change status.
Keep archive revisions, save delays and recovery choices unchanged. Use
`test:storage-material-browser` with both engines for upgrades and rollback
on transaction failure. The archive format stays unchanged.

## 2026-12-28 · Avoid repeated filtering of long D strokes

The live canvas can reuse verified interior samples. Preserve the same
perfect-freehand geometry, actual tip and complete outline. Leave replay
and storage independent of the cache. See [R19](../ENGINE_LAB.md#reuse-of-pen-samples-in-revision-19).

## 2026-12-28 · Keep pen feedback within the native live canvas

Revision 18 draws the stabilized contour during the layout phase and
reuses a private bitmap. This preserves the same element, camera and
history throughout the gesture. Replay uses the same Path2D commands to
avoid WebKit edge rounding differences. Keep the input filter, profile 3, export
and Room protocol unchanged. See [live pen](../ENGINE_LAB.md#live-pen-in-revision-18).

## 2026-12-28 · Align temporary marker locks with the eraser

Gate the segment consumed by the fork for both frame and release. A
temporary lock preserves the element revision. Only real edits should
trigger archive writes and Room snapshots. See the [mixed sweep](../DESKTOP_PERFORMANCE.md#mixed-eraser-sweep-with-room).

## 2026-12-28 · Separate long marker feedback from polygon assembly

Use a local coverage mask and a per-gesture worker for long marker strokes.
Keep one native v5 polygon per committed gesture. Preparing the prefix while
drawing keeps release synchronous for undo, grouping and archive snapshots.
See [ink ownership](../ENGINE_LAB.md#active-pen-and-marker).

## 2026-12-28 · Stabilize new marker strokes by distance

Use the pen's direct endpoint and reduced sample count. Keep marker
smoothing distance-based so slow and fast gestures retain the same nib
and a reversal reaches its original turn. Join adjacent midpoints on
nearly straight runs. Save the finished native polygon as marker geometry
version 5. Existing polygons require no migration. See [measurements](../DESKTOP_PERFORMANCE.md#marker-stroke-comparison).

## 2026-12-28 · Keep temporary marker locks out of autosave

Changing eraser eligibility on a marker ribbon is a transient projection.
Copy the element with the temporary lock and retain its revision, nonce
and timestamp. A new revision here schedules a draft of the entire board
during the gesture. Preserve the existing save delay, original locks and
the real deletion on release. See the [browser check](../../scripts/BROWSER_TESTS.md#static-edits-on-dense-boards).

## 2026-12-28 · Filter freehand hit candidates

Reuse the [fork's scene bounds](../ENGINE_LAB.md#freehand-hit-testing)
to reject distant strokes for selection and erasing. Keep the final
geometry test and the existing marker rules. Do not retain a second
point cache or reuse hit lists between pointer events.

## 2026-12-28 · Repaint local changes on dense boards

Keep the last painted bounds in the fork per static canvas. Clip a
synchronous repaint to the affected area and preserve scene order.
Include eraser preview changes even when element versions stay equal.
Keep full painting for unsupported scenes and camera transitions.
See [revision 15](../ENGINE_LAB.md#dense-static-edits) and the
[host comparison](../DESKTOP_PERFORMANCE.md#local-static-edits).

## 2026-12-28 · Keep dense zoom responsive through the sharp pass

Use the last fully covering static paint for a bounded camera-only zoom.
Keep the interactive surface, document, history and exports independent.
Restore exact rectangular shadows progressively in WebKit. Chromium keeps
one group because splitting it increased stalls in the comparison.
For a dense pan, release the temporary compositing hint at rest and
preserve the final group position.
See [revision 14](../ENGINE_LAB.md#dense-zoom) and the
[measurement limits](../DESKTOP_PERFORMANCE.md#dense-zoom-and-sharpening).

## 2026-12-28 · Opening the next lesson

Keep per-lesson editors, undo and agent lifetimes. Avoid mounting the hidden
desktop toolbar and painting a provisional empty backdrop. Keep document
language with the host and language packs with the editor. Reuse the current
GET encoding when checking the browser replica, including after a material
removal. Preserve save acknowledgement, recovery choices, archive format
and viewport rules. See the [fork contract](../ENGINE_LAB.md#opening-a-lesson).

## 2026-12-28 · Give teacher controls immediate feedback

Paint contact inside existing targets. Keep the click cancellable and
mount material with the opening command. Only the dock and shared rails
adopt the sidebar timing. Keep previous result cards stable while their
handlers follow the committed editor. Reuse an archive encoding for that
read only and retain scene references after verifying eraser changes.
The archive still confirms writes. See the [interaction checks](../DESKTOP_PERFORMANCE.md#teacher-control-response).

## 2026-12-28 · Reuse the static scene during host translation

The independent [viewport revision 7](../ENGINE_LAB.md#moving-the-teacher-viewport)
was folded into revision 11. Keep
screen offsets live for input and the interactive layer. Use canvas-local
coordinates for visibility and static paint. Keep dimension, camera and
scene invalidations. Only the transparent margin passes clicks through.
The editor and sibling dialogs accept input, including draft recovery.
No change to the archive format, exports or Room projection.

## 2026-12-28 · Move both teacher sidebars with the visible canvas edge

Use matching compositor transforms on an explicit toggle and keep workspace
layout for fit and controls. A separate clip lets the assistant move without
shifting ink. Defer optional neighbor preparation while panels move.
Keep existing editor lifetimes and archive semantics. See the
[measurement and input checks](../DESKTOP_PERFORMANCE.md#sliding-teacher-panels-over-a-busy-board).

## 2026-12-28 · Keep conversations stable across board changes

Retain the chat version and reading position across editor mounts. Refresh
[lesson context and adoption state](../DESKTOP_PERFORMANCE.md#local-assistant-state)
through the existing poll. No archive or Room protocol changes.


## 2026-12-28 · Keep panel motion and canvas input aligned

Extend [workspace clipping](../DESKTOP_PERFORMANCE.md#sliding-teacher-panels-over-a-busy-board) to moving origins. Synchronise editor offsets on workspace resize because the editor bitmap can now retain its dimensions. Keep existing panel timings and reduced motion.

## 2026-12-28 · Calculator sound key

Use a separate physical-style key above the LCD for the existing sound switch.
Enter on this key toggles sound without evaluating the expression.

## 2026-12-28 · Calculator hover

Keep the [calculator](../design/35_CALCULATOR_WIDGET_UI_BRIEF.md) still while the pointer crosses it. Both views use a static LCD reflection and reserve key movement and lighting for presses.

## 2026-12-28 · Personal Mac 0.2.9

Test the paired shadow and ink changes with [fork revision 6](../ENGINE_LAB.md) and the Room and navigation improvements. Keep a fresh editor per lesson. The personal build stages the exact local engine tarball verified against the npm lock before installation. No change to archive format or update channels.

## 2026-12-28 · Isolate camera and ink optimisation in the fork lab

Pair the final Room integration with a pinned [local fork](../ENGINE_LAB.md). Keep the engine in charge of raster lifetime and viewport tests. The host owns CSS shadow geometry, archives, undo boundaries and projection. No changes to the archive, release channels or editor lifetime.

## 2026-12-28 · Keep editor commands and completed ink in one timeline

[Revision 10](../ENGINE_LAB.md#editor-commands-and-clip-history) replaces
synthetic shortcuts and private history access with editor-scoped commands.
Clip restoration stays with the host. A pending stroke enters history once
without disappearing from the scene. The teacher and Room share native ink
constructors. Keep the existing archive format and separate Room history.
Revision 11 combines this with [viewport reuse](../ENGINE_LAB.md#moving-the-teacher-viewport)
from the independent panel branch.

## 2026-12-28 · Keep drag sampling and relative motion in the editor

[Revision 9](../ENGINE_LAB.md#hand-pan-and-overlay-alignment) retains
the last hand position in each frame and composes drag deltas against
the queued zoom. Tafelraum validates worksheet gestures and owns overlay
placement. Dense, unchanged rectangle shadows can share a translation.
Always rebuild on a different visible set. Ink samples remain independent.

## 2026-12-28 · Share teacher gestures and distinguish camera updates

[Revision 8 of the local editor](../ENGINE_LAB.md) processes native and
projected wheel input in one queue. The host still validates the sender,
owns worksheet scrolling and positions overlays. Reuse the current media
index only on an isolated camera commit. Room forwards the viewport
immediately and checks unchanged content less often. Full scene checks,
archive revisions, active ink and mixed commits keep their existing paths.

## 2026-12-28 · Isolate local feedback from background work

Keep partial assistant text local to its subscriber and release callbacks
that retained obsolete editors. Skip idle checks for remote laser pointers
in the pinned local renderer. Hash unchanged conditional agent reads in
bounded blocks, preserving the existing archive and authorization checks.
Group plain text edits for up to 200 ms before the existing draft writer.
Sending and normal desktop exit still wait for the latest saved version.
See [ordinary interactions](../DESKTOP_PERFORMANCE.md#idle-work-and-ordinary-interactions).

Room draws the current stroke locally. Moving its toolbar updates only
the toolbar position. The teacher still owns validation,
serialization of edits and undo. Prepare long marker geometry off the UI
thread at the head of that queue. Schedule accepted changes promptly without
changing the transport, persistence or camera cadence. See
[Room input and projection](../DESKTOP_PERFORMANCE.md#room-input-and-projection).

## 2026-12-28 · Refresh prepared images when WebKit requests them

A verified neighbor image can still block the first draw after a lesson
switch. In WebKit, repeat the decode on the same object at editor adoption
and spread starts for additional requested images across tasks. Keep the
speculative budgets, editor lifetime and save barriers unchanged.
Chromium keeps the previous strategy because waiting for a second decode
delayed its first draw. Compare [frame gaps and material readiness](../DESKTOP_PERFORMANCE.md#returning-to-previously-prepared-boards-2026-12-28)
separately. The optional desktop report records bounded time measurements
without file or lesson identifiers.

## 2026-12-27 · Decode restored images before their first draw

Keep the existing editor image cache. The production renderer can decode a
bounded set of restored raster files at load time. Match by object identity
once, so reusing a file ID in a replacement archive cannot reuse old pixels.
The local server reads requested assets four at a time and escapes metadata
separately from generated base64. Keep the existing JSON contract, ordering,
archive queue and all-or-error response. No storage migration.

## 2026-12-27 · Confirm the target Canvas host on agent navigation

The teaching CLI can see the target editor before its host starts polling.
During the existing confirmation loop, re-read context and require the
reported Canvas session ID and lesson ID in the live session list.
Do not repeat the opening command. Manual navigation stays independent.
The switch test delays host registration through the first ready response.

## 2026-12-27 · Reuse restored pen outlines in the teacher build

Keep remounting the editor for each lesson. Cache the pure pen geometry
in a bounded window-local map and only consult it on a restored stroke's
first paint. The locked renderer has no public path-cache hook. A Vite
adapter checks the exact upstream module before substituting the path
constructor. Keep the unmodified renderer on an unknown build. Recheck
the [production probe](../DESKTOP_PERFORMANCE.md#returning-to-handwriting)
on dependency upgrades. Global render throttling delayed the target draw
in the Mac test and stays disabled.

## 2026-12-27 · Persist teacher camera changes against the drawing revision

Use the existing board queue and verify the source on every departure.
Send a compact view or confirmation for matching scenes. Keep the revision
stable so a pan cannot invalidate an independent edit. Preserve ordinary
scene history, full recovery saves, the existing GET shape and old boards.
A separate view is optional. See [measurements](../DESKTOP_PERFORMANCE.md#panning-and-persistence).

## 2026-12-27 · Keep restored archives authoritative

Separate the first browser import from subsequent clean starts. Retain
the existing dirty marker for interrupted edits. Scope confirmed image
records to one archive server lifetime to prevent cross-restore ID reuse.

## 2026-12-27 · Resize the canvas once during assistant slides

Clip the canvas inside the moving workspace until the right panel reaches
its open width. Keep the pointer origin fixed and preserve interactive
divider resizing. See [measurements](../DESKTOP_PERFORMANCE.md#earlier-assistant-clipping-measurements).

## 2026-12-27 · Reuse the interpreter for nearby profile checks

Repeated Python startup delayed both sending and streamed responses.
Keep one serial profile reader per open file store. Reopen, lock and
verify the store for each request and release it before each reply.
Discard the process on error or idle. Keep mutations and conversation
access on separate one-shot invocations. See [local measurements](../DESKTOP_PERFORMANCE.md#visible-chat).

## 2026-12-27 · Bound history metadata reads on ordinary board saves

Stop once a file proves the existing interval still applies. Use names only
to order the search. Check all batches when necessary and retain the forced
copy on explicit recovery. See [measurements](../DESKTOP_PERFORMANCE.md#repeated-saves-with-a-long-lesson-history).

## 2026-12-27 · Group passive shadows during camera motion

Translate image and shape shadows from one rounded camera origin. Moving
an individual object must leave unrelated shadows in place. Retain
viewport clipping, projected subpixel coordinates and the original pointer
surface. Keep archive width integral where CSS supports rounding to avoid
repeated bitmap resets at rest. See [measurements](../DESKTOP_PERFORMANCE.md#panning-a-crowded-board).

## 2026-12-27 · Show pending sends and follow the live reply

Keep the durable send handshake and present its question immediately.
Coalesce visible text changes through the existing authenticated state
request. The wake-up contains no data. Verify sources and settings after
waiting, with no permission cache across reads. Retain the cumulative
snapshot for reconnects. See [lesson chat](../../experiments/agent-integration/LESSON_CHAT.md)
and [measurement](../DESKTOP_PERFORMANCE.md#visible-chat).

## 2026-12-27 · Verify both chat settings in one helper call

One private store invocation per stable personal poll checks the separate
consent and work mode scopes under the existing lock. Keep independent
reads on error or change and per-action authorization. This saves one
process launch even when the conversation is idle. See the [host comparison](../DESKTOP_PERFORMANCE.md#local-assistant-state).

## 2026-12-27 · Revalidate the lesson catalogue for the assistant

The local chat host keeps the latest teaching projection per live login.
A conditional GET still verifies the root and reads the entire file. Accept
only the exact ETag of a previously parsed catalogue. Both visibility checks
around a context read remain in place. The canvas routing map stays separate
and cannot authorize a source. See [teacher conversations](../../experiments/agent-integration/LESSON_CHAT.md).

## 2026-12-27 · Verify repeated board saves without reformatting unchanged ink

An archive server may retain up to eight digest pairs for confirmed,
unfiltered PUT bodies and their exact serialized files. Always parse the
input and apply the current removal list. Require a matching precondition
and fresh file digest, then compare the final readback before acknowledging.
Recovery still enters the history path. Missing, changed or filtered data
uses the normal save checks. No snapshot, removal decision or permission
survives in the digest map. See the [ink check](../DESKTOP_PERFORMANCE.md#handwriting-on-repeated-visits).

## 2026-12-27 · Attach warm text bitmaps to the initial scene

Use only the editor document's existing raster cache and the newly read
lesson. Keep independent element objects, histories and files. A matching
rendering can retain its ordering and version metadata to prevent a false
edit on mount. Cold or changed text still uses the normal font gate.
The [navigation check](../DESKTOP_PERFORMANCE.md#formatted-text-on-return-visits)
verifies both the resulting image links and the local write count.

## 2026-12-27 · Keep animation work local to the moving controls

The mounted teacher, archive and assistant share the panel transition.
Target the dock and its neighbouring edge directly. Only the practice
document needs to match the welcome tutorial selectors. Recalculate toolbar
paging when a full button fits or its contents change. Let attached shape
controls follow the selection. Only after a drag should the shape toolbar
track the viewport for docking or clamping. When a lesson is
selected, let layout report whether the row needs scrolling. Pinning still
keeps a distant current lesson mounted for keyboard and agent navigation.

The cover and its input surface occupy the same inset as the editor. Project
both with the same canvas offsets. Reading the DOM origin during the slide
could mix consecutive frames. A browser regression checks alignment while
the archive moves. With no masks, avoid indexing the scene for decoration.

## 2026-12-27 · Keep derived text images across editor mounts

An editor belongs to one lesson. The loaded fonts belong to its document.
Keep the existing bounded raster cache when a new editor sees the same
loaded faces. Invalidate both raster caches and advance the file generation
when the relevant faces change, including between mounts. The semantic text
remains authoritative. Measure the [draw after scene readiness](../DESKTOP_PERFORMANCE.md#formatted-text-on-return-visits)
separately. No scene, undo stack, agent handle or archive read is shared.

## 2026-12-27 · Preserve the editor boundary on lesson switches

Keep a separate editor lifetime per lesson. In an isolated test, resetting
a shared editor left file IDs from the previous lesson and exposed target
elements through an old reference. A deliberately retained save handle
could also serialize an empty scene after ordinary unmount. Validate
the committed initial scene before capturing a draft or explicit save.
Finish previously accepted writes through the existing queue.

Keep the archive tree independent of unrelated host updates. Forward
events through the latest committed handlers, preserve the current row
while acknowledging the requested one, and batch decorative path reads
per frame. Limit inherited panel animation properties to the controls that
need them. Keep neighbor preloading experimental. Revalidation and extra
reads provided no consistent gain in the synthetic tests.

## 2026-12-27 · Keep repeated lesson switches independent of full catalog parsing

Keep the file archive authoritative. A process-local routing map serves
board and asset paths after verifying the open catalog file. Rebuild on
changes to device, inode, ctime, mtime or size. This assumes local file
metadata reflects edits. Restarting clears the map. Source confirmation,
staging adoption, revision checks and the agent protocol stay unchanged.

Keep class and series structure available while mounting only nearby
lesson rows for large classes. Preserve measured heights and native
disclosure. The active target stays mounted even after a remote jump.
Browser page search sees only mounted rows. Startup reconciliation and
catalog edits still process the full archive.

## 2026-12-27 · Reduce repeated archive work on lesson switches

Start the local draft lookup with the target board and removals after the
source checks. Keep adoption and recovery in the mounted editor. Skip a
duplicate cache update and the first automatic save only for matching
confirmed content. Explicit saves still flush and check the archive
revision, including on exit and when switching away without edits.

Chat previews share concurrent material-list reads by lesson within the
current connection and conversation. The last reader leaving cancels
the request. Resolved lists are never retained by the loader.

## 2026-12-27 · Shorten navigation and avoid duplicate work during switches

Use the same 160 ms ease-out for the archive, assistant and tool dock.
Reuse unchanged lesson buttons and isolate large subtrees from animated
CSS variables. After source confirmation,
request the target board and material removals together. Only the matching
editor may take this pair once. Local recovery and removal checks still
gate adoption. Subscribe to initial scene readiness so the assistant
receives the new context without waiting for a poll. Allow 120 ms
for the editor to mount before requesting a context-free chat, and compare
unchanged partial polls even during a turn. Save confirmation, target
validation and editor remount still precede editing the next board.
See [navigation checks](../DESKTOP_PERFORMANCE.md#navigation-comparison).

## 2026-12-27 · Measure installed desktop responsiveness locally

Let the teacher record a bounded session immediately or at next launch.
Correlate visible frame gaps with archive operations and system load in
the desktop host. Keep reports outside the archive. See [measurements
and limits](../DESKTOP_PERFORMANCE.md).

## 2026-12-27 · Combine material previews with native delegation

A kit with video previews must include the complete preview set and the
delegation guide. During replacement, accept verified earlier kits from
before previews were shipped. Keep the detailed Tafelbild v6 inspection
schema alongside the archive-only worksheet receipt. See the
[replacement tests](../../scripts/agent-kit.test.mjs).

## 2026-12-27 · Make digital previews discoverable during HTML design

Refer to the existing first-screen previews for new activities. The HTML
skill names the package directory because links in the curated index point
to entry files, which the preview tool rejects. Keep selection with Codex.
Do not preload images or add routing. In [blind comparisons](../../experiments/agent-integration/README.md#blind-digital-activity-comparison),
check legibility and usability independently of resemblance to the example.

## 2026-12-27 · Link digital examples from the HTML skill

Authors can enter through the HTML skill alone. Link the same digital
collection there for new games, quizzes and simulations. Let the author
choose how to adapt layout, visual cues and feedback. Keep existing checks
and editing permissions. Evaluate [design similarity and quality](../../experiments/agent-integration/README.md#blind-digital-activity-comparison)
separately. A script excerpt can inform behaviour without showing the layout.

## 2026-12-27 · Use digital activities as teaching references

Include matching, sequencing and guided practice in the existing kit index.
The material skill points to the collection. Codex chooses what to adapt.
Keep digital packages separate from printable worksheets during checks.
The [blind comparison](../../experiments/agent-integration/README.md#blind-digital-activity-comparison)
found more example reads and similar scores. HTML-only skill selection can
bypass this guidance. No required read or extra routing step.

## 2026-12-27 · Surface explanation examples in the material skill

Link the existing case notes and animation techniques where authors choose
the explanation workflow. Codex selects the relevant technique. Keep the
shared player, validation and media approvals unchanged. Evaluate reference
access separately from [film quality](../../experiments/agent-integration/README.md#blind-explanation-comparison).

## 2026-12-26 · Use curated examples as worksheet design guidance

Use the reference library as the starting point for worksheet design.
Illustrate how color, typography, spacing and task order guide learners.
Codex chooses which examples to consult and what to adapt.
Preserve teacher preferences and targeted edits. No required tool sequence,
template, new context injection or change to input and print validation.
Evaluate source access and [blind worksheet quality](../../experiments/agent-integration/README.md#blind-worksheet-comparison)
separately.

## 2026-12-26 · Report verified worksheet results directly

Use the existing field exercise and save receipt as evidence for Codex.
Keep print-only visibility separate from screen defects. Preserve version
checks, visual review of both roles, native print acceptance and the option
to inspect or resubmit when evidence is missing. No automatic follow-up
search, tool ban or additional model instruction is needed.

## 2026-12-26 · Separate text bounds from material clip targets

Keep the native clip command shape beside the save receipt in the Canvas
skill. The engine returns an ID list per key. A text ID locates the object
for an area clip. Keep explicit inspection on session changes. Compare
implicit and explicit advice separately from actual persisted board changes.
See the [extended evals](../../experiments/agent-integration/README.md#extended-cases-and-artifact-checks).

## 2026-12-27 · Opt in to native lesson memory on personal Macs

Keep memory content in the verified Tafelraum Codex profile. The brain
button shows summarized preferences on demand. Permanent chat deletion
removes its own native threads. Reserve global reset for a separate
confirmation. See [lifecycle and checks](../../experiments/agent-integration/LESSON_CHAT.md#optional-native-memory).

## 2026-12-27 · Request native teamwork for one lesson chat message

The robot control previews a second robot on hover or keyboard focus.
Selecting it asks the assistant to delegate this message, respecting the
teacher’s choice of roles, count and order. The request travels with the
send attempt. Chat history, default delegation and Studio permissions stay
unchanged. See [native delegation](../../experiments/agent-integration/LESSON_CHAT.md#native-delegation).

## 2026-12-26 · Scientific calculator on the board

Store only the native rectangle with `surfaceKind: "calculator-widget"`.
Each teacher runtime owns its keys, mode, sound, Ans and display until
removal or lesson reload. Local Room sends ordered keys against the current
carrier lifetime. Reloading Room resumes from the teacher snapshot. Only the
pressing window plays feedback. The original artwork is clipped in CSS.
The bundled evaluator loads on demand and needs no external services.

## 2026-12-26 · Evaluate skill discovery outside the app

Use an opt-in CLI suite with paired requests, negative controls and offline
regrading. Keep observable file evidence separate from content checks and
live studio outcomes. No routing or telemetry is added to the teacher app.

## 2026-12-26 · Load specialist guidance by task

Keep the four Kit skill names stable for native discovery. Link media, playback
and stylesheet details from the relevant skill to the existing contracts.
Keep current print evidence for both roles, confirmed writes and actual UI
checks mandatory. Group related UI edits when their states can be checked
together. The onboarding file map stays in the development checkout.

## 2026-12-26 · Choose a sign-in method in teacher settings

Start sign-in only after the teacher chooses browser or device code. The local
QR encodes only the validated OpenAI URL. Keep the one-time code separate
and remove it with the attempt. Practice mode exposes neither login method.

## 2026-12-26 · Continue after an acknowledged teacher stop

Preserve the validated native checkpoint after an explicit teacher interrupt
confirmed by Codex. Keep the local turn interrupted and the recovery files
intact. Resume checks the same account and source proofs. Late cancellation
during a save still discards that checkpoint.

## 2026-12-26 · Let the lesson model delegate

Replace the optional review switch and custom reviewer with native single-level
delegation on managed lesson threads. Parent-only Studio dispatch preserves
teacher approvals. Native agents share writable scratch. A fresh context can
test hearing without inheriting the key. Link [optional examples](../agent-examples/SUBAGENTS.md)
from the managed prompt. Keep listening mechanics in the
[dialogue guide](../agent-examples/dialogue/GUIDE.md).
See [runtime and accounting](../../experiments/agent-integration/LESSON_CHAT.md#native-delegation).

## 2026-12-26 · Reuse confirmed canvas results in Code Mode

Keep inspect_canvas and view_canvas in materials. Access to the board alone
does not authorize imagePath or soleImage. Resolve the requested image through
the material read checks. Keep edit_canvas and undo_canvas in canvas, with
an object-valued command for edits. Preserve selectedIds, selectionOnly,
created and replaced in their respective state and result payloads. Let Codex
group reads and continue from a confirmed revision without requiring another
inspection after each save. Keep clip commits independent and recheck when
the session, revision or outcome is uncertain. No host-side task sequence.

## 2026-12-26 · Preserve unaffected idle threads

Use the existing per-lesson source IDs when removing an unseen context file
from an idle navigation session. Keep broader invalidation during a turn.
Codex owns caching. A cache hit never establishes access or continuity.

## 2026-12-26 · Keep teaching guidance discoverable through Codex

Use the verified native skill catalogue on start and resume. Avoid repeating
the Kit path or tool recipes in thread instructions. Keep format defaults,
access boundaries and reporting there. Put codec details in the media guide
and image editing guidance on the tool. Worksheet print and proof validation
remain deterministic host responsibilities regardless of which skills run.

## 2026-12-26 · Open worksheet work phases only for handoff

Codex chooses the authoring sequence. Keep Kit discovery and proof guidance
on their tools. Remove the model-operated worksheet start step and the
turn-wide work phase. Only the requested archive or placement operation
opens a write phase. Pass approved target, session, revision and verification
directly to that operation. Private drafts, targeted revisions, explicit
review, source rights and external CLI work phases keep their existing scope.

## 2026-12-26 · Optional image on board inspection

Allow one explicitly named image or an opt-in sole image with a board read. Share the
material read, grant and provenance path. Do not retain bytes or access
decisions between requests. The existing revision guard handles concurrent
board changes while the image is read.

## 2026-12-26 · Optional early board edits

Expose interactive viewport dimensions with existing material entries. Encourage
reuse within the turn without caching authorization, images or live state.
Keep timing and batch boundaries with the model. Reuse teacher activity,
material previews and scene commits. Only indicate a pending native target
after a delay, with no draft scene, persistent mark or Room update.

## 2026-12-26 · Teacher feedback and read latency

Run context, resolution, search and material listing through the teaching
command module in process with cancellation and the same session and archive
checks. Keep mutation dispatch separate. Reuse material paths from authorized
board inspection. Report board activity in the selected conversation and
highlight applied changes only in the teacher DOM. Keep persistence receipts
independent of transient UI feedback.

## 2026-12-26 · Native board feedback and groups

Compute bounded layout hints from the live scene. Keep measured text, viewport
and optional visual details separate from persisted data. Move and group
explicit drawing sets via engine group IDs and existing history. For chat,
read current session metadata directly and preflight with the shared parser.
Keep the verified CLI dispatch, permission checks and mutation receipts.

## 2026-12-26 · Native whiteboard edits

Expose edit and undo in the deferred canvas namespace. Resolve earlier drawing
keys inside the validated draft. Native labels and arrow bindings persist as
engine relationships. Agent and Room transforms include dependent changes in
the same history entry. Keep clip commands, source access, confirmations and
worksheet proofs on their existing paths.
A single image or HTML placement accepts optional proportional bounds. Prepare
its annotation group before committing so setup cannot invalidate agent undo.
Preserve deleted history entries when switching eraser modes to avoid saving
a scene change on a subsequent selection.

## 2026-12-26 · Reuse resolved lesson targets and canvas receipts

Defer live lesson status to the native sources namespace. Expose search
provenance, navigation receipts and object and clip bounds for Code Mode.
Use the active ID check after target resolution. Reuse that resolution for
canvas reads, retaining source authorization and post-read verification.
An edit receipt describes its own commit only when the revisions match.

## 2026-12-26 · Let Codex select visual results

Studio owns the output schemas for archive and visual tools. Give Code
Mode ordered image URLs separate from metadata or text, including for
canvas captures. Remove the worksheet-only schema and canvas string
splitting instructions. Drop the search digest cache that hid excerpts
on repeated queries. Only the agent knows which results it displayed.
Source verification, thread binding and media permissions remain in force.

## 2026-12-26 · Reuse pending worksheet proofs

Codex keeps earlier images in the thread. Send only changed previews on
correction and keep every verified view available on request. Reuse an
identical pending pair only after verifying its sources and proof files.
The host derives revision placement from an explicitly selected and
verified archive source. Drop the model-supplied staging flag. Archive
versions, teacher approval and canvas replacement checks stay in force.

## 2026-12-26 · Load lesson tools and examples on demand

Keep lesson state, grants and verified skill discovery at the start of the
thread. Keep material search and reading directly callable to avoid two
extra discovery steps on a common path. Delegate archive navigation, Kit
and canvas tool discovery to Codex. The existing
Kit overview replaces the eager sample of reference rows. Archive reads may
need an extra lookup, so compare whole turns as well as first requests.
The host continues to check access on every operation.
[Thread contract](../../experiments/agent-integration/LESSON_CHAT.md#native-context-and-tools-codex-01800).

## 2026-12-26 · Worksheet evidence in Code Mode

Keep verification, permissions and immutable proof versions in Tafelraum.
Send reports and image URLs separately to Code Mode so the native image
helper can show the checked views without printing encoded data. Prefer
the filled screen and blank print within the existing preview budget.
New inline worksheets need no explicit revision flag or authored manifest.
Staging describes the Kit page margins. The PDF gate reports measured
margins and targets while applying the same unrounded thresholds.
[Protocol](../../experiments/agent-integration/LESSON_CHAT.md#native-context-and-tools-codex-01800).

## 2026-12-26 · Native lesson chat context

Codex owns context deltas and specialist tool discovery. The host supplies
the complete current context each turn and checks permissions on every read
and write. Archive options and canvas commands are objects. The online browser
uses deferred discovery. Explicit worksheet proof reads always return
verified images, including repeat requests. Live QA binds to the current
connection and checks the selected model against the actual turn. Selected operations support structured
Code Mode results. Incompatible tool catalogues use the existing checked text
fallback once. [Contract and tests](../../experiments/agent-integration/LESSON_CHAT.md#native-context-and-tools-codex-01800).

## 2026-12-26 · Integrate the teacher shell and Jade controls

Keep the integrated dock and shared edge controls. Tool gestures and the active indicator follow selection. The central eye owns `^`. Jade replaces the earlier cover finishes. Restore bound covers from the target ID and local geometry. Keep native opaque contours for projection fallback. Lesson notes retain the private storage boundary. Material revisions continue to use `material.replaceElementId`.

## 2026-12-26 · Preserve sources and intent across speech revisions

The assistant reconciles fixed facts, dependent answers and delivery before
recording. The host scopes recent text sources to the conversation and
recipient, distinguishes declined recording from failure and keeps the
audio edit local when only timing changes. Use listening alongside timing
and transcript checks. The teacher decides unresolved content conflicts.

## 2026-12-26 · Stage Live speech and local audio revisions

The assistant selects delivery and teaching content. The trusted media host
bounds Live sessions and checks transcript fidelity. Existing Realtime voices
remain available for older material. Local timing edits and replacement use
workspace snapshots and produce a new WAV. Onboarding and the standalone
CLI retain their existing speech paths.

## 2026-12-26 · Overlap the destination board request with editor mount

Start one GET at the accepted lesson switch after source persistence and all final checks. App hands the request to the next CanvasSurface through its initial data path. Consume it once for the same lesson and known revision only. A changed revision during startup or decoding requires a fresh read, including for a prepared 404. Only the normal load path can adopt a revision after its startup checks. Keep the IndexedDB read at editor initialization so a pending draft is checked as late as before. No speculative fetch on hover, no snapshot reuse and no change to the write protocol.

## 2026-12-26 · Reuse board JSON validation by content revision

A successful board read or verified write establishes JSON validity for one SHA-256 revision per archive middleware. A different digest requires parsing the previous bytes unless they equal the newly serialized JSON. Keep the existing request preconditions, material removals, history, atomic replacement and readback. This is a validation hint only. Never reuse a snapshot, acknowledgement or write permission based on it.

Keep full snapshots as the recovery and file contract. A future delta journal would need an ordered base revision, atomic replay of board and asset references, crash-safe compaction and comparison with full recovery after undo, deletions and failed writes. Worker parsing and a binary Rust read remain isolated experiments.

## 2026-12-26 · Keep decorative shadow ownership unchanged after interaction profiling

The Foundation 11 trials moved shadow state into a local layer and separately memoized individual shape shadows. Fewer surface renders did not reliably reduce input or frame delays. The individual component saved scripting during edits but added work when a moving camera changed most positions. Retain the current projection and clipping path. Revisit only with paired movement, camera and follow-up input measurements in the same scene, including the independent Room window.

## 2026-12-26 · Bound decoded image lifetime during placement

The preview borrows the bitmap only during the callback. Release it before reading the original bytes and on preview errors. This bounds ownership without changing archive data or claiming faster imports. Keep worker decode, overlapping PDF pages and a different IndexedDB representation experimental. Mac measurements showed later previews or inconsistent interaction times.

## 2026-12-26 · Keep local preview URLs through geometry updates

Moving an image can publish a fresh public scene with exactly the same projected Blobs. Preserve the list identity for the local preview in that case, without changing receiver acknowledgement or Room transfer. A list can span several revisions. Keep the last displayed public frame for the handoff to a new list, scoped to the mounted generation. This avoids URL churn. It does not merge camera rasters. Worker scan processing and WebGL sheet rendering remain separate experiments.

## 2026-12-26 · Reuse interior shadow filters on teacher resize

Keep viewport clipping for large or partially visible shapes. The half diagonal bounds a rotated shape, so unchanged geometry inside both viewports can reuse its full SVG filter. Use rounded renderer dimensions to preserve client-size clipping without reading layout per shape. This reduces repeated React and style work on shape boards. Paint time remains an open measurement. For WebKit pixel tests, pin the computed panel progress before capture and check geometry again afterwards. Playwright stylesheet synchronization can end a paused transition. Test live input separately.

## 2026-12-26 · Keep teacher overlays in the renderer’s viewport

A panel transition resizes the real canvas throughout the gesture. Use the renderer’s current viewport for local overlay coordinates. Reading a later DOM rectangle during the same change could force synchronous layout and mix two frames. Skip the text handle measurement when no text is selected. Avoid a second toolbar measurement when the unpaged dock still fits. A teacher stroke can begin one resize notification ahead of the renderer. For that stroke, map input using the moving container’s origin. Keep paging transitions, Room projection and document coordinates independent.

## 2026-12-26 · Preserve viewer rasters and protect follow-up edits

When a public scene is restored, fresh native identities can invalidate unrelated rasters. Compare the fully restored data within each viewer generation, ignoring only top-level import bookkeeping (`updated` and `versionNonce`). Keep version, order, coordinates, points, styles, bindings and local cover data significant. No new retained scene or change to the wire format.

On the teacher’s forwarded zoom, reuse the existing edit check at the 300 ms refresh. While an edit is active, retry at most four times at 80 ms intervals. Only the cache flag is reset. Other views, native wheel handling, presentation, persistence and history stay independent.

## 2026-12-26 · Separate preview and teacher raster refreshes

The embedded preview shares the editor thread. Refresh its rasters after 200 ms of quiet zoom, keeping the teacher and Room at 300 ms. This separates expensive redraws without scheduling camera movement. A pause of 200–300 ms can now trigger an extra preview pass. Retain the native first rasterization of newly visible elements. Skip offscreen decorative frames with 96 CSS px overscan and reuse unchanged image shadow lists across UI renders.

## 2026-12-26 · Limit work on unchanged scenes

Use the existing target index to select a temporary cover subset in scene order. Include duplicate and orphan covers. A queued repair must reread the entire current scene. Room compares numeric geometry, points and pressure samples directly, preserving exact native mutation detection and image metadata checks. Empty timer layers keep their positioning root and runtime subscription while releasing geometry listeners and observers. A running timer remains active even outside the viewport.

## 2026-12-26 · Isolate editor updates and save feedback

Archive and private note feedback update their own status component. Keep conflict resolution in the app. Excalidraw compares tool options by reference, so share static settings and preserve callback identity until dependencies change. Derive crop control visibility from local crop state even when the editor emits no change. Build an element index on first use within a single change and read media bounds within one collection only. Native edits can mutate elements in place and layout can change between calls. Keep the existing persistence, annotation and Room revision barriers.

In `room-canvas-host.ts`, sample the initial source before starting asynchronous projection if no inspection has run yet. Otherwise the first camera gesture can trigger a new full frame. Invalidate both projections and advance the scene version on editor replacement even within one lesson. Keep exact comparisons for in-place point edits and file replacements.

## 2026-12-25 · Tool changes and projected zoom

Keep palette dismissal and tool activation in the same click. The free Room camera may reuse raster data during zoom within one revision. Initial fits, target changes and clip geometry stay independent of the teacher's gesture timer. Refresh only the cache flag after motion. No camera messages or scene data are skipped.

## 2026-12-25 · Canvas camera work

Keep camera geometry live and compare only the values each layer displays. Never infer document stability from scene array identity. Forwarded wheel steps commit synchronously so a rapid reversal starts from the actual previous camera. Reset only the cache flag after 300 ms of silence. Discrete toolbar zoom stays sharp immediately. No snapshot or projection schema changes.

## 2026-12-25 · Cover finishes

New covers use translucent frosted glass. The teacher can switch to opaque or to animated pigment without changing the extent. Pigment uses scene or video pixels and falls back to frosted glass without WebGL2. Keep it unavailable on embedded HTML, its projected notes, and YouTube. Existing covers without a finish remain opaque. Reuse the native shape for editing and persistence, with clipped display effects in the teacher and local Room views. Use opaque fallback for PNG clipboard images and viewers without the effect. Both effects can reveal shapes or colors. Use opaque to hide answers.

Scale pigment density by displayed cover size, never by the count of visible covers. Preserve particle identities and flow coordinates across zoom levels. Retain the last complete crop behind newly clipped regions to prevent dark edges during navigation. Share up to seven idle draws per frame across visible covers and keep transition timing independent of that limit.

## 2026-12-25 · Personal 0.2.4

Combine the teacher frame refinements, archive and pen performance work, laser and Flitz onboarding. Room retries a failed local video start once, retains pending controls and reports persistent errors to the teacher. Keep queued Room edits on the existing shared path.

## 2026-12-25 · Welcome voice continuity

The [Flitz passage workflow](../../scripts/voiceover/README.md#welcome-flitz)
supersedes the provisional B+ welcome baseline. Keep the single-lesson UI,
35 local clips and cue-specific pauses. Compare full passages against a
fixed reference and check delivery by ear before reviewing metrics.

## 2026-12-25 · Laser trail stability

Teacher, preview and Room taper the same temporary path by sample age.
Keep smoothing in screen space behind the tip and assign spark positions
by stable sample sequence. Closing a loop must leave the older arc fading.
The laser hold browser test checks pixel coverage there. A narrow light core tapers faster than the body. Space drifting points by time and screen distance, only for the held comet and the spark style. Pointer transport,
clip bounds and saved content remain unchanged.

## 2026-12-24 · Pen preview and material overlays

Keep native freehand paths, all samples and pressure values. The sampler
replaces its tip for every accepted movement. Reuse an already rendered pen
preview on release only when the tip and scene element still match. Preserve
the withdrawal and reinsertion required for one undoable stroke. Marker
straightening stays separate. Skip cover constraints or shape membership
repair only when the corresponding covers or group IDs are absent.

Worksheet paths depend on projected ink geometry. Room can reuse each
transient element's local path across clipped materials and camera changes.
Apply current transforms on every paint and clear the last preview after
acknowledgement. Check pen-stroke.test.ts, canvas-formatting-browser-test.mjs
and room-ink-input-browser-test.mjs.

## 2026-12-24 · Initial canvas load and confirmed switches

Start the board request, material removal lookup and local draft read together
when the editor asks for its scene. Wait for the local record and removal
check before adopting a revision, handling a reset or offering recovery.
Cache the chosen archive scene directly in one completed transaction. Draft
updates and acknowledgements still read the current record in their write
transaction to protect newer edits.

On unmount, skip the extra draft and queued save only for a successfully
flushed snapshot with unchanged scene version and no scheduled edit. Track
snapshot identity weakly. A newer viewport, clip or HTML snapshot, an
in-place transform or a failed flush must retain the normal save path.
Keep the explicit save and all switch guards before opening the target.

## 2026-12-24 · Dense board writes

Use the same file bytes for the board revision guard and the atomic writer's
identity check. Validate changed previous JSON before replacing it. Identical
retries still require the matching revision and recovery still preserves the
previous file. Keep the existing indented UTF-8 representation and history
policy. After writing, compare the file bytes with the serialized scene before
acknowledging the revision. This avoids parsing every stroke again and rejects
a different valid scene as a conflict. See the dense board regression in
archive-server.test.mjs.

## 2026-12-24 · Class and lesson switches

Reuse the rendered archive after saving only if catalog and class definitions
still match by identity and no pending trash changes the target. Recheck
visibility before switching. Compute class deletion eligibility when its menu
is open. Memoize lesson rows by series and dates by list and locale. Event
handlers read current callbacks after each commit so a reused row can still
save the latest board. Avoid repeated writes of the same document language.

Use the shape toolbar's ResizeObserver for its initial size. A synchronous
read during canvas mount forced an extra layout of the archive in WebKit.
Keep live pointer measurements for dragging and docking. Measure class
selection until the list changes and lesson selection until the new canvas
pixels and enabled controls are both present.

## 2026-12-24 · Archive sidebar animation on large catalogs

The archive scrollport takes the remaining height of the flex column. Contain
its layout and reset inherited panel progress and derived widths at this
boundary. Otherwise WebKit updates styles throughout long lesson lists while
only the surrounding panels move. Preserve intrinsic row sizes, scroll range,
keyboard focus, inert state and the shared 280 ms transition. The panel test
in lesson-chat-shell.browser.mjs checks row styles at both endpoints and
mid-slide for both panels. Compare pointer clicks and keyboard activation
separately because only the latter transfers focus explicitly.

## 2026-12-24 · Archive, canvas and desktop performance

Integrate the applicable December 16–17 changes from 41a5e67, 5c9ea78,
2ccdc99, 2ebc890 and 15aab93 into the current teacher shell.

- The archive panel owns its open state and keyboard focus. Toggling it keeps
  the tree mounted. Native details use the viewport as a temporary animation
  limit, preserving the full scroll range and reduced motion. Reuse dates per
  UI language, compute sibling IDs on demand and index positions only within
  one catalog rebuild. Keep pending edits and save acknowledgements intact.
- Track zoom in React only for developer controls. Drag previews read the live
  camera. Share geometry reads, use the existing cover index and retain a
  raster by weak source identity and rendition ID until font invalidation.
  See the [camera fixture](../../scripts/BROWSER_TESTS.md#camera-stress-test).
- Only identical consecutive idle chat deltas can skip a render. Observe
  pending replies first. Cancel unused session release bodies. Retain the
  existing desktop shutdown order and reject new polls while draining.
- Check lesson files in groups of eight. Await every check and serialize
  repairs and history in catalog order. Load the optional chat runtime on
  demand. Poll for native child exit starting at 5 ms, keeping the eight-second
  grace period. No change to archive format or release channels.

## 2026-12-24 · Welcome B+ development baseline

Use the reviewed B+ edit for the eleven welcome chapters. Keep speech and effects separate, preserve internal gaps and retime actions against the edited words. The provisional [voiceover profile](../../scripts/voiceover/welcome-bplus-v1.json) prepares future requests offline. Both playback checks silence only their final output. No change to classroom speech services or other lessons.


## 2026-12-24 · Continuous narration experiment

The offline voiceover segmenter can preserve all samples between adjacent cues of one take. Reuse its timeline and renderer. Leave interactive pauses, shipped narration and the app speech provider unchanged until separate playback review.

## 2026-12-24 · Welcome playback and narration

Teacher and isolated guide share one style entry and button hover rules. Guide panels use feathered highlights. The voice workflow separates delivery notes from caption text and supports sample-preserving breath edits. The welcome revision uses existing audio with unchanged cue lengths. New Live takes require listening and timing review before acceptance.

## 2026-12-24 · 0.2.2 teacher frame and welcome

The teacher shell owns the responsive day/night frame, shared dock rails and lesson path. Dock previews do not persist a position until release. The single welcome tutorial drives the same UI with synthetic data. Existing voice clips and chapter timings are independent of frame rendering. The material placement exercise stays outside the shipped catalog. Clip history and reversible material replacement use the current lesson and its existing persistence guards.

## 2026-12-23 · Stable material handoff

Share caption space with progress and retain the same reply across
first persistence. Follow layout changes at the pinned end only. Respect
manual scrolling and reduced motion during the transition.

## 2026-12-23 · Teacher chat communication

Keep guidance for progress, material titles, final replies and warnings
in one developer prompt section shared by new and resumed threads.
The host still delivers complete messages without filtering.

## 2026-12-23 · Short material replies and topic titles

Use the first question for a local topic title on new conversations.
Guide concise handoffs at generation time. Preserve full replies and
independent warnings without clipping text or rewriting history.

## 2026-12-23 · Follow verified chat offers through worksheet checks and retries

Keep one inert slot for each verified visual offer plus one draft
per active category. HTML checks can precede both offers. Only categories go to the active chat. Hide brief proof steps
from the headline while keeping the history current. Left-align the
portrait column and centre captions within it. In the QA launcher, serve
private material links through the same read-only handler as the desktop.
## 2026-12-23 · On-demand archive text search

Use the visible catalogue, current source permissions and protected material
snapshots for `search_materials`. Keep queries out of diagnostic tool arguments.
Search and source checks apply reimport visibility without persisting restoration.
No background index, new model, archive migration or mandatory reference lookup.
The teacher still controls archive access and the write destination.
Include parent lesson titles in material matching and signal pagination
and repeated queries explicitly. Preserve fresh reads on retries because
both source content and access may have changed.

## 2026-12-23 · Simplify teacher chat replies and material previews

The active reply owns one expandable status below the provisional tile.
A result title replaces the status on completion. Offers and references
share spacing by layout. Touch shortcuts stay outside the preview.
The main agent receives concise teaching guidance on start and resume.
Keep the full generated answer, citations, review notices and warnings.

## 2026-12-23 · Combine chat progress and activity history

The active step and the host progress share one status line. The line
expands the existing short activity history when available. This changes
only the teacher view and preserves the live turn and archive formats.

## 2026-12-23 · Reserve one chat preview during material generation

A transient category on the visible live turn reserves the existing result
tile during creation and review. Workspace HTML checks can precede an offer.
Only authorized results can load a thumbnail or open a material. No new
archive fields or changes to the agent's tool contract.

## 2026-12-23 · Reserve chat preview geometry through decode

Live image generation and interactive material offers use typed activity
signals. No prompts, paths or private files are exposed. A released card
keeps one layout while its image loads and fades in. When dimensions are
unknown, contain the bitmap in a stable 16:10 frame. The workspace iframe
loads separately. See [Lesson Chat](../../experiments/agent-integration/LESSON_CHAT.md).

## 2026-12-23 · Direct conversation actions and manual overview order

Both chat lists target a row independently of the open conversation. Reuse
the existing revision-checked rename, bin, restore and purge operations.
The private conversation store accepts a complete permutation of visible
non-bin IDs under its lock. Keep ordering separate from activity, search
and conversation records. See [Lesson Chat](../../experiments/agent-integration/LESSON_CHAT.md).

## 2026-12-23 · Live material activity and preview continuity

The teacher chat derives a bounded disclosure from actual material calls and
the isolated review. It adds no stored turn fields or worker permissions.
Authorized HTML opens independently of its thumbnail. Use declared dimensions
until decode and keep the open exercise mounted when a revision arrives.
Only confirmed archive receipts get a title check. Board feedback still
depends on the scene. See [Lesson Chat](../../experiments/agent-integration/LESSON_CHAT.md).

## 2026-12-23 · Compact teacher hover feedback

Paint a small circular highlight inside teacher icon controls. Preserve
their touch areas and selected tool marker. Keep list highlights rectangular
and separate nested archive actions from the parent row's hover. No changes
to event routing, content, persistence or the classroom projection.

## 2026-12-23 · Teacher controls and chat draft updates

Use shared interaction timings for control states, menus and previews.
Keep geometry, keyboard focus and the canvas independent of feedback.
Subscribe the chat panel to draft values with React useSyncExternalStore.
The existing versioned write queue remains responsible for saving, retry,
send and exit. Material previews share the identity lookup for one in-flight
read. No new persisted state or dependencies.

## 2026-12-23 · Lesson chat · reading position and result controls

Reuse unchanged text replies while editing. Keep live result actions and
the running turn's announcement region current. Locate the reading position
by vertical message order, without measuring every preceding row. The
workspace overview and material preview may fade in for 140 ms when motion
is enabled. No changes to the canvas, stored conversations or export format.

## 2026-12-23 · Desktop · React und Symbole

React und React DOM laufen gemeinsam auf 19.3.1 mit passenden Typen.
Lucide React 1.96.0 und Fluent SVG Icons 1.1.348 übernehmen die bestehenden
Symbolrollen. Die beiden verwendeten Fluent-Dateien bleiben bytegleich.
Die Vorschau und der Druck verwenden weiterhin die bestehenden Renderer.

## 2026-12-23 · Tauri 2.13 desktop dependencies

Build the locked desktop graph with Rust 1.94 or later. The dialog plugin
uses the GTK generation required by Tauri 2.13. Keep the existing origins,
window labels, shared storage and keyboard configuration. The upstream
core defaults add external binary path resolution and tray icon/menu
operations. No new application command or profile is configured.

## 2026-12-23 · PDF import, formulas and agent PDF checks

PDF.js 6.5.438 uses the existing versioned worker and decoder paths.
Track all nine upstream notices including QuickJS. Keep the rendering
allowlist unchanged. The importer does not enable PDF scripting.
Mermaid uses the KaTeX 0.19.1 override. Agent PDF extraction and print
checks still invoke external Poppler tools on PATH, tested with 26.12.0.

## 2026-12-23 · Lesson browser and preview engines

Use Playwright 1.66.1 in the app, desktop chat and tests. Refresh both
Chromium and WebKit with `npm run test:browser:install` in the app.
The personal assistant needs the matching Chromium and headless shell.
Keep the previous browser cache available for unmodified desktop installs.

## 2026-12-23 · Desktop Node and web dependency security fixes

Keep Mac on Node 22.24.0 and Windows on 24.24.0 for their respective
platform baselines. Verify the official archives, binaries and licences
against the desktop pins. Vite 8.2.6 and the locked es-toolkit 1.54.0
address GHSA-p4f5-76q4-ffq7 and GHSA-mc5p-3gj7-h877 respectively.
## 2026-12-23 · HTML replacement and teacher undo

Distinguish a pure Room playback position from answers and game progress.
Offer the latest saved replacement's revision-bound undo directly on the
teacher canvas. Keep loss confirmation for incompatible responses even in
automatic preparation because another edit can invalidate that undo.

## 2026-12-23 · Stable Mac assistant settings across restarts

Keep device numbers for live file checks. For persisted archive search and
work mode, prefer inode and directory birth time to survive renumbering.
Import only exact legacy matches once, including a durable default on misses.
Keep the Keychain path stable and isolate unverifiable legacy scratch.

## 2026-12-23 · Additional AI review in lesson chat

Use a magnifying glass with a check mark and identify the read-only AI
in the tooltip. The author can skip review for simple recall. Material
handoffs still require the check. Label any late review as pending
incorporation so it cannot be confused with a revision.

## 2026-12-23 · Teacher-requested second opinion

Separate device permission from the sticky chat button. Keep the tool
catalogue stable across button changes. The teacher requests review,
the author chooses how to use it. A fresh read-only Codex worker can
inspect verified earlier results in the same conversation without creating
editable copies. Native V2 spawning inherits scratch write access. See
[lesson chat](../../experiments/agent-integration/LESSON_CHAT.md#decisions).

## 2026-12-23 · Codex 0.180.0 for lesson chat

Pin development and macOS chat staging to the same ARM64 package. An
isolated Astra 6.3 medium probe confirmed native delegation and independent
reads from a synthetic archive. The default chat remains single-agent.
See [thread boundaries](../../experiments/agent-integration/LESSON_CHAT.md#decisions).

## 2026-12-23 · Assistant review feedback

Keep review choices with the author. Repeated proof grids reuse the existing
proof ID for explicit replay after integrity checks. Shorter tool descriptions
leave recovery details to browser diagnostics. Tool schemas and access rules
stay unchanged.

## 2026-12-23 · Optional reference discovery

The verified index supplies a bounded catalogue for authoring. Related terms
expand curated rows only. A single optional search call returns up to four
reviewed first-page thumbnails, bundled with the Kit. No browser startup,
archive expansion or required example selection.

## 2026-12-22 · Optional teaching sources

The lesson assistant points to the read-only Kit. The existing Markdown
table drives both native browsing and compact reference search. Excerpts
use verified files and preview paths use the existing Kit browser contract.
Archive summaries project the authorised material listing for one lesson.
No background indexing, automatic reference reads or new access grants.

## 2026-12-19 · Archive alignment at browser zoom

Animate unitless `--archive-progress` and derive the archive offset and
toggle position from it. Registering the offset as a length applied native
WebKit page zoom twice. At 85% the 304px panel lost about 46px on its left.
Check 85%, 100% and 115% native page zoom with the panel open. CSS zoom
alone did not reproduce the fault.

## 2026-12-18 · Editable image paste during lesson changes

A lesson switch waits for the entire accepted paste, including the PNG
fingerprint check and native scene insertion, before saving the board.
Keep the original pointer location and native group, selection and undo
semantics. A failed asset write vetoes insertion and the waiting switch.
An unmatched PNG follows the regular file import path.

## 2026-12-22 · Optional material checks

Keep the existing blank A4 and package gates. The lesson assistant can
compare display sizes, test an expected outcome and inspect realistic answer
space on demand. Reuse verified page images for grids and crops. Scrolling
is an observation for the author. No additional review turn is mandatory.
See [lesson chat](../../experiments/agent-integration/LESSON_CHAT.md#worksheet-checks-and-handoff).

## 2026-12-16 · Device code sign-in for the Mac teacher assistant

Keep browser sign-in as the default. Offer Codex-managed device authorization
in the same isolated profile. A pending attempt must be cancelled explicitly
before switching methods. Both paths use the same user and workspace checks.
On a model catalogue timeout, recheck the recipient before one retry.
Report the packaged version to Codex. See [account continuity](../../experiments/agent-integration/LESSON_CHAT.md#chatgpt-account-continuity).

## 2026-12-17 · Chat actions across view changes

A pending answer belongs to its question, even while the teacher reads
another chat. Keep placement errors with the target lesson and follow only
the latest reference. Reconcile a newer draft observed during a local save
once the save acknowledgement arrives.

Scope model changes to their connection and pending file previews to the
view that requested them. Retire a rename form on conversation status
changes and prevent edits while its save is pending.

## 2026-12-17 · Turn receipts and material access

Keep the request fingerprint compatible across retries. Scope reopened
material and proof access to the active turn. Settle pending effects and
steering receipts in the conversation store for every terminal write,
including recovery. Retain the original receipt IDs and confirmed outcomes.

## 2026-12-17 · Chat request dispatch

Register POST handlers and connection requirements together. Offline fixtures
can omit the connection header for session-bound actions. Reject unknown actions
before reading the body. A closed response cancels a suggestion or preview.
Opening and adopting material keep their existing completion rules.

## 2026-12-17 · Tool cancellation and browser sources

Bind pending approvals to both the conversation turn and the individual
tool request. Preserve the link between an offered screenshot and its
source across subsequent citations and URL normalization. See the
[browser workflow](../../experiments/agent-integration/LESSON_CHAT.md#visible-online-browser-in-the-personal-mac-preview).

## 2026-12-17 · Desktop entry points and PDF decoder caching

Serve both teacher and Room HTML with `no-store` so they reference the current
build. PDF.js requests fixed decoder filenames. Include the installed PDF.js
version in their directory in development and production so an update bypasses
older immutable responses.

## 2026-12-17 · Archive copy and canvas gesture ownership

Closing settings or a dialog with Escape leaves a pending archive copy intact
even when focus has moved outside the popover. For rotation, cover grips,
text, covered material and annotation moves, discard interrupted previews
using the same window events as crop. A late release cannot commit the edit.

Apply the same rule to the text toolbar and projected media. Restore the
previous toolbar placement, including automatic placement. In the photo
editor and worksheet controls only the active pointer can finish or cancel
the current adjustment. Window blur rolls it back. A second touch during
image rotation leaves selection and rotation with the first pointer.

## 2026-12-17 · Keyboard dismissal and interrupted toolbar drags

Escape returns focus to the trigger when leaving settings or a keyboard-opened
archive menu. Keyboard copy actions also return focus to the initiating row.
Escape dismisses the class editor, then the class picker, then the pending
archive copy on separate key presses. Nested dialogs handle Escape first.

Only the matching pointer release commits a dock change. Window blur,
pointer cancellation and loss of capture discard the preview.

## 2026-12-17 · Preserve edits across canvas actions

List toggles keep each paragraph’s alignment and inline marks, including
pasted bullets with nonbreaking spaces. When moving a worksheet, include
covers attached to its notes by owner ID. Quick actions keep keyboard
activation inside the focused button. PDF import and preview share one
loading task lifecycle per request. No stored formats changed.

## 2026-12-17 · Keep material controls consistent across source changes

Resolve HTML package capabilities independently of the encoded entry name.
Use one pending print action for images and worksheets. Keep worksheet
styles off the teacher screen during top-level printing. Audio reloads
inherit the selected speed. Interrupted crop gestures discard their preview.
The stored scene and package formats are unchanged.

## 2026-12-17 · Recover Room input and hide drafts while waiting

Treat waiting as a separate presentation target even when it shares the
free viewport with the board. Keep unsaved notes within the same lesson.
Expire queued edits before applying them after a delay. A lost native
board contact cancels the gesture without synthesizing a release.
The Mac checks the original display again when a matching board returns.

## 2026-12-17 · Preserve Room edit boundaries

Build Room hit targets and rendered objects from the same snapshot. Carry
versions across undo and redo only where consecutive Room changes to that
object share a version. On gesture cancellation discard the local preview.
If macOS rejects a close and the window stays open, accept HTML player
commands and registrations again without resuming paused media.
See [Room input checks (German)](23_ROOM_CANVAS_INPUT_TEST.md).

## 2026-12-16 · Keep copy retries readable and publish complete uploads

Hold new lesson queues until catalogue publication. On failure, reverse this
attempt’s directory moves so a retry can read and edit the staged boards.
This covers handled errors within the running server. The archive format
is unchanged and there is no crash journal.

Stream uploads into hidden files before entering the shared material queue.
The first complete upload to enter the queue gets the available name.
Identical uploads reuse the stored spelling when the filesystem resolves an alias.

## 2026-12-16 · Scope catalogue retries to pending edits

Browser drafts and archive PUTs carry optional `catalogChanges` alongside
`trashChanges`. Merge by record and sibling order so retrying one rename
preserves unrelated confirmed changes. Legacy drafts still use full-record
merging. The on-disk catalogue format stays unchanged.

## 2026-12-16 · Share the native edit check across teacher, Room and agent

The eraser has no new scene element. Use the pressed button and active tool
to identify the gesture. Room defers incoming edits through its existing queue,
and the agent keeps its busy response. Material moves include both pasted and
later annotations even when initiated on a cover.

## 2026-12-16 · Preserve the previous board across recovery retries

Store the pending history request with the local draft in IndexedDB.
A reload after a failed recovery must still preserve the displaced board
even within the normal history interval. Clear the request on archive
acknowledgement. Existing drafts and the archive format remain compatible.

## 2026-12-16 · Recheck teacher decisions when a board save completes

A discard confirmation covers the exact unsaved HTML answers on each
sheet. Preserve class selections made while opening a lesson or deleting
the active class. Reinserting an archive item uses the pending placement
of the source board. Chat transfers still revalidate their target, and
a material reference expires when its panel closes or the lesson changes.

## 2026-12-16 · Keep accepted material placements on the source board

Files and confirmed links share one pending placement per board. A lesson
switch waits for it and the resulting board write. An unsubmitted link label
stays local to its lesson. Recheck presentation state after saving. Archive
copy completion publishes the catalogue without changing the selected class.

## 2026-12-16 · Interrupt chat before HTTP shutdown and guard update recovery

The desktop server starts chat shutdown before waiting for the open turn
response. Publish the temporary profile journal atomically to keep the next
login recoverable after a failed write. A Windows installer launch failure
keeps the save guard until the replacement server is ready for a reload or
recovery fails. The updater owns that reload and ignores late replies.

## 2026-12-16 · Coordinate desktop startup and shutdown

Check readiness against the live child before navigation. Include pending
chat attachments and draft writes in the native save handshake. Release
long polls before draining HTTP and stop the account process group on a
crash even when a helper holds stdout open.

## 2026-12-16 · Keep pending chat actions tied to their origin

ChatFiles owns file reads and preview cancellation. Enter accepts a
suggestion into the draft before a separate send. Unfinished answers belong to a single question and
stay in memory. Conflict actions remain disabled until the write settles.
These UI changes require no archive migration.

## 2026-12-16 · Reconcile drafts and delayed sends by conversation

Require a teacher choice before replacing a competing draft on retry.
A terminal turn record can acknowledge a delayed send only for the same
conversation and turn. Queue attachment reads independently per conversation.
The archive format and send permissions stay unchanged.

## 2026-12-16 · Keep rejected archive requests retryable

Studio and the archive share validation for dates, material names and order.
A failed final target check before dispatch can withdraw its own pending
receipt. Preserve the retry guard once a command has started, including
when its reply is lost. No stored receipt format changes.
See [recovery](../../experiments/agent-integration/LESSON_CHAT.md#local-records-and-recovery).

## 2026-12-16 · Bind studio operations to explicit targets

Keep required tool targets separate from the current lesson. Preserve an
existing link title on repeated import and use the package folder name in
pending archive receipts on every platform. If a confirmed worksheet pair
disappears, list alternatives for explicit selection. See [lesson tools](../../experiments/agent-integration/LESSON_CHAT.md#working-on-a-lesson).

## 2026-12-16 · Verify mixed recall and preserve interrupted results

Apply the same material identity check to selected history and tool reads.
A reimport cannot authorize an older reference at the same path. Check for
interruption again after the native save and decide which media to retain
before committing the final conversation record. No archive migration.

## 2026-12-16 · Invalidate pending context reads on removal

Access can change independently of the chat version. Check both before
returning a state snapshot and reject a pending download across revocation.
This prevents a removed file from remaining in a cached list or reaching
a preview after removal. Stored chat records are unchanged.

## 2026-12-16 · Recover a single PDF after a lost archive acknowledgement

Allow explicit recovery in the original lesson for a frozen PDF. Reuse an
identical archived file after checking the material location and file contents.
Keep worksheet pairs and other generic files outside this recovery path.

## 2026-12-16 · Concurrent catalog reads

A catalog save can replace `archive.json` while a board loads. If the file
identity or metadata changes mid-read, discard those bytes and open the
catalog once more with the same checks. A second change still fails.
Material reads and board revision checks are unchanged.

## 2026-12-15 · Browser downloads in 0.1.153

The assistant can use download controls and direct links for supported files,
including audio. A user can take over a tab for a site check and return it
to the assistant. Site restrictions can still prevent a download.

## 2026-12-15 · Optional teacher chat on Colleagues Mac

The fixed teacher app origin and channel select native chat, independently of
the updater. Colleagues keep their signed feed and own local accounts. No
personal provider, user profile or personal turn diagnostics ship. A standalone
file helper and on-demand Playwright installation remove developer dependencies.
Public and QA identities remain separate.


The public repository starts with an independently reviewed source snapshot. The local teacher canvas, Room Canvas, archive and agent kit are included. The [README](../../README.md) describes how to run this edition.

## 2026-12-15 · Worksheet revisions and independent archive destinations

Both agent entry points use the live teacher canvas to preserve compatible
answers and confirm potential loss before a source swap. No answer contents
enter the agent projection. Private chat materials track adoption per lesson
and can be restored after removal. A repeated canvas placement still asks.

## 2026-12-15 · Chat materials and drop destinations

A transfer to the lesson archive stops before canvas placement. Dropping
on the canvas resolves the archive entry first. Existing placements use
the same duplicate dialog as the material panel. New supported uploads
have private conversation snapshots, independent of generated results.
Name-only history remains readable without guessing an original file.

## 2026-12-15 · Responsive lesson chat

The client adapts typography, table layout, linked captions and completed
guidance to the reading context. Only overflowing simple tables stack.
Keep the original Markdown, verified destinations and conversation history
unchanged across panel sizes. One disclosure on the question groups accepted
guidance and file names. Draft uploads no longer offer lesson storage.
Existing lesson context remains accessible. Normalize legacy draft opt-ins
before sending. No new agent instructions or stored fields.

## 2026-12-15 · Image sources and worksheet reconstruction

Image-capable personal lesson threads enable native image generation
independently of the paid media adapter. Local image operations reuse
Poppler and isolated Chromium. Generated PNGs can be used as assets in
the same turn. Explicit offers take precedence over automatic previews.
The teaching skill links optional quality guidance. No new package type,
archive migration or required sequence of actions.

## 2026-12-15 · Combined browser actions

Account research applies the same permissions to single and grouped actions.
Check the full group before execution and revalidate each target at dispatch.
This removes the special case for filling a search field and pressing Enter.

## 2026-12-15 · Compact chat galleries and source links

Use the decoded page aspect ratio to narrow portrait cards independently
of caption length. Attach the browser offer ID to its source. Render each
verified destination once, with a unique-title fallback for older records.
Keep original answers intact. No archive migration or agent instructions.

## 2026-12-15 · Research in authorized account tabs

Combine the connection search grant with the explicit website option for
one task. Recognized research controls can act without repeated prompts.
Keep unknown actions on the confirmation path. Preserve references per
document and allow parallel reads and captures without changing the
selected tab. No website-specific recipes or persisted permissions.

## 2026-12-15 · Native live research in the lesson thread

The connection grant enables live search in the main thread. Retain the
isolated search tool for exact-question approval. Changing the tool set
invalidates incompatible runtime snapshots. Removing the grant interrupts
a running native assignment. Use the existing turn budget and verified
source events without a separate search deadline or source count.
Parallel public reading keeps interactive browser state separate.

## 2026-12-15 · One automatic public research grant

Expand the connection search switch to anonymous browser interactions
and temporary public file retrieval. Bind the expanded consent to
`research-v3`. Revoke in-flight work through the existing grant signal.
Account sessions, saved credentials and lesson writes stay separate.
A wide image keeps the reference row height with its full contents visible.

## 2026-12-15 · Browser research approvals

Separate permission to retrieve an observed public file from eligibility to
publish its link. Reuse identical PDF bytes within a turn. Check the first
click before prompting and reuse the optional navigation grant only for
ordinary links that still match their observed destination.

## 2026-12-15 · Portable browser actions for lesson research

Keep a single host-controlled Playwright tool with compact responses and
optional full reads. The lesson shell remains offline. Card overlays retain
their own references and need approval even with contextual labels.
Numbered maps are for navigation only. Public PDF and image transfers
use a separately approved credential-free request into scratch. No
platform-specific skill, additional browser service or CLI is required.

## 2026-12-15 · Uncropped image previews in chat

Use the existing page sizing in ChatPreview for screenshots and image outputs.
The browser supplies the intrinsic aspect ratio. Keep source bytes unchanged
and use the existing zoom dialog for detail on very long pages.

## 2026-12-15 · Optional website access across restarts

Keep private site sessions and logins separate from learning materials.
The Mac parent handles Keychain access through its existing child pipe.
Each origin and ChatGPT recipient has separate opt-in storage. Retain
navigation grants only for the current turn. Resolve document sources
and page references generically without platform-specific instructions.

## 2026-12-15 · Independent website access

The personal lesson assistant can combine visible browser controls with
existing tools. Reuse app addresses, approval prompts, private image offers
and source links. Keep web sessions scoped to the connected teacher and
separate from the offline package browser. No platform-specific workflow,
saved password store or archive schema change.

## 2026-12-15 · Video context for the lesson assistant

Expose independent transcript and local MP4 reads to Codex. Reuse chat
attachments, lesson context permissions, the workspace snapshot and model
image/audio capabilities. YouTube links identify provided transcripts.
Public source discovery remains a separate approved web search. No new
provider, automatic download, paid generation permission or archive format.

## 2026-12-14 · Worksheet styles and private turn diagnostics

Use [revision-checked stylesheet writes](47_TEACHING_AGENT.md#css-eines-arbeitsblatts-ändern)
for layout corrections to shared A4 packages. Preserve form and placement identities.
Keep [native turn diagnostics](../AGENT_DIAGNOSTICS.md) on the private exchange
so normal conversation retention applies. No additional transport or log service.

## 2026-12-14 · Teacher workspace during presentation

Keep conversation zoom local and open a single interactive preview beside
the existing chat. Open it directly from the shared chat thumbnails, with
larger tiles in the workspace. Reuse verified material snapshots and archive URLs.
The preview has no Room or canvas state bridge. Sending a chat message
preserves the open material. See the [workspace contract](../../experiments/agent-integration/LESSON_CHAT.md#full-screen-workspace).
## 2026-12-14 · Room board permissions on macOS

Only a failed board connection with denied Input Monitoring triggers the
teacher's modal once per Room session. The teacher can continue without
touch and reopen the dialog from the presentation menu. The display inventory scopes the
warning to the confirmed Room channel. Only the teacher can open the fixed
Settings destination. Mirroring and classroom projection remain unchanged.
See [Room input checks (German)](23_ROOM_CANVAS_INPUT_TEST.md).

## 2026-12-13 · Optional observations for classroom media

The isolated chat browser observes early script and resource failures.
Authors can wait for visible content, preview another viewport and sample
standard explanation scenes with the shared developer sampler. The model
chooses the checks. Live projection is unchanged. The dialogue guide covers
quiet intervals masked by background audio.

## 2026-12-13 · Tool feedback and partial media recovery

A completed response may include incomplete speech batches. Keep their verified
private segments with the existing access checks. Report available paths and
uncertain sends separately. Media validation identifies the input to fix.
Manual search distinguishes denied or missing results from completed ones.
Browser actions preserve earlier observations on selector failures and count
uncaught frame errors without forwarding exception text. Run statistics use
turn-local argument digests to distinguish different media calls.

## 2026-12-13 · Native image guidance

The lesson sandbox can read the bundled Codex imagegen guide and its two
prompting references when the native image tool is available. The runtime
owns the guides. Tafelraum keeps image approval, reference snapshots and
workspace delivery in `generate_image`. Empty and omitted reference lists
describe the same request.

## 2026-12-13 · Agent Kit navigation and media scopes

Kit search exposes sizes and supported readers. Full reads keep the existing
byte limit and identify files that can be read separately. The optional
[dialogue guide](../agent-examples/dialogue/GUIDE.md) leaves narration and
other speech tasks independent. Local timing is available even without model
listening. One connection-scoped media grant supports either native images
alone or images plus paid speech. Only the combined mode requires a speech key.

## 2026-12-13 · Optional speech timing

`measure_speech` shares the protected listening decoder and returns local
timing data for a mix or a passage. The agent can compare revisions by
sound and measurement in any order. The classroom ranges in the
[media guide](../agent-examples/dialogue/GUIDE.md) describe the
teacher’s Year 9/10 reference E. Group needs and requested pace take
priority. The ranges are never acceptance tests or automatic edits.

## 2026-12-13 · Dialogue reference

The kit includes [one synthetic dialogue and its edit history](../agent-examples/dialogue/README.md)
as one verified group. Two excerpts compare edits. Listening is optional.
Only replacement accepts an intact older kit without the group.

## 2026-12-13 · Local dialogue repairs

Compare local tempo edits for isolated rushing. For a paid alternative
with media automation, [retake one original line](../../experiments/agent-integration/LESSON_CHAT.md#media-in-the-personal-mac-integration)
within the same turn using a verified partner cue. Keep both versions.
No persistent voice sessions, automatic retries or new manual grants.

## 2026-12-13 · Multi-turn direction

In dialogue mode, combine scene, speaker and turn notes for approval and
synthesis. Keep profiles local to the batch. Independent speech retains
its existing override rules. The [dialogue guide](../agent-examples/dialogue/GUIDE.md)
asks for turn-specific cues at pivotal reactions and separate checks for
clarity and timing. Compare local cuts by ear, allowing for the time a character
needs to understand new information and form a response. Try more room
at a surprise or decision. The agent chooses timing in context without
fixed durations and decides whether to keep an edit. The material skill
names the exact Markdown headings so a local search reaches the full
guide. Review the rhythm across turns as well as individual transitions.
Direct articulation within phrases through the existing scene and turn
notes. Listen for bursts separately from pause timing. Keep playback
speed, independent narration and approval rules unchanged.

## 2026-12-13 · Optional dialogue in speech batches

Extend the existing speech tool with per-voice sessions and partner audio
inside one approved batch. Keep isolated takes as the default. The agent
chooses the script and local edit using the [dialogue guide](../agent-examples/dialogue/GUIDE.md).
Keep the existing per-take checks, receipts and recovery path.
Guide the agent to judge exchanges in the mix by ear and recheck local
edits. Timing remains a creative choice without preset gaps or automatic
regeneration.

## 2026-12-13 · Native images and directed dialogue

Use one approved native Codex thread per image, with optional frozen
references. Keep generation off in the main chat and search threads.
Never fall back to a billable image API. Speech uses GPT-Realtime-2.1
with a default voice and optional delivery notes, overridable per line.
Preserve separate WAVs, transcript checks and per-take receipts.
See [media tools](../agent-examples/MEDIEN.md#media-tools-in-the-tafelraum-assistant).
## 2026-12-14 · Integrated teacher toolbar

The teacher workspace reserves 60 CSS pixels along one edge for tools, insertions,
pointer, clip capture, find content, lesson notes and history. Room controls stay
in the header. Bottom is the default. Keep the saved
edge and apply drag changes on release. Hiding the toolbar restores the space.
Two dividers separate tools, insertions and canvas commands. The active indicator
faces the canvas. ToolbarTooltip uses accessible names and existing shortcuts
after 400 ms of hover or keyboard focus. Touch skips the hint. Scroll the strip
when space is limited and keep palettes outside its clip. Room Canvas retains
its floating toolbar. The shell browser test covers all edges with both panels
open, paging, visibility and persistence in Chromium and WebKit.

## 2026-12-14 · Coordinated teacher side panels

The teacher shell animates `--archive-progress` and `--lesson-chat-progress`
with the same 200 ms easing. The canvas and toolbar read the current offsets
directly. Keep the conversation at its expanded width during the slide and
make it inert immediately on collapse. Manual resizing stays direct and
the existing reduced-motion rule applies. After the web build, run
`node lesson-chat-shell.browser.mjs` in the app directory.

## 2026-12-14 · Move a canvas selection from a worksheet

In the selection tool, dragging an already selected worksheet, full cover
or media surface moves the whole selection by the same scene offset.
A single sheet still owns its annotations. Dragging an individual note
remains possible when only its own bundle is selected. Partial cover grips
retain their adjustment gesture.

Keep native drags in the engine. For overlays, extend the material bundle
once at pointer-down in `material-bundle-drag.ts`. Use the same members
for preview, cancellation and one undo step. No permanent group or new
archive field is created. Check with `npm run test:canvas-formatting-browser`.
## 2026-12-14 · ChatGPT and Media API

Settings groups ChatGPT, agent permissions and Media API under **Teaching assistant**.
The integrated lesson assistant signs in through Codex. Remove the external
agent setup dialog and its generated prompt. The verified kit still provides
runtime metadata and the teaching tools. Media API manages the existing
OpenAI key separately. Provider selection and Keychain identities are unchanged.
The material fingerprint changed only for the updated runtime path instructions
in `docs/agent-video/FORMAT.md`.

## 2026-12-14 · Lesson material ownership

Catalog saves give each new lesson its own material folder. Copies do not
inherit a series material path. Existing assignments remain readable without
migration. The deletion dialog names the lesson archive and counts placements
on its board. Only a legacy shared entry needs the wider warning.

## 2026-12-14 · Teacher confirmation for archive removal

A lesson agent can open the existing material removal dialog for one item.
Only the teacher can commit removal, even in prepare mode. Canvas placement
removal stays independent. See [archive removal](../../experiments/agent-integration/LESSON_CHAT.md#requesting-archive-removal).

## 2026-12-14 · Archive finished files independently

Expose the existing single-file importer as `archive_file` for supported
workspace files, including edits and mixes. Keep the approved snapshot
through import and return the material path without a board write.
See [individual files](../../experiments/agent-integration/LESSON_CHAT.md#archiving-individual-files).

## 2026-12-14 · Independent worksheet archiving

Expose the existing archive-only handoff as `archive_worksheet`. A checked
pair can become lesson material without committing a canvas change. Keep
the combined placement tool for requests that include arrangement.
See [worksheet handoff](../../experiments/agent-integration/LESSON_CHAT.md#saving-checked-worksheets).

## 2026-12-13 · Archive access governs assistant reads

Use **Archiv durchsuchen** for reads outside the starting scope. Skip
unavailable sources without prompting. Keep imported text teacher-selected,
recheck access on revocation and keep write, web and paid media controls
independent. See [personal host boundaries](../../experiments/agent-integration/LESSON_CHAT.md#personal-host-boundaries).

## 2026-12-13 · One Codex account and separate QA resources

The teacher chooses an account in Codex. The UI shows its email when
available. A fresh connection ID rejects stale requests. The verified
user and workspace identify the recipient of private records. Start and resume with the `tafelraum_lesson` sandbox.
The old profile name is still used by the local test provider. Only QA
ships seeded lessons and the fixed worksheet rehearsal. Keep native
tool selection and the sandbox self-check in the personal host.
[Runtime boundaries](../../experiments/agent-integration/LESSON_CHAT.md#chatgpt-account-continuity).

## 2026-12-13 · Optional next-message suggestions

Use a single native `thread/sample` for eligible completed lesson turns.
Use the host's current local turn ID to withdraw stale suggestions on
source changes, even when the transcript is unchanged. Cancel pending
samples on revocation and check access before dispatch and delivery.
Keep the suggestion out of history and the draft until acceptance. The
first Enter accepts, a separate Enter sends. Never substitute a full
agent turn if sampling is unavailable. See [composer suggestions](../../experiments/agent-integration/LESSON_CHAT.md#composer-suggestions).

## 2026-12-13 · Lesson chat permissions and recovery

Apply the selected work mode to authorized context saves and imports.
Keep archive, media and web permissions independent. Preserve the search
grant on model changes and require native search evidence from the selected
model. Allow Codex to retry streams after repeatable local lookups. Stop
after possible side effects to avoid duplicate charges or edits.
See [lesson chat](../../experiments/agent-integration/LESSON_CHAT.md).

## 2026-12-13 · Native sign-in and local media capabilities

Use the Codex App Server for all live lesson chat sessions. The personal
Mac profile uses a dedicated system keychain binding. QA uses temporary
credentials or a local test peer. Package the scripted model only in QA.
Keep the independent sandbox self-check in the personal runtime.
Remove the older grant exchange, model
relay, audio substitution and stored account selection. Revalidate account,
workspace and sources on resume. Existing protected results retain their
original recipient. Use the existing FFmpeg sandbox for MP3 encoding.
Expose local QR creation and decoding to the studio, including authorized
worksheet proofs. [Examples](../agent-examples/MEDIEN.md).

## 2026-12-13 · Media capabilities in composed results

Check embedded MP4 sound in verified interactive packages when no standalone
audio asset is present. Use the same stream check as for a video offer and
keep previews if detection times out. The original WAV/M4A output limit
was superseded by [bundled MP3 encoding](#2026-12-13--native-sign-in-and-local-media-capabilities). [Media workflow](../../experiments/agent-integration/LESSON_CHAT.md#optional-native-listening).

## 2026-12-13 · Managed Codex login in personal Mac lesson chat

Historical design. [Native sign-in](#2026-12-13--native-sign-in-and-local-media-capabilities)
replaced ephemeral personal login and removed the QA OAuth and relay paths.

Use one ephemeral Codex login per connection with a separate sandbox for each
conversation. Keep only the verified thread rollout in the archive. Recheck
the user, workspace and source permissions before resuming. Use a separate
restricted native thread for approved web queries. Keep paid media behind
existing approvals. Count fresh usage after resume. The plan transport,
audio substitution and OAuth callback remain confined to the synthetic QA
preview. [Lifecycle and migration](../../experiments/agent-integration/LESSON_CHAT.md#chatgpt-account-continuity).

## 2026-12-13 · Shared media handoff and native listening

Use the existing private offer, working copy and adoption receipt for media.
Allow explicit reconciliation of uncertain image, video, audio and digital
package imports. Preserve a lone generation as a usable result. Keep sampling
independent of paid production and placement. Bind rejected tool calls to the
checked native thread so resume does not replay rejected audio. A local
fixture proves transport behavior only. See [lesson chat](../../experiments/agent-integration/LESSON_CHAT.md#optional-native-listening).

## 2026-12-13 · Narrated HTML in lesson chat

Use the verified package inventory to group confirmed speech previews under
a completed interactive offer with audio. Preserve warnings and interrupted
results. A rejected listening request now supplies a bounded status and known
error code to the same turn. Keep raw provider messages out of model context.
See [lesson chat](../../experiments/agent-integration/LESSON_CHAT.md).

## 2026-12-13 · Recover audio placement from a private offer

Keep the final player and speech warnings visible across an unconfirmed drop.
A new placement gesture in the original lesson reconciles the frozen file
with the archive before importing. The host owns recovery and the teacher
canvas owns placement. No model replay. See [lesson chat](../../experiments/agent-integration/LESSON_CHAT.md).

## 2026-12-13 · Optional media commands in Mac chat previews

Bundle FFmpeg and ffprobe for model-selected local editing through the
existing sandboxed shell. Keep tool choice, synthesis and listening independent.
The build carries the pinned source, licence and recipe. See the
[package checks](../RELEASE_MATRIX.md#mac-teacher-chat).

## 2026-12-13 · Keep video playback and listening independent

A generated film can be complete even when a model listening check fails.
The plan transport can continue a rejected tool audio request once with an
explicit unavailable result. Never repeat synthesis. Chat media and offline
film checks now use the archive byte-range parser for accurate seeking.
See [listening limits](../../experiments/agent-integration/LESSON_CHAT.md#optional-native-listening).

## 2026-12-13 · Recover interrupted media work

Use the existing private material store for verified generated PNGs and WAVs.
Internal checkpoints do not consume the five explicit offers. Keep them on
interruption, replace them with matching offers and release unused checkpoints
after a successful turn. The host can mark expired receipts unavailable and
record a local failure category without retaining provider text.

## 2026-12-13 · Show adopted images once

A confirmed image with a linked archive reference replaces its generation
preview in the same reply. Keep the receipt in the conversation for history
and retain the standalone preview when there is no linked result.

## 2026-12-13 · Separate attachments and permissions

The composer gives the file picker and the permissions shortcut independent
buttons. Keep the shield next to the plus button and retain the same rights
dialog and keyboard focus restoration during a task.

## 2026-12-13 · Locate identical material copies

The material list compares visible images, audio, video and PDFs with equal
MIME type and byte length using SHA-256. A bounded server cache tracks file
versions. Only a relative path to the first identical entry is returned.
Chat and drawer can locate a placed copy without a migration. Keep archive
paths authoritative for changes, removal and placement. Links and HTML
packages retain their own identities.

## 2026-12-12 · Transparent worksheet illustrations

The existing image request can ask for a transparent PNG. The host checks
decoded pixels and reports the result separately from billing success.
Keep the original file, model, quality and approval limits. A failed
cutout check does not authorize another charge. Stage local assets with
the complete worksheet pair.

## 2026-12-12 · Single-agent lesson chat

Use `agents.enabled=false` on Codex 0.177.3. Native V2 delegation was
advertised despite the earlier flag and failed over the ChatGPT plan.
Keep native thread history, compaction and product permissions unchanged.

## 2026-12-08 · Web and media switches

Each switch grants access for the active connection. Web search has no
Tafelraum request quota. Automatic media has no estimated spending limit.
Keep native authorization, revocation and media protections against
duplicate or ambiguous dispatches. Show that provider charges may apply.

## 2026-12-08 · Chat stability

Draft autosave stays quiet and still surfaces write failures. Chat scrolling
follows the end while the reader is at the bottom, based on the visible layout.
In-memory renewal by the host was superseded by [Codex account
management](../../experiments/agent-integration/LESSON_CHAT.md#chatgpt-account-continuity).

## 2026-12-08 · Editable material and revision

Keep the worksheet and its answer key as separate HTML packages. Compact
authoring and complete folders share the same checks, temporary print PDF
and version-bound page images. Teachers can use a checked pair before native
print sign-off. The model reviews the layout and chooses page count, examples
and corrections. A private offer is saved with its source rights before tool
success. A new revision starts with an authorized working copy and keeps the
original. Standalone PDFs use the existing PDF.js thumbnail renderer.

## 2026-12-08 · Mixed chat results

Use native selection for copying. Keep wide tables locally scrollable and
show compact previews with individual adoption controls. Only an identical
ready media offer can stand in for its generated preview. The private match
is optional for older results and grants no access to files.

## 2026-12-08 · Teacher workflow review

Keep pending questions reachable while reading earlier messages. Preserve
unsent steering text within its connection and assignment. Group offers by
their active destination and keep each adoption explicit. Project the saved
material position into the currently usable board without moving the docks
or changing the stored preference.

## 2026-12-08 · Teacher workspace

The personal chat rail is always available in builds with the service.
Connection, permissions and model choice remain separate. The composer
exposes shortcuts and optional system dictation. Preview tiles open results
directly. The canvas actions center within the remaining board. Moving the
material window overrides automatic placement in this local profile only.

## 2026-12-08 · Teacher chat navigation and results

The assistant header stays constant. Only a sidebar conversation needs the
back arrow. Replies show images and interactive materials inline, with
temporary sandboxed browser access for unadopted packages. Progress remains
live and local source dependencies stay in the host. Board writes follow
the global work mode without a per-message override.

## 2026-12-08 · Compact permissions and manual adjustment

Three presets and two editing switches use the existing work-mode operation.
Manual adjustment is a connection-scoped UI indicator. It carries no grant.
The archive and both external services keep their separate consent paths.

## 2026-12-08 · Start with an empty teacher view and select work targets

Navigation can start without a loaded board. In autonomous preparation with
collection access, the assistant can explicitly bind successive existing
lesson IDs. Browsing keeps the previous write scope. The teacher view must
confirm the destination before edits use its current revision.

## 2026-12-08 · Separate assistant work mode from source and service grants

The personal host binds ordinary writes to a work mode and lesson target.
It keeps revisions, source checks and service limits independent of the mode.
Live corrections use native steering. The most recent confirmed board job
can be reversed while the same teacher session and revision still own it.
The private capability expires in memory. See the [lesson chat contract](../../experiments/agent-integration/LESSON_CHAT.md#working-on-a-lesson).

## 2026-12-08 · Follow the confirmed external Room display on macOS

The explicit `room` mode of `RoomBoardDisplayUUID` follows a confirmed
external fullscreen target and pins its UUID for that session. Existing
UUIDs keep their fixed scope. Require one matching USB pointer across the
iSolution and Habilience profiles, independent of USB port or hub. The
operator chooses which screen faces the class. USB topology alone cannot
establish that pairing. See [Room input](23_ROOM_CANVAS_INPUT_TEST.md).

## 2026-12-08 · Editing the active board

Reuse the teacher's canvas batch, ink policy and undo history. Selection is
local view state. Explicit removal is limited to eligible ink and independent
objects. Placements remain protected until clips, dependent annotations and
HTML state can be restored together. See [Canvas agent](45_CANVAS_AGENT.md).

## 2026-12-07 · Personal assistant permissions and results

Keep automatic media and hosted search opt-in and connection-scoped. Native
gestures bind the requested limits. Only the host reserves units and handles
credentials. Archive reading remains a separate, recipient-bound decision.
Reuse verified exchanges automatically and retain offered results privately
until the teacher chooses a destination. See the [conversation contract](../../experiments/agent-integration/LESSON_CHAT.md).

## 2026-12-07 · Keep digital imports separate from printable pairs

A live research card passed the Kit checks but failed to start its archive
phase because the turn had already opened a worksheet phase. After import
approval, release only that turn's empty worksheet phase for the same lesson.
Keep checked pairs intact and retain the normal archive confirmation and
persistence checks.

## 2026-12-07 · Use hosted search within a Sol turn

The sign-in host verified a completed Sol 6.2 Responses web search with a
structured NASA citation. This model-specific relay was replaced by
[isolated native research](../../experiments/agent-integration/LESSON_CHAT.md#web-research-with-managed-codex)
using the selected model and verified search results.

## 2026-12-07 · Allow time for a native Keychain prompt

The first personal media trial reached macOS but expired while the teacher
was answering Keychain. Keep the short, single-use teacher gesture and
bound the subsequent Keychain wait separately for media. Recheck the
request before dispatch. No other protocol gains a longer approval window.

## 2026-12-07 · Separate media approval from model and archive access

Two optional personal Mac tools publish bounded PNG and WAV files for
local use. The native teacher channel binds a single action to the complete
image request or ordered speech batch. Each dispatch has a durable receipt.
Uncertain dispatches stop the batch. Realtime speech and the existing
HTML/SVG generator share the Kit WAV path. No new player, school backend
or research service is introduced. See [media boundaries](../../experiments/agent-integration/LESSON_CHAT.md#media-in-the-personal-mac-integration).

## 2026-12-07 · Share one assistant across teacher layouts

The overview, sidebar and full workspace share one conversation controller.
A revocable, profile-local read grant for the verified account and archive
permits cross-conversation retrieval and keeps a native thread across lesson
changes. Actual material reads carry content hashes from protected snapshots.
Imported histories remain on explicit selection. No persistent native thread,
new database, media provider or internet access is enabled.
See [host boundaries](../../experiments/agent-integration/LESSON_CHAT.md#personal-host-boundaries).

## 2026-12-07 · Give teacher conversations their own identity

The [optional teacher assistant](../../experiments/agent-integration/LESSON_CHAT.md)
stores conversations, drafts and turn receipts locally. V1 import is additive.
A view change cannot redirect a turn. An operation resolves its own target.
A teacher can select earlier exchanges when a new ephemeral thread needs them.
Native resume would also replay earlier sources, so it remains experimental.
The standard public and colleague delivery profiles remain unchanged.

## 2026-12-07 · Protect source access across navigation and account changes

The [optional Mac lesson chat](../../experiments/agent-integration/LESSON_CHAT.md)
keeps the sending conversation separate from the active teacher view and
the confirmed destination. A new login or revoked source retires the native
connection and its private workspace. The archive signals removals when
committed so an immediate restore cannot preserve the old thread. Shared
material listings check metadata handles. Host tools process protected
snapshots and keep private records outside the shell. The archive format
and public delivery profile stay unchanged.

## 2026-12-07 · Keep board input scoped to the Room window

AppKit sends display notifications when the teacher leaves fullscreen.
Recheck the confirmed Room window and display UUID on these events. Keep
an existing connection while they remain valid. Temporary loss of the
Room surface releases the device and retains the observers for recovery.
Closing Room or replacing its route cancels pending recovery.

## 2026-12-07 · Opt-in macOS Room board input pilot

Bind the tested board's absolute mouse interface to an explicitly selected
display only after Room confirms fullscreen. Deliver events to the Room
webview so the desk keeps its cursor and keyboard focus. The interface
also exposes board keys, so activation requires an explicit display UUID.
See the [hardware test and limitations](23_ROOM_CANVAS_INPUT_TEST.md).

## 2026-12-26 · Edge teacher toolbar

The teacher toolbar reserves its own workspace slot. The grip selects or drags
the dock side. Pointer, clip, cover, fit, notes and history share the strip.
The framed eye and `^` use the existing cover controls. Pressed state drives
the indicator, so motion can stop or be disabled without changing the tool.
Room controls, scene data and archive format remain independent.

## 2026-12-07 · Retry a rolled-back macOS Room fullscreen request

When Room reopens immediately after a fullscreen window closes, AppKit can
set and then clear the new window's fullscreen flag before the old Space
disappears. A Space change wakes the pending entry only after that rollback.
The window's own confirmation takes precedence. The existing single retry
checks visibility, target and fullscreen state together on the main thread.
The five-second deadline still covers transitions without a clear signal.

## 2026-12-06 · The Room waiting screen releases raster URLs

When the teacher sends a waiting frame, the next presentation sends its full
raster set. Room revokes its raster URLs after the viewer unmounts and the
waiting frame is still current. If a rapid switch supersedes that frame, the
latest frame can keep using the existing URLs. During continuous presentation
Excalidraw retains files and decoded images for the mounted viewer, including
images from earlier frames. Those references share the viewer's lifetime.

## 2026-12-06 · Room HTML scroll follows the projected frame

Teacher scroll updates carry the generation and revision of the latest sent
frame and only address its materials. Room accepts them as soon as it accepts
that frame, including before the rendering acknowledgement. Clip anchors and
independent scrolling in Room keep their existing behaviour.

## 2026-12-06 · Room reconnects when its window reloads

Reloading the Room document keeps its session and selected target. A fresh
receiver handshake resends assets and keeps Room pending until the receiver
confirms a new frame. The teacher detects popup closure with `Window.closed`
and uses native window lifecycle events on desktop.

## 2026-12-06 · Word materials use the PDF import

The shared desktop staging script supplies the web app, local archive server and
Agent Kit. The macOS adapter adds pinned Node and its licence. The Office converter
and its build dependency have been removed. The teacher client checks the whole
file selection before uploading. The material drawer shows PDF export guidance
beside device selection. A mixed PDF/DOCX drop shows the same guidance without
writing any files. For an existing lesson, the archive server gives direct DOCX
uploads HTTP 415, including lessons with legacy series-level storage. Earlier
Word PDFs keep their paths and saved canvas references. Their archived DOCX
companions require no migration. New mobile receivers offer photos and PDFs. The
encrypted capability and envelope still support older Mac receivers that
advertise Word conversion.

The local Public macOS ARM64 build at version `0.1.124` measured
884,791,515 → 164,999,794 bytes for the app bundle (81.35% smaller) and
319,884,347 → 69,317,393 bytes for the manual ZIP (78.33% smaller). The tested
commits were baseline `ccf373a7bc8a7b03d43c65e887810b75f9009e1c` and
candidate `a61f092e88c8d58301582a5c1ce2c44e5a4219d2`. Both used Ad-hoc
signing and warm dependency caches. Bundled-server, import and material checks
used synthetic data. Native UI startup, installation, updater artifacts,
Windows and network downloads were outside the measurement.
[Historical DOCX contract (German)](39_DOCX_IMPORT_TEST.md)

## 2026-12-05 · Shared source for Public and Colleagues

Both channels build the same product features from the public repository.
Their app identities, data locations, signatures and update feeds stay separate.
Private additions use external personal build copies. Room Canvas is the active
local presentation path and Remote Canvas is historical. Supported official
Mac builds offer the existing sentence and translation checks with explicit
teacher approval and channel-bound Keychain access. Connected agents have no
access to that key. These are development decisions. Published package and
installation receipts remain separate. [Distribution contract (German)](61_DISTRIBUTION_BOUNDARY.md)
and [desktop channels](65_DESKTOP_RELEASE_CHANNELS.md).

## 2026-12-05 · Local personal Mac update policy

The personal Mac build keeps the Colleagues app identity, origin and Keychain
selection with its updater disabled at build time. The native overview reports
that policy to the UI. Personal installation and official packaging validate
the embedded delivery record. [Desktop channels](65_DESKTOP_RELEASE_CHANNELS.md)

## 2026-12-05 · Material pipeline review

Compare the built material files as well as the approved sources. Share inventory, archive path checks and covered-frame input handling. Keep playback authority separate from the player timeline. [Checks and limitations](63_BUNDLED_AGENT_KIT.md#modulreview-05122026).

## 2026-12-05 · Shared media tools and import checks

The agent kit now pins digital starters, selected illustration support and optional speech generation. The authoring CLI defaults to local preview. Installation validates the staged package and rejects linked archive subdirectories. Browser acceptance remains necessary.

## 2026-12-05 · Animation techniques

The shared video kit includes five optional [SVG examples with review notes](../agent-video/animationstechniken/README.md). Each runs through the existing player and generator without additional runtime dependencies.

## 2026-12-05 · Embedded material acceptance

Examples are optional. Verify the actual capabilities inside Canvas and Room, including saved state. Fresh lessons and the installer share the archive path resolver. Explicit legacy series assignments remain protected.

## 2026-12-05 · Material production stays inside the local agent kit

Worksheets and narrated HTML explanations share the package validator and existing Room bridge. One reviewed material fingerprint spans both workflows. Desktop discovery checks the staged manifest against a separate server digest. [Contract 63](63_BUNDLED_AGENT_KIT.md) describes scope and checks. No provider, credentials, installation or release implied.

## Public documentation language

English is the working language for public guides. The [documentation index](../README.md) directs teachers and contributors to the English entry points. Detailed German implementation records keep stable paths, and teaching examples retain their classroom language.


## 2026-11-02 – separate official public and colleagues delivery

Public source contains the shared updater; its default build remains manual.
Official public Mac releases enable an independently signed GitHub update lane.
Public app identity/port/archive are separate from the unchanged colleagues lane.
Large public files are served by GitHub; fixed Beelink links remain entry points.
No silent full-archive migration or cross-edition updates. Operational rules and
verification contract: [65](65_DESKTOP_RELEASE_CHANNELS.md).


Native release follow-up: Public0.1.90 aligns the older public updater with
the full edition's shared confirmation, cached Update object and six-hour
background check. Public0.1.89 remains immutable. No unrelated canvas/agent
working changes are included.


## 2026-11-03 – smaller desktop package 0.1.91

Release based on the previous delivered edition, adding only pinned headless
Office resource selection, ZIP metadata/compression improvements and release
metadata. DOCX conversion code, fonts, dictionaries, archive format and updater
identity/key/endpoint remain unchanged. Verification: DOCX contract39.

## 2026-11-03 – Bound public canvas shadow rasterisation to the viewport

Safari/WebKit zoom stalls were isolated to the native shape SVG shadows, including with HTML, video and clip layers removed. The old -100%/300% filter region scaled with the entire zoomed shape. Shadow filters now use screen-space user units, intersect the rotated viewport with the shape, and retain 48px blur/offset support. Invisible shadows allocate no filter. No scene/persistence/agent/export format or new dependency. Four geometry tests, public typecheck/build, preview Room/reset tests and comparative WebKit/Chromium zoom measurements cover the change. This is a public source/hosted-preview correction; no native package or colleagues update is implied.

The direct worksheet-centred WebKit check showed that filter bounds alone were insufficient: SVG SourceAlpha still rasterised the oversized rectangle. Rectangle shadows now use the existing material CSS box-shadow path with matching blur/offset/opacity and rotation; ellipse/diamond shadows retain the bounded SVG path. The renderer test moves the pointer onto the worksheet before zooming, checks native card shadows and permits no filter when shadows are entirely offscreen. On the same 36-step Retina WebKit run, elapsed frame time fell from about9.3s to0.59s, with steady frames16–17ms. No global canvas prototype patches, browser sniffing, hidden materials or persistent changes.


## 2026-11-04 – open the hosted lesson directly

The README’s main live-demo link opened the original English lesson directly. The lesson guide remains optional inside the preview. This removes the extra entry step without changing demo state, material permissions or desktop releases.


## 2026-11-04 – audit all public demo entry links

The examples overview and its documentation template now use the same direct
lesson entry as the README. A repository-wide text audit found no
other public documentation links to the intermediate guide. The in-demo
Lesson guide remains optional help, not a demo entry point. No app build changed.


## Public Mac/Windows integration — 2026-11-04

One public source and app version now cover macOS Apple Silicon and Windows x64.
Native resource staging shares server/Agent Kit selection; platform adapters own
runtime, window/file opening and packaging. Windows remains without the guarded
macOS DOCX converter. No alternate archive or Room data model was introduced.

The optimised browser start uses the normal archive server; development reload
remains separate. Room coalesces cosmetic work and avoids canonical projection
during unfinished ink gestures; final canonical state and acknowledgements stay
authoritative. Windows namespace paths and bounded atomic-write retries preserve
the existing persistence contract.

Official Windows updates use the existing signed Public channel, with an explicit
owned-server handoff and recovery if installer execution fails. Disposable local
QA identities verified installation, preserved archive, real two-version update,
bad-signature rejection and failed-launch recovery. These tests precede final
common-commit artifact acceptance. No production key enters Windows/Actions.

[Release matrix](../RELEASE_MATRIX.md) defines version surfaces, both-platform
checks, immutable artifacts, docs and deliberately independent full/demo states.
CI checks Mac/Windows source and produces a bounded Windows installer receipt.
Node pins are platform-specific to retain macOS12 compatibility. Full edition,
its installed app and colleagues update channel are separate release decisions.

Final Windows validation additionally found ordinary-user directory-symlink
limitations in the source-snapshot helper and an incomplete synthetic platform
fixture. Directory junctions now follow the existing Windows pattern; file-link
security subtests skip only on actual Windows EPERM. The rest of their assertions
remain active. Full unit suites run in both CI jobs. The installer receipt creates
its parent output folder but still refuses replacement of an existing candidate.

Repository-only CI follow-up: the browser onboarding flow now waits for the exact
lesson's canvas session after reload/material refresh. A rendered HTML frame and
the teaching connection can precede canvas-port registration. One shared bounded
readiness helper replaces the two existing loops and the premature array access.
Chromium/WebKit reference flows pass; no runtime app or packaged kit change.

The settings browser fixture likewise uses the existing canvas/teaching broker
plugins, as the language fixture already does. Its generic optional-service
response is not a valid host-registration response and previously caused
`sessions/undefined/poll` requests, including intermittent WebKit teardown errors.
Keep the page-error assertion; correct the fixture instead of suppressing errors.
Focus/hover animation waits settle cancellation as well as completion, while
retaining the assertions on final computed styles. First-lesson and architecture
entry points now describe both published platforms rather than the earlier
Windows packaging plan.

## 10.11.2026 – Bildkopien zwischen Stunden lokal archivieren

Der native Paste konnte Bildbytes in der laufenden Ansicht anzeigen, speicherte
aber nur das Canvasobjekt mit der Provenienz der Quellstunde. Beim Reload fehlte
das stundenlokale Asset. Die editierbare Clipboardkopie kennt jetzt flüchtig
ihre Quellstunde. Vor dem stundenübergreifenden Einfügen bestätigt die App das
Original im Zielmaterial und alle referenzierten Rasterdateien im Zielassetpfad.
Die Canvasprovenienz verweist danach auf das Zielmaterial. Bei fehlender
Originalzuordnung dient das eingebettete Ausgangsraster als Materialdatei.
Die native Duplizierung behält Geometrie und Zuschnitt. Gleiche Stunde und
externe PNG-Zwischenablage folgen weiterhin D-194.

In Vollfassung und Public mit getrennten synthetischen Archiven in Chromium
und WebKit geprüft: externer PNG-Import, Kopie in derselben und in einer
anderen Stunde, Assetwrite-Fehler mit Wiederholung und Laden aus dem Archiv
ohne Browsercache. App-Tests und Webbuilds in beiden Entwicklungsquellen
bestanden. Die laufende Public-Vorschau bleibt auf ihrem bisherigen Stand.
Keine native Installation, kein Kollegenupdate und keine öffentliche Freigabe
aus dieser Änderung.


## 10 November 2026 – Shared desktop behavior in Public 0.1.95

The Public release source brings cross-lesson image paste, Room startup retry and
bounded hand panning, confirmed agent work phases, conflict recovery and the shared
A4 intake rule together. The Windows A4 preview, asynchronous WebView2 window
creation and Room render scheduler remain in the Public source. Mac and Windows
build from the same source commit. Existing worksheet packages stay readable.


## 12.11.2026 – HTML-Scrollstand in Room-Ausschnittclips

Beim Öffnen eines Ausschnittclips hält der Room-Host den aktuellen
Root-Scrollstand der HTML-Instanzen für das aktive Ziel. Im Raumfenster
bleibt die Textstelle beim Weiterscrollen der Lehrkraft sichtbar. Direktes
Scrollen im Raumfenster hat dort Vorrang. Das manuelle Verschieben oder
Ändern der Größe desselben Rahmens übernimmt die neue Geometrie und erhält
den Room-Scrollstand. Ein Zielwechsel erfasst die Startposition erneut.
Die Scrollposition bleibt flüchtig. Gemeinsame Formulareingaben laufen
weiterhin über die vorhandene Zustandsbrücke.

In persönlicher Vollfassung und öffentlichem Entwicklungscheckout mit
getrennten synthetischen Archiven in Chromium und WebKit geprüft.
[Room-Bedienung](../design/19_ROOM_CANVAS_PILOT_UI_BRIEF.md) und
[HTML-Vertrag](04_INTERAKTIVE_HTML_MATERIALIEN.md) beschreiben den Ablauf.


## 12.11.2026 – Sichtbare Clipbindung an scrollbares Material und Linkkontrast

Die Lehrkraft sieht den HTML-Ausschnittclip an der erfassten Textstelle.
Die vorhandene Scrollbrücke liefert die Root-Position für die Projektion
wie bei Markierungen. Der Rahmen scrollt aus der Materialansicht und beim
Zurückscrollen wieder hinein. Room Canvas hält die gespeicherte Aufnahme.
Direktes Ziehen oder Skalieren ändert den Ausschnitt. Die PDF-Bindung
arbeitet weiter pro gerasterter Seite, auch bei mehrseitigen Dokumenten.
Die Linkeingabe nutzt die zum Farbschema passende Oberfläche des Materialbereichs und
markiert Fokus über den Rahmen.

Chromium und WebKit in Vollfassung und öffentlichem Entwicklungscheckout
mit synthetischen Archiven geprüft. Enthalten sind echter Griffdrag,
unabhängiges Room-Scrollen, Reload, PDF-Seitenbewegung und Linkeingabe
ohne Textauswahl. Gemessener Textkontrast 12,77:1 hell und 14,38:1 dunkel.

## 30.11.2026 – Stiftkontur auf Material im Room Canvas

Persönliche und öffentliche Entwicklung verwenden auf HTML- und Videomaterial
dieselbe native Stiftkontur wie der Lehrer-Canvas. Auch die lokale Vorschau
beim Schreiben auf HTML verwendet die Kontur. Der Raumkanal leitet Punkte,
Druckwerte und Engine-Breite aus dem vorhandenen Stundenstrich ab.
Browserprüfung mit synthetischem HTML-Material in Chromium und WebKit:
Room-Geste bis zur Übernahme, identischer SVG-Pfad in beiden Ansichten.

## 30.11.2026 – Stiftvorrang und Scrollanker beim Zeichnen im Room Canvas

In beiden Entwicklungsvarianten übernimmt eine primäre Stiftspitze eine laufende
Fingergeste im Zeichenwerkzeug. Die Touchvorschau wird verworfen. Ein einzelner
Finger kann weiterhin zeichnen. Room ermittelt den Scrollstand des obersten
HTML-Blatts an der Mitte der fertigen Strichgeometrie mit gedrehter Trefferfläche.
Der Host entscheidet die Gruppenzugehörigkeit im bestehenden Stundenmodell.

Browserregression mit getrennter Teststunde:
`node scripts/room-ink-input-browser-test.mjs` prüft Stift und Touch sowie die
sichtbare Strichposition vor und nach Bestätigung auf überlappenden, gescrollten
Blättern bei 0° und 90°. Native Installation und Schulboard-Test stehen aus.

## 30.11.2026 – Textnotizen vorne bearbeiten

Persönliche und öffentliche Entwicklung: Room öffnet vorhandene freie Textnotizen
per Doppeltipp mit Hand oder Auswahl. Der Lehrer-Doppelklick auf eine projizierte
HTML-Notiz verwendet die sichtbare Objekt-ID. Beide öffnen einen lokalen
Textdialog mit dunklem Cursor. Übernehmen läuft im Room revisionsgebunden über
den Host. Normale mehrzeilige HTML-Freitexte übertragen sichtbare Zeilenumbrüche.
Browserprüfung: `node scripts/room-text-input-browser-test.mjs chromium`
bzw. `webkit`. Lokale Entwicklung, keine Auslieferung.

## 30.11.2026 – Eingaben an Clipgrenzen und bei verzögerter Bestätigung

Room begrenzt Stift und Marker beim Abtasten der Geste. Vorschau und Übernahme
verwenden denselben Randpunkt. Textentwürfe bleiben pro Notiz und Stundengeneration
im Raumfenster. Der Host prüft weiterhin Objektversion, Ziel und Geometrie.

Bei freigegebenen Remote-Arbeitsblättern führt die Lehrerinstanz Änderungen
feldweise mit ihrem aktuellen Zustand zusammen. Der Teilnehmer fasst weitere
Tastenanschläge bis zur Bestätigung lokal zusammen. Die gemeinsame Größenprüfung
umfasst den serialisierten UTF-8-Zustand des gesamten Blatts (64 KiB).
Room-Regressionen prüfen Cliprand, Scrollposition, Doppeltipp, Entwurfsübernahme
und Größenmeldungen. Remote Canvas ist im öffentlichen Profil deaktiviert.

## 30.11.2026 – Dauerhafte Stundenkopien und konkurrierende Canvasbilder

Stundenkopien veröffentlichen ihren Katalogeintrag nach dem dauerhaften Tafel- und Bildstand.
Der Archivdienst ordnet Canvaszugriffe pro Stunde und meldet endgültige Bild-ID-Konflikte
getrennt von wiederholbaren Schreibfehlern. Altbestände, Cacheverhalten und Regressionen
stehen im [Speichervertrag](56_APP_STABILITY_AND_PERFORMANCE.md#stundenkopien-und-canvasbilder-30112026).

## 30.11.2026 – Beenden aus Startfenster und Lehreransicht

Die native Shell aktiviert den Speicherschutz mit der ersten Navigation in die
Lehreransicht. Menü und Fenster verwenden die Tauri-Ereignisse für den Abschluss.
Zustände und Prüfumfang stehen im [Speichervertrag](56_APP_STABILITY_AND_PERFORMANCE.md#beenden-beim-desktopstart-30112026).

Reguläres externes Beenden unter macOS verwendet ebenfalls den bestätigten Speicherabschluss.
Der AppKit-Adapter übernimmt ausschließlich die Beendenanfrage des Laufzeitdelegaten.

## 01.12.2026 · Öffentliche Quellbaseline nach der Canvas-Konsolidierung

Ausgangspunkt ist Public-Main `d73bdb962a46` (0.1.98). Für Canvas wurden die manifestierten Public-Exportdateien mit der eingefrorenen Public-Quelle und dem eigenständigen Entwicklungscheckout verglichen. 61 Canvas-Dateien erhielten Änderungen. Die beiden Druckhelfer und die Sperre gegen vorzeitige Room-Vollframes waren bereits in der öffentlichen Basis enthalten. Der dauerhafte Room-Test deckt die Wiederaufnahme bei Abschluss und Abbruch ab. [Canvas-Verantwortlichkeiten und Prüfstand](56_APP_STABILITY_AND_PERFORMANCE.md)

Die folgenden Themen sind als getrennte Änderungen integriert:

- Der Archivserver prüft neue Hierarchiefehler vor der Übernahme vorbereiteter Canvasdaten und kann unterbrochene Bildschreibvorgänge wiederaufnehmen. Bei gesperrtem oder vollem Browsercache bleibt der Archivcommit maßgeblich. [Datenvertrag](../DATA_AND_PRIVACY.md)
- Schreibende externe Lehrer- und Room-Browserfixtures binden ihren Kontext an ein temporäres Archiv. Die Chromium-Gegenprobe tauscht den Server am selben Port aus und prüft, dass dessen Archiv unberührt bleibt. [Browserprüfungen](../../scripts/BROWSER_TESTS.md)
- Das native Lockfile und die Windows-WebView-Bindings verwenden dieselben Schnittstellenversionen wie die öffentliche Tauri-Laufzeit. Die eingecheckten Tauri-Berechtigungsschemata folgen dem Lockfile. Die öffentliche App-Version bleibt 0.1.98. [Abhängigkeitsprüfung](65_DESKTOP_RELEASE_CHANNELS.md)
- Für lokale Mac-Builds und Quellstarttests sind die Aufbewahrung fertiger Testpakete und die Bereinigung reproduzierbarer Abhängigkeitskopien begrenzt. Die Tests verwenden künstliche Pakete und temporäre Verzeichnisse. [Lokaler Buildcache](09_DESKTOP_APP_UND_UPDATES.md)

Die öffentlichen Arbeitsblatt-Kit- und Windows-CLI-Änderungen stammen bereits aus der Main-Historie. Für den älteren Entwicklungscheckout offene Anpassungen an Remote-Teilnehmerprüfern liegen außerhalb des lokalen Room-Profils. Der kursgebundene native QA-Wrapper setzt separates Unterrichtsmaterial voraus und ist ebenfalls ausgenommen. Der Branch ist ein Quellstand. Die Geräteabnahme mit realem Stift, Handballen und zweitem Kontakt sowie die native Windows-Druckabnahme sind separate Prüfschritte.

## 02.12.2026 · Room-Clips bis zur verfügbaren Fensterkante einpassen

Room Canvas und die Raumvorschau verwenden beim Einpassen eines Clips die Größe der verfügbaren Zeichenfläche und eine schwarze Außenfläche. Ein Größenwechsel passt den Clip erneut ein. Zoom und Handgesten arbeiten innerhalb seiner Grenzen weiter. Der [Browsertest](../../scripts/room-ink-input-browser-test.mjs) prüft in beiden Entwicklungsvarianten die Pixel an allen vier Kanten eines Ausschnitts über einem größeren HTML-Blatt in drei Fensterformaten sowie den gespeicherten Strichendpunkt. Entwicklungsstand ohne Desktopauslieferung.

## 02.12.2026 · Stundenwechsel nach einem Geräteimport

Der erste Wechselwunsch während eines Geräteimports wird nach der Platzierung und dem Speicherabschluss der Quellstunde ausgeführt. Bei Fehler oder Ablauf der Wartefrist bleibt die Quellstunde mit Rückmeldung geöffnet. [Vertrag und Browserprüfung](56_APP_STABILITY_AND_PERFORMANCE.md#app-audit-68--paket-2--dateiplatzierung-beim-manuellen-stundenwechsel-2-dezember-2026).

## 02.12.2026 · Vorrang beim konkurrierenden Stundenwechsel

Ein angenommener Lehrerwechsel überholt einen laufenden Öffnungsauftrag des Organisationsagenten bereits während des Speicherabschlusses. Der Host weist den veralteten Auftrag zurück, bevor er dessen Zielstunde lädt. [Vertrag und Prüfstand](56_APP_STABILITY_AND_PERFORMANCE.md#organisationsagent-und-manueller-stundenwechsel-2-dezember-2026)

## 02.12.2026 · Letzte geöffnete Stunde im Papierkorbmenü schützen

Die Lehreransicht braucht eine sichtbare aktive Stunde. Beim Löschen der geöffneten Stunde muss deshalb ein erfolgreicher Wechsel zu einer weiterhin sichtbaren Ersatzstunde vorausgehen. [Prüfstand und Browserfall](56_APP_STABILITY_AND_PERFORMANCE.md#geöffnete-stunde-im-archiv-kontextmenü-2-dezember-2026)

## 02.12.2026 · Werkzeugwahl während der HTML-Resetbestätigung

Die Lehreransicht behält ihr Werkzeug bis zum Schließen der Rückfrage. Die App prüft die gerenderte Reset-Ebene vor der Werkzeugwahl per Tastatur. Damit funktionieren Werkzeugkürzel auf der Fläche auch bei intern vorhandenen Farbwählern der Engine. [Browserprüfung](../../scripts/html-state-browser-test.mjs)

## 02.12.2026 · Ersatzstunde außerhalb der gelöschten Reihe

Menü und Handler bestimmen das Wechselziel anhand des gesamten Teilbaums, der in den Papierkorb soll. Enthält er die geöffnete Stunde, muss das Wechselziel bis zum Speicherabschluss außerhalb des Teilbaums sichtbar bleiben. [Prüfstand](56_APP_STABILITY_AND_PERFORMANCE.md#geöffnete-stunde-im-archiv-kontextmenü-2-dezember-2026)

## 02.12.2026 · Stundenwahl während des Tafelstarts

Ein Klick auf eine andere sichtbare Stunde darf die laufende Wiederherstellung der Ausgangstafel abwarten. Die Lehreransicht bindet den Wunsch an diese Szene, begrenzt die Wartezeit und prüft das Ziel vor dem Speicherabschluss erneut. [Prüfstand 56](56_APP_STABILITY_AND_PERFORMANCE.md#app-audit-68--paket-3--stundenwahl-während-der-tafelwiederherstellung-2-dezember-2026)

## 02.12.2026 · Mac-Displaywechsel bei Room Canvas

Beide Mac-Entwicklungsfassungen koppeln den expliziten Start an das Displaypaar und die bestätigte Platzierung des Raumfensters. Nur die Aktion `Beenden und Monitor spiegeln` fordert nach Fensterschluss die Lehrerspiegelung an. Rollenwahl und Wechsel bleiben lokal. Entwicklungs- und Geräteprüfung stehen im [Room-Prüfstand](22_NATIVE_APP_UPDATE_0_1_20_ROOM_CANVAS.md#room-am-mac-hub). Keine Installation oder Veröffentlichung.

## 05.12.2026 · Gemeinsame Room-Regie in der öffentlichen Arbeitsquelle

Room startet ohne Clip mit bestätigtem Wartebild. Clipwahl, Inhalt ausblenden und Live-Tafel nutzen dieselbe laufende Sitzung. Der Mac-Adapter prüft die Bildschirmtopologie vor dem Start und die angezeigte Spiegelrichtung vor dem Schließen. Die explizite Spiegelaktion erhält bei einem externen Lehrermonitor dessen Format. Liegt die Lehrertafel auf der eingebauten Anzeige, bestimmt die Klassenanzeige das Format. Versions- und Profilgrenzen sowie Prüfstand siehe [Room-Prüfstand](22_NATIVE_APP_UPDATE_0_1_20_ROOM_CANVAS.md#öffentlicher-room-entwicklungsstand-am-05122026).

## 2026-12-06 · Developer orientation check

Compare three read-only tasks in fresh sessions using tracked files only.
Find owners, risks and focused checks for a saved shape stroke in Room, a
cross-lesson PDF search and a settings label. Count each opened file once,
including excerpts and excluding search lists. Baseline `a61f092` used 35 files
(8 shared, then 10, 10 and 7). This single run measures navigation, not tokens.

At `b7d3c2a` the same tasks used 30 files (7 shared, then 8, 9 and 6).
The independent reader found the Room protocol, material listing's possible
write and both UI languages. Elapsed time was 108 s before and 79 s after.
One pair of runs cannot establish typical savings. The [change map](../ARCHITECTURE.md#change-map)
is the shared entry point. Only teaching skills ship in the local kit.

## 2026-12-06 · Confirmed titles and rapid worksheet edits

Resolve legacy browser titles before reconciling with the archive. Keep pending
renames on the catalog retry path. Order Room edits per worksheet and identify
echoes so a quick reversal survives delayed replies. Both changes use the
existing storage format. See [browser coverage](../../scripts/BROWSER_TESTS.md).

## 2026-12-06 · Local archive write boundaries

A lesson retry repairs its catalogue branch before acknowledging the original
ID. A full catalogue sync still repairs all projections. Existing lesson paths
and implicit or shared material bases stay fixed. Copies stage local materials
with their boards and assets before publication. Browser drafts carry the IDs
of intentional trash changes, while legacy drafts keep full-list recovery.
Within a running server, the last restored deletion timestamp per item guards
against replay after a lost acknowledgement. An explicit board recovery preserves the preceding version even if its first
write is identical. These changes keep archive schema 1 and require no migration.

Conflict handling is scoped to the local server. It does not merge simultaneous
title, metadata or order edits field by field. Older clients can still send
complete trash lists. Restarting the server clears its deletion replay guard,
and only the latest restored deletion per item is remembered. After a conflict
or an uncertain save, check the confirmed archive before repeating the action.

## 2026-12-06 · Room video commands during loading

The Room receiver retains the latest sequenced play state, seek position and
volume for the current player. The player applies the requested position and
volume before starting. A later volume change leaves the position and play state
alone. Commands remain scoped to the current Room session and media.

## 2026-12-12 · Private chat material previews

Drag a preview or title to place material. Keyboard focus exposes the equivalent
action without a persistent menu. The audio icon toggles playback in place.
A finished mix replaces confirmed speech previews in its reply. Keep the
underlying receipts, transcript warnings and interruption recovery unchanged.

## 2026-12-12 · Compact conversation controls

The conversation title now opens management in a single header. Group attachment
and permissions in the composer, keep dictation beside send, and show sources
after the reply. The worksheet key opens the solution. A check mark
indicates adoption. Only confirmed board activity can collapse. Permission,
placement and archive operations are unchanged.

## 2026-12-12 · Reply text selection

After 0.1.144, remove the whole-reply copy button and its reserved space.
Keep native selection and copying for reply text and source links.

## 2026-12-12 · Optional native listening

Audio-capable lesson chats may request an authorized local recording or
excerpt through the native Codex audio tool result. The model decides
whether a listening pass helps with speech, a finished mix or video narration.
Keep synthesis permissions independent. Technical checks and transcription
do not establish that the assistant heard the sound.

## 2026-12-12 · Lesson chat results and guidance

Keep confirmed writes and board changes in the conversation for undo and
references. Hide redundant success messages in the chat. Group guidance once
per turn and retain unresolved statuses. Audio offers and speech previews
share a seekable player. Saving a copy uses the authorized preview and a
teacher-selected destination, independently of lesson adoption.

## 2026-12-12 · Lesson chat page previews

Size document frames by page proportions at the row height. Use the existing
print orientation or rendered image size. Combine media and archive references
within a reply so a completed board action cannot break the row. Preserve
separate adoption, opening and archive actions. No changes to stored previews.

## 2026-12-12 · Canvas checks on chat materials

Use the active teacher scene's material usage for chat checks. Keep adoption
as an archive receipt. A worksheet pair can therefore show a check on just
the student sheet. The drawer and chat share identity matching. No placement
flag is saved in conversation history.

## 2026-12-12 · Lesson chat activity

Use the existing teacher activity shimmer on the current turn's progress
text. Drive visibility from the connected turn and its pending or stopping
state. Keep the existing status announcement and motion preferences.

## 2026-12-13 · Portrait previews without a print entry

An interactive worksheet can have a portrait default viewport without a print
entry. Use the same dimensions for the chat frame and the embedded preview.
Keep the print entry authoritative when present. Existing materials need no
migration.

## 2026-12-28 · Local HTML display density

Keep format selection and layout open. Require an explicit display contract
for new HTML in the authoring skill. Teacher and Room independently request
2× only for visible, enlarged v1 entries. Preserve the logical viewport,
input and shared state. WebKit rechecks the intersection once panning or
zooming stops because it can miss the transition from edge contact to visible
area. Leave undeclared packages on the original path.
See [HTML materials](04_INTERAKTIVE_HTML_MATERIALIEN.md#anzeigedichte).

## Repository privacy maintenance (8 November 2026)

The maintainer's personal author metadata was removed from nine post-release
commits. All existing desktop release tags and their source trees are unchanged.
Published application packages, signatures and update manifests retain their
original hashes. This is repository maintenance, not a new app release.

If your clone predates this maintenance, start from a fresh clone or rebase
unpublished work onto current main. Do not merge the previous history back into
the public repository. Use your GitHub noreply address if you want to keep your
email private.
