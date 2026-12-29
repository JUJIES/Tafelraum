# Native HTML zoom experiment

Use macOS with a graphical session, Xcode with Swift 6, Node 22.18+ and the
normal Surface Shell dependencies. Run from the repository root, one process
at a time. Keep the display configuration stable and leave the test window
uncovered. ScreenCaptureKit needs access to capture the test window.

```sh
node scripts/html-zoom-lab/run.mjs 2
node scripts/html-zoom-lab/run.mjs 3
```

The runner compiles a temporary native meter and starts the real teacher
CanvasSurface clip fixture against a disposable synthetic archive. It opens
a non-activating WKWebView near the right screen edge. Only that process's
test window is captured. See `output/html-zoom-lab/{2x,3x}/` for screenshots,
raw samples and summaries. Running again replaces the corresponding output.

## Prototype

The scene zooms from 100% to 300% in 30 scripted camera steps. After 80 ms
of rest, WKWebView magnifies around the top left. An inverse root transform
keeps the worksheet at the same physical size. The next camera change drops
this compensation immediately. The argument selects native magnification.
Both runs use the same final board zoom.

WebKit and the host may present their scale changes in different frames.
The lab holds a temporary WKWebView snapshot over that handoff for three
animation callbacks. It passes input through but briefly freezes visible
motion. Its cost is included in the comparison. A new zoom cancels the
pending snapshot and removes any remaining overlay.

- Compare the first line, SVG, animated text, button and the deliberately
  low-resolution canvas. Its 105 × 80 source cannot gain extra pixels here.
- Four captured cycles measure time from the last zoom request to improved
  edges. Four scanlines count intermediate red values on the fixed heading.
  The ink and edge thresholds are specific to this sheet, font and display.
  Inspect the PNGs and raw counts on other systems. Missing results are
  inconclusive. `improvementMs` includes the first sharper still. `liveMs`
  counts the first improved sample at least 17 ms after overlay removal.
  `misalignedSamples` flags ink coverage outside the expected range during
  that transition. The runner checks scroll, input, layout and native clicks.
- After stopping capture, four reference and four prototype cycles alternate
  in counterbalanced order. Times in ms are intervals between host animation
  callbacks during zoom, the next 500 ms, one second at rest and zoom out
  including 400 ms of settling. These are pacing samples, not GPU timings.

## Limits

This tests the teacher fixture on one display. The outer viewport and input
coordinate system change with native magnification. Validate outer tools,
drawing, frame dragging, Room, rotation, responsive layout and multiple
materials before considering an integration. The meter and its messaging
bridge are test-only. Never load third-party content or a real archive here.

## Local observation, 2026-12-28

Base 06885c72c215594c4b5bcc218be905c117fed1fa, arm64 macOS 26, 1160 × 840
test window. Four captured cycles and four uncaptured timing runs per mode.

| Native scale | First improvement | Live image | Longest callback gap during switch | Snapshot hold across all cycles |
| --- | --- | --- | --- | --- |
| 2× | 103–118 ms | 140–173 ms | 50 ms | 31–59 ms |
| 3× | 104–118 ms | 171–186 ms | 59 ms | 58–74 ms |

Both kept 13.3 ms mean callback intervals during zoom in and after settling,
matching the baseline. No measured heading jumps in the final runs. The 2×
image retained slight softness. Prefer testing 2× first for interaction.
No production decision, GPU utilization or memory estimate follows from this.

## 2× coordinate experiment

Run sequentially on macOS with the same setup.

```sh
node scripts/html-zoom-lab/run.mjs 2 --framed
node scripts/html-zoom-lab/run.mjs 2 --input
```

The framed modes put the board in a same-origin frame at the original test
window dimensions. Only the outer shell uses WKWebView page zoom and the
inverse CSS transform. The editor retains its viewport and pointer space.
The worksheet remains in its existing sandbox. Native magnification alone
let the parent scroll by 7 units, displacing a stroke by 14 screen pixels.

The input run injects native mouse events into the test view. It checks
pointer paths and saved ink, marker ribbon bounds, panning, sheet movement
with attached ink, HTML button clicks, scroll and form state. Compare before,
during and after 2× rendering at 300% board zoom. Start additional strokes
35, 80, 100 and 150 ms after the final zoom request. Each path is compared
with the commanded coordinates in window points, with tolerance 0.5.
Look in `output/html-zoom-lab/2x-input` and `2x-framed` for separate results.

An active board gesture defers sharpening until release. Events arriving
while the native and CSS changes are in flight are held in the test web view
until the still is removed. `buffered` records queue length and the oldest
event's wait in ms. This can delay ink even if geometry is exact.

This fixture has a fixed window size. A production embedding design would
need resizing, cancellation, focus, real trackpad, pen and touch checks,
Room, and a review of top-level-only privileges such as teacher AI actions.
Keep the existing top-level security checks intact.

### Constant density comparison

