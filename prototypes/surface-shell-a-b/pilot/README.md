# Onboarding preview and tutorial authoring

From the shell project run `node pilot/start.mjs` with the project Node runtime and dependencies. Open the printed loopback link. The desktop entry loads the same picker when its local server advertises practice support.

## Reference and scope

**Materialien platzieren** at `8f56e39adc528c94d3871c38a95a4c0b18022701` is the first accepted interaction reference for new lessons. Carry forward the compact centred controls, content-sized step selector, optional captions, target-specific light pulses, deliberate pointer paths, speech-timed actions, handoff, restart and confirmed exit. Keep these shared and adjustable. The sample subject, seven steps, timings and browser launch mechanism belong to this example. See the [practice architecture](PRACTICE.md) before extending storage or adding another lesson.

## Willkommen bei Tafelraum

The first picker item is a draft overview for teachers. Open the graduation cap, select **Willkommen bei Tafelraum** and choose **Vorführung starten**. Playback uses the live teacher shell with input locked. The twelve steps show a synthetic 8b physics lesson. The final recap highlights live UI targets and projected material bounds on the board. The top bar keeps the graduation cap in its active state throughout practice. The guide owns input during playback. When the board is unlocked the active cap returns to the original board. No completion record is written.

- [The module](tutorials/welcome/index.ts) controls narration, pointer timing, highlights, menus and direct chapter entry. [The board adapter](tutorials/welcome/board.ts) follows real scene objects and uses the app’s material placement. The marker follows the pointer across the opening illustration and leaves two real strokes on the board.
- [The seed](tutorials/welcome/seed.mjs) installs four materials created by the teaching assistant in an isolated session. Opening the physics lesson loads the illustrated race question and two interactive materials. After the simulation the camera moves to a separate handwritten calculation. The guide introduces the interactive HTML presentation before clicking Next five times in sync with two narration clips. The calculation builds automatically with no second pointer or commentary panel. For chapter jumps it restores the final step directly. The two-task worksheet starts in the material panel and is dragged onto the board during the demonstration. The bundled `uebung.pdf` is the assistant’s later print revision (`uebung-druck.pdf`) from that conversation. Both calculation areas use a 5 mm grid with separate ruled answer lines. The replay shows the original creation request only. [The German exchange](tutorials/welcome/chat.json) contains the original follow-up request and a verbatim excerpt of the assistant’s response (the material list). The first sentence names the temporary authoring lesson and is omitted. Use the reviewed exchange and matching assets together for later demonstrations. Never bundle raw host logs or authentication data.
- The Room preview reuses the rendered A4 page of the PDF placed on the board. The real assistant sidebar shows the saved synthetic exchange read-only. The session supplies `practiceChat` for its lesson without opening an account or writing a draft. Neither opens a real external display nor calls a live service. The narration uses 25 local OpenAI Marin clips.
- With the preview running, use `node pilot/check-welcome.mjs` for direct entry, pause, restart and return, or append `--full` for continuous playback in Chromium and WebKit. Set `PILOT_SCREEN` to a temporary output prefix for visual review. Keep personal acceptance separate from automated checks.

Start on **Meine Tafel** (`lesson-start`), the empty board in the practice class. The assistant opens briefly without the sample conversation. In the archive, keep one pointer visible while selecting 8b, expanding Physik and the Mechanik series, opening the first lesson and collapsing the archive. Wait for the real board and embedded comparison before framing the materials. Only `lesson-speed` owns the recorded conversation. Direct entry after the archive uses the default expanded tree and the same lesson switch without replaying visible clicks. The full check measures click timing, tip alignment and visibility and rejects an early reveal.

## Adding a tutorial

