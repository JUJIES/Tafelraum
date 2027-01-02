# Excalidraw editor dependency

A normal checkout installs the [R30 package](../third-party/excalidraw/r30.tgz)
through the app's npm lockfile. No adjacent repository or GitHub token is required.
The package retains the upstream version and MIT notice. Its private npm flag
prevents accidental publishing. The fork revision is checked against the
[web inventory](../prototypes/surface-shell-a-b/public/licenses/web-provenance.json).
The [source manifest](../third-party/source-distribution.json) pins both the
package and the [reviewable changes](../third-party/excalidraw/r30.patch).
Keep the historical ignored engine-lab tarball out of new builds.

| Source | Commit |
| --- | --- |
| Tafelraum base (codex/gesamt-27) | b4c9271ae0052d8f04535695ea2dcf3e8b606ae5 |
| Excalidraw v0.18.1 | a2ec2889babf7d2295469c6d90ebe77fae57df84 |
| Camera control host | 7029b77d840e66fa35230c5b53b395a617e6bc34 |
| Control fork (tafelraum/0.18.1) | dd06b56c2fa3dfec27f334aebe8625f170727156 |
| Revision 2 (tafelraum/ink-28) | e68f9211a0c32accce4afbc0ebfb168924f57435 |
| Revision 3, camera | 329e1ec22cba0dd02175c94bbc7c3e8b54faf588 |
| Revision 4, live updates (tafelraum/motion-28) | 6f3c11b32c8db5c02add19b30974508d141ff887 |
| Revision 6, wheel (tafelraum/wheel-28) | bc890cf9aa773bc3f0157d4c902334d0ab2f596d |
| Revision 7, embedded input (tafelraum/camera-28) | 00ed2cdc1d871ec20e3937dd6ae900a0138a96dd |
| Revision 7, viewport (tafelraum/viewport-28) | 2cc0c9ec88a910d74fe032d3e449403a0b660d65 |
| Revision 8, camera hints (tafelraum/camera-28) | 1168d3d48bb440cb9494f5aa01a0fcc6448eaad0 |
| Revision 9, hand pan (tafelraum/camera-28) | e4ab572f8904082e99b94c690f77dfb0ee91479f |
| Revision 10, commands and ink (tafelraum/simple-28) | b9ef2c5126e2ab9e4a8a24cc27743b69a4f8f2a2 |
| Revision 11, combined viewport and commands (tafelraum/simple-28) | 9fdb9daf6c1dc8fcdddf073a8ba0635424706098 |
| Revision 12, desktop controls and first paint (tafelraum/lesson-switch-28) | 4e2dfba2562649570cdfcec73888e1e5cf88ccb7 |
| Revision 13, host language (tafelraum/lesson-switch-28) | 3fab4acb864d189da34f5d1c87f160f6774524ed |
| Revision 14, covered zoom (tafelraum/zoom-28) | 0a2c6331b01bf3cc0fe68e0dbb6d5206ce26c656 |
| Revision 15, selection (tafelraum/marquee-28) | bb880573f1d68020b85d73250539473303aa6ab4 |
| Revision 16, zoom settling (tafelraum/marquee-28) | 46db44475efc02cc2972150ba35732ac8cb367e0 |
| Revision 17, small Room rasters (tafelraum/marquee-28) | 38de1bbaa984d396cf84fda3d0fdd815d51fc8ad |
| Revision 15, local static edits (tafelraum/dirty-28) | 72b084a7928feb524b21733672447669ee3dba6d |
| Revision 16, ink hit candidates (tafelraum/ink-hits-28) | 212eb2fcdf854c45ee1ca2c3de7f716d09add492 |
| Revision 17, stabilized pen (tafelraum/stift-d-28) | 0b36f3f6f483987b52d889830cf5b6547b755155 |
| Revision 18, live pen (tafelraum/ink-audit-28) | 99fa1cff9a35471e161ca70337b96873a0110ad3 |
| Revision 19, pen centerline (tafelraum/webkit-ink-28) | 6b70898218ef8b643b9b92a930fadc10011fb239 |
| Revision 20, pen outline (tafelraum/pen-outline-28) | 7c0e529e8b9c8828cb5f8f3936a727fc7ccb290e |
| Revision 21, combined (tafelraum/gesamt-28) | 535a099134dae866e9730a5ead93ec5b9acc2251 |
| Revision 22, display density (tafelraum/gesamt-28) | ca56b6f838c809bcd05a4a0c4ec9e3773ba2e49f |
| Revision 23, eraser sampling (tafelraum/gesamt-28) | 0374e9ae8e2cd1eaa1d133b787eed357fef5c157 |
| Revision 24, eraser release (tafelraum/gesamt-28) | cf8c64d51b1bcffa860f72eb9d937c1e9d0f53a7 |
| Revision 25, selection contrast (tafelraum/gesamt-28) | e2a2d3285b0a9bb0eaa6ed442e46d7a62fc7ea33 |
| Revision 26, local font sources (tafelraum/offline-fonts) | 771faaf65227f6f2ba5cfe441d8a26927f17400c |
| Revision 27, standalone editor configuration | 5abd26b55371d134001b60b99c64c09dcd28aeac |
| Revision 28, capped shape smoothing | a46f731b759637cd107ef8bbed3d4d4e37bf19d3 |
| Revision 29, optional direct shapes | 17dceb491489ee05bf736b5bb8e9ad51ca11f113 |
| Revision 30, native basic shapes | 1a8e1e7f93208eeb573aa403561968a1ab620411 |

