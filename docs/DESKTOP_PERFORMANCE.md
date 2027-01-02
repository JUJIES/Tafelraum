# Diagnose desktop responsiveness

In the teacher window open **Settings → Performance diagnostics**
(**Einstellungen → Leistungsdiagnose**). Choose **Record now** or arm
**Record on next launch** once and reopen the app. Reloading the teacher
page also consumes this setting. Recording starts off. No overlay appears on
the canvas or classroom display. Stop explicitly for a final sample.
A run ends after about an hour. Closing the app can leave the last interval
incomplete. Previous complete samples remain usable.

## Read and compare

Use **Open local data folder** and open the sibling of the lesson archive
named `performance`. On the personal Mac the directory is
`~/Library/Application Support/app.jujies.tafelraum/performance/`.
For the Public app see [data locations](DATA_AND_PRIVACY.md).
Each run creates a private `run-<start time in milliseconds>-<random>.jsonl`
file. Retention covers the eight latest runs. Delete reports in this folder
after recording if no longer needed. No upload or archive scan is involved.

For a requested investigation, Codex can inspect just the selected
diagnostic files, including the complete lines of a live report. From
the source root run with Node 22 or later, in baseline-first order.

```sh
node scripts/compare-desktop-performance.mjs "/path/to/first.jsonl" "/path/to/second.jsonl"
```

1. Compare the same build, display, window size, power settings and tasks.
   Repeat launches separately from warm sessions. Use an isolated test
   instance for a small synthetic archive. Never swap the working archive.
2. Repeat a fixed sequence three times. Open a lesson, pan and zoom,
   write, open a material, switch lessons, then repeat with Room active.
   Include a quiet run and a normal workload. Allow at least a minute
   of interaction per run for meaningful rates. Keep external profiling
   conditions consistent.
3. Compare load phases and the five slowest sampling windows. A slow
   catalogue request, slow client merge and slow scene application point
   to different work. Check whether stalls also occur without archive
   requests. Correlation with high processor use alone cannot identify
   the cause. Use Instruments for native process and compositor attribution.

## Reading the numbers

- The header identifies the source version, an index fingerprint,
  WebView versus browser, host age and time since navigation. The fingerprint
  distinguishes web assets but does not identify a signed release.
- The teacher samples visible `requestAnimationFrame` intervals. FPS is
  callbacks divided by their elapsed time. Gaps over 33.3, 50 and 100 ms
  are nested counts. Motion covers intervals near scrolling, pointer input,
  keys and CSS animation or transition starts (450 ms). Input latency is
  event timestamp to next callback. These are estimates of UI responsiveness.
  They do not measure displayed GPU frames, Room FPS or actual pen-to-pixel
  time. Hidden windows reset the interval. Energy saving and OS throttling
  can reduce rates. The sampler itself adds work.
- `firstSceneMs` runs from teacher web navigation to the first ready scene,
  excluding native launch before navigation. `catalog` includes transfer and
  parsing, `merge` includes building classes, `board` measures scene data
  preparation, `ready` measures waiting for the editor. `switch` measures
  switch preparation including pending saves. Pair the latest accepted
  switch with the next ready event. Compare `completedSwitches` and the
  median, p95 and maximum of this interval. Readiness does not cover all
  image draws or HTML input gates. `sinceReadyMs` measures from the most
  recent ready event to the end of a reported gap. Phases can overlap.
  Counts describe catalogue lessons and initially loaded scene elements.
- For a scene that references files, `imageLocal` measures the IndexedDB
  lookup, `imageArchive` the foreground request through response processing
  and `imageCache` the attempt to store the resolved originals locally.
  `imageWait` measures one eligible file from the editor's request to
  settlement, including scheduling and any outstanding decode. A prepared
  or already decoded image can have almost no wait. This excludes later
  drawing, compositing and display time.
- The teacher retains the longest observation of each image phase per
  sampling window, within the existing limit of 32 events. Navigation
  events take precedence. The comparison's `overlap` column checks which
  recorded intervals intersect each reported frame gap, including phases
  that finish in another window. An overlap is a lead to investigate.
  Avoid adding these durations or treating them as proof of the cause.
  A missing phase can mean no matching work, an older build or an
  observation that did not fit in the sample.
- Every two seconds the desktop host adds machine-wide CPU percentage,
  Node server CPU (100% equals one core), server resident memory, OS free
  memory and approximate excess delay of a 20 ms event-loop probe. Free
  memory alone cannot establish memory pressure. Slow samples can span
  longer windows. Room and assistant flags reflect the sampling instant.
  Archive requests are grouped by completion window with count, maximum
  response time and error count. A missing initial board is expected.
  Windows align approximately, without tracing individual requests.
  The server groups canvas asset reads under `assets`, including neighbor
  preparation. Older versions counted these POST requests in `write`.
  Board confirmations and actual asset changes still count as writes.
- Only allowlisted metrics and phases are stored. No lesson or chat IDs,
  keys pressed, file names, URLs, prompts, screenshots or lesson content.
  Start time, activity patterns and aggregate counts can still be private.

## Synthetic checks

In `prototypes/surface-shell-a-b` run `node --test desktop-performance.test.mjs desktop-server.test.mjs`,
then `npm run build` and `node desktop-performance.browser.mjs`.
The last command serves built assets with the desktop server on loopback,
checks temporary archives in WebKit and Chromium and deliberately stalls
one frame. Never use these short runs as a real classroom benchmark.

### Navigation comparison

From the same directory run the following separately on an idle machine.
Use the second command only with a trusted desktop resource directory.
It loads the packaged server code and web assets in a separate process.

```sh
npm run build
node navigation-performance.browser.mjs
node navigation-performance.browser.mjs /path/to/desktop-resources
ENGINE=chromium node navigation-performance.browser.mjs
DENSE=1 SWITCHES_ONLY=1 node navigation-performance.browser.mjs
SWITCHES_ONLY=1 PHOTOS=20 LESSONS=5000 VISIBLE=50 INK_STROKES=40 RICH_TEXTS=1 node navigation-performance.browser.mjs
WINDOW_WIDTH=1080 ASSISTANT=1 MESSAGES=78 RICH_TEXTS=6 node navigation-performance.browser.mjs
```

The default WebKit run uses a temporary archive with 88 lessons, two
boards of 24 rectangles each and an intercepted chat with 18 exchanges.
No login or model is required. Each action runs twice per round for six
rounds by default. `ASSISTANT=1` also opens and closes the assistant.
`MESSAGES` controls the synthetic conversation length. `WINDOW_WIDTH`
starts at 1440 CSS pixels and must be at least 1000 for the expanded archive. The development run starts counting after the initial conversation loads.
Counts include the warm-up round. With an unchanged chat expect zero
`fullReads` and one `contextReads` request for each lesson switch. A slow
first mount can start a context-free poll after 120 ms. Later editor
mounts keep the conversation cursor. Older comparison builds can still
report full reads on every switch.

Use `PHOTOS=1` through `PHOTOS=35` with `SWITCHES_ONLY=1` and the default
window width for two image-heavy boards. Each image has deterministic
noise and a distinct width. The test allows 950 ms per switch. It checks
that each original was drawn, follows the resulting bitmaps to the
connected static canvas and verifies saved element IDs. Compare time to
the last photo with cumulative time in the first draw calls and the
largest frame gap. Drawing commands can return before a browser displays
their result. Compare within each engine. As the initial lesson starts
without neighbor preparation, returns need not be equally warm.

Set `DENSE=1` for 480 rectangles per board. Set `SWITCHES_ONLY=1` for
alternating lessons without intervening panel actions. Compare the same
mode on both builds. `snapshotWrites` counts attempted IndexedDB snapshot
puts. `boardWrites` counts browser board PUT and POST requests, including
warm-up, automatic saves and revision-only confirmations. Neither count measures physical disk writes.
The source flush covers the switch phase before target reads start.
Board and ready durations can overlap. Their offsets from the end of the
flush include editor mounting and must not be added together.

Timing pairs are median and maximum in milliseconds over the measured
actions after the warm-up round (ten per action type by default). For panels, first and last track workspace geometry changes.
For lessons they mark removal of the previous editor. Worst is the
longest frame interval during each 510 ms observation, changes is a count.
`over33` counts actions with at least one callback gap over 1/30 second.
The separate switch-through-ready time runs from the start of the save
phase through the ready event of the new scene. This includes remounting.
Programmatic clicks exclude physical input and native compositing. Compare
like runs and confirm results with a separate installed desktop recording.
After measurement, keyboard toggles check that reduced motion suppresses
the panel transitions.

On one WebKit comparison against the 6f224467a204 production build,
median time to final geometry fell from 281 to 161 ms for the archive
and 274 to 160 ms for the toolbar. Median switch through ready changed
from 54 to 52 ms, within run-to-run variation. Context-free full chat
requests fell from 12 to zero. Treat these as observations, not timing
thresholds or proof of native desktop performance.

In the subsequent dense switches-only check, two WebKit runs of
`bb180add7879` made 51 snapshot puts each. The two optimized runs made
28 each. Median switch times were 64 and 60 ms before, 56 and 60 ms after.
Other browser checks were running, so the timing ranges overlap.
`warmWrites` excludes the first round. For this fixture the development
build checks for one draft and one acknowledgement per departure after
warm-up. Resource comparisons report older behaviour without enforcing
this count. The separate `node lesson-chat-results.browser.mjs` check holds
a material list response open across a lesson change to detect duplicate
requests for visible references.

## Scaling within a class

After `npm run build`, run these in the application folder. Use the same
script and an optional resources path for the comparison build.

```sh
npm run test:archive-window-browser
npm run test:agent-switch-browser
SWITCHES_ONLY=1 LESSONS=1500 node navigation-performance.browser.mjs
SWITCHES_ONLY=1 LESSONS=1500 ACROSS_SERIES=1 node navigation-performance.browser.mjs
SWITCHES_ONLY=1 LESSONS=10000 VISIBLE=100 ACROSS_SERIES=1 node navigation-performance.browser.mjs
```

`VISIBLE` sets the number of lessons in the current class. The script
reports the number of mounted buttons separately. `ACROSS_SERIES` places
the second destination in the next series in the same class. The buttons
stay adjacent, with their records at opposite ends of the catalog.
The two launch times measure from page navigation to first canvas and
buttons, then through the initial catalog PUT. This includes creating
missing files in a synthetic archive. It does not time the native launch
or a class-picker action. Switching begins after the PUT succeeds.

One WebKit comparison using production web builds against `b80c7b5d500f`.
Values are milliseconds, baseline → updated, over ten warm switches.
Other browser tests ran concurrently. Treat these as samples.

| Archive / active class | Target | Switch through ready, median | Maximum | Largest frame gap, maximum | Mounted rows after |
| --- | --- | ---: | ---: | ---: | ---: |
| 1,500 / 1,500 | Same series | 97 → 52 | 112 → 70 | 76 → 37 | 32 |
| 1,500 / 1,500 | Next series | 116 → 53 | 136 → 66 | 88 → 46 | 33 |
| 10,000 / 100 | Next series | 65 → 46 | 76 → 48 | 34 → 34 | 21 |

In the last scenario the initial PUT finished after 3.04 → 3.86 seconds.
A second run took 4.19 → 3.78 seconds with median switches of 69 → 44 ms.
There is no consistent startup improvement. With multiple classes the
script also selects another class and returns after the switches. Time
to the first frame with the expected row was 13/13 → 17/12 ms in the
second run. These two samples cover the class list change alone.

## Repeated switches inside one series

Run after building the application. Pass the same script a comparison
resources directory containing `web` and `server` to test an earlier build.

```sh
ROUNDS=50 SWITCHES_ONLY=1 LESSONS=1500 node navigation-performance.browser.mjs
DENSE=1 SWITCHES_ONLY=1 LESSONS=1500 node navigation-performance.browser.mjs
```

`ROUNDS` defaults to five measured round trips after one warm-up trip.
The first command measures 100 switches. The script checks IDs on both
saved boards at the end. Feedback means the first animation callback
that observes the pending or selected row. A callback precedes paint.
Switch through ready includes the source flush and application of the
target scene. p95 uses the nearest rank. Hardware latency, compositing
and the native WebView need a separate desktop recording.

In a profiling build against `b78843d33e6b`, ten switches in a class of
1,500 lessons ran the archive tree component 53 → 10 times. The profiler
also sees the lightweight event wrapper and local feedback updates.
A separate Chromium trace of 12 toggles per panel with 480 objects and
78 chat exchanges recorded 326 → 215 ms of total style recalculation for
the archive and 317 → 260 ms for chat. Toolbar results varied (71 → 81 ms
in one run). WebKit showed no consistent frame-rate gain. Keep testing
pointer alignment at all four docks when changing these styles.

Two isolated experiments explored faster switches. Resetting and reusing a
single Excalidraw instance with a separate startup editor cut a sample
median from 48 to 30 ms at 88 lessons, but increased it from 46 to 56 ms
at 5,000 lessons with 300 in the class. Reused file IDs and retained
references crossed lesson boundaries in the lab. Keep the per-lesson key.

Preparing adjacent boards and checking their file revision on demand
made 19 speculative reads per 12 switches in one back-and-forth sequence.
All 12 checks hit, with no reliable speedup. Replacing the next board
through a conditional write invalidated its prepared copy in WebKit and
Chromium. Neither experiment is enabled. Recheck removals, material
identity, startup, Undo and stale agent handles before any new trial.

For the integrated changes, sequential WebKit runs without the other
test suites used 1,500 lessons in one series and 20 measured departures
each, in baseline / updated / updated / baseline order.

| ms | Baseline 1 | Updated 1 | Updated 2 | Baseline 2 |
| --- | ---: | ---: | ---: | ---: |
| Switch through ready, median | 39 | 42 | 37 | 48 |
| Switch through ready, p95 | 60 | 57 | 64 | 61 |
| First callback with row feedback, maximum | 47 | 36 | 36 | 52 |
| Longest frame interval | 40 | 36 | 39 | 39 |

The two updated runs with 100 warm departures under concurrent browser
test load had medians of 40 and 56 ms, p95 of 62 and 126 ms. Background
load varied. These observations support reducing work and acknowledging
a pending selection. They do not establish a consistent end-to-end speedup.

## Formatted text on return visits

Build the app and run from its directory. Set `RICH_TEXTS` to 1–12 to
replace that many of the 24 rectangles on each board with styled sources.

```sh
ROUNDS=8 SWITCHES_ONLY=1 RICH_TEXTS=6 node navigation-performance.browser.mjs
ENGINE=chromium ROUNDS=8 SWITCHES_ONLY=1 RICH_TEXTS=6 node navigation-performance.browser.mjs
```