1. Create `pilot/tutorials/<id>/index.ts` with a default export using `satisfies Tutorial`. Read [the contract](tutorial.ts) and [the reference module](tutorials/materials/index.ts). The folder name must match the ID. The picker discovers modules at build time and sorts by optional order, then ID. Keep the teaching goal in the title and sample content in the introduction.
2. Declare chapters and their cue IDs. Use stable IDs starting with a letter, followed by letters, digits, underscores or hyphens. Reserve welcome, preparing and error for the player. Import a sibling `narration.json` keyed by cue ID. Start silently with `audio: {}` and no audio folder, or use the reference MP3 glob and approve all lines. Keep timings beside the module.
3. Return a fresh session from `create()`. Check real UI availability in `ready`. Prepare local selection and scene state for every direct entry using `from` and `chapterOf`. The [timeline](timeline.ts) skips earlier presentations. Reconstruct only required local effects. Never repeat an external action on seek. See sample contributions below.
4. Resolve live controls through [targets](targets.ts) and reuse [actions](actions.ts) for clicks, toolbar access and drags. Use `present` for spoken cues, `at` for reviewed offsets, `mark` for changes within a cue and `glide` for live targets. Resolve highlights from step and beat. Keep controls, pause, abort and narration in the player. Scope lesson CSS to its own elements.
5. For a demo, set `format` to `demo` and finish the run without a practice phase. Set `initialLessonId` to a stable sample ID when a specific board must open before the first cue. For a handoff, define permitted inputs in `practice.allow` and derive success from workspace state in `evaluate`. Include observed attributes and cleanup when needed. Test a wrong action, a successful action and every direct entry.
6. Restart the preview after edits. The checks below exercise the materials route. Add targeted browser assertions for the new route, including spoken anchors and movement where relevant. Keep tutorial acceptance separate from ordinary builds.

## Sample contributions

Reuse existing examples by listing their folder IDs in `sample.json` (for example `{"requires":["welcome"]}`). For new examples export `async function seed(archive, data, examples)` from the tutorial’s `seed.mjs` and place its files in `assets/`. Follow [materials](tutorials/materials/seed.mjs) for images and [welcome](tutorials/welcome/seed.mjs) for HTML. Only write under the given template and to the supplied data and index. Keep seeds independent, deterministic and safe to replay. Dependencies determine which tutorials can run, never the seed execution order. With no descriptor, a tutorial requires its own seed if present, otherwise none. Desktop staging discovers these files automatically.

## Targeted checks

Run `node pilot/check-targets.mjs` for translated labels, renamed records and a clipped side toolbar at 1024 × 560. Run `node pilot/check-loading.mjs` for a delayed initial board. Use a running preview or append `--desktop` after building.

## Interaction brief

In the German browser preview, choose the graduation cap (**Lektionen**) between Settings and Fullscreen, select **Materialien platzieren** and start. **Tag und Nacht** (`lesson-day-night`) is the separate sample classroom lesson. Keep the two landscape previews on the welcome card and audio controls in the floating bar. The guide introduces the canvas and toolbar, then contrasts the two stored resources with the still empty board. Both canvas cues highlight the entire workspace, including the area behind the floating material panel. The pulse is painted inside the workspace below the panel. During the empty-board comparison the panel stays visible and dimmed. Watch the sunrise illustration move onto the board and check its in-use indicator. When the pointer disappears, drag the night image or use its plus button. The target is anchored to the scene when the sunrise is dropped. Pan or zoom to see it follow that point. Drag the night image into the target for a glow and **Loslassen** prompt. Release to snap to its centre. Outside the target normal placement applies. The guide pulses the actual material button icon and the sunrise’s in-use check during their cues. Reduced motion keeps a static glow. Larger areas use their actual bounds and corner radius, a one-pixel inner line and a gentle light pulse without scaling.

Success follows both rows' in-use state. This confirms placement, independently of the precise drop position or a durable save.

The floating bar stays centred across the entire canvas even with the material panel open. The bar fits the active step, independently of caption and menu width. At 690 CSS pixels or less the lesson title gives way to the step and controls. Its step menu groups 16 cues into seven selectable steps. Opening the menu or exit confirmation pauses narration and motion. Escape closes the menu first. Toggle captions separately from sound. Use **Von vorne** to restart.

Selecting any step, including the current one, discards practice edits. The parent replaces the frame and its entire archive copy. The new tutorial session restores the required scene. Steps six and seven prepare the morning image on the board. **Selbst ausprobieren** includes the handoff and completion.

Confirming exit returns to the original preview board. After free practice use the back arrow in the top bar. Replay starts with a new lesson. Escape gives open dialogs priority. The prototype targets desktop windows and respects reduced motion.

## Entering and leaving

Keep the picker visible while the isolated frame loads. After image decoding settles, the guide waits for the canvas connection and material button, closes the practice sidebar and signals readiness to its parent. Only the active frame at its expected origin can trigger the fade. A frame that fails to become ready within 15 seconds returns to the picker with a retry message. Reduced motion skips the transition.

The confirmation uses the shell dialog layout with lesson colours. **Weiter üben** resumes the previous state. **Übung beenden** discards the exercise.