The host opts into `smoothCappedShapes` in `configure-engine.ts`. Only enlarged rectangle, ellipse and diamond caches need interpolation on the settled, axis-aligned canvas. Preserve the raster budget and export path.
The final display step is separate. Vite sets a minimum backing density of 2.
Below 2 dppx, `engine-raster.css` lets the browser average those samples
on both the teacher and Room canvases, including the drawing preview.
Check the real Vite app at 1x and 2x when changing either step.

## Native basic shapes

R30 replaces the R29 display prototype. The host enables `directShapes`
in `src/canvas/configure-engine.ts` for the teacher and Room. To compare
locally, use `?dev=1` and `?dev=1&shapes=bitmap`. The bitmap override
exists only in development and explicitly enabled lab builds. Never
store renderer selection in a lesson.

- The fork owns `scene/basicShape.ts`. A rectangle uses the original
  quadratic corners, a diamond its snapped axes and cubics, and an ellipse
  its true radii. Plain solid styles bypass Rough.js before generation.
  `ShapeCache` reuses one local Path2D per element and checks dimensions
  and rounding even for in-place changes. Pan, rotation and paint stay
  outside that path. Static edit invalidation recognises both caches.
- Canvas and PNG stroke the same closed contour once. SVG uses a path
  or ellipse. Group opacity, erase previews, roles, patterned fills and
  sketch strokes keep the established renderer. A translucent fill uses
  colour alpha and can still take the native path.
- Tafelraum owns decorative shadows. `getBasicShapeCanvasPath` lends the
  same read-only path to `ShapeShadow.tsx`. Scale the drawing context,
  leave scene coordinates intact and never persist the mask. Only small
  projected rectangle corners use the circular CSS approximation. At
  radii above 32 CSS pixels it can leave a visible gap. Clipped masks
  extend to a 192 px grid so a short pan reuses the same blur.
  An individual mask uses CSS resolution up to a 768 px long edge,
  then tapers to half resolution at 1536 px. Its CSS box accounts for
  raster rounding so the far edge stays aligned. The 2048 px hard cap
  also protects the shared sheet. Never downsample the scene itself.
- Keep filled shapes in scene order. The shared decorative layer is
  above the scene. When projected bounds intersect, `planShadowLayers`
  identifies which higher shapes can hide a lower shadow. `ShapeShadow`
  subtracts their rotated silhouettes from that shadow in local coordinates.
  Fill alpha and element opacity determine how much remains visible.
  A covered CSS box needs a canvas mask. Disjoint boxes retain CSS.
  At high zoom, skip the cutout if the foreground stays inside the
  already clear interior of an axis-aligned rectangle in the viewport.
