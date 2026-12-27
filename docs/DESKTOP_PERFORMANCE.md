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
  switch preparation including pending saves. `switchToReadyMaxMs` pairs
  the last accepted switch with the next ready event. Phases can overlap.
  Counts describe catalogue lessons and initially loaded scene elements.
- Every two seconds the desktop host adds machine-wide CPU percentage,
  Node server CPU (100% equals one core), server resident memory, OS free
  memory and approximate excess delay of a 20 ms event-loop probe. Free
  memory alone cannot establish memory pressure. Slow samples can span
  longer windows. Room and assistant flags reflect the sampling instant.
  Archive requests are grouped by completion window with count, maximum
  response time and error count. A missing initial board is expected.
  Windows align approximately, without tracing individual requests.
- Only allowlisted metrics and phases are stored. No lesson or chat IDs,
  keys pressed, file names, URLs, prompts, screenshots or lesson content.
  Start time, activity patterns and aggregate counts can still be private.

## Synthetic checks

In `prototypes/surface-shell-a-b` run `node --test desktop-performance.test.mjs desktop-server.test.mjs`,
then `npm run build` and `node desktop-performance.browser.mjs`.
The last command serves built assets with the desktop server on loopback,
checks temporary archives in WebKit and Chromium and deliberately stalls
one frame. Never use these short runs as a real classroom benchmark.