## Highlight transitions

[highlights.ts](highlights.ts) follows live targets across cue changes. Let the previous surface and its shade fade together before changing geometry. Icon pulses ease back to the original appearance. Use the shared effect and keep the whole path visible for connected actions. Respect reduced motion.

## Demonstration pointer

The guide positions the pointer before showing it, then eases toward the live material button or thumbnail. The held drag starts at the same thumbnail and travels more slowly. Reduced motion skips travel. For new or changed demonstrations run `node pilot/check-motion.mjs` against the preview and review timing at normal speed. It samples visible movement in Chromium and WebKit and reports elapsed movement time, path length, direct distance and endpoint error in CSS pixels.

## Speech and action timing

Use the active clip as the default focus interval. Within a clip, `timing.json` holds reviewed millisecond offsets for focus shifts and actions. The guide waits on the Web Audio clock after decoding. Muting silences the output without restarting the cue. Pausing suspends the clock and a failed recording falls back to silent timing. If WebKit blocks autoplay in a fresh chapter frame, keep silent timing and offer the speaker button to restore narration. Playback controls must leave the open class menu intact. The pickup approach precedes the spoken click. Practice actions remain user-driven.

The integrated `node pilot/check.mjs` run uses `check-sync.mjs` to compare observed UI changes and events against playback. Review the spoken anchors when replacing a take. The browser check measures implementation drift, not word recognition.

## Voice

The sixteen local MP3 clips use the OpenAI Marin AI voice. They were generated once with the project's Realtime speech helper from the German sentences in `narration.json`. The captions use those sentences. Update a changed sentence and its matching recording together. Playback needs no API key or online service. The speaker button silences the guide. Automatic steps leave a reading interval and wait for the recording to end. A separate timeout covers loading. A user action can interrupt a spoken hint.

### Replacing a single line

1. Edit the corresponding sentence in `pilot/tutorials/materials/narration.json` if needed. Keep its ID. For an accent correction keep the original text.
2. Generate only that line outside the web application. Listen to the take in German, checking vowels, word endings, pauses and consistency with its neighbours. Reject an awkward delivery even when the transcript matches.
3. From the shell project run e.g. `node pilot/recordings.mjs --lesson materials --accept open /path/to/reviewed.wav` with FFmpeg and ffprobe available. This converts the reviewed take to a mono MP3 and updates only its caption/audio fingerprint.
4. Run `node pilot/recordings.mjs`, restart the preview and run the checks below. Startup flags missing files and changed text or audio since review. Fingerprints cannot judge pronunciation.

## Checks and boundaries

After `npm run build`, run `node --test pilot/static-parity.test.mjs` to compare actual build files on the teacher and practice origins. Use `node --test pilot/practice-material.test.mjs` for the frozen HTML examples. These checks do not play back any lessons.

For integrated desktop checks run `node pilot/check-isolation.mjs --desktop`, `node pilot/check-marker.mjs --desktop` and `node pilot/check-welcome.mjs --desktop` against automatically created synthetic teacher archives. Append `--full` to the welcome check to exercise all cues. Include `pilot/desktop-practice.test.mjs` in server checks. These tests exercise the desktop HTTP entry in Chromium and WebKit. Separately verify native window behaviour before shipping.


Run `node --test pilot/practice-server.test.mjs pilot/registry.test.mjs pilot/samples.test.mjs pilot/sample-isolation.test.mjs` for lifecycle and module validation. Run `node pilot/check-isolation.mjs` against the preview for a saved parent board, guided restrictions, editable practice catalogue and fresh re-entry. Use the same `PILOT_PORT` for launcher and browser checks when overriding 51985.

With the preview running, use `node pilot/check.mjs` for the full run, `node pilot/check-jumps.mjs` for step navigation and pause, and `node_modules/.bin/tsc -p pilot/tsconfig.json`. Check the first handoff in Chromium and the plus button in WebKit. Confirm playback, cancel, repeat and return to the empty parent board. Physical touch input remains untested.

The two local landscape PNGs were drawn for this exercise. Each lesson opens in a modal frame on its own loopback port with a new synthetic archive. The parent stays mounted. Reloading the outer page starts over. The launcher expires idle sessions after an hour and removes temporary files on normal shutdown. Use sample material only. Agent, mobile capture and native services are absent. The desktop host keeps the original teacher workspace mounted. Only the child works in a temporary archive.