- `shape-shadow-cache.ts` compares each mounted canvas with its last
  paint. Reuse requires the same local raster, silhouette and relative
  cutouts (including path identity, rotation, fill and opacity). A shared
  translation within a tile can reuse the pixels. Unmounting releases them.
  For convex native paths, test the padded clip corners against the actual
  path and trim clear interior strips in whole raster pixels. Keep the
  original sampling scale and blur margin. A solid unrotated rectangle
  spanning the remaining box can exclude a strip, including the entire
  mask. Retain the cutout that established the boundary. Translucent,
  rotated and non-rectangular shapes still use their actual paths.
- During an overlapping zoom, `updateShapeShadows` carries the engine's
  zoom preview state to the individual masks. Trim unused pan overscan
  and covered strips in 32-pixel blocks only at integral CSS distances per
  block. Keep grids with fractional block offsets unchanged. Retain the 48 CSS px blur
  margin. Derive scale before trimming. On settle, restore pan tiles even
  if camera coordinates are identical. The scene canvas never uses this
  temporary clip.
- `shape-shadow-batch.ts` groups repeated small axis-aligned silhouettes
  on a single viewport canvas. At least 32 frames, at most eight distinct
  masks, 12 uses per mask on average, no edge above 512 px. Reuse stamps
  by geometry and composite them in scene order, cutting earlier shadows
  before each stamp. Chromium keeps CSS for disjoint rectangle grids.
  Never retain a separate stamp for every element.
- The teacher and selection palettes share `ShapeStyleControls.tsx`.
  `shape-colors.ts` derives the visible fill and independent border from
  native properties. A zero-alpha hex fill retains its hue when a shape
  has an independent outline. Plain empty shapes keep `transparent`.
  Automatic solid outlines darken the base colour. Equal solid edge and
  fill still mean no contrasting border. No migration or custom data.

Start the isolated production fixture at the repository root. In a second
terminal run the browsers sequentially without other build or test jobs.

```sh
VITE_TAFELRAUM_SHAPE_LAB=1 node scripts/ink-performance-production-server.mjs
node scripts/canvas-shape-renderer.mjs webkit
node scripts/canvas-shape-renderer.mjs chromium
```

An optional second argument after the browser name writes PNG crops.
The script alternates bitmap, native, native, bitmap in the same build.
It checks active paths, preview/settled pixel equality at 12x, the mask
on both sides of the border and the raster limit. Compare 36 wheel steps
with 36 direct zoom changes and a pan at 12x. Include repeated and varied
sizes. A dense initial view loses visible elements while zooming. Frame
intervals include display refresh, and settle time includes the debounce.
Crops show the static canvas before decorative shadows. Cross-revision
comparisons need a separate pinned host for each revision.

## Review or rebuild the fork

Only maintainers changing the editor need this step. Start at the Tafelraum
root with a clean checkout of upstream Excalidraw at the specified revision
in a disposable adjacent directory. The patch includes the fork tests and
TAFELRAUM.md. Run tests before building to avoid loading two editors.
Reference environment is macOS with Node 22.18.0, npm 10.9.3 and Yarn Classic
1.22.22. Compare the source tree independently of packaging differences.

```sh
set -e
node scripts/check-distribution.mjs public
patch="$PWD/third-party/excalidraw/r30.patch"
(
  cd ../excalidraw
  test "$(git rev-parse HEAD)" = a2ec2889babf7d2295469c6d90ebe77fae57df84
  test -z "$(git status --porcelain)"
  git apply --index "$patch"
  test "$(git write-tree)" = 529445db821c1377ff0056f1db13a35c0c01e928
  yarn install --frozen-lockfile --ignore-scripts
  yarn test:typecheck
  yarn vitest run --minWorkers=1 --maxWorkers=1 packages/excalidraw
  yarn build:package
  cmp LICENSE packages/excalidraw/LICENSE
  cd packages/excalidraw
  npm pack --ignore-scripts
)
```