```sh
node scripts/html-zoom-lab/run.mjs 2 --steady
node scripts/html-zoom-lab/run.mjs 2 --steady --input
```

This uses the same fixed-size outer shell but activates 2× before the
gesture block. It stays active during camera movement and immediately
following strokes. For baseline comparisons only, the runner changes
density between blocks and waits 450 ms. The steady variant has no still
or native input queue during the gesture. Its latency measures arrival
of the enlarged line at the destination, including the camera update.
The handoff misalignment count applies only to dynamic runs.

### Multi-sheet load comparison

Run each case separately on macOS with other WebKit apps idle. Use the same
display setup throughout. The first number is constant density, the second is
the grid side. Each invocation gets a fresh synthetic archive and native host.

```sh
for side in 2 3; do
  for density in 1 2; do
    node scripts/html-zoom-lab/run.mjs "$density" "$side" --load
    node scripts/html-zoom-lab/run.mjs "$density" "$side" --load --room
  done
done
```

The board contains four or nine animated worksheets and 125 text, line and
rectangle elements per sheet. Both densities use the same fixed 1160 × 840
shell. Room opens the real projection in a second WKWebView with the same
density and data store. Both nonactivating windows sit at the screen edges.
The probe checks the frame layout after three zoom and pan cycles against
each view's initial layout. The smaller grid travels from 100% to 300%,
the larger from 67% to 200% to fit all sheets at the start. Compare
densities within a grid. The motion phase takes six seconds with two
seconds of stationary camera on each side. The worksheets keep animating.

By default the lab sends absolute positions through applyCanvasZoom, which
keeps element rasters during motion and schedules the final sharp pass.
Append one optional scene control and one optional camera control.

- `--html` omits all drawing elements. `--drawing` omits all worksheets.
- `--direct` writes the same absolute positions without raster reuse on the
  teacher side. This deliberately stresses the renderer.
- `--wheel` sends Ctrl-wheel commands through the editor API used by canvas
  and worksheet wheel input. Its pivot and normalized steps differ from the
  absolute path. It returns to the original camera via applyCanvasZoom.
  This exercises the editor after event dispatch, without physical hardware.