The first round trip primes the two boards. Subsequent switches record
the first draw of each distinct text PNG into the engine bitmap after
the previous canvas detaches. The reported duration ends with the last
of those draws. This can follow the editor's ready event and precedes
screen presentation. Identification uses the fixture's known width and
2× raster scale. Keep both in sync when changing the fixture. The script
also counts encodes and checks the saved source text, styles, IDs and
rendition links. After warm-up an unchanged departure needs no IndexedDB
snapshot writes. The source still requires archive confirmation. Full edits
continue to require a draft and acknowledgement.

A returning editor attaches matching PNGs to its initial scene. Only a
loaded, unchanged set of relevant font faces can supply these hits. Missing
entries wait for the normal font registration and rendering phase. Rebuild
the rendition from the source. When image identity and geometry also match,
carry over only its index, seed, versions and update time. Recreating these
values at random previously queued another draft for an unchanged board.

Cache reuse is limited to 64 recent rasters plus entries associated with
live source objects. First visits, changed fonts, edits and evictions can
still require a new bitmap. Rerun the plain control with `RICH_TEXTS=0`.

Production browser comparison with `d078582fd75c2fd342ec110208956e43cd9207a5`,
88 synthetic lessons and six styled texts per target. WebKit ran 16
measured switches per build in each order. Across 32 switches per build,
median ready time moved from 40 to 38 ms and median last text draw from
68 to 51 ms (p95 81 to 66 ms). Repeated PNG encodes dropped from 192 to
zero. Chromium recorded 55.5 to 44.4 ms for the last draw in a single
12-switch comparison. Other functional tests ran concurrently. These
are sample results for repeated visits with stable fonts. Measure the
installed WebView separately before estimating classroom latency.

Two more WebKit comparisons without concurrent functional tests (12
switches per build in each order) gave last-draw medians of 66 → 70 ms
and 67.5 → 59.5 ms. Across all 56 WebKit switches per build with six
texts the median was 68 → 55.5 ms. From the first animation callback
observing the old canvas detached to the final text draw it was 41 → 26 ms.
Ready time was 40 → 42 ms. Do not infer a general reduction in switch
latency from the text optimization alone.

## Handwriting on repeated visits

After building, run from the application directory. One warm-up round trip
precedes 16 measured departures. Both saved lessons must retain every stroke
ID, point and pressure value alongside the formatted text and its rendition.

```sh
INK_STROKES=120 RICH_TEXTS=1 ROUNDS=8 SWITCHES_ONLY=1 node navigation-performance.browser.mjs
```

Each stroke has 225 points. A separate local macOS WKWebView probe held
the frontend at `a0ba2dee8319` and alternated the original and updated
server in A/B/B/A order, with fresh synthetic archives and 32 measured
switches per server. Median board PUT time was 21 → 12 ms. Source flush
was 43 → 32.5 ms and switch through ready was 85 → 76 ms (p95 95 → 88).
The median longest frame interval changed little (36 → 35 ms). Results
apply to repeated unchanged saves. Edited scenes still require encoding.
The probe used a test WebView, with no installed archive or actual input.

### Returning to handwriting

Use a production build. Run these commands in the application directory.

```sh
npm run build
CHECK_INK_REUSE=1 INK_STROKES=120 SWITCHES_ONLY=1 RICH_TEXTS=1 ENGINE=webkit node navigation-performance.browser.mjs
CHECK_INK_REUSE=1 INK_STROKES=120 SWITCHES_ONLY=1 RICH_TEXTS=1 ENGINE=chromium node navigation-performance.browser.mjs
```

This opt-in check uses 240 distinct strokes across two boards. It counts
Path2D identities passed to the actual canvas fill operation, then verifies
repeated paints without additional paths. The ordinary timing fixture
retains its original three waveforms and avoids this instrumentation.
`worstP95` is the 95th percentile of each action's longest frame gap.

In the [fork lab](ENGINE_LAB.md), both dev and production builds use
the typed renderer callbacks in `canvas/configure-engine.ts`. Check the
points array identity, path immutability and package integrity on upgrade.
The map
evicts least recently used paths above 512 entries or 96,000 source points.
Strokes outside 8–4,096 points use the original constructor. First visits
with new geometry still pay the full outline cost.

Mac comparison with `d35d78c`, synthetic production builds and the local
desktop server. Alternate two adjacent boards every 510 ms, omit the
first two switches per run, use two runs per build in opposite orders
and exclude switches around visibility changes. Each stroke has 225
points and its own waveform. The first four cases use a nonactivating
1%-opacity macOS WKWebView at 1,440 × 868, scale 1. The last uses
Playwright WebKit at scale 2. Times are milliseconds, before → after.
Use the distribution of per-switch frame gaps as well as draw completion.

| Board | Switches | Longest gap, median | Longest gap, p95 | Last text draw, median |
| --- | ---: | ---: | ---: | ---: |
| 120 strokes, 2 images, 1 note | 24 → 24 | 34 → 29 | 43 → 34 | 65 → 67 |
| 200 strokes, 1 note | 23 → 23 | 73 → 36 | 90 → 46 | 106 → 78 |
| 5,000 lessons, 54 strokes, 2 images, 1 note | 20 → 19 | 27.5 → 30 | 42 → 41 | 60 → 60 |
| 6 notes, no ink | 32 → 32 | 27.5 → 28 | 37 → 38 | 43 → 45 |
| Playwright WebKit, 120 strokes, 2 images, 1 note | 20 → 20 | 33 → 30 | 37 → 37 | 63 → 62 |

On the 120-stroke Mac board, switches with gaps above 33.3 ms fell from
14 of 24 to 2 of 24. With 200 strokes, 16 of 23 switches still exceeded
that threshold. On the latter board the median total excess above 33.3 ms
per frame fell from 39.7 to 2.7 ms per switch. The text-only control
includes a second comparison with reversed order. Window visibility,
system load and board composition affect timing. Read these as samples
of return visits, not physical display measurements. Confirm pixel identity
on the static canvas and exercise the agent through the production server
after changing the renderer.

## First visits to image-heavy boards

The build adapter above also passes restored files to `opening-images.ts`
when Excalidraw first populates its image cache. WebKit placements in
`canvas-material-placement.ts` also register new files for on-demand
decode before the first draw. Keep the original file and skip speculative
batch work during a drop. Chromium uses its ordinary placement loader.
PNG, JPEG and WebP
data URLs from 64 KiB through 16 MiB of encoded characters qualify.
Early work stays bounded to 12 images and 16 MiB total per opening.
These limits do not bound decoded pixel memory. On WebKit, additional
eligible files can use the same staggered loader only when requested by
the editor. Other engines use the ordinary loader beyond the early
budget. A failed decode falls back to the loaded image.
A failed load still reaches the editor's error path. On upgrades verify
file object identity, load errors and cache publication with
`npm run build && node archive-restore.browser.mjs` in the app directory.

### Material tray after a drop

`LessonMaterialPreview.tsx` only mounts visible thumbnails. WebKit runs
up to two image decodes in workers, with the same pixel bounds as drag
cards in `material-preview.ts`. If decoding or bitmap transfer fails,
the row can still display the original through an image element. Chromium
uses its native image loader. Only previews are scaled. Placement reads
the original bytes and dimensions.

PDF.js draws on the UI thread. Process one visible PDF thumbnail at a time
and reuse its first-page canvas for display and pickup. Pass its aspect ratio
to the archived chat preview explicitly because a canvas does not emit an
image load event. Hover previews, chat attachments and placements bypass
these queues. Skip unmounted rows before
starting queued work. Keep the last preview's ready time alongside frame
intervals when tuning concurrency, since serial rendering can delay it.

After a build, `node external-material.browser.mjs` checks mixed drops,
four images, four PDFs, actual preview pixels and the worker fallback.
Use `node material-motion.browser.mjs` to check subsequent drag and placement.

### Cold opens without a neighbor hit

After recovery, pruning and file selection, `loadCanvasFiles` gives the
opening scene access to the resolved files before waiting for confirmed
archive bytes to enter IndexedDB. In compiled builds with a cache fill,
multiple eligible images totalling over 3 MiB can start decoding early.
The first group starts immediately. Before the next data URL would exceed
3 MiB of encoded characters, yield to another browser task. A single
larger file occupies its own group. Groups can decode concurrently.
Matching neighbor images bypass early work. Small sets and local cache
hits start only on demand. On WebKit, the demand loader also yields
between groups of 3 MiB or 12 files, whichever limit is reached first.
This changes scheduling without introducing a second file store.

A WeakMap associates each one-shot loader with the resolved file object.
It can return a pending promise started during a cache fill. An abandoned
opening cannot produce an unhandled rejection. An adopted failure reaches
the renderer. Keep the existing persistence barrier,
including its normal cache-error handling. Compare both scene readiness
and actual image draws because earlier decoding can delay the local
transaction. Run `node --test src/canvas/opening-images.test.ts` from the app
directory, then test the compiled app with `neighbor-images.browser.mjs`,
`archive-restore.browser.mjs` and `npm run test:agent-switch-browser`.

For the comparison against `ae2a417`, put a blank lesson between every two
targets, including the first target and starting lesson. Use a fresh
nonpersistent WKWebView at scale 1, 1440 × 868, with 5,000 catalogue
entries and 12 distinct PNGs per test scene. Alternate new, old, old, new.
Skip two startup switches in each run, track the first and last image
draw into the connected static canvas, and check final pixels including
warm-up. No target may use an image decoded before the click.

| Median / p95 in ms, 12 measured switches per build | Before | After |
| --- | ---: | ---: |
| Scene ready | 143.5 / 173 | 150.5 / 174 |
| First image drawn | 182.5 / 218 | 153 / 175 |
| All images drawn | 186.5 / 222 | 170 / 191 |
| Longest frame interval per switch | 63 / 67 | 28.5 / 46 |

Switches with an interval over 33.3 ms fell from 12 to 4. These synthetic
renderer timings on one Mac do not measure display presentation or cold
disk access. Repeat in Chromium and with prepared neighbors and smaller
sets. A faster draw does not imply earlier command readiness.

### Earlier image loader comparison

For first visits, open eight distinct synthetic boards in the same series
from an empty lesson in a fresh profile. Use 40 strokes with 225 points,
one formatted note and 23 rectangles plus eight or twelve distinct PNGs
(960–1004 × 680). Leave 850 ms between clicks. Exclude two startup
switches and switches overlapping a visibility change. Compare the
production web build and desktop server with `4c2d41b` on macOS in a
1440 × 868 WKWebView at scale 1. Reverse build order on the second
12-image pair. Times below are medians in ms. Measure the last distinct
image draw separately from scene readiness and the longest animation
frame gap per switch. These are draw calls, not display presentation times.

| PNGs | Switches before / after | Scene ready | First PNG | Last PNG | Longest frame gap |
| --- | --- | --- | --- | --- | --- |
| 8 | 6 / 6 | 116.5 → 97 | 125 → 135 | 185.5 → 137.5 | 52 → 34 |
| 12 | 12 / 11 | 143.5 → 111 | 152 → 159 | 239.5 → 163 | 77.5 → 47 |

The first individual image may appear later as the cache waits for
decoded pixels. The completed static canvas matched pixel for pixel
within each Mac scenario. The 12-image run still had gaps up to 60 ms.
These are first editor visits with recently written local files. They
do not establish cold disk performance or a frame rate guarantee.

## Idle work and ordinary interactions

Separate diagnostics from the idle baseline. An active frame sampler
schedules work itself. With diagnostics off, use a production build on
loopback and a temporary, already linked synthetic archive. Compare idle,
the open assistant, typing, live text, panning and Room. Record both the
teacher and the receiver. Keep React profiling and listener counters in
a separate run from CPU comparisons. Two windows may share a renderer.

- The local engine configuration turns off only remote laser polling.
  Local trails and Tafelraum's own pointer projection stay active.
- For an unchanged conditional agent read, `archive-server.mjs` hashes
  the verified file in blocks of up to 256 KiB. Only a previously parsed
  revision can match. A miss reads the full document from the same
  handle. Do not trade authorization checks for a timer or a metadata hit.
- Count host renders separately from text updates. In a synthetic
  64-piece answer the host rendered 30 → 8 times for 24 text updates
  in both runs. Drafts, pending approvals, steering, connection status
  and full snapshots still follow their existing paths.
- After repeated switches inspect retained editor roots, including
  callbacks for chat scrolling and reference lookups. A released editor
  does not imply an immediate reduction in resident process memory.
  For embedded HTML and covers check input after pan and zoom. Binding a
  listener once must still pick up the latest committed geometry.