For the next fork change, start from the last revision in the table.
Update `TAFELRAUM.md` and `packages/excalidraw/package.json` in the fork.
Test before building. Keep the upstream version and increment
`tafelraumRevision`. Commit the sources and record both commit and tree.
Generate the complete patch from the fork root using the new revision.

```sh
git -c diff.suppressBlankEmpty=true diff --binary --full-index a2ec2889babf7d2295469c6d90ebe77fae57df84 HEAD > /path/to/tafelraum/third-party/excalidraw/r30.patch
```

Verify the tree using the procedure above and review the package contents.

In the same host change replace the patch and tarball, update the npm
file specifier and lock integrity, `public/licenses/web-provenance.json`,
`third-party/source-distribution.json`, `THIRD_PARTY_NOTICES.md` and the
revision table. Verify a fresh install and build against the packaged
editor. Keep the hosted application environment out of the editor.

```sh
cd prototypes/surface-shell-a-b
npm ci
npm run build
node --test src/canvas/opening-ink.test.ts src/canvas/opening-images.test.ts src/canvas/neighbor-images.test.ts
node ink-preview.browser.mjs
node neighbor-images.browser.mjs
node ../../scripts/room-ink-input-browser-test.mjs
node ../../scripts/room-presentation-browser-test.mjs chromium
node ../../scripts/room-presentation-browser-test.mjs webkit
npm run test:canvas-formatting-browser
npm run test:browser:clips
node ../../scripts/room-clip-edit-browser-test.mjs
npm run test:agent-switch-browser
npm run test:ui-language
npm run test:agent-onboarding
```

Run Vitest in a clean source checkout before generating `dist`. Stats and
Sidebar otherwise import two editors via relative directory imports.
For a control run, pair the camera control host with revision 2 in separate directories
and build their own tarball. This host pins revision 30 and needs the
getFreeDrawCanvasPath export introduced in revision 18. If a browser fixture still resolves the
previous local package after rebuilding, clear only that fixture’s generated
Vite dependency cache and rerun it. The upstream package version is unchanged.
For the combined switch comparison, use host 25b3c0c1f9ee1435bb17cd46c9a62f594ec2a452
and revision 11 as the control, each with its own locked local tarball.
If a digest differs, inspect the package contents and tool versions before
updating the lock. Never switch the live teacher app or use a personal archive.

## Ownership and limits

CanvasSurface and LiveViewerCanvas register the same typed renderer policy
once per window. React remounts the editor per lesson as before. The host
keeps the existing image handoff and bounded ink cache. Excalidraw continues
to manage Path2D, SVG export and local lasers. Room has its own pointer.
Remote laser polling is off in these windows. Revisit this choice if adding
collaboration. The old production chunk adapter has no role on this branch.

## Active pen and marker

On each live element replacement, `useInkInput` passes the transient element
ID as `inkPreviewId`. Room can pass the same hint for one incremental stroke
within a revision when no local ink is pending. Determine eligibility before
scheduling animation callbacks. A new revision, cancellation or commit uses
the normal scene. This hint stays out of the archive and Room protocol.