Inspect raw.log and summary.json under output/html-zoom-lab/*-load-*.
The lab counts canvas elements created by each board document (excluding
worksheet internals) and outgoing BroadcastChannel camera and frame
messages. These counters do not track GPU texture allocations. Inspect the
settled phase too. Returning to the initial zoom may reuse original
rasters and understate the final repaint cost at a different scale.
Frame times in ms are animation callback intervals in the two shells.
They measure scheduling stalls and can differ from presented frames or
Room update latency. The host samples physical footprint and CPU time
every 250 ms and at phase boundaries using proc_pid_rusage. This includes
the native process and newly started WebKit GPU, network and content
helpers. The runner rejects unexpected helper counts or lost processes.
The meter excludes separately installed Playwright WebKit Development
executables identified by path. Unknown helpers still count toward the
startup check. Repeat an ambiguous run in isolation. CPU percentages use one logical
core as 100%. Peaks are sampled estimates. The totals exclude the Vite
server and WindowServer and do not isolate GPU memory. Short runs cannot
establish whether cached allocations will be released over longer periods.

### Sharp paint after a zoom

```sh
node scripts/html-zoom-lab/run.mjs 1 3 --load --room --settle
```

After the continuous run, alternate between two new zoom levels twice
with a pause at each. This exercises the final raster work even when the
previous gesture returned to its original scale. Use the default camera
and include drawing elements. The outer window records the first animation
callback after the static renderer draws axis-aligned bitmaps with smoothing
disabled and removes any temporary transform. Times start at the teacher
command in both views. The probe records the largest callback gap in the
first second, then hashes the static canvas outside that interval. Both
visits to each destination must produce identical pixels within each view.

These measurements include Room delivery but exclude physical scanout
and the contents of HTML frames. The usual motion and settled metrics
still cover the preceding continuous run. Read the separate stops array
for individual sharp paint times (ms), worst gaps (max) and board canvas
creation counts (created).

### Visible worksheet layers

```sh
node scripts/html-zoom-lab/run.mjs 1 3 --load --selective --room
```

This macOS-only probe needs ScreenCaptureKit access. The ordinary sheet
remains unchanged. The additional selective.html fixture separates the
non-interactive text from its layout and enlarges the private drawing
buffer at a fixed CSS size. Its canvas claims drag input with
`data-tafelraum-interactive`. Otherwise Room scrolls neutral content.

In each view the lab checks the four intersecting frames of a nine-sheet
grid 100 ms after a zoom to 200%. The fixed test viewport uses axis-aligned
rectangles without covers. This is a one-shot comparison of 1×, 2× and
reset. Only visible sheets receive the density message. The probe checks
their buffer sizes and tests the first sheet's viewport, scroll position,
form state, native button click and drag endpoints. Compare the six PNGs
and summary.selective in the visible-gesture-mixed-load-3-room-1x folder.
Callback intervals cover 550 ms per switch before interaction and capture.
The runner checks green pixels just inside and outside the four corners
of the first sheet's timer swatch in each captured state. Keep the sample
points aligned with sheet.html and the 100 px scroll offset. This catches
paint moving independently of the drag target. The manual density rule
must match the host transform origin at the top left. Before this correction
the manual 2× canvas moved 52.5 × 40 logical px even though clicks passed.
The regular motion data precedes this comparison. For the actual app bridge run
`node scripts/html-zoom-lab/run.mjs 1 3 --load --host-density --room`.
The probes only read the buffers in this mode. Check all nine frames
400 ms after zoom, including the five outside the viewport, and again
after returning to 100%. The host run captures the enlarged state only.
Its 550 ms timing window covers steady rendering after the switch.

### Fixed Room clips

Run these separately on macOS with the same window and display arrangement.

```sh
node scripts/html-zoom-lab/run.mjs 2 3 --load --room --clips --drawing
node scripts/html-zoom-lab/run.mjs 2 3 --load --room --clips
```

Here the first argument controls Room alone. Keep 2× for raster comparisons.
The teacher retains normal page zoom. At 2× the probe uses the desktop Room surface and checks its logical viewport. Start on a detail clip, exercise the
teacher camera, then switch to an overview and back twice. The second command
adds nine animated HTML packages. Inspect `stops.room` in the corresponding
`output/html-zoom-lab/clips-*/summary.json`. Compare the first and third
entries. The longest callback gap includes any work after the first sharp
draw. Neither metric measures the time a display takes to present pixels.
The static canvas hashes must match on return to each clip within a run.
Use window captures separately for HTML and antialiasing comparisons.

### Teacher density with production Room scaling

Run sequentially on macOS, with a stable display arrangement. Use Node 22.18+
and the dependencies described above. The first argument selects the teacher
density at launch. Both runs keep the desktop Room surface at 2×.

```sh
node --test scripts/html-zoom-lab/teacher.test.mjs
node scripts/html-zoom-lab/run.mjs 1 3 --teacher --load --room --wheel --host-density
node scripts/html-zoom-lab/run.mjs 2 3 --teacher --load --room --wheel --host-density
node scripts/html-zoom-lab/run.mjs 2 --input --steady
```

At 1× the teacher fixture runs directly in WKWebView. At 2× a 200% iframe
with an inverse scale holds the same 1160 × 840 logical board throughout
the run. Check `views` in each teacher-prefixed summary for the outer viewport,
board viewport and iframe bounds. The two wheel runs use the same nine
worksheets and 1,125 drawing elements. The host-density stage checks both
views after motion, including actual worksheet drag and click coordinates.
For legacy HTML omit `--host-density`. Keep the old combined-density runs
separate. Their first argument normally changes both windows.

The separate steady input run compares fixed-density blocks at 300% board
zoom. Inspect board-shotbase.png and board-shotmag.png in 2x-input-steady.
Both input blocks use the frame. The load trial additionally tests the
direct 1× baseline. The prototype uses CanvasSurface and a temporary archive.
It does not wrap the full Tauri app or change any saved preferences.

### Whole-sheet preview (development only)

Run `node scripts/html-zoom-lab/whole-sheet.mjs` from the repository root and
open the printed loopback URL. Stop with Ctrl+C to discard the temporary
archive. This exercises the real teacher CanvasSurface with a frozen
[v1 chart fixture](fixtures/starter-chart/index.html) for compatibility checks.
The [new native chart](../../docs/agent-examples/starter-chart/index.html)
uses a single SVG for screen and print and needs no density transition.
Compare “Nur Diagramm” and “Ganzes Blatt” above 100% board zoom. Use Hand
to pan, Auswahl to enter text. Check that the input survives mode changes.
The lab uses the existing visibility and density signal, applies double zoom
with inverse scaling to the fixed A4 page and cancels nested plot scaling.
The table has a fixed minimum height to avoid a WebKit rounding shift.
This only tests the fixed starter layout. It does not validate variable
page heights, other packages, multiple sheets or the installed app.
Optical font sizing is disabled on screen to preserve line breaks across the density switch in WebKit.

Run `node scripts/html-zoom-lab/whole-sheet-check.mjs` to launch a separate
temporary archive with nine copies of the chart. The WebKit and Chromium
check compares word positions by line, field boxes and the count of
high-resolution diagrams after settling at 50%, 100%, 110% and 200%.
The demo uses Arial because system-ui still moved a word between lines
in Chromium on the test Mac. This is a fixture choice, not a font policy.
These checks do not measure motion performance or cover other templates.

Native Mac regression: at double density a 1123 px logical page reported
561.5 px transformed height. Use offsetHeight for the outer layout and
verify that hit targets remain inside it. Also check inherited line heights.
In one model-authored chart a 26 px line became 13 px. A unitless line height
kept all three field positions stable. Test native WebKit separately from
Playwright WebKit, which did not reproduce the clipping.