For a focused check use `npm run build` first, then run
`node desktop-performance.browser.mjs`, `node lesson-chat-shell.browser.mjs`,
`node lesson-chat-results.browser.mjs`, `npm run test:canvas-cover-browser`
and `npm run test:html-state-browser` in the app directory. Compare the
[local assistant](#local-assistant-state) with a large synthetic catalog.
On the development Mac, 88 conditional reads per version of a 4.27 MB
catalog with 6,500 German lesson titles took a median 7.1 → 1.8 ms.
Full UI reads still took about 21 ms. These are local samples.

### Room input and projection

Measure the active gesture, the reply from the teacher and the receiver's
`shown` message separately. The last two are protocol events. Measuring
contact to visible pixels also requires the target board and display.

- Paint each active stroke on the existing input canvas above HTML. After
  release keep one local scene element until confirmation. Where worksheets
  obscure it, clip the temporary overlay to their union so overlapping sheets
  do not darken a translucent marker. A cancelled stroke leaves no element.
- The teacher reconstructs ink from a validated gesture. For curved markers
  a lazy module worker runs the same geometry function on the points and
  width. Only the head of the action queue can start it. Recheck age, target,
  bounds, generation and teacher activity on return. Unavailable workers
  allow synchronous construction. Failed calculations and timeouts reject
  the stroke. Clear pending work on lesson change or stop. After a successful
  edit schedule projection on the next task. Keep normal camera batching.
- For a drag, update the selection outline. Only annotations need a moving
  content preview. Reuse an immutable pen outline for translation and
  rotation. Rebuild on resize or replacement, even for the same object ID.
- Keep toolbar drag position local. Check touch, keyboard moves and
  folding the toolbar with selection active on a dense board. A drag
  should leave the projected editor and object targets alone.
- Keep the Room video heartbeat and command sequence. The teacher controls
  can skip identical paused samples after the same receipt. A new receipt
  with the same values still matters.

Run `npm run test:room-input-browser`, `npm run test:room-presentation-browser`,
`npm run test:room-video-browser` and `npm run test:html-state-browser`.
Check interruption, overlap and rapid strokes with a simultaneous assistant
reply. Follow the [board checklist](implementation/23_ROOM_CANVAS_INPUT_TEST.md)
on actual hardware before claiming touch latency.

## Local assistant state

Measure the personal chat host separately from canvas ready. Use the local
fixture with navigation, a temporary profile, two neighbouring targets and
one saved synthetic context file. Compare each context update with a full
read of the same lesson. Both must check visibility before and after the
file listing. A repeated unchanged poll skips that listing.

With `ROUNDS=2 MESSAGES=78 ASSISTANT=1 node navigation-performance.browser.mjs`,
WebKit made six full history reads on b42e150 and six context reads with
zero full reads after the change. Archive, toolbar and assistant toggles
required no extra context reads. Both runs made seven board writes and
seven snapshot puts including warm-up. Median time through canvas ready
was 45 ms in both runs. The fixture intercepts chat responses, so these
counts measure client behaviour without host latency.

A local Mac A/B/B/A check compared the host before conditional catalogue
reads and joint profile checks with both enabled. Each run measured 12 full
responses per archive after warm-up. Medians in the two runs with 5,000
lessons were 191 and 195 ms before, 109 and 110 ms after. With 88 lessons
they were 159 and 158 ms before, 106 and 109 ms after. A separate pair of
28 consecutive unchanged polls per run with 88 lessons measured 106 and
108 ms before, 55 and 54 ms after. The probe used immediate requests to
isolate the local work. Actual polling includes idle time. These durations
exclude model execution and are independent of when the board is drawn.

## Visible chat

Test in the teacher view with a local synthetic personal fixture. Use a
fresh conversation, an open panel, 1,500 lessons (88 in the active class),
54 pen strokes, two PNGs and a formatted note. The fixture emits 64 text
pieces, starting after 180 ms and then every 37 ms. Record when the local
agent produces each piece and the first animation frame whose cumulative
text contains it. Check the final text, a single question per turn and
visibility throughout. No account or model is required.

A Mac WKWebView A/B/B/A run against the previous fixed polling frontend
and host (05330a5) measured eight turns on either side. The first frame
with the user's question went from 666 to 13.5 ms median. From click to
the local agent remained about 400 ms. The first reply text appeared at
666 → 608 ms. Per-piece delay fell from 195 to 85 ms (p95 379 → 156 ms),
with 7 → 17 visible updates per answer. State requests during a turn rose
from 10 to 20. The median time from the final piece to its display rose
from 37 to 105 ms (maximum 422 → 141 ms). Cadence relative to each read
matters. This measures local delivery and DOM visibility, not model speed
or presentation on the physical display. Compare a non-streaming fast
reply and test disclosure, approval, lost receipt, retry and account change
separately with the chat lifecycle checks.

### Draft writes and first response

Check typing at several speeds, paste, immediate send, conflicting drafts
and desktop exit. Group ordinary text edits for 200 ms from the first edit
while visible. The same versioned writer still handles attachments and
the turn ID. Measure the first visible answer separately from the time to
the local agent. A first poll can return before the host reports a running
turn. Use one live-interval retry for that visible, connected conversation.
See [draft and send behavior](../experiments/agent-integration/LESSON_CHAT.md).

In two runs of seven questions per build, the Mac fixture started the
conversation writer 141 and 142 times before batching and 68 times in
each run after it. In a separate WebKit browser comparison with a fixed
180 ms response start and 12 pieces at 37 ms intervals, batching plus the
early retry moved the first visible answer from 501 to 436 ms median.
The median number of state reads during those turns rose from 7 to 9.
Vary the first response delay when checking delivery and request counts.

### Repeated profile checks

Using the same fixture after the stream change, retaining the interpreter
between checks reduced median click-to-local-agent time from 401 to 185 ms
(eight turns each). The median delay from the first piece to the DOM went
from 31 to 101 ms in this pair. Isolate that delay from the earlier model
start and repeat with different response times.

A separate Mac WKWebView A/B/B/A check against `31ee76f` covered the whole
change set with eight turns per build. Median times in milliseconds follow.

| Signal | Starting source | With the serial profile reader and live updates |
| --- | ---: | ---: |
| Click to visible question | 787 | 14 |
| Click to local agent | 404 | 192 |
| Click to first visible answer | 787 | 521 |
| Piece to first frame containing it, median / p95 | 207 / 429 | 59 / 107 |
| Gap between visible updates | 440 | 102 |
| Last piece to visible text | 54 | 42 |

Another six turns each started after 775 ms and emitted 12 pieces. Median
click to first text went from 1,295 to 1,039 ms. All turns showed one
question and the complete answer. The 64-piece case made about 27 state
requests per turn instead of 9. Combined user and system time per
four-turn host run fell from 13.3–13.7 to 6.4–6.5 seconds, including
fixture setup and helpers, excluding the separate WebKit and GPU processes.

The serial reader trades startup work for one more live process. Six
isolated lookups 1.6 seconds apart took 52 ms initially then 3–4 ms
each, with about 15 MiB resident on this Mac. Connected polls can keep
the reader running. A gap of 2.5 seconds closes it. Check idle shutdown,
a killed reader, a changed grant and a replacement directory with
`lesson-files.test.mjs`.

## Panning a crowded board

Use the [camera stress test](../scripts/BROWSER_TESTS.md#camera-stress-test)
with both browser scales for image alignment, pan and zoom. Measure a
separate mixed scene before generalising the result. A local production
bundle probe used a synthetic hand drag of 2 CSS pixels per frame across
a 1,440 × 868 window at scale 2. Two runs per variant, one warm-up and
three measured 55-frame passes per run. Each scene contained 24 distinct
PNGs, 160 filled boxes and 216 strokes of 225 points each. Check the
motion, saved viewport, image IDs, points and pressure values separately.

In Playwright WebKit the median interval fell from 25 to 13 ms and p95
from 28 to 14 ms after grouping the shadows on one translated layer.
Intervals over 20 ms fell from 300 of 330 to zero. A 2D translation alone
still measured 24 ms median. Chromium changed little (23.4 → 22.9 ms).
A WebKit wheel pan with only 24 boxes, 24 PNGs and 80 strokes was already
at 13 ms median. Frame callbacks are a proxy for responsiveness. Inspect
on the target desktop before assuming a display frame rate.

Test the first visible image separately from the topmost one. Deriving
the layer origin from the first object made dragging that object slower.
In the same 400-object WebKit scene, first-image drags measured 24 ms
median with the object as origin and 13 ms using the camera instead
(160 frame intervals per variant). The camera offset is rounded and
rebased every 4,096 CSS pixels. Fractional offsets stay on the boxes.
Current [R30 shape masks](ENGINE_LAB.md#native-basic-shapes) clip against the rotated viewport with bounded overscan.
Test both Ctrl+wheel and explicit zoom changes. A full-size blurred mask
can miss frames on explicit zoom changes in Chromium even if the wheel
test stays smooth. Only the decorative buffer adapts its sampling. Compare
a repeated grid with varying sizes before changing the batching threshold.

At 1,280 CSS pixels wide, check that the resting width of the archive
panel leaves integral canvas dimensions. In WebKit at scale 2, rounding
the panel width removed nearly one redundant canvas width assignment
per frame. Frame intervals in that test stayed at 13 ms median.

### Panning and persistence

Before the separate view file, a stationary drawing incurred a full save on each pan.
With the same 400 objects, pan 94 CSS pixels using the hand tool, pause
1.65 seconds, return and repeat. In WebKit and Chromium each of three
moves produced a pending 400-element snapshot about 166 ms after the
last pointer movement, a board PUT about 980 ms after it (1.16 MB of
JSON excluding image bytes), then a confirmed 400-element snapshot.
This is separate from movement cost. Verify the final camera position,
pen points and pressure, image references and restart recovery.

For a paired Mac comparison against `b830134`, use production web builds
with their respective desktop servers in Playwright WebKit at scale 2.
Alternate neighbouring lessons every 510 ms. Use two runs per version,
reversing the order, discard the first two switches per run, and time
through the final formatted note draw. Values are median / p95 in ms.
The last column counts switches with an animation frame gap over 33.3 ms.

| Scene | Switches per version | Source flush | Note draw | Long gaps |
| --- | ---: | --- | --- | --- |
| 120 strokes, two PNGs, one note | 20 | 43.5 / 56 → 16 / 19 | 91.5 / 100 → 73.5 / 77 | 3 → 11 |
| 54 strokes, two PNGs, one note, 5,000 lessons | 20 | 36 / 41 → 14 / 15 | 80 / 84 → 69.5 / 71 | 4 → 10 |
| Six notes | 20 | 8.5 / 17 → 7 / 11 | 46 / 64 → 50.5 / 63 | 2 → 4 |
| First scene with an image moved before every switch | 16 | 42 / 48 → 40 / 50 | 87.5 / 98 → 86 / 96 | 1 → 2 |

Keep 88 lessons in the active class and 225 points per stroke. These
fixtures vary in drawing complexity and cannot isolate catalogue size.
The first three rows went from 40 to zero local snapshot puts each. The
edited control retained all 32 puts, image positions and pen pressures.
Faster source confirmation can coincide with longer frame gaps around
target assembly. Lightweight boards showed no reliable speedup. Retest
in the installed host before drawing conclusions about display smoothness.

On the 400-object fixture, six individual pans per build and engine
reduced the median request body from 1.16 MB to 58 bytes. Time from
last motion to confirmation fell from 1,054.5 to 185 ms in WebKit and
1,050.4 to 175.4 ms in Chromium. Each engine went from twelve local
snapshot writes to zero. WebKit frame intervals stayed at 13 / 14 ms
while panning (330 intervals per build) and 13 / 15 ms while dragging
a photo (216 intervals per build). For the restore check, build the app
and run `node archive-restore.browser.mjs` from the app directory.

## Teacher control response

Measure **contact**, **command** and **movement** separately. Contact can
be cancelled. Keep the action on click. For a held mouse press, let hover
settle first and sample the button until release. For a direct click,
sample the new panel or tool state. For travel, follow the canvas edge
through the slide as described below. A React commit can precede all
visible feedback. Test fast reversal, release outside, keyboard activation,
both themes, reduced motion and input while either panel moves.

The 28 December 2026 comparison used two local production builds
starting at `b83bd12` with the same revision 7 engine. The
isolated Mac WKWebView used 1440 × 868 at DPR 1, 1,500 synthetic lessons,
60 in view, four PNGs and 320 strokes of 128 points per test board. Warm
each build, alternate the order and add 12 ms of main-thread work per
animation frame for the first 175 ms of control actions. Read the
presented window separately from the page.

- On the 804-object board, with guide hover already visible, send a local
  mouse press to each folded archive, assistant and tool rail. At 16
  changed samples in the button region, median visible response from
  mouse down fell from 156 to 53 ms. Feedback preceded release in 12 of
  12 presses, previously zero. Median hold was 94 ms. This includes the
  time the button stayed down in the old path. Opening still needs a click.
- On a separate direct-click test with 80 material cards, median time
  to a visible change in the material panel fell from 68 to 56 ms. With
  5,000 stored elements including the text rendition and 20 cards it fell
  from 69 to 58 ms. Four openings per case and build, roughly one frame
  of difference. Tool feedback on that larger board was 62 to 56 ms over
  16 selections. Lesson readiness showed no consistent gain.
- Across eight movements per side and build, the median largest visible
  step under load was 23% then 15% for the archive and 24% then 23% for
  the assistant. Without added work, start times moved in opposite
  directions. A single 100 ms stall during motion still allowed five
  or six steps on either side. A stall at click time delayed the start.

In `lesson-chat-results.browser.mjs`, recheck both an unavailable preview
becoming available on the same card and dragging an existing result after
the scene handlers change. In `canvas-cover-browser-test.mjs`, sample the cover and
its hit target at one common canvas position. WebKit can advance their
shared translation even between two reads in the same frame.

## Sliding teacher panels over a busy board

The teacher workspace defines the layout for tools and fit. When the user
toggles a sidebar, `panel-motion.ts` enables a 190 ms transition. WebKit
can run the transforms on the compositor even while script is busy. The
archive and the canvas origin travel together. The assistant moves a clip
with its left edge. An inverse transform on the engine cancels the clip's
movement so the scene stays still. Composited positions can lead the CSS
layout. Compare each **visible edge** to its panel during a stall.

- Reserve the larger bitmap from the start of closing until fully open.
  Add back exactly the lengths deducted by the workspace to avoid fractional
  width changes on WebKit. Never scale the bitmap during a slide.
- The toolbar folds in 140 ms. Shared rails use the sidebar clock while
  moving. Keep divider drags, startup and reduced motion immediate.
  Verify both sides, reversals and folded resize in
  `lesson-chat-shell.browser.mjs`. Engine and workspace must match at rest.
- `CanvasSurface` observes the teacher workspace and refreshes the editor
  on an offset mismatch. Check the first saved stroke both after folding
  and with layout trailing the layer in `ink-preview.browser.mjs`. Room
  uses its own projection.

On close, `teacher-frame.css` moves the workspace inset to the canvas
engine. The assistant clip owns the right shadow because the engine
counter-translates. Suppress only the moving rail seam until layout
catches up. Restoring the workspace inset must leave the same pixels.
To verify, compare a marked board edge to the dark inset on another
scanline through several frames beyond the 190 ms transition. The toolbar
and rail lettering still follow layout and can arrive later.

### Moving the teacher toolbar between edges

While dragging, show a soft gradient only at a candidate edge. Fade it
as soon as the live toolbar occupies that edge, even if the grip remains
held. A solid line tracks the moving workspace and can flash at release.
Keep the visible active tool marker with the departing icons at its
original size and orientation. Only the live toolbar accepts input.

On a change of edge, `useToolbarDock` prepares the full teacher bitmap
during the departure measurement. The workspace still interpolates the
logical insets. In `canvas-viewport.css` the viewport translates to clip
the right and bottom edges. The engine cancels that translation and adds
the left and top offsets. Both use the existing dock clock. Restore the
integral span before computing the bitmap size to avoid fractional resets
when opposing insets move together.

Keep the expanded bitmap through reversals until layout and layer
transitions have settled. A transfer starting during an archive slide
keeps the existing layout path because the archive owns engine translation.
Folding, reduced motion and initial positioning do not start a transfer.
If a fold interrupts the 280 ms toolbar arrival, reverse that animation
from its current position within the 100 ms hide fade. Resume it on
immediate recall. Otherwise the arrival can paint the tools over the
fully visible rail label even after the workspace has settled.
Check all four edges with layout held back in `lesson-chat-shell.browser.mjs`.
For a Mac load comparison, block script for 100 ms **after** the first
movement and record the next changes of the visible edge separately from
onset. Include the entering toolbar and the canvas in the trace. Traverse
one Core Animation presentation tree per sample. Combining model parents
with presentation children during reparenting can report a spurious jump
by the entire dock width.

In one 1440 × 868 Mac WKWebView comparison against `b38145c` with the
804-object fixture below, cycle bottom → left → right → top → bottom
using the grip keys. Median longest gaps between changes of the canvas
origin fell from 25.5 to 17 ms without added work, 35 to 17 ms with
12 ms per frame and 119.5 to 17 ms with the block. In the last case
median onset was 34.5 and 39 ms respectively. These are presentation
layer samples from four transfers per condition, not timing thresholds.

### Checking compositor progress during a long task

Measure the visible canvas edge independently of JavaScript. In an isolated
Mac WKWebView, mark one canvas scanline and sample the test window's frame
timestamps and marker endpoints. Check the Core Animation presentation
layers separately. A `requestAnimationFrame` counter in the blocked page
cannot tell whether a composited slide kept moving.

On a synthetic 804-object board (320 strokes, four PNGs, one formatted
note), eight actions per side and build at 1440 × 868, DPR 1, compared
revision 6 builds against the preceding workspace-clipping pass. Start
a 100 ms busy loop on the first frame at least 42 ms after the click.
The median longest gap between visible changes after motion began fell
from 124 to 16 ms for the archive and 131 to 16 ms for the assistant.
The same new timing on the old path still gave 122 and 131 ms. With
12 ms of work per animation frame, the median largest step fell from
39% to 23% on both sides. Archive onset went from 68 to 82 ms. The
first frame can still be late. These samples describe one Mac window.
Display frame rates and GPU utilisation were outside the measurement.

### Reusing the bitmap on translation

[Fork revision 7](ENGINE_LAB.md#moving-the-teacher-viewport) updates input
offsets while keeping the static layer on a position-only change. Repeat
the same window measurements with the packed engine. At 12 ms of added
work, median static `drawImage` calls per archive toggle fell from 2,480
on revision 6 with the new motion to 248 on revision 7. Assistant calls
stayed at 248. Both resized the bitmap once. The final canvas pixel hashes
matched across variants. These counts include cached strokes and cannot
be converted directly to elapsed time.

With a 100 ms stall during the slide, window samples still showed five
or six steps on each side inside the stall, after excluding its first
16 ms. With the stall directly after the click, both sides waited for
the main thread. At 12 ms of added work, median maximum steps were 23%
on the left and 29% on the right, with first visible movement after 81
and 88 ms. The two engine revisions were measured in separate rounds.
The repeatable engine benefit was the avoided redraw.

### Earlier 160 ms workspace clipping pass

In a Mac WKWebView comparison against 0.2.9 with 12 ms of synthetic work
per frame, the median largest step fell from 36% to 21% of the archive
slide and from 47% to 22% of the assistant slide (eight actions per
panel per build, 480 shapes, 320 strokes and four images). Archive bitmap
width changes fell from 7.5 to one. Draw calls stayed at 1,984 for the
archive while tracking input. Longest frame intervals were similar.
Measure motion spacing separately from throughput.

### Earlier assistant clipping measurements

Count bitmap dimension changes and `drawImage` calls through opening and
closing. They include cached strokes. Two Mac WKWebView A/B/B/A trials
used 12 actions per variant with one formatted note and 24 shapes. At
1,080 px, 120 strokes, two PNGs and 78 chat exchanges, median calls per
action fell from 1,620 to 135. The median longest frame went from 23 to
18 ms, with a 31 ms maximum in both runs. At 1,440 px, 172 strokes, ten
PNGs and 48 exchanges, calls fell from 2,277 to 207. The median longest
frame went from 23.5 to 22 ms, the maximum from 28 to 31 ms. Both trials
ended with one bitmap resize per action. Actual frame pacing also depends
on chat layout, painting and machine load. Check both directions halfway
through the transition in `lesson-chat-shell.browser.mjs`.

## Repeated saves with a long lesson history

For the five-minute board history interval, check likely recent names
first in batches of 16. A regular file's actual modification time remains
decisive. If all copies are old, inspect the entire directory. Recovery
bypasses this interval. No copies are removed and no history index persists.

Synthetic desktop HTTP tests changed only the stored horizontal viewport
on every conditional PUT. One recent copy was present. A/B/B/A medians
in milliseconds from two runs of 25 saves for each history size follow.

| Older copies | All metadata requests | Bounded batches |
| ---: | ---: | ---: |
| 0 | 0.86 | 0.90 |
| 50 | 0.97 | 0.83 |
| 500 | 2.77 | 1.08 |
| 2,000 | 8.92 | 1.80 |

A separate experiment with 120 pen strokes of 225 points and 2,000 older
copies measured 18.7 → 12.1 ms median across 36 changed saves each. The
p95 remained 19.4 ms. This isolates server time. These were explicit full PUTs. A camera change now uses POST.
Directory listing for content changes still scales with history.
See the modification-time and recovery cases in `archive-server.test.mjs`.

## Combined Mac comparison, 27 December 2026

Compare `31ee76f` with `d046aec`. Use the production web build and matching
local server with disposable archives in a fresh system WKWebView. The
test window was nonactivating at 1% opacity, 1,440 × 868 at scale 1.
Alternate two neighbouring lessons in one series every 510 ms, omit the
first two switches in each run, and repeat A/B/B/A then B/A/A/B. No
visibility changes affected this sample. Verify the saved scene, all
pressures, text sources and rendered images. Results are milliseconds,
median / p95. These runs measure renderer activity on one Mac. Repeat
with desktop diagnostics to assess physical display and system load.

| Scene | Switches per build | Source flush | Canvas ready | All formatted notes drawn | Longest frame per switch |
| --- | ---: | --- | --- | --- | --- |
| Six notes | 56 | 7.5 / 16 → 7 / 15 | 43.5 / 67 → 45 / 62 | 58 / 84 → 48.5 / 65 | 27 / 38 → 28 / 37 |
| One note and 120 strokes of 225 points | 56 | 51.5 / 61 → 32 / 47 | 98 / 112 → 81 / 101 | 133 / 148 → 82.5 / 105 | 39 / 56 → 38 / 60 |
| One note, 54 strokes, two PNGs, 5,000 lessons | 40 | 23 / 31 → 15.5 / 27 | 73.5 / 86 → 62 / 85 | 93 / 107 → 64 / 86 | 29 / 35 → 29 / 36 |

The first two cases had 88 lessons and 18 synthetic chat exchanges.
Six notes showed the first busy or selected row after 22 → 27 ms median.
With dense ink, 53 of 56 switches on each side still had an interval
above 33.3 ms. Faster completion does not eliminate the main-thread pause.

With 5,000 lessons, keep 88 in the active class. Use an isolated personal
chat host with a local fixture and a context file in only one target. All
80 full replies matched their lessons. Time from state request to the
host response was 211 → 70 ms median and 226 → 79 ms p95. Measure this
separately from the click. Across startup, warm-up and measurement, the
104 teaching catalogue reads went from 104 full responses to four full
responses and 100 verified 304s. All PNG draws completed after 76.5 → 64.5
ms median.

### Opening a conversation

Measure selection separately from startup. Use the workspace in
`lesson-chat-results.browser.mjs` with the personal host fixture from
`chat-host.test.mjs`, a visible synthetic lesson and no context files.
Forward the fixture's state and selection requests to that local host.
Alternate two five-exchange conversations and a 300-exchange one. Use a
heading and about 1,000 characters with inline emphasis per answer and a
distinct saved draft per conversation. Start at the row click. Sample the
first changed selection indicator and the first frame with the target
history at its end and the matching draft. Frame sampling approximates
visibility and excludes pointer travel.

WebKit development fixture, 1,190 × 760, baseline `b38145c`, A/B/B/A,
medians in ms (12 short and 6 long selections per variant).

| Exchanges | First response before / after | Usable before / after |
| --- | ---: | ---: |
| 5 | 267 / 14 | 572 / 259 |
| 300 | 218 / 6 | 663 / 462 |

The unchanged selection POST took 232 / 210 ms across these groups.
The full state request followed it and started another Python process
just to list an empty lesson context. A warm profile reader now checks
the directory afresh and skips that startup for empty lists. The state
request took 232 / 20 ms. Treat these as local observations. An earlier
A/B/B/A run had much less comparable load (selection POST 661 / 206 ms),
and a lighter baseline alone opened long conversations in 229 ms.
These samples do not predict timings in the installed WKWebView.
With context files or a cold reader the full helper still runs. Long
histories still parse Markdown and lay out every exchange.

### Conversation size

Start a fresh local Node process per synthetic dataset. Measure
`createConversations` after opening the private test store, with garbage
collection before and after the call. A five-exchange conversation alone
took 160–189 ms across two runs. Add 249 archived or trashed conversations
with 36 synthetic exchanges each. About 30 MiB of JSON raised that time
to 277–299 ms and retained about 31 MiB more on the JS heap. A draft
edit rewrites its own conversation, about 17 KiB with five exchanges and
1 MiB with 300 in this test. Test metadata-only loading separately from
active conversation length and preserve version conflicts, recovery and
previous-turn access in any future split.

## Neighbor image preparation

The teacher keeps the existing per-lesson editor and agent sessions. After
350 ms with a ready board, the teacher may prepare raster images for the
following and preceding visible lesson of the same series, in that order.
The app skips practice, browser-only data, hidden documents, active Room
presentation and busy switches or ink at dispatch. Active sidebar and dock
transitions defer optional fetches, reading the response JSON and starting
the next decode. Recheck after a reversal or cancellation. The foreground
open, save and Room paths do not wait. Leaving a lesson cancels the batch. A timeout ends speculative fetches after eight seconds. Already
started filesystem reads and image decodes may finish. Late results cannot
populate the cache. Hiding or leaving the teacher clears retained sets.

- A separate read mode on the existing assets POST looks up the lesson
  without adopting staged data. It skips unassigned lessons and filters
  removed materials. It never reads conversations, acknowledges a board,
  applies an undo step, updates the IndexedDB cache or changes save feedback.
- Only a scene up to 2 MiB and an asset manifest up to 1 MiB qualify.
  At most 12 distinct live image references per lesson are considered.
  Check regular file sizes, ordinary PNG or JPEG dimensions, a 48 KiB
  minimum and cumulative budgets of just under 12 MiB binary data and
  10 million pixels before returning images. Other files open normally.
  These limits bound prepared input, not browser or GPU process memory.
- Keep image sets only for the active lesson and its direct neighbors.
  Up to eight recent IDs can skip redundant preparation for one minute.
  This includes empty neighbors and lessons just opened without preparation.
  These hints never affect normal opening, including after an archive change.
- On a real archive miss in the local cache, the client can offer a prepared
  version per requested ID. The server rereads the file and checks MIME type
  and SHA-256 of the current bytes. Matching assets return current metadata
  without another base64 payload. Mismatches follow the full response path.
  Keep the offered bytes alive until the request resolves, even on eviction.
  The existing archive-session and unconfirmed-upload rules stay in force.
  Offer the received batch even when decoding is incomplete. Only finished
  images with exact data URL matches can supply the decoded image for an
  opening. Files still decoding use the normal foreground loader.

Run `npm run test:neighbor-images` from the app directory. The compiled
WebKit and Chromium check uses an isolated server and verifies replacement
under the same ID, rendered pixels, independent editors, camera, agent
sessions, edits, undo ownership and reload. Also run `npm run test:agent-switch-browser`
and `node archive-restore.browser.mjs` after building. For speed comparisons,
separate cold visits, quick navigation without preparation and warm returns.
Count actual decoded objects used by drawImage and response bytes, as more
requests can carry substantially less data than full asset retransmission.

### Neighbor preparation comparison, 2026-12-27

On the same Mac, compare compiled frontends with and without preparation in
an isolated, nonpersistent WKWebView using the local desktop server, 1440 × 868
CSS pixels at scale 1. In a 5,000-entry synthetic catalogue, eight consecutive
lessons in one series had 12 independent PNGs, a formatted note, 23 shapes
and 40 strokes with 225 points each. Observe each for 850 ms, exclude two
warm-up switches and compare final static pixels including warm-up. Chat
was a local fixture. No live archive or model calls.

| Median / p95 in ms | Baseline | Preparation |
| --- | ---: | ---: |
| Switch through scene readiness | 117 / 132 | 68.5 / 75 |
| Last initial image draw | 164.5 / 179 | 75 / 82 |
| Formatted text draw | 169 / 183 | 88.5 / 99 |
| Largest animation frame interval per switch | 43 / 54 | 26 / 30 |

Three initial pairs of runs before the partial-decode refinement, 18 measured switches per side. The last pair added
short-lived skip hints for recently opened and empty lessons, with median
last draw 165.5 → 75.5 ms. All 216 expected image draws in the measured
preparation switches used objects decoded before the click. Total local
asset response size for eight visits was about 110 MiB per run in both
variants. Revalidation still reads bytes on the server. These are renderer
timings. They do not measure display scanout, real pointer latency, or the
installed desktop app with a user's archive. Rapid clicks can leave no time
for preparation. Chromium frame gaps on first visits remained substantial.

In the final build a busy interval delayed the median last image to 420.5 ms
with only 2 of 72 prepared objects drawn. The preceding baseline measured
157.5 ms. Median source flush also changed from 16.5 to 101.5 ms. A second
pair in reverse order under lower load measured 170 → 73.5 ms for the last
image and 44.5 → 26.5 ms for the largest frame gap, with all 72 prepared
objects used. Each side had six measured switches per pair. These runs
show sensitivity to concurrent load and available lead time. They cannot
isolate the cost of competing work. Check sustained load on target devices.

### Returning to previously prepared boards, 2026-12-28

A previously decoded image can still be expensive to draw. The
[HTML decoding contract](https://html.spec.whatwg.org/multipage/embedded-content.html#dom-img-decode)
covers a short rendering window. In the Mac WKWebView, asking the same
verified object to decode again when the editor requested it reduced the
cost of its first draw. Keep this scheduling choice limited to WebKit.
The engine check only chooses a performance strategy. A Chromium control
showed a delay when waiting for a second decode. Recheck both engines
before changing the policy. No data URL is reassigned for a prepared
match. Decoding can overlap local cache work, but the normal cache barrier
and archive verification still apply.

In a crossover test on one Mac, six of twelve prepared PNGs per switch
received the second decode. Swap the two groups every round trip. Mean
time in the first draw per image fell from 6.27 to 0.44 ms in WKWebView,
with 96 samples per group and a faster mean in every one of 16 switches.
The test did not determine which browser cache or memory policy caused
the delay.

For the end-to-end comparison, use a fresh, nonpersistent WKWebView
at 1440 × 868 CSS pixels, reported pixel ratio 2, the local desktop
server, 5,000 synthetic lessons, 50 in the selected class and a fixture
chat. Start on a blank lesson and alternate between two adjacent populated
targets. Each has 23 rectangles, one formatted note, 40 strokes with
225 points each and separate noise-pattern PNGs. Exclude two warm-up
switches per run. Use both build orders against `3da751f`. Compare the
static canvas pixels including warm-up. Observe 850 ms per switch,
or 925 ms with 35 images.

| PNGs | Switches per build | Last photo, median / p95 ms, before → after | Largest frame interval, median / p95 ms, before → after |
| ---: | ---: | --- | --- |
| 12 | 16 | 128.5 / 135 → 79 / 103 | 88 / 96 → 30 / 39 |
| 20 | 16 | 203.5 / 224 → 100.5 / 114 | 131.5 / 141 → 31 / 44 |
| 35 | 12 | 350 / 374 → 178.5 / 199 | 232 / 237 → 31.5 / 38 |

These are renderer timings from one device. The static pixels matched
for all pairs. Workloads matter. On first visits to 12 freshly prepared
images, the median last draw was 72 versus 74.5 ms. On cold visits to
20 images without any preparation, it fell from 225.5 to 203 ms, but the
slowest visit took 268 versus 250 ms. Include request timing when
investigating outliers and keep these scenarios separate.

For a mixed control, import two illustrated A4 PDF pages, an 18-second
silent 720p MP4, the starter worksheet and the starter interactive
exercise through the local teaching and canvas agents. Combine them with
the 12-PNG scene. The PDF pages are ordinary restored image assets.
Check HTML load and removal of the input gate, video metadata and release
of the previous player separately. Static canvas pixels do not include
the DOM overlays. A successful scene-ready event is insufficient.

Across 16 measured switches per build on the same Mac, median maximum
frame interval fell from 86.5 to 32.5 ms. Both PDF pages reached the
canvas after 139 versus 68 ms, both frames were loaded and enabled
after 183 versus 115.5 ms and video metadata was available after
200 versus 133 ms. These are milestones from the same click. The
measurement did not start or time playback. A separate agent test
checked that a playing video survived an edit, switching retired the
player, and distinct form values and votes survived return and reload.

For a longer check, alternate the same two mixed boards in a 1,500-lesson
catalogue, with 865 ms observation per switch. In 160 measured switches
per build, the number with a frame interval of at least 50 ms fell from
160 to one. The median largest interval fell from 85 to 35 ms. The
editor-ready median increased from 59 to 74 ms while the median last
material milestone improved from 183 to 133 ms. Check both measures.

Sample the WebKit content process separately when evaluating sustained
use. In this run the resident peak sampled every ten switches was 761 MiB
before and 841 MiB after. The last samples were 761 and 782 MiB. Exactly
one static canvas remained connected at each sample. Resident size
includes reusable memory, excludes separate GPU processes and cannot
establish whether detached editors are collectible. Retest after idle
periods and with diverse materials before drawing conclusions about
longer sessions. Keep private test-host instrumentation out of the app.

## Live ink in the engine lab

The [revision 2 fork](ENGINE_LAB.md) uses the native new-element canvas for
an unbound topmost stroke over at least 250 other non-deleted objects.
An extra surface took more CPU than repainting 50 rectangles in Chromium.
The threshold is a provisional crossover, independent of catalogue size.
Background order, object identity, version and version nonce must all match
to reuse the paint. Native embeds and grouped or framed strokes use the
ordinary renderer. Camera changes still invalidate the viewport.

After building, run `node ink-preview.browser.mjs` in the app directory. The
test opens a temporary archive with 500 rectangles and a real Room popup in
Chromium and WebKit. It checks continued ink painting without a background
repaint during stable movement, exact cancellation and undo/redo pixels,
one saved element per completed gesture and no page errors. Compositing
the transparent preview can differ by up to two channel levels while held.

The scene still updates for each preview. The layer reduces background
draw calls and preserves Room message scheduling. Measure call counts
separately from timings. Measure active CPU and frame intervals on simple and mixed boards,
including short strokes, in both build orders. A local browser trace cannot
measure physical pen-to-display latency.

In a local macOS comparison of lab revisions 1 and 2, the 500-object board
had 346 pen strokes with 72 points each, 50 markers, 100 rectangles and
four PNGs. Use fresh nonpersistent WKWebViews at 1,440 × 868 CSS pixels,
scale 2. Alternate build order in sets of four, six runs per build and
gesture. Divide WebContent process CPU time by scripted moves, including
intermediate lifts and contacts for the short strokes.

| Median ms per movement | Revision 1 | Revision 2 | Frame interval p95, both builds |
| --- | ---: | ---: | ---: |
| Pen, 100 moves | 8.80 | 6.10 | 18 ms |
| Marker, 100 moves | 13.05 | 10.25 | 18 ms |
| Twelve pen strokes, 8 moves each | 9.48 | 8.23 | 19 ms |

These are synthetic CPU observations. The frame intervals stayed similar.
With an empty board the four visible Mac runs per build gave 5.75 and
6.40 ms per movement. Samples overlap and the extra layer is inactive.
Treat this as a possible regression and recheck on an active display.
Later attempts timed out with the WebView hidden.

## Camera motion in the engine lab

Compare a fixed teacher viewport at DPR 1, 1.5 and 2. Capture movement,
the final bitmap and the worst frame during the following second separately.
Use both a spread-out document and a dense one. Include negative pen
coordinates, rotated shapes, images with crop and reflection, and frames.

The renderer reuses unrotated pen bounds and prepares visible vector
rasters in small tasks after zoom input pauses. The scene and final
sharpening remain authoritative. The host can scale a single group of
at least 160 visible rectangular shadows while the cached zoom is active.
It can also translate the group during a pure pan at the same scale.
Only matching order, opacity, angle and geometry qualify. Recalculate
when a shape enters or leaves the viewport, shapes change, scale leaves
the allowed range or zoom settles. Blur and offsets temporarily scale
with the boxes. Ellipses, diamonds, media and input hit testing stay on
their existing paths. Validate with shadows enabled and with the setting
off. Recheck full-screen motion on the target display.

## Camera and stroke checks in the engine lab

The [local fork](ENGINE_LAB.md) compares revision 4 with the revision 2 host
that already includes the Room input changes. Measure the regular teacher
entry point. The optional `?dev=1` percentage readout also subscribes App to
every change in rounded zoom. In separate Chromium diagnostic builds with
1,300 elements and 88 zoom steps, both received 88 change callbacks. The
ordinary entry invoked App zero times during motion and the development
readout invoked it 88 times. CanvasSurface still rendered for camera changes.

The local WKWebView check uses synthetic wheel gestures on a 1,440 × 868
window at scale 2, two runs per build in opposite order. The mixed boards
contain four PNG files, pen strokes, markers and rectangles. Compare the
median of the per-run P95 frame intervals during motion with the median
of each run's worst interval over the next 720 ms. Times are milliseconds.

| Case | P95 during motion, control → candidate | Worst interval after motion, control → candidate |
| --- | ---: | ---: |
| 500 mixed, zoom | 18 → 18 | 48 → 19 |
| 1,300 mixed, pan | 18 → 18 | 26.5 → 27 |
| 1,300 mixed, zoom | 21.5 → 18 | 98.5 → 68 |
| 1,500 rectangles, zoom | 102.5 → 18 | 118.5 → 86 |
| 5,000 dense mixed, zoom | 69.5 → 17.5 | 81.5 → 109.5 |

The rectangle case is deliberately extreme. The host can move verified
rectangular shadows together while zooming. It restores exact CSS blur
and geometry at the end. On a dense board, that last pass and sharp
canvas paint can still occupy a long frame. Keep this regression visible.
The camera and pen results are laboratory measurements, with no network
latency, display timing, real archives or installed application involved.
Avoid using these numbers to predict the latency of a physical pen.


## Shared camera input and dense pans

Compare host `57c84e872304071d4ff621fbf17990ab450f7ffb` on revision 6
with the [revision 9 host](ENGINE_LAB.md). Use production
web assets in a separate non-persistent macOS WKWebView. Alternate control,
candidate, candidate, control. Report the median of two per-build p95 frame
intervals during input. For CPU, sample the WebContent process only when
uniquely attributable. These are synthetic browser measurements. They
exclude device latency, the installed desktop and network traffic.

| Workload | Frame interval p95 in ms, control → candidate | CPU ms per step, control → candidate |
| --- | ---: | ---: |
| 1,300 mixed elements, integral pan | 17.5 → 18 | 7.62 → 5.83 |
| 1,300 mixed elements, fractional pan | 24.5 → 17.5 | 8.33 → 5.83 |
| 5,000 mixed elements, integral pan | 18 → 17.5 | incomplete |
| 5,000 mixed elements, fractional pan | 75.5 → 17.5 | incomplete |
| 1,300 elements with embedded worksheet, three zoom pulses | 21 → 17 | 25 → 10.21 |
| Same worksheet, one pulse | 17.5 → 17.5 | 11.98 → 10.31 |

Use four PNGs, pen strokes, lines and filled rectangles. Pan 4 by 2 or
3.25 by 1.75 CSS pixels per frame, reversing after 24 steps. At 1,300
elements test 84 steps with 96 points per stroke. At 5,000 test 68
steps with 36 points. The dense fixture has 1,004 shadow boxes. Fractional
movement over 33 ms went from 134 of 136 intervals to zero. At 1,300
elements one candidate interval reached 36 ms. Check the final viewport
and a checksum of the static canvas. Compare CSS layers separately.
In 16 paired screenshots at 2× density, the sampled box coordinates matched.
Fractional shadow edges differed by up to 5 of 255 per channel. Initial and
resumed positions produced identical images.

The worksheet fixture includes a video and two HTML documents. Deliver
one or three Ctrl-wheel events per step for 48 steps. Check received
messages, the final viewport and unchanged stored elements. An independent
production browser run used four sequences of 48 steps per path, build
and engine. Three impulses per step on the worksheet gave 83.4 → 33.4 ms
in Chromium and 21.5 → 18.5 ms in WebKit. Free-board zoom stayed at 33.4
and 18.5 ms respectively. All 32 sequences retained their stored elements
and returned to the starting viewport within rounding tolerance.

Repeat the dense fractional pan with the candidate first and last.
The confirmation measured 69 → 18 ms p95 and 16.32 → 10.29 ms of
WebContent CPU per step. Over 33 ms counts were again 134 → 0.
The three-impulse worksheet measured 19 → 18 ms p95 and 25.10 → 10.83
ms CPU with this order.

In separate instrumented teacher and Room windows, run two 48-step pans
and two zoom sequences per engine. Both builds delivered all 384 camera
messages across WebKit and Chromium. Exact content checks fell from 197
to 52. Teacher frame intervals were similar. Verify a mixed scene edit
immediately afterwards.

On the dense fixture, zoom alone measured 17 ms p95 on both versions.
The worst interval in the 720 ms following zoom was still 112 → 116 ms
(median of the per-run maxima). Keep sharpness, release, cancellation
and re-entry in the test plan. Do not extrapolate these figures to a
physical touch display, lesson loading or ordinary small boards.

## Editor commands and ink completion

Compare the [revision 9 control and combined revision 11](ENGINE_LAB.md)
with the same panel and conversation code. Only the engine and its
integration differ. The measurements below used synthetic boards on one
Mac. The separate WebKit panel comparison uses revision 10 as the control
to isolate the viewport change.

- In Chromium and WebKit, repeat 32 alternating teacher undo and redo
  actions twice with one clip, 1,300 elements and Room open. Target the
  visible teacher buttons. Hidden editor controls can share their labels.
  Across both browsers the 128 actions previously replaced the drawing
  128 times.
  The new commands replaced it zero times, generated no artificial key
  events and delivered zero editor change callbacks. The next frame
  remained near 13–14 ms in WebKit and 17 ms in Chromium. Run the clip
  tests for saved content, shortcuts and scene identity.
- On the same size board, count teacher scene updates starting at release.
  Across 24 pen strokes and 24 marker strokes the count fell from 120 to 48.
  Every release committed once. Eight cancellations left no live stroke.
  Run `node ink-preview.browser.mjs` to check Room pixels, the last point
  before the first frame and the stored deletion on undo.
- With 480 shapes, 320 strokes and 80 synthetic chat turns, open and close
  the two sidebars for 12 toggles each per build. Count static canvas
  operations for 440 ms after each click. Median archive redraws went from 15 to 1
  and drawImage calls from 3,795 to 253. The assistant stayed at one draw
  pass. Final bitmap checksums matched. Median time to the first changed
  workspace width was similar at 25–26 ms for the archive and 31–32 ms
  for the assistant. Long frames still occurred on both sides.

Using the native protocol above, 36 runs covered 2,400 input intervals
including embedded worksheets. No active interval exceeded 33 ms. The
median per-run p95 for fractional pan stayed at 15 ms at both 1,300 and
5,000 elements. The final viewport and canvas checksum matched for every
pair. The 5,000-element zoom still had a long interval during sharpening
(110 → 111 ms, median maximum within 720 ms after input). These numbers
describe frame callbacks in WKWebView and exclude physical display latency.

For switches within a series use the production web assets of each host
with its own pinned engine. Build each version first, then run this
command in `prototypes/surface-shell-a-b`.

```sh
ENGINE=webkit ROUNDS=5 SWITCHES_ONLY=1 DENSE=1 LESSONS=1500 VISIBLE=68 \
INK_STROKES=220 RICH_TEXTS=3 PHOTOS=4 ASSISTANT=1 MESSAGES=80 \
node navigation-performance.browser.mjs
```

Run WebKit in control, candidate, candidate, control order. Reverse
the pair order for Chromium. Repeat WebKit with 10 rounds in candidate,
control order. Use the same
two adjacent lessons and discard the initial warm-up pair in each run.
Pool events by build. There were no full conversation rereads or extra
snapshot writes after warm-up. Check the saved element IDs and ink data
as well as the final photo draw.

| Warm switches per build | Ready median / p95 in ms | Last photo median / p95 in ms | Largest frame gap per switch, p95 in ms |
| --- | ---: | ---: | ---: |
| WebKit, 40 | 90 / 95 → 89 / 99 | 105 / 115 → 103 / 123 | 48 → 48 |
| Chromium, 20 | 89 / 106 → 87.5 / 108 | 158 / 180 → 152 / 181 | 66 → 64.4 |

Median readiness was similar. The slower WebKit switches took longer in
the first sample and less time in the second. In the combined WebKit
sample 38 of 40 candidate switches still had a frame gap above 33 ms.
The editor still mounts for each lesson. Profile this handoff separately
from moving an already visible canvas.

## Opening an adjacent lesson

Compare the same host at `7d0963e` with editor revision 11 and the
[revision 13 integration](ENGINE_LAB.md#opening-a-lesson). Both use the
same archive encoding and teacher press feedback. Keep a fresh editor per
lesson. Count transient writes to the document language and direction,
including writes that restore the old value before a frame is visible.
Four German switches produced twelve such writes before and zero after.
Switching the UI language on purpose must still update teacher and Room.

These samples use production assets in a local macOS WKWebView at
1,440 × 868, scale 1, with desktop diagnostics, no developer controls,
1,500 synthetic lessons, 68 in the active class and 80 simulated chat
turns. Alternate the build order, omit two initial switches per run and
pool the remaining switches. The common scene has 480 base elements
including three formatted texts, 120 distinct strokes of 106 points and
four photos. The handwriting case has 196 strokes of 225 points instead.
The media case includes twelve images, two PDF pages, two interactive
worksheets and a video. First visits use different adjacent targets.

| Switches per build | First feedback, ms | Ready, ms | Last photo, ms | Longest frame gap, ms | Gaps over 33.34 ms, switches |
| --- | ---: | ---: | ---: | ---: | ---: |
| Common, 16 | 34 → 19 | 61.5 → 46.5 | 68.5 → 54 | 35 → 30.5 | 12 → 3 |
| First visit, 8 | 14 → 14 | 82 → 65 | 85 → 68 | 29 → 20.5 | 0 → 0 |
| Media, 16 | 32.5 → 19.5 | 79.5 → 64 | 121.5 → 112 | 39.5 → 38.5 | 10 → 9 |
| Handwriting, 16 | 32.5 → 22 | 109.5 → 101 | 130.5 → 120 | 37.5 → 48.5 | 12 → 12 |

Times are medians. Feedback is the first animation callback with a busy
or selected row. Ready ends at the editor's initial scene signal and can
precede the last image or embedded material. Compare the longest interval
between animation callbacks per switch separately. The common p95 gap
rose from 43 to 48 ms. The handwriting readiness p95 rose from 146 to
231 ms with variable machine load. With 16 samples p95 is the maximum.
Do not infer a frame-rate guarantee from earlier feedback. Final static
bitmap hashes matched for each native pair. Verify embedded state and
archive contents separately.

### Combined control

The final comparison includes the same panel and preview changes in
both builds. Compare `25b3c0c` with `b5b3d79` using the previous setup.
For these measurements the other test suites had finished. Run two
sessions per build in opposite order for the common, handwriting and
media cases. Keep the two warm-up switches out of the results.

| Switches per build | First feedback, ms | Ready, ms | Last photo, ms | Longest frame gap, ms | Gaps over 33.34 ms, switches |
| --- | ---: | ---: | ---: | ---: | ---: |
| Common, 16 | 32.5 → 20 | 64 → 49 | 75 → 56.5 | 35 → 24 | 11 → 0 |
| Handwriting, 16 | 30 → 21.5 | 77.5 → 68.5 | 95 → 85 | 30 → 25 | 4 → 2 |
| Media, 16 | 30 → 22 | 83 → 67.5 | 138.5 → 108 | 39.5 → 36.5 | 12 → 8 |
| First visit, 8 | 13.5 → 13 | 78 → 61.5 | 80 → 65 | 27 → 19.5 | 0 → 0 |

The slowest handwriting gap went from 43 to 47 ms even though the median
improved. In the media case the two worksheets were ready after a median of 137
then 118.5 ms. Video metadata arrived after 159.5 then 133.5 ms.
The machine was about 21–24% busy across runs. With concurrent tests
and about 80–84% system CPU use, all eight media switches per build
had gaps of at least 50 ms. The candidate's median gap in that sample
was 69 ms. Keep system load and timing of embedded content in the
comparison. These samples do not establish which process caused a stall.

For a repeatable browser check, build the selected revision, then run
this from the app directory. Repeat with `ENGINE=chromium`. The browser
fixture uses 225 points per stroke. Compare timings from the same
environment only. The new observer requires a host-aware editor.

```sh
ENGINE=webkit LESSONS=1500 VISIBLE=68 INK_STROKES=120 CHECK_INK_REUSE=1 \
  DENSE=1 SWITCHES_ONLY=1 PHOTOS=4 RICH_TEXTS=3 ROUNDS=3 MESSAGES=80 \
  ASSISTANT=1 node navigation-performance.browser.mjs
```

Check zero language or direction writes, zero full history reads, stable
stroke paths and zero extra snapshot writes on repeat visits. Each
departure must still receive its archive acknowledgement. Exercise
`npm run test:agent-switch-browser` for conflicting navigation, distant
lessons and the next agent context.

## Dense zoom and sharpening

Compare [revision 14](ENGINE_LAB.md#dense-zoom) at e3c8eb8cbbb2ae8b56bd70f83dcf855651813fcd
with bd298cbe4650dcb1f8474c4fc5674156077fc54c
and revision 13. Use each production build in a separate temporary teacher
archive. On an M4 Mac with 16 GB and macOS 26.2, the headless browsers
had a 1,440 × 868 window, a 1,136 × 740 board and device scale 2. Keep
shadows enabled. The dense scene contains 3,496 pen strokes of 36 points,
500 translucent marker ribbons, 1,000 rectangles and four PNG images.
Use 68 Ctrl-wheel events, one per animation frame, deltaY starting at -1
and reversing every 24 steps. The pivot is 47% across and 48% down.

Alternate pair order and take the median of each per-run statistic.
The active p95 uses the 65th of 68 sorted requestAnimationFrame timestamp
intervals. The tail includes the first interval after the last sample.
Measure its maximum over 720 ms, without bitmap reads during timing.
The load variant spends another 10 ms on the main thread per input.

| Scene | Runs per build and browser | Chrome 159 p95 / max after, ms | WebKit 27.2 p95 / max after, ms |
| --- | ---: | --- | --- |
| Dense mixed, 5,000 | 4 | 66.7 / 66.7 → 16.8 / 16.8 | 21.5 / 161 → 15.5 / 78.5 |
| Rectangles, 1,500 | 4 | 100 / 100 → 16.8 / 16.8 | 15 / 161.5 → 14 / 38.5 |
| Dense with load | 2 | 66.7 / 66.7 → 16.8 / 16.8 | 18 / 148 → 16 / 78.5 |
| Mixed, 1,300 | 2 | 16.8 / 16.8 → 16.8 / 16.8 | 15.5 / 39 → 14.5 / 38 |
| Frame, text, crop and rotation, 1,300 | 2 | 16.7 / 16.8 → 16.7 / 16.8 | 15 / 39 → 14.5 / 38.5 |
| Mixed, 180 | 2 | 16.7 / 16.8 → 16.8 / 16.8 | 14 / 21 → 14 / 24.5 |

On the 1,500 rectangles WebKit's largest active gap fell from 144.5 to
14.5 ms. The p95 alone misses this. With 5,000 mixed elements the
remaining WebKit pause was 76–81 ms. Do not equate these intervals with
physical input latency, GPU time or a native WKWebView result.

In separate instrumented runs, both browsers used one full static paint
and 5,000 static drawImage calls during the 68 impulses, down from 68
paints and 305,601 calls. Both still painted once on release. Keep
Chromium's single shadow group. Splitting it produced pauses over 200 ms
in exploratory runs. A separate staging canvas also changed settled
pixels. Neither experiment is part of the production path.

The isolated [zoom check](../scripts/BROWSER_TESTS.md#camera-stress-test)
covers live geometry, resuming a zoom, an edit during motion, pen input,
history and persistence. Compare settled screenshots as well. In the
dense, rectangular and framed scenes the two builds matched at rest
before and after zooming in and back out. Intermediate pixels do change.
Dense WebKit runs also produced two static hashes on the same baseline.
Treat a single hash as a diagnostic only.

### Temporary compositor hint for fractional panning

The static zoom preview stays off for translation alone. In a separate
Chrome comparison with only the pan hint changed, use 68 wheel steps of
3.25 × 1.75 CSS pixels, reversing both deltas every 24 steps. In two
runs per build, the active p95 went from 100–100.1 to 16.7–16.8 ms on
1,500 rectangles. On the mixed 5,000-element board it went from 66.7
to 50–50.1 ms. The latter remains slow. Both pairs had identical final
bitmap hashes. The WebKit path stays unchanged. Check fractional travel
and release the hint without resetting the translation, including after
a new gesture cancels the previous timeout.

## Native overlay sharpness

Use a synthetic lesson in macOS WKWebView. Enlarge a 300-unit timer to
800 units and zoom the board to 300%. Compare the same paused digits
immediately, during pointer movement and after six seconds. Also check
a local video toolbar at 300%, fullscreen and back. Browser automation
alone can miss native compositing differences.

With transform-only enlargement the digits blurred when the glass canvas
was visible and cleared when it was hidden. Disabling static canvas zoom
reuse did not clear them. Keep enlargement in CSS layout zoom via
`surface-scale.ts`. Check dial targeting as some web views report bounds
before zoom. The glass itself has a separate pixel budget and can look
softer than text at extreme magnification.

Repeat at 300% with the wheel and calculator. Check the names, keys and LCD
during movement. Compare the wheel halo on a dark background and check the
return to 100%. The housing PNG has fixed source detail. Ring buffers step
up to 1200 × 1168 immediately, with no idle sharpening timer.

### Interactive HTML

In macOS WKWebView, compare a synthetic non-scrolling form at 300% in the
teacher and Room views. Toggle a remote caret and compare static text away
from the field. Check the first frame after zoom and the settled view.
`scripts/html-cover-input-browser-test.mjs` checks marker alignment during
scroll and immediate Room scaling. It cannot verify native raster quality.

Keep the transform on the iframe or its page wrapper. Applying CSS zoom
like the widgets changed a 360px child viewport to 1080px and altered
pointer coordinates. Fixed overlays, animated transforms, scrolling and
canvas redraws inside a package can still trigger low-resolution WebKit
compositing. Check those separately from the static board bitmap.

The separate [macOS HTML zoom lab](../scripts/html-zoom-lab/README.md)
tests WKWebView magnification with an inverse transform after 80 ms of
inactivity on the real teacher canvas fixture. The effect applies to
the entire web view. At 2× native magnification the host reported a 580px
viewport for an editor that still measured 1160px. The synthetic worksheet
kept its 360px viewport, scroll offset, input value and click coordinates.
Keep this experiment outside the product until host input and layout work
through the transition. A fixed-size drawing buffer still needs its own
resolution strategy.

The [2× input comparison](../scripts/html-zoom-lab/README.md#2-coordinate-experiment)
keeps the editor in a fixed-size frame inside an inversely scaled shell.
Native page zoom then leaves the board and worksheet coordinate systems
intact. On the synthetic macOS board, both modes passed 74 geometry checks.
The dynamic handoff buffered mouse input for up to 112 ms. Constant 2×
needed no handoff during gestures. Its final heading arrived 32–57 ms after
the last zoom request across four trials. Both reference and constant 2×
averaged 16.7 ms per animation callback while zooming in that comparison.
Compare within a run because display cadence varied between runs. This
tests one worksheet, with no GPU memory or classroom hardware measurements.

### Constant 2× under load

The [multi-sheet comparison](../scripts/html-zoom-lab/README.md#multi-sheet-load-comparison)
uses a fresh process for each case. The prototype scales the whole view,
including drawing layers. The figures therefore apply to that architecture.
A selective increase in worksheet resolution would need a separate test.

The initial benchmark at c797cae used direct scene updates at every
zoom step. It bypassed the editor's raster reuse and overstated gesture
costs. Use that result only as a stress test. The default probe now calls
applyCanvasZoom. The wheel probe exercises applyWheel, also used by the
teacher when forwarding input from interactive HTML. Both allow cached
element canvases during movement. The editor schedules a sharp pass after
the gesture. Keep this distinction when adding animated camera commands.

On an M4 with 16 GB, nine animated sheets and 1,125 drawing elements at
1× with Room produced 20,888 new teacher canvas elements in six seconds
of direct updates. The corresponding cached camera run produced zero
and averaged 16.7 ms per callback (14.2 ms in Room). The teacher sent
360 camera messages and zero full scene frames during that interval.
Drawing alone averaged 17 ms on the teacher with raster reuse. Adding
the worksheets increased combined CPU time from about 1.15 to 2.09
cores, even with similar callback intervals.

The table shows individual synthetic wheel runs with Room. Figures are
mean callback intervals and combined physical footprint in MiB. The last
sample is two seconds after motion. Display cadence can differ by window.

| Board | Density | Teacher ms | Room ms | Motion peak MiB | Settled MiB |
| --- | --- | ---: | ---: | ---: | ---: |
| Mixed | 1× | 17.6 | 18.5 | 1862 | 1313 |
| Mixed | 2× | 26.4 | 38.0 | 2625 | 1730 |
| Drawing only | 1× | 16.7 | 13.4 | 1140 | 823 |
| HTML only | 1× | 16.7 | 13.5 | 1502 | 1019 |

Keep full-view 2× experimental. At 1× the mixed wheel run still had a
133 ms Room callback gap during settling and 1,125 new Room canvases in
that phase. Check the timing of raster preparation and the final pass at
different destination zooms before changing the idle deadline. Preserve
the final sharp render. To investigate HTML cost, compare active and
static sheets and measure fully offscreen content separately. Preserve
form state, timers, audio, input and Room synchronization in any trial.

### Teacher-only 2× trial on macOS

The [isolated teacher trial](../scripts/html-zoom-lab/README.md#teacher-density-with-production-room-scaling)
compares a direct teacher with a constant 2× teacher and inverse frame.
Room uses its shipping 2× surface in both runs. Keep the teacher default
unchanged. The fixture uses CanvasSurface and a disposable archive.

On 2026-12-29 (base b38145c), the steady input comparison at 300% passed
74 geometry checks including ink paths, moving a sheet with its stroke,
pan and marker bounds. On the heading's four lab scanlines, intermediate
red samples fell from 340 to 252 (ink 869 to 847). SVG text also sharpened.
A fixed 105 × 80 canvas still lacks source detail. The separate v1 wheel
pair preserved the 360 × 320 document, 720 × 640 enlarged teacher frame,
scroll and local drag from (15,14) to (39,32). Each view increased four
visible buffers and released them at unit scale.

| Teacher page zoom | Teacher / Room mean callback ms during wheel | Combined motion peak MiB | Combined last settled MiB |
| --- | ---: | ---: | ---: |
| 1× | 179.9 / 122.8 | 1805 | 1134 |
| 2× | 225.8 / 47.9 | 2691 | 1488 |

One sequential pair under heavy concurrent test load, nine v1 sheets and
1,125 drawing elements. Teacher motion yielded only 39 and 32 intervals.
Parallel work still competes for CPU and memory even when excluded from
footprint accounting. Repeat in alternating order on a quiet machine before
estimating cost. The samples flag memory pressure and cannot establish a
typical slowdown or a Room speedup.

The fixture header changed spacing. In a separate WKWebView check at fixed
1160 CSS px, a default “Theme wechseln” button measured 104 then 91 px
wide (horizontal padding 6 then 3 px). An explicitly styled button stayed
120 px wide. Stable board dimensions alone cannot guarantee native control
geometry in arbitrary packages. Before integration check real toolbar layout,
Tauri commands, keyboard focus, printing, rotated and scrolled annotations,
tablet input, window resizing and display changes. Never rewrite package CSS
or resize arbitrary canvases to compensate.

A reverse-order repeat on c2a5470 began at one-minute system loads of
12.0 and 10.1 (previously about 44). With the same wheel scenario and
Room fixed at 2×, teacher 1× then 2× in reporting order gave 20.1 and
27.4 ms mean teacher intervals, 41.7 and 37.2 ms in Room, 1,852 and
2,730 MiB combined motion peaks and 1,200 and 1,707 MiB settled.
This was one quieter pair with other work still running. Both pairs
show higher memory peaks at 2×. Keep global teacher zoom unchanged.

### Settling at a different scale

The [native stop probe](../scripts/html-zoom-lab/README.md#sharp-paint-after-a-zoom)
compares revision 15 with 16 in two runs per build on the M4. Each run
uses nine animated worksheets, 1,125 drawing elements and a separate
Room window at 1×. Eight stops per view alternate between approximately
83% and 72%. Times are medians in ms. The gap column summarizes the
longest callback gap per stop.

| View | Gap 15 → 16 | Sharp pass 15 → 16 | Worst gap 15 → 16 |
| --- | ---: | ---: | ---: |
| Teacher | 281 → 174 | 405 → 361 | 607 → 236 |
| Room | 246 → 159 | 354 → 349 | 550 → 210 |

Two baseline Room captures differed on the repeated second destination.
All sixteen revision 16 bitmaps matched the respective first baseline
reference for their view and target. The measured windows created no new
board canvases during those stops. The host still requests the final
pass after 300 ms. Scheduling and rendering can take longer. Treat the
small Room timing difference as variation. This test does not measure
HTML compositor sharpness, physical input or display scanout.

### Selective HTML density (lab only)

In WKWebView, doubling a worksheet iframe changed a 360 × 320 viewport
to 720 × 640 and switched the responsive layout. Compensating inside
the document left the button's reported width at 65 instead of 130 in
the root-transform experiment. Both approaches can break pointer math.

The [visible layer probe](../scripts/html-zoom-lab/README.md#visible-worksheet-layers)
keeps the document at 1×. It requires worksheet cooperation. A dedicated
text layer with explicit line height scales independently of hit targets.
The animation repaints from its own model at twice the buffer dimensions.
Never resize an arbitrary package canvas this way. That clears its pixels.

In one M4 run with Room, 1,125 drawing elements and nine sheets, four
intersected each viewport. The lab requested 2× after 100 ms. Mean callback
intervals during the 550 ms probes were 16.18 → 16.21 ms for the teacher
and 13.24 → 13.07 ms for Room. The largest gaps during the 2× switch were
19 and 21 ms. Combined footprint samples near the end of baseline, 2× and
reset were 1052, 1112 and 1093 MiB. Short samples include other rendering
work and capture overhead. They do not establish persistent memory costs.

The static text became visibly sharper. The synthetic button received
(270, 105) in both views. The local drag endpoints and each view's form
value, scroll and geometry remained stable. Room treats unmarked drag
surfaces as scrolling areas. These checks cover an opted-in interactive
canvas, not arbitrary package scripts or every host drawing tool.

### HTML display density on teacher and Room surfaces

The v1 entry announces readiness to its parent. Each view observes only
participating frames. Above unit scale, after 100 ms of stable zoom, it
requests 2× for intersecting frames and retains the buffer across further
zoom changes. Leaving the viewport, full cover, document hiding or returning
to unit scale releases the high-resolution buffer via the same callback.
The page, controls and interaction coordinates stay at logical size.

In the [host probe](../scripts/html-zoom-lab/README.md#visible-worksheet-layers),
doubling an animated canvas buffer alone still left the small digits soft in
WebKit. Combining that buffer with a passive zoomed layer sharpened the digits.
Measure pointer offsets on the unscaled outer target. Native form controls,
unmarked SVG and legacy materials still depend on browser rasterization.
The probe checks the settled result, without a frame-time guarantee.

In a separate synthetic comparison at 200% board zoom on c2a5470,
the teacher at normal page zoom showed sharper text, SVG strokes and
redrawn canvas text inside a passive v1 layer. Removing a forced
translateZ(0) layer alone gave no consistent improvement. Set width,
font and line height directly on the passive layer. Inheriting a fixed
line height shifted the baseline in this fixture. Preserve ordinary
controls outside the layer. Existing native and undeclared packages
receive no automatic conversion. The [visible layer test](../scripts/html-zoom-lab/README.md#visible-worksheet-layers)
checks the painted swatch as well as input. A former offset in the
manual simulation did not affect the production density rule.

### Chart starter in motion (macOS, 2026-12-29)

An isolated WKWebView run on dc266e5 with the new chart starter used
CanvasSurface, its A4 placement and a 1160 × 840 teacher window at normal
page zoom. The control used the same HTML without the opt-in declaration
in a disposable archive. New canvas packages require v1. The control is
only a measurement baseline. Room was closed. One-minute system load
was about 13–15. Each row pools three gestures per mode.

| Gesture | Control mean / max ms | v1 mean / max ms | Control stable ms | v1 stable ms |
| --- | ---: | ---: | ---: | ---: |
| Move sheet at 200% | 16.6 / 22 | 16.7 / 27 | 3–10 | 0–11 |
| Pan at 200% | 16.6 / 21 | 16.6 / 20 | 19–28 | 26–28 |
| Zoom 100 → 200% | 16.7 / 34 | 16.7 / 42 | 29–35 | 139–144 |
| Zoom 200 → 100% | 16.6 / 18 | 16.7 / 26 | 29–35 | 26–33 |
| Two short zoom cycles then 200% | 17.3 / 103 | 16.6 / 22 | 26–33 | 130–146 |

The temporary probe adapted the zoom lab's mouse drags (120 × 40 points
for selection, −120 × 60 for hand) and used 36 applyCanvasZoom steps
per sequence. Reversals used two six-step rises and falls, then a
twelve-step rise. Intervals measure animation callbacks during motion.
The 95th percentiles were 17–20 ms. Maxima include individual stalls.
These results do not predict hardware gesture latency or many-sheet load.

ScreenCaptureKit sampled the chart's green pixels every other row and
column. Stable time starts at native mouse release or the last zoom
command and ends at the first persistent match to that run's settled
pixel count and coordinate sums over a 650 ms observation. Zero means
already stable at release. The control settles to a softer image. At
200% the line region had 6,321 intermediate red samples in the control
and 3,876 with v1 (53–194, x 143–951, y 492–687). The host requested
2× at 103–105 ms after zoom in and 102–104 ms after reversals. Pan and
drag retained the buffer. Zoom out released it as the effective sheet
scale fell to one. Keep the existing 100 ms delay pending wider evidence.

### Fixed Room clips on an external display

Test the clip path separately from a free camera. Select a 360 × 260 detail
using `room.showClip`, zoom the teacher canvas independently, then alternate
with a 1140 × 1010 overview three times. Compare the first overview with
the next overview at the same scale. In the native lab keep the teacher at
its default page zoom and apply constant 2× only to Room, with the inverse
outer transform and a 1160 × 840 logical viewport.

On 2026-12-28 the first overview had a longest animation callback gap of
48 ms with nine animated HTML packages, 625 ms with 1,125 native elements
alone and 574 ms with both. These are individual runs, not display latency
or performance thresholds. In a separate mixed trace the Room canvas made
218 fillText and 870 stroke calls on the first overview, then 19 and 72 on
the next overview. Check per-element raster regeneration before changing
iframe lifetime. The eight offscreen packages kept their input values and
recorded zero animation callbacks during the fixed detail sample. This
says nothing about arbitrary scripts, timers or media. Clip changes
reapply the teacher's saved scroll anchor.

Starting Room directly on the detail produced 997 new canvas elements on
the first overview and zero on the repeat. A lab-only trial requesting
`willReadFrequently` on small detached Room contexts reduced the longest
first-switch gap from 526 to 240 ms in one pair. This does not establish
time to final paint. The [revision 17 probe](../scripts/html-zoom-lab/README.md#fixed-room-clips)
then tested the engine option on private rasters up to 512 × 512 only.
On the mixed scene, first-switch gaps were 493 ms on revision 16 and
452 ms with the option disabled on revision 17. Three enabled trials
measured 177–258 ms. Repeated switches showed no consistent improvement.
The detail label retained a median 1.31 px edge transition. Across the
overview, small strokes were slightly lighter and the median transition
widened from 1.23 to 1.41 px. Keep separate window captures for this
check. Static bitmap hashes should agree between repeated views within
each run, not necessarily between different context settings.

### Integration review on 2026-12-28

Compared the combined host at `44f6b80` (fork R21) with the R23 review
snapshot. The [native clip probe](../scripts/html-zoom-lab/README.md#fixed-room-clips)
used temporary archives with nine animated worksheets and 1,125 drawn
elements. The teacher used its default density and Room used 2×.
Each run started a new host, in the order R21, R23, R23, R21.

| Mixed board | R21 | R23 |
| --- | ---: | ---: |
| First overview, first sharp static paint | 67–70 ms | 62–73 ms |
| First overview, longest callback interval | 81–93 ms | 83 ms |
| Repeated overview, first sharp static paint | 27–39 ms | 27–36 ms |
| Peak footprint during teacher motion, host and WebKit helpers | 1,137–1,178 MiB | 1,157–1,190 MiB |

Each first overview created 997 canvases. Repeats created none and
reproduced the same static pixels. A separate pair without worksheets
took 64 and 61 ms for the first overview. With both cameras following a
free zoom, the [settle probe](../scripts/html-zoom-lab/README.md#sharp-paint-after-a-zoom)
at normal page density saw sharp static paint after 318–346 ms (R21)
and 315–359 ms (R23) for the teacher, 310–317 and 305–312 ms for Room.
These are small, local samples excluding iframe contents and scanout.

An additional [camera sweep](../scripts/BROWSER_TESTS.md#camera-stress-test)
used the development server and WebKit at DPR 2. At 100 images and 2,000
strokes the 95th percentile wheel interval was 99 ms on R21 and 102 ms
on R23. The longest intervals coincided with zooming far out and copying
roughly 2,000 visible bitmaps. In two further R23 control pairs, enabling
small raster readback on the teacher raised the median from 18.5–19.5 to
29.5–33 ms. The 95th percentile stayed near 100 ms. Keep that option
scoped to Room. Compare future measurements within the same serving mode.

A follow-up with R24 measured 71 ms for the first overview and 44 ms
for the repeat, with matching pixels and no new repeat canvases. Peak
footprint was 1,198 MiB. The dense WebKit wheel sweep measured 99 ms
at p95 and 130 ms maximum. This remains a bottleneck at very small zoom.

In Chromium, 360 moves with each pen and marker gave 16.7 ms at p95
and zero long tasks on R21 and R24. A separate local save, flush and
read of 2,500 shapes took 41 ms on R21 in both browsers and 38.3 ms
in Chromium and 37 ms in WebKit on R24 (ten samples after two warm-ups).
These checks used synthetic data on the development server.

Fast release needed a separate correctness check. In WebKit, a sweep
with twelve moves and a pause left a marker in 3 of 18 runs on R23
and 0 of 18 on R24. The [marker regression](../prototypes/surface-shell-a-b/marker-preview.browser.mjs)
also dispatches moves in one frame and verifies a single Undo.

## Local static edits

Compare [revision 15](ENGINE_LAB.md#dense-static-edits) with R14 in host
a725f80269ee1fdcc6eed304a106056c5f6c6f9e. On an Apple M4 with macOS 26.2,
load 3,496 short strokes, 500 translucent marker ribbons, 1,000 rectangles
and four images into a 1,136 × 740 CSS pixel editor at zoom 1. In a separate
native WKWebView, drag an 88 × 52 rectangle for 84 steps, write twelve
short strokes with six moves each and erase across 420 scene units.
Expect 4,941 objects after erasing. Send one synthetic event per animation
frame. Exclude pauses. Use separate runs for synchronous pixel checks.

The table shows median per-run p95 frame intervals in ms from R14 to R15.

| Environment | Write | Erase | Move |
| --- | ---: | ---: | ---: |
| WKWebView, four runs per build | 24.5 → 15 | 76 → 36 | 30.5 → 21.5 |
| WKWebView, 8 ms added per step | 35 → 21 | 75 → 42 | 38 → 30 |
| Playwright WebKit 27.2 | 22 → 22.5 | 42 → 29.5 | 40 → 30.5 |
| Chrome 159 | 50 → 16.7 | 50 → 33.3 | 50.05 → 25.05 |

The other series use two runs per build. These intervals include main
thread scheduling and do not measure physical pen latency. The existing
preview already avoided static draws on all 72 pen moves in each native
run. The reduction came at contact and commit. The native eraser still
exceeded 25 ms on 84 of 86 inputs with added work. Keep hit testing and
the host's marker checks in subsequent profiles. The first object grab
still took a median 65.5 ms without a static draw.

On the 1,200-element board both versions submitted the same counts.
The partial paint path starts at 2,000 visible objects. Check
[local paint and persistence](../scripts/BROWSER_TESTS.md#static-edits-on-dense-boards)
before changing the threshold, coverage limit or bounds calculation.

At 2,200 visible elements two native runs per revision gave median p95
intervals of 15 → 15 ms for writing, 17.5 → 14.5 ms for erasing and
17 → 15 ms for dragging. The threshold is a conservative default.
Both WebKit environments matched full static redraws exactly across 54
sampled comparisons. Chrome differed by at most one 8-bit channel level.

## Freehand hit candidates

Compare [revision 16](ENGINE_LAB.md#freehand-hit-testing) to revision 15
with the same eraser trail and the dense 5,000-element fixture above.
On the M4 WKWebView, median first grab interval fell from 73 to 43 ms,
drag moves p95 from 19.5 to 19 ms and eraser p95 from 33 to 15 ms.
Writing stayed at 15 ms p95. Four runs per build, ABBA BAAB.
The median worst eraser interval was still 50.5 ms. With 8 ms of
synchronous work per input, eraser p95 fell from 40 to 20 ms and
the median number of intervals over 25 ms from 84 to 3 out of 86
(two runs per build). These are synthetic frame intervals.

For timing, keep counters outside the hit path. In separate checks
record ordered hit IDs per sample, normalizing new stroke IDs by
creation order. Compare against exact tests at 0.5x, 1x and 2x zoom
with rotated, locked and selected ink. Rerun after changing eraser
feedback before attributing any further gain to that change.

In separate instrumented runs, all 168 ordered queries matched across
builds. Exact tests for the eraser fell from 589,372 to 819. Both R16
profiles still showed long intervals at moves 30, 54 and 77. Synchronous
query and static paint times alone did not account for these intervals.

## Stabilized pen comparison

28 December 2026. Compared host 2e0eabc / fork R16 with the stabilized
pen / R17 on Apple M4. Production web builds, synthetic archive, Room open,
500 rectangles, 1440 × 868 browser viewport and 100% board zoom. Use the
same test script from the app directory for both builds.

```sh
node ink-preview.browser.mjs --measure
node ink-preview.browser.mjs --measure --writing
```

Set INK_WEB_ROOT to the control build directory to measure it. The first
command draws large crossing curves, the second makes small writing loops.
Each uses a warmup followed by four strokes with 120 synthetic mouse moves
per stroke, one per animation frame. The large case ran control first and
the writing case ran R17 first. Timing excludes the wait for the archive
response. Bytes measure one stored element serialized as JSON.

| Chromium median per stroke | R16 | R17 |
| --- | ---: | ---: |
| Writing, teacher TaskDuration | 596 ms | 543 ms |
| Writing, JSON | 22,657 B | 5,395 B |
| Large curves, teacher TaskDuration | 829 ms | 726 ms |
| Large curves, JSON | 169,485 B | 5,850 B |

Chromium frame intervals stayed near 16.7 ms in both cases. WebKit p95
over 480 intervals per case was 15 ms for writing with either build and
16 → 15 ms for large curves. Both builds painted all 120 teacher updates
per stroke. Room throttles independently. The large gesture stresses the
old distance sampler (3,941 points versus 121). Results depend on speed,
input rate and zoom. TaskDuration covers teacher main-thread tasks, not
total system CPU, GPU time or perceived input latency. Check real hardware
separately before drawing conclusions about classroom devices.

## Marker stroke comparison

28 December 2026. Compare the production web build at 2c27ccf (marker v4)
with marker v5 on the same R17 engine. Use the same host and synthetic Room
setup as the stabilized pen comparison. Run from the app directory. Set
INK_WEB_ROOT to an absolute path to the control build for the baseline.

```sh
node ink-preview.browser.mjs --measure --marker --writing
node ink-preview.browser.mjs --measure --marker
node ink-preview.browser.mjs --measure --circles
```

The first two runs draw an underline and large crossing curves, respectively.
The third sends 360 moves over six seconds, with a drifting centre and radius.
Missed input samples are delivered together on the next frame. One warmup
and two measured circle strokes per invocation. Repeat in reverse build order.
Compare one-second windows because the overall p95 can hide late stalls.

| Apple M4, Room open, 500 rectangles | v4 | v5 |
| --- | ---: | ---: |
| Chromium circle frame p95, sixth second | 33.3 ms | 16.7 ms |
| Chromium circle gaps over 25 ms | 57 / 1,383 | 1 / 1,439 |
| WebKit circle gaps over 25 ms | 1 / 1,791 | 0 / 1,796 |
| Chromium median teacher TaskDuration per six-second stroke | 4,624 ms | 2,882 ms |
| Median circle JSON per stroke | 93.6 kB | 32.7 kB |
| Large crossing curves, Chromium / WebKit frame p95 | 33.4 / 37 ms | 16.8 / 15 ms |
| Median underline JSON per stroke | 36.7 kB | 14.0 kB |

Four strokes per build and browser for circles and large curves, eight for
underlines. Underline WebKit p95 stayed at 15 ms, but v5 had 10 gaps above
25 ms in 960 intervals (maximum 129 ms), versus zero for v4. Host load varied.
These results describe browser scheduling, not end-to-end cursor latency or
physical classroom hardware. The geometry still combines each new section
with the prior polygon to preserve holes and uniform opacity.

The marker samples at most four CSS pixels apart, capped at a quarter of
the nib width in scene coordinates. Mild bends use midpoint segments when
the quadratic deviation is within 5% of the chord. Keep actual turns and
the raw tip. The teacher and Room worker share the same swept geometry.
The pen time filter and the stored outlines of older markers are unchanged.

### One-minute marker and release

Compare the public production web build at 930f598 against the long-stroke
mask on the same R17 engine. Run `node ink-preview.browser.mjs --measure --minute`
from the app directory. Optionally select `INK_ENGINE=chromium` or
`INK_ENGINE=webkit` and set `INK_WEB_ROOT` to an absolute control build.
The moving loops advance 25 CSS pixels per second and return in a second
row. Keep this speed when extending the test. Halving it produced a much
simpler boundary and hid the late slowdown. Use a disposable 500-rectangle
archive with Room open, zoom 100%, 1440 × 868, one warmup, one measured
stroke per engine and build, 3,600 synthetic mouse moves at 60 Hz.

| Apple M4, teacher window | Native v5 | Mask and worker |
| --- | ---: | ---: |
| Chromium local draws/s in final five seconds | 11.2 | 57.8 |
| WebKit local draws/s in final five seconds | 45.8 | 60.0 |
| Chromium release handler / next animation callback | 1.6 / 77.4 ms | 14.5 / 59.3 ms |
| WebKit release handler / next animation callback | 2 / 18 ms | 9 / 28 ms |
| Chromium teacher main-thread task time including 600 ms after release | 49.55 s | 29.09 s |

Use differences between cumulative `updates` at frame boundaries. The
teacher canvas can update less often than requestAnimationFrame fires.
`upMs` measures synchronous pointerup dispatch, `nextTask` a zero-delay
timer, and `after` the first callback delay followed by callback intervals
over 600 ms. The callback delay includes release. These are browser
measurements, not physical input latency. Main-thread time excludes the
worker and Room. Finishing the pending tail and painting a complex native
element can still cost multiple frames. WebKit release regressed in this run.

Add `--follow` to the minute run to dispatch a second pointerdown in
the first timer task after release, followed by a move and a release on
the next animation callback. Verify two distinct archived IDs and widths.
Keep this stress run separate from the idle release comparison.
On the same M4 the follow-up pointerdown returned at 62.9 ms in Chromium
and 21 ms in WebKit, measured from the first release. Both strokes were
saved separately in each browser.

## Marker locks during erasing

The three long intervals above coincided with local draft writes.
Changing the marker's temporary lock via newElementWith bumped the
scene version. CanvasSurface scheduled a save 160 ms after the last
change even though the erase had yet to commit. Keep the lock change
transient in gateMarkerEraserHits. Preserve the existing persistence
rules, including the save after a real deletion.

With the same R16 fork and eraser trail in both builds, four M4 WKWebView
runs per build on the 5,000-element fixture gave median worst intervals
of 48 and 15.5 ms during erasing. Intervals above 25 ms fell from three
to zero. Separately, median worst intervals in the first 320 ms after
release were 47 and 50.5 ms. Measure this phase independently. Check
the [marker revision throughout the sweep](../scripts/BROWSER_TESTS.md#static-edits-on-dense-boards)
before changing the eraser gate or scene comparison.

### Mixed eraser sweep with Room

R17 on M4, 750 markers and 750 pens, 3,600 synthetic moves over 60 seconds
in a production build. Baseline 2c216a9 and the same route with transient
locks and matching frame segments. Gaps count animation frames over 25 ms.

| Browser | Deleted out of 1,500 | Writes before release | Gaps | First frame after release |
| --- | --- | --- | --- | --- |
| Chromium | 1,469 → 1,500 | 9 → 0 | 423 → 0 | 16.6 → 15.8 ms |
| WebKit | 1,461 → 1,500 | 11 → 0 | 617 → 8 | 15 → 12 ms |

One final write in both updated runs. Chromium teacher task time fell
from 41.05 to 14.58 seconds. A separate Playwright mouse sweep over 600
of those elements also cleared all 600 with one final write. Missed hits
reproduced with batched synthetic moves. In a compressed 12-second run
the lock fix alone cleared 827, matching the engine segment cleared 1,500.
The engine uses the first queued move per frame and flushes the latest
one on early release. Keep the two burst cases in canvas-static-edits.mjs
in sync with the fork's throttleRAF.

## One-minute pen with Room

Run `node ink-preview.browser.mjs --measure --minute --pen` in the built
app, once per INK_ENGINE (chromium or webkit). Use INK_WEB_ROOT for a
separate control build. The fixture sends 3,600 synthetic moves on a
60 Hz clock over 500 shapes, with a second window showing Room. Counts
are canvas draws, not physical display refreshes. The release column is
time to the next animation frame. M4, 1440 × 868, 100% zoom.

| Browser and revision | Teacher draws/s last 5 s | Teacher draws | Room draws | Release |
| --- | ---: | ---: | ---: | ---: |
| Chromium R17 | 42.2 | 2,995 | 1,433 | 46.2 ms |
| Chromium R17 repeat | 17.0 | 2,990 | 1,410 | 29.9 ms |
| Chromium R18 preview | 54.4 | 3,554 | 1,557 | 24.8 ms |
| Chromium R18 final | 59.8 | 3,599 | 1,658 | 18.5 ms |
| WebKit R17 | 58.6 | 3,555 | 1,718 | 14.0 ms |
| WebKit R17 repeat | 58.8 | 3,463 | 1,679 | 24.0 ms |
| WebKit R18 preview | 59.6 | 3,587 | 1,721 | 18.0 ms |
| WebKit R18 final | 58.4 | 3,584 | 1,721 | 21.0 ms |
| WebKit R18 repeat | 59.4 | 3,555 | 1,711 | 28.0 ms |

Chromium teacher task duration fell from 37.7–38.0 to 29.2–29.4 seconds.
Preview runs precede the WebKit replay fix. Final runs include it.
Frame callbacks alone missed the drop in actual pen draws. The engine
still evaluates the complete contour on each update. Do not extrapolate
these samples to arbitrary lengths or installed desktop builds.

WebKit still showed sporadic pauses. Maximum frame gaps were 56 and 290 ms
in controls, 123 and 351 ms in final runs. Counts above 25 ms fell from
17 and 37 to 5 and 6. The final runs did not establish faster release
in WebKit. Investigate individual stalls separately from mean throughput.

## WebKit long-stroke stalls

R19 reuses the already filtered interior of a D stroke on its live layer.
The original R18 path recalculated every filtered point, including its
vector, distance and running length on every update in both windows.
The [engine note](ENGINE_LAB.md#reuse-of-pen-samples-in-revision-19)
covers invalidation and the diagnostic command.

M4, Playwright WebKit, local production builds, 500 shapes, Room active,
7,200 synthetic moves over two minutes. One paired run, R19 first. The
same fixture recorded frame callbacks, canvas draws and sparse timer
gaps. The control used INK_WEB_ROOT pointing to the R18 production build.

| Metric | R18 | R19 |
| --- | ---: | ---: |
| Teacher / Room draws | 6,636 / 3,173 | 7,170 / 3,416 |
| Teacher frame gaps above 25 ms | 161 | 14 |
| Gaps of at least 100 ms | 13 | 0 |
| Maximum gap | 921 ms | 79 ms |
| First frame after release | 65 ms | 16 ms |
| Peak WebContent RSS, sampled about once a second | 2,039 MiB | 1,313 MiB |

Near 96 s both R18 windows showed a 958 ms timer gap. The blank page
had no recorded gap at or above 40 ms. The two app windows shared one
WebContent process. The pattern is consistent with excessive allocation
and pauses in the shared process. It does not identify a specific GC cycle.
RSS includes other work in that process and still grew with R19. System
load and available storage changed during the tests. Repeat before drawing
conclusions about native WKWebView or longer gestures.

## Live D outline cost

[R20](ENGINE_LAB.md#live-pen-outline-in-revision-20) extends both settled
edges. In an isolated Playwright page, append one point at a time to a
fixed-origin circular path. Alternate R19 and R20 in the same page. Median
milliseconds per update over six batches of 65 after two warmup batches.
Includes prefix validation, centerline and ring assembly. Excludes Path2D,
rasterization and Room. A separate seeded comparison checked 10,224 complete
rings against the full perfect-freehand result with exact coordinate equality.

| Starting points | WebKit R19 | WebKit R20 | Chromium R19 | Chromium R20 |
| --- | ---: | ---: | ---: | ---: |
| 512 | 0.123 | 0.015 | 0.066 | 0.012 |
| 3,600 | 0.462 | 0.062 | 0.278 | 0.051 |
| 7,200 | 0.862 | 0.092 | 0.548 | 0.095 |

Same M4 WebKit production fixture as above, alternating R19 and R20
twice. Each replay delivered 7,200 synthetic moves over 120 seconds.
Missed frames batch moves, so stored point counts can differ.

| Metric | R19 first | R20 first | R19 repeat | R20 repeat |
| --- | ---: | ---: | ---: | ---: |
| Stored points | 6411 | 7007 | 7113 | 7147 |
| Teacher / Room draws | 6044 / 2979 | 6918 / 3328 | 7062 / 3358 | 7123 / 3400 |
| Teacher frame gaps above 25 ms | 572 | 99 | 65 | 40 |
| Gaps of at least 100 ms | 14 | 4 | 2 | 1 |
| Maximum gap (ms) | 373 | 471 | 155 | 109 |
| First frame after release (ms) | 54 | 40 | 31 | 43 |
| Peak sampled WebContent RSS (MiB) | 1128 | 1090 | 1145 | 1107 |

At 96 s the first R20 run still had a 471 ms teacher frame gap. Both app timers
paused for 472 ms while the blank control recorded no gap of 40 ms
or more. The isolated speedup does not eliminate shared stalls.
Background load varied substantially, particularly during the first
control. Do not infer native display latency or a guaranteed change
in release time, memory use or frame rate from these runs.