The fork separates painting on larger boards and retains the observable
scene on every sample. See the [render checks](DESKTOP_PERFORMANCE.md#live-ink-in-the-engine-lab).
Since revision 10, pass the final elements and the same ID with IMMEDIATELY.
The store accepts the pending line or freehand stroke in a single increment
even on small boards without a paint layer. Other local edits stay pending.
Escape removes the draft with EVENTUALLY. NEVER only hints how to paint.
This replaces the withdrawal and reinsertion required in revisions 2–9.

`ink-elements.ts` uses the native freehand and line constructors for both
windows. Keep gesture validation, marker limits and material attachment in
Tafelraum. Room sends bounded coordinates. Only the teacher commits the
authoritative element. A final point can arrive before the next paint.

Long markers switch after 192 distance samples and the first successful
worker reply. Withdraw the temporary native draft with EVENTUALLY. Paint
the shared swept faces into a disposable opaque mask, replacing the tip
and applying opacity once. Camera changes rebuild coverage. One worker
request can be outstanding. Send append-only samples, retain a checkpoint
before the provisional tip and complete any remainder on release. The
teacher projects worker outlines through the existing public ink sanitizer.
Room input still commits a bounded gesture. Never persist the mask or give
the worker ownership of history. Short marks and unavailable workers use
the native preview throughout. A worker error after mask activation returns
the current stroke to native preview on the next frame, even with a stationary
pointer. Run `node marker-preview.browser.mjs` in the app directory.

Revision 23 measures each eraser sample from the start of the current
pointer segment. The hit distance and number of checks stay constant.
The ink hit tests cover fast sweeps at three zoom levels, locked lines
and a partial reversal with Alt.

Revision 24 completes the segment from the last processed point to the
actual pointer release. A queued move may add a turn before release.
The host checks both segments against the marker ribbon. One Undo restores
the sweep. Cancellation must never invent a final segment.

This baseline includes the Room input canvas, marker worker and independent toolbar. Apply the
teacher hint only where the host actually calls `updateScene`. Keep pending
Room strokes in front and use the fork hooks instead of the renderer chunk
adapter. The lab includes no distribution or desktop migration. Verify on
target touch hardware before making latency claims.


Revision 4 keeps the same scene and input protocol. It skips ordering repair
for strictly increasing indices. It reuses the all-elements map and frame list
only while the preview background matches and neither scene has deletions.
Retain all deleted elements for the regular restore and history semantics.

## Editor commands and clip history

Use the mounted API for history.undo(), history.redo(), deleteSelectedElements()
and editSelectedText(id). The ID protects a delayed edit when selection changes.
Leave real shortcuts, text input and selection handling to the editor.

CanvasSurface records a completed clip edit with history.record({undo, redo}).
Restore callbacks recheck removed materials, persist the clips and update
projection. Return false for an obsolete step. The editor keeps chronological
order and redo invalidation. An isolated clip step must leave the element
array intact. Release history on editor teardown, never on a toolbar rerender.
Room's separate session history only replays its own version-checked actions.
It must never undo a teacher edit.

## Queued wheel input

Revision 6 builds directly on revision 4 and excludes the document swap prototype.
Each queued wheel event captures its own pivot and applies its delta to the latest
queued zoom. Test three Ctrl-wheel events with deltaY 2 in a single task starting
at 100%. The expected zoom is 94%. Revision 4 produced 98%. Also test direction
changes and moving pointers with tafelraumWheel.test.tsx. The timings above
describe revision 4. Repeat measurements before adopting this separate change.

## Shared wheel input

The camera branch at revision 7 also routes teacher materials, interactive worksheets and independent
Room widgets through the same editor method, applyWheel. The embedding surface
still owns target checks, iframe message validation and projection to window
coordinates. Keep normal worksheet scrolling local. Do not replay pointer or
wheel events on a canvas or read a possibly stale zoom for each message.
Teacher pinch and wheel gestures share a cancelable sharp pass. The toolbar
has its own 10–300% steps and the tutorial supplies absolute animation positions.

Test the projected pivot and shifted pan with the interactive HTML unit tests.
Run the clip, HTML state, agent-switch and Room browser checks. Compare
multiple wheel deltas per animation frame on the board and in an actual
worksheet. Check that the viewport returns to its starting point and the
saved scene contents are identical.

## Camera-only commits

Revision 8 supplies an optional fourth onChange argument, "camera", when
scroll or zoom changed and no other edit, state change, file registration
or scene notification occurred. The other three arguments stay intact.
The final sharpening pass, edits, mixed commits and unknown cases use
the ordinary path. Run tests/tafelraumCamera.test.tsx in the fork.

The host can reuse the current scene's media membership and annotation
lookup for such a move. It still projects positions and annotations and
checks the live session, viewport and full persistence data. The Room host
sends the viewport immediately. During continuous camera-only input it
checks points and files every 200 ms instead of 33 ms. A normal edit
preempts that timer. Ink completion keeps its existing immediate check.

## Hand pan and overlay alignment

Revision 9 samples the last hand position in each frame. It composes
relative viewport deltas in the same editor queue for hand, wheel and
worksheet drags. A worksheet must first pass the current frame, tool and
pointer checks in the host. The browser test starts a real middle-button
drag and sends four pointer updates in a single frame. The final movement
must be 20 by 12 CSS pixels even when release comes after the paint.
When a worksheet reports a stationary release after a camera reset, ignore
its old local position. Use bounded screen coordinates only for equality.
Screen Y can run in opposite directions on different clients. Keep the
actual drag in projected viewport coordinates. The browser test holds the
release, resets the camera and delivers that same message from the worksheet.
Run `npm run test:browser:clips` on both engines. Check touch, pointer
cancellation, quick release and switching lessons while dragging separately.

Use a single editor change subscription for overlays that need both
camera and scene updates. Retain layout and host-specific listeners.
When at least 160 visible rectangular shadows keep their identity, order
and appearance, a pure translation can move their shared layer. Check
every box. Rebuild on visibility or appearance changes and when scale
changes outside the existing zoom preview. Keep the underlying drawing
and its hit tests in the original coordinate system.

## Moving the teacher viewport

Revision 11 includes the independent viewport branch, also numbered 7 on
its own branch from revision 6. Use commit IDs to distinguish both builds.
The static bitmap and visible scene bounds
depend on the local viewport. The host can move it on screen without changing
width, height, zoom or scroll. Preserve live offsets in AppState, pointer
conversion and the interactive layer. Verify both a true resize and a pan
still repaint after several fractional translations. See
`tafelraumMotion.test.tsx` and the [host motion checks](DESKTOP_PERFORMANCE.md#sliding-teacher-panels-over-a-busy-board).

The viewport margin passes pointer events through to the surrounding UI.
Restore input for the editor and its sibling dialogs. A modal can be visible
and focused while still inheriting `pointer-events: none`. Run
`npm run test:hardening-browser` to click through actual draft recovery
in both browsers. `npm run test:room-video-browser` exercises the separate
synthetic media controls in the clip fixture.

## Opening a lesson

Teacher and Room set `UIOptions.desktopControls` to false. Omit the
hidden desktop toolbar, footer, default menu and library trigger. Keep
the mobile path, editor actions, dialogs and sidebars. The static layer
waits only while its first load is empty. Exiting loading must still
paint a genuinely empty board. The interactive canvas mounts normally.

Tafelraum owns the document language in each configured window. Leave
the regional code on the editor dictionary. Resetting the page from de
to de-DE and back on every lesson invalidates unrelated text. Maintain
the existing direction for the toolbar and write it only when it changes.
The default integration outside Tafelraum still handles both attributes.

Check `tafelraumOpening.test.tsx`, `tafelraumLanguage.test.ts` and
`navigation-performance.browser.mjs`. Its observer checks transient
language and direction writes as well as the final scene. Exercise the
teacher and Room locale change through `npm run test:ui-language`.

## Dense zoom

Compare with host bd298cbe4650dcb1f8474c4fc5674156077fc54c and revision 13.
The configured editor can project the last synchronous static bitmap while
the camera is zooming. Start at 500 visible elements. Require the same
scene, render inputs and backing size, a camera-only change, full coverage
of all four edges and a scale above 1 and at most 1.35 relative to that
paint. Exclude grids, links, frames and pending erasure. Each new paint
resets the reference. The normal renderer and its culling handle uncovered
space, mixed changes and the final pass. Keep the pointer layer in place.

Revision 16 keeps the 70 ms preparation delay and unchanged-frame check.
Each slice prepares up to 24 outdated rasters in about 4 ms and requests
the next slice after 2 ms. Include cached text alongside geometry. Reuse
the private element canvas at the exact requested dimensions. Check
[final paint times and pixels](../scripts/html-zoom-lab/README.md#sharp-paint-after-a-zoom)
in both windows at new zoom levels.

The host still owns the idle deadline. Keep rectangle shadows aligned
with the actual camera. Hint the group transform while scaling. Outside
WebKit, also hint translations of 320 or more rectangles. After 160 ms
without a new transform, drop that hint and retain the exact positions.
For WebKit groups of 320 or more rectangles, restore the exact CSS boxes
in up to four batches. Recheck all boxes before reusing a group.
An incompatible edit replaces its geometry in the same render. Cancel a
pending frame on interruption or disposal. During zoom a verified group
can retain omitted boxes only when every projected omission is safely
offscreen. Images keep CSS shadows. For ellipses, diamonds and large
rounded rectangle corners, `ShapeShadow.tsx`
intersects the rotated viewport with the shape plus 48 CSS pixels of blur
support. Draw the filled and stroked silhouette into one reusable mask per
layer. Offset the source outside the destination, paint both shadows and
subtract the mask. Only decorative buffers use the 2048 px per-axis cap.
When profiling, pan and zoom near a visible edge at 100%, 600% and 2400%
with shadows on in WebKit. Include a mixed board and compare against a
shadow-free control. Check actual shadow pixels outside and inside the edge.

Run the [camera checks](../scripts/BROWSER_TESTS.md#camera-stress-test).
Read both the visible DOM geometry and the settled bitmap. A bitmap hash
cannot detect a CSS transform or a displaced input surface.

## Moving between displays

Revision 22 listens for resolution changes in the configured teacher and
Room editors. A display change can leave CSS bounds unchanged. Refresh the
backing layers, reject old-density bitmaps and require a complete paint
before reusing local damage bounds. Camera, history, document coordinates
and the 2× logical Room viewport stay unchanged. Run the motion and static
edit tests in the fork before testing a physical display transition.

## Room clip changes

Revision 17 opts the WebKit Room document into readback-friendly 2D
contexts for private text, stroke and shape bitmaps up to 512 × 512
backing pixels. Changing size class replaces the context. Within a class
keep revision 16 reuse. The copy to the main canvas keeps the original
zoom, dimensions and transform. Leave the teacher, preview, export and
HTML frame buffers on their existing paths. Run the [fixed clip
probe](../scripts/html-zoom-lab/README.md#fixed-room-clips) and compare
the first overview with a repeat before changing this policy.

## Selection

The host enables `individualSelectionBorders` in `configure-engine.ts`.
The fork uses `hasSharedSelectionBox` for the shared outline, handles,
cursor and blank-space hit test. The host checks it before positioning
image rotation controls. Movement and snapping still use their own bounds.
Revision 25 snaps solid, unrotated selection strokes to physical pixels after
zoom and scroll. Keep hit testing and element positions at scene precision.
While `selectionElement` exists the engine owns the preview. Wait for
release before replacing it with single-text handles or showing palettes.
## Dense static edits

Compare with host a725f80269ee1fdcc6eed304a106056c5f6c6f9e and revision 14.
Revision 15 keeps previous element footprints on the static canvas from
2,000 visible elements onwards. Recompute affected bounds in the fork and
clip the original paint routine to the area occupied before and after the
change. Include intersecting shapes in scene order. A transparent marker
can reveal the old pixels if either the background or an overlap is missing.

The snapshot is temporary and local to each mounted canvas. A changed
image reference, missing shape, changed object, revision or pending eraser
status invalidates an entry. Use full painting for camera and order changes,
a region covering at least 40% of the bitmap, and unsupported contents.
A visible frame, link, arrow, embedded frame or bound label can disable
the optimization for the whole view. The zoom preview and the active ink
layer remain separate. No scene or archive migration is needed.

Run the [static edit checks](../scripts/BROWSER_TESTS.md#static-edits-on-dense-boards)
and the existing zoom interruption tests in both engines.

## Freehand hit testing

Revision 16 uses the existing versioned scene bounds in the fork before
building a polyline for an unselected, unbound freehand element. Include
zoom tolerance and a conservative margin. Exact hit testing still decides
membership and selection order. The host retains the existing marker lock
gate. No dependency on eraser trail drawing or static paint snapshots.
Compare to host 65cd5000ae90a796b299f45288b57249c4d21f7e with revision 15.
Use the fork ink hit tests and the dense static edit browser checks.


## Stabilized pen

Revision 17 applies profile D to new pen gestures on Teacher and Room.
`stroke-sampling.ts` filters interior points using event time, including
coalesced input. The time constant is 25 ms. Keep the unfiltered tip for
clipping and release, and commit a filtered point only when another point
arrives. The spacing threshold is measured in screen pixels. Markers retain
their distance sampler and straightening behavior.

Store only the native centerline, fixed pressure and the existing ink role
with numeric penGeometryVersion 3. No timestamp history or migration.
Keep the calibrated toolbar widths. Preview and commit both use the complete
endpoint to avoid changing shape on release. The fork uses smoothing 0.6
and streamline 0.61 for this profile. Version 2 and untagged strokes keep
their previous renderer. Include the profile in the opening path cache key.

Room sends already sampled points to the teacher once. Do not filter them
again. For the reverse projection, only the recognized numeric version
crosses the public boundary. Reconstruct the local profile for viewer
updates, annotations and raster exports. Never forward private customData.
See the [comparison](DESKTOP_PERFORMANCE.md#stabilized-pen-comparison).

### Live pen in revision 18

The existing new-element canvas schedules painting in the React layout
phase. For transparent D strokes on that layer the renderer builds Path2D
quadratics from the same complete outline as SVG. Keep the existing bitmap
size, padding, offsets and alpha blending. Drawing directly on the viewport
changed edge pixels on release. The layer owns one reusable bitmap, never
shared with a saved element. The path can be reused on commit through the
ordinary shape cache. A changed endpoint gets a new path. The opening path
factory also uses getFreeDrawCanvasPath so redo, restore and live D paths
use identical canvas commands. Keep the existing opening-cache key and
limits. SVG export, version 2 and untagged strokes keep their renderer.

Run `node ink-preview.browser.mjs` for pixel parity, cancellation, undo and
the real release point. Use `--measure --minute --pen` for the continuous
60 Hz route with Room. The full outline is still linear in point count.

### Reuse of pen samples in revision 19

Only the live D layer can remember an interior centerline. From 64 input
points the fork checks the calibrated size and all previous local point
values. A shifted origin, edited prefix or shortened stroke recomputes
the interior. Never reuse the raw tip. The existing perfect-freehand
filter processes new samples. R19 still evaluated the full outline.
A tap, short stroke, static render, restore and SVG export continue to
use the ordinary complete filter. No change to tool sampling, history,
archive fields, public projection or Room delivery.

Use `INK_ENGINE=webkit node ink-preview.browser.mjs --measure --two-minutes --pen --trace-stalls`
for a 7,200-move stress run. The optional trace adds an independent blank
page and an 8 ms timer in each page. Entries in stalls are start offset
in milliseconds, kind and duration for intervals of at least 40 ms.
Compare runs with the same instrumentation. Timers and windows sharing
a process cannot by themselves identify a GC or GPU stall.

### Live pen outline in revision 20

The same layer cache owns both edges of a long D stroke. A point becomes
stable once its successor is permanent and at least three units of filtered
length follow it. This matches the corner lookahead and terminal trim in
perfect-freehand 1.2.0. A moving or retracting tip only changes provisional
vertices and the end cap. Preserve the previous direction and corner state.
Invalidating the centerline discards its edges too.

The fast path assumes constant width, round caps, no taper and no pressure
variation. Run the exact outline comparisons in the fork before modifying
these assumptions. Static rendering, SVG, earlier profiles and small boards
without the live layer keep the library implementation. Prefix validation,
assembling a single closed path and canvas filling still scale with length.
Use the same R19 diagnostic command above for comparisons.
