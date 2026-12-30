# Onboarding preview and tutorial authoring

From the shell project run `node pilot/start.mjs` with the project Node runtime and dependencies. Open the printed loopback link. The desktop entry loads the same picker when its local server advertises practice support.

## Reference and scope

Use `npm run test:public-welcome` to test a fresh Public stage. On Apple Silicon this requires the [official chat runtime](../../../docs/RELEASE_MATRIX.md#mac-teacher-chat) in `TAFELRAUM_LESSON_CHAT_RUNTIME_DIR`. The tutorial itself stays offline. After building, `node pilot/check-welcome.mjs --desktop --public` checks chapter entries. Append `--full` for continuous playback.

The standard preview, Public desktop and personal desktop list **Willkommen im Tafelraum** only.
It runs against the real UI. UI-only edits require a fresh app build and live
checks, not a video export. Reuse unchanged recordings. The opening and closing
clips omit invitations to the withdrawn placement exercise.
The sample archive still contains the two reusable images. For the authoring
reference only, run `node pilot/start.mjs --reference` and use the same
`PILOT_PORT` when running placement checks. The production web build excludes
the placement lesson, its CSS and its audio.

**Materialien platzieren** at `8f56e39adc528c94d3871c38a95a4c0b18022701` is the first accepted interaction reference for new lessons. Carry forward the compact centred controls, stable step selector, optional captions, target-specific light pulses, deliberate pointer paths, speech-timed actions, handoff, restart and confirmed exit. Keep these shared and adjustable. The sample subject, seven steps, timings and browser launch mechanism belong to this example. See the [practice architecture](PRACTICE.md) before extending storage or adding another lesson.

The practice frame and teacher load the same `App` and `src/teacher-styles.ts` from one build. Keep the top bar on the shared button styles during playback, including the lesson button. Use the shared guide pulse on icons for the final choice. Keep native button backgrounds, disabled states and icon orientation in the desktop styles. The desktop isolation check compares the utility buttons against the running teacher before playback and after a chapter jump. Rebuild before recording from a checkout.

## Playback controls

The bar follows the centre of the visible board as the archive or assistant slides. Floating panels and settings do not move it. Only the part over an open panel fades. Hover, keyboard focus, pause and the step menu restore the controls. Keep the captions clear of panel content. Use the canvas colour behind the caption mask in Welcome so the board stays uniform. Check the narrow and wide layouts in `check-welcome.mjs`, and the two direct cover actions and chapter restoration in `check-marker.mjs`.

## Willkommen im Tafelraum

Open the graduation cap, select **Willkommen im Tafelraum** and choose **Vorführung starten**. This 11-chapter demonstration follows class 8b through a physics lesson about condensation. The teacher controls are locked during playback. At the end, verify the summary and exit captions separately. After playback, check that the cap can reopen the overview and the exit returns to the teacher board. No completion record is written.

- Introduce the demo controls with one outline pulse (a steady outline with reduced motion) before pointing out the individual buttons. Briefly open the real step list in sync with the narration and keep the current caption visible above the list. Only a manual opening pauses playback and moves keyboard focus.
- Start on **Meine Tafel** in the practice class. Set the scope as a short overview. Connect organising, creating materials and teaching in one app before introducing the controls. Preview the classroom benefit of showing the worksheet while keeping the answer key private. Save the guiding question for the observation sequence. Type the spoken example after the colon in `create` into the actual assistant composer. Leave the draft unsent and visible through `examples`.
- In [the guide](tutorials/welcome/index.ts), keep one pointer through selection of 8b → Physik → Wärmelehre → Das Glas mit Eiswürfeln. Fold the archive and frame both opening images together before fading in the loaded scene. Explain the cover on the right before highlighting the observation photo. Reveal the guiding question after observation, then the HTML presentation after marking both clues. Direct chapter entry restores the required state without replaying visible clicks.
- [The seed](tutorials/welcome/seed.mjs) installs five assistant outputs in the disposable archive. Start with native covers on the guiding question (einstieg.png) and the HTML presentation. Switch to Select and click each cover face once. Use the same target when restoring a chapter. The observation slide (beobachtung.png) stays visible on the left. [The board adapter](tutorials/welcome/board.ts) projects underline positions from the 1920 × 1080 guiding question. Recheck both strokes after changing the image.
- The interactive HTML presentation `wasserwelten-v12` uses four slides. The lens clips a larger moving field. Gas particles cross its edge without reflecting. The lens mount leaves the particle field clear. The small glass and detail render the same droplets from one simulation, independent of the rising bubbles and floating ice. Only the enlarged view clips the falling drops. On the glass they continue past the circle to the base. The condensation detail on slide four uses the same continuous outline for clipping and stroking. The teacher advances with **Weiter**. Rest the pointer beside the button between clicks so the label stays readable. On the first slide the practice bridge measures the current lens centre before pickup and the ice, water and air anchors and forwards the guide pointer to the actual magnifier. Both cubes rock gently on the presentation clock. The lens hit test follows their transforms, including when paused or using reduced motion. Particles move from their current positions into the next arrangement on the presentation clock, including on reversals. Verify all three models before advancing to the comparison. Check pause during the reveals and the static first slide in the chat preview. Keep the approved package intact. A practice-only adapter measures the button, forwards clicks and pause/resume, and restores the last step after jumps.
- Introduce class, subject, series and lesson once in the overview, spacing the highlights even when the words follow quickly. During navigation highlight only the destination class. In the recap pulse the archive once. Keep the tree open through the last item while approaching its toggle.
- Keep all three slides in frame when opening the tray. Pulse all existing **Im Canvas** checks together, then focus the unchecked worksheet. After placement pulse only its new check. The drag card uses decoded pixels from the same `glasbogen/blatt.png` that backs the interactive fields because SVG image mode cannot fetch that package asset. The PDF uses its normal first-page preview. Once placed, the PDF and HTML sheet share a 14-unit corner radius. Guide outlines follow the material radius at the current zoom. Drag the interactive A4 worksheet (`glasbogen`) from the tray below the guiding question and presentation. Click **Raumansicht starten**, then place loesungen.pdf beside it and close the tray before showing the student preview. Use the actual clip tool. Forward pointer movement to the clip layer so the worksheet outline appears on approach. Only the release adds the number, with no intermediate area handles. Select that number. Only after selection show the labelled second-screen preview. The rehearsal types into the package’s actual eis and wasser inputs. Only the worksheet state passes to a second sandboxed instance via tafelraumLive. Zoom to task 1 and crop in the gap before task 2. Dismiss the preview before opening the presentation menu and clicking **Beenden**. No external display is started. After revisions check the two fields in both frames, the zoom crop, the absence of the answer key in the preview and direct chapter entry.
- After placing the key, a translucent wash marks the private page when the narration first explains it and again when the student preview shrinks. It belongs to the guide only. The projection stays on the worksheet.
- As the assistant closes, fit the initial and final card positions together. Keep the pointer visible from the close button to the first card. Start the first drag with the final sentence and time all three drags to the same speech clock. Work from right to left, keeping annotations attached, and centre the row on the two pages. Allow about one second from the end of the sentence to the settings narration, including camera settling. Later chapter jumps restore the same layout without replaying the drags.
- In Settings, show the existing board before explaining the optional connection. Point to the disabled account switch, then return to the presentation and worksheet. Reopen the assistant for the model sentence. The existing model menu shows read-only sample values through PracticeChat, never a connection or a writable draft. Close it before the recap.
- Only `lesson-water` owns the [German chat excerpts](tutorials/welcome/chat.json). They condense the synthetic teacher conversation into planning, the photo attachment, three requested materials and two later additions. Preserve the distinction between an excerpt and a verbatim transcript. The creation excerpt links to the final assistant revisions via ordinary material references. Keep the paths in chat.json aligned with the seed and verify all five previews after replacing assets. Describe the skills taught in the lesson picker and introduction, using the cover to illustrate the example. No live login, requests or external display are needed.
- From the shell directory run `node pilot/check-welcome.mjs --desktop` for direct entries or append `--full` for continuous playback in Chromium and WebKit. Use `node pilot/check-marker.mjs --desktop` for ink and restored geometry. Set `PILOT_SCREEN` to a temporary output prefix for visual review. Personal acceptance is separate.

## Adding a tutorial

1. Create `pilot/tutorials/<id>/index.ts` with a default export using `satisfies Tutorial`. Read [the contract](tutorial.ts) and [the reference module](tutorials/materials/index.ts). The folder name must match the ID. The picker discovers modules at build time and sorts by optional order, then ID. Keep the teaching goal in the title and sample content in the introduction.
2. Declare chapters and their cue IDs. Use stable IDs starting with a letter, followed by letters, digits, underscores or hyphens. Reserve welcome, preparing and error for the player. Import a sibling `narration.json` keyed by cue ID. Start silently with `audio: {}` and no audio folder, or use the reference MP3 glob and approve all lines. Keep timings beside the module.
3. Return a fresh session from `create()`. Check real UI availability in `ready`. Prepare local selection and scene state for every direct entry using `from` and `chapterOf`. The [timeline](timeline.ts) skips earlier presentations. Reconstruct only required local effects. Never repeat an external action on seek. See sample contributions below.
4. Use a thin inset panel outline with subdued icon pulses for the welcome toolbar. Keep individual button backgrounds clear. Resolve live controls through [targets](targets.ts) and reuse [actions](actions.ts) for clicks, toolbar access and drags. Use `present` for spoken cues, `at` for reviewed offsets, `mark` for changes within a cue and `glide` for live targets. Resolve highlights from step and beat. Keep controls, pause, abort and narration in the player. Scope lesson CSS to its own elements.
5. For a demo, set `format` to `demo` and finish the run without a practice phase. Set `initialLessonId` to a stable sample ID when a specific board must open before the first cue. For a handoff, define permitted inputs in `practice.allow` and derive success from workspace state in `evaluate`. Include observed attributes and cleanup when needed. Test a wrong action, a successful action and every direct entry.
6. Restart the preview after edits. The checks below exercise the materials route. Add targeted browser assertions for the new route, including spoken anchors and movement where relevant. Keep tutorial acceptance separate from ordinary builds.

## Sample contributions

Reuse existing examples by listing their folder IDs in `sample.json` (for example `{"requires":["welcome"]}`). For new examples export `async function seed(archive, data, examples)` from the tutorial’s `seed.mjs` and place its files in `assets/`. Follow [materials](tutorials/materials/seed.mjs) for images and [welcome](tutorials/welcome/seed.mjs) for HTML. Only write under the given template and to the supplied data and index. Keep seeds independent, deterministic and safe to replay. Dependencies determine which tutorials can run, never the seed execution order. With no descriptor, a tutorial requires its own seed if present, otherwise none. Desktop staging discovers these files automatically.

## Targeted checks

Use `newPracticePage` from [check-preview.mjs](check-preview.mjs) for automated
playback. It silences the hardware output in every replacement frame while
leaving the audio clock and controls active. Each lesson check supplies its
own timing table to `checkSync`. Keep lesson-specific observations in the
browser probes and the actual sequence in the lesson module.

Run `node --test pilot/timeline.test.mjs` for the shared cue clock. After a
muted jump or unavailable recording, `Narrator` measures silent time and
accounts for each pause once. Concurrent reading, motion and drag waits
must never adjust that clock. Muting a running clip keeps its audio clock.

Run `node pilot/check-targets.mjs` for translated labels, renamed records and a clipped side toolbar at 1024 × 560. Run `node pilot/check-loading.mjs` for a delayed initial board. Use a running preview or append `--desktop` after building. To include placement too, run `node pilot/check-targets.mjs --reference` against the reference preview.

## Placement reference only

In the German browser preview, choose the graduation cap (**Lektionen**) between Settings and Fullscreen, select **Materialien platzieren** and start. **Tag und Nacht** (`lesson-day-night`) is the separate sample classroom lesson. Keep the two landscape previews on the welcome card and audio controls in the floating bar. The guide introduces the canvas and toolbar, then contrasts the two stored resources with the still empty board. Both canvas cues highlight the entire workspace, including the area behind the floating material panel. The pulse is painted inside the workspace below the panel. During the empty-board comparison the panel stays visible and dimmed. Watch the sunrise illustration move onto the board and check its in-use indicator. When the pointer disappears, drag the night image or use its plus button. The target is anchored to the scene when the sunrise is dropped. Pan or zoom to see it follow that point. Drag the night image into the target for a glow and **Loslassen** prompt. Release to snap to its centre. Outside the target normal placement applies. The guide pulses the actual material button icon and the sunrise’s in-use check during their cues. Reduced motion keeps a static glow. Larger areas use their actual bounds and corner radius, a one-pixel inner line and a gentle light pulse without scaling.

Success follows both rows' in-use state. This confirms placement, independently of the precise drop position or a durable save.

The floating bar stays centred over the visible canvas even with the material panel open. The selector reserves space across chapters, independently of caption and menu width. At 1170 CSS pixels or less the lesson title gives way to the step and controls. Its step menu groups 16 cues into seven selectable steps. Opening the menu or exit confirmation pauses narration and motion. Escape closes the menu first. Toggle captions separately from sound. Use **Von vorne** to restart.

Selecting any step, including the current one, discards practice edits. The parent replaces the frame and its entire archive copy. The new tutorial session restores the required scene. Steps six and seven prepare the morning image on the board. **Selbst ausprobieren** includes the handoff and completion.

Confirming exit returns to the original preview board. After free practice use the back arrow in the top bar. Replay starts with a new lesson. Escape gives open dialogs priority. The prototype targets desktop windows and respects reduced motion.

## Entering and leaving

The teacher and guide entry points import the same [style module](../src/teacher-styles.ts). Use icon-hover-button for compact round controls. The guide pointer mirrors hover through data-guide-hover on the inert teacher UI. Launch, restart and chapter jumps pass only the active mode via `theme`. The app derives warm day or graphite night. Never share teacher storage or sync changes back.

Keep the picker visible while the isolated frame loads. After image decoding settles, the guide waits for the canvas connection and material button, closes the practice sidebar and signals readiness to its parent. Only the active frame at its expected origin can trigger the fade. A frame that fails to become ready within 15 seconds returns to the picker with a retry message. Reduced motion skips the transition.

Pause and completion dim and desaturate the background. Once a demonstration finishes, only the existing cap and the exit control remain available. Both choices pulse together, with static emphasis for reduced motion. Opening the picker pauses the pulse. The cap opens the picker over the completed demo. Closing the picker (X, Escape or backdrop) restores the same final scene. Choosing a lesson replaces the session. **Zur Tafel** exits directly after completion. During playback the confirmation uses the shell dialog layout with lesson colours. **Weiter üben** resumes the previous state. **Übung beenden** discards the exercise.

## Highlight transitions

[highlights.ts](highlights.ts) follows live targets across cue changes. When successive regions share the same board, change the cutout and restart the pulse with continuous shading. Fade out when leaving the surface. Surfaces and the demo bar share a 1.12 s pulse. Use `pulse: 'once'` for reminders and individual entries. Reserve two pulses for sustained introductions. Keep the pulse on the same live target across cue boundaries. Use data-panel for archive, material, toolbar and assistant highlights. Keep a 1 px inset rim through the cue and pulse the fill inside the actual corners. Keep outlines for canvas and precise targets. Reduced motion keeps a static highlight. Check both engines with `node pilot/check-frame.mjs --desktop` after building. Icon pulses ease back to the original appearance. Use the shared effect and keep the whole path visible for connected actions. Respect reduced motion.

## Demonstration pointer

The guide positions the pointer before showing it, then eases toward the live material button or thumbnail. The held drag starts at the same thumbnail and travels more slowly. Reduced motion skips travel. For new or changed demonstrations run `node pilot/check-motion.mjs` against the preview and review timing at normal speed. It samples visible movement in Chromium and WebKit and reports elapsed movement time, path length, direct distance and endpoint error in CSS pixels.

## Speech and action timing

Use the active clip as the default focus interval. Within a clip, `timing.json` holds reviewed millisecond offsets for focus shifts and actions. The guide waits on the Web Audio clock after decoding. Muting silences the output without restarting the cue. Pausing suspends the clock and a failed recording falls back to silent timing. If WebKit blocks autoplay in a fresh chapter frame, keep silent timing and offer the speaker button to restore narration. Playback controls must leave the open class menu intact. The pickup approach precedes the spoken click. Practice actions remain user-driven.

The integrated `node pilot/check.mjs` run uses `check-sync.mjs` to compare observed UI changes and events against playback. Review the spoken anchors when replacing a take. The browser check measures implementation drift, not word recognition.

## Voice

The welcome lesson plays optional local Sound effects from `tutorials/welcome/effects` on every demonstrated click. Use release with a drop for placement or null for a continuous stroke. Trigger short keyboard samples from visible character updates in the composer and worksheet, skipping bursts on delayed frames. Keep hover, motion and chapter restoration silent. Effects share narration mute and pause. Keep these short cues under 500 ms so the timing probe distinguishes them from speech.

**Willkommen im Tafelraum** uses 35 local German Flitz clips made with GPT-Live. The [Flitz reference](../../../scripts/voiceover/README.md#welcome-flitz) uses complete passage comparisons and individual cue pauses. Keep references to other lessons out of the introduction and exit while the picker lists only one lesson. Both automatic playback checks silence the test output downstream of voice and effects. The normal player is unaffected. When replacing a take, check the question-to-answer gaps and align both `timing.json` and the inline beats in `index.ts` to the final audio. The [voiceover workflow](../../../scripts/voiceover/README.md) covers takes, alignment, selection and review. A tutorial can set `pauseAfterMs` by cue ID (integer 0–10000, default 900). The pause begins after narration, minimum reading time and motion finish. For multi-sentence captions, set `sentenceStarts` in `index.ts` to the onset of each sentence after the first in milliseconds from the start of the clip. Check these times against every replacement take. Caption changes follow the narration clock independently of pointer motion. Silent playback keeps the full reading allowance.

For **Materialien platzieren**, the sixteen local MP3 clips use the OpenAI Marin AI voice. They were generated once with the project's Realtime speech helper from the German sentences in `narration.json`. The captions use those sentences. Update a changed sentence and its matching recording together. Playback needs no API key or online service. The speaker button silences the guide. Automatic steps leave a reading interval and wait for the recording to end. A separate timeout covers loading. A user action can interrupt a spoken hint.

### Replacing a single line

1. Edit the corresponding sentence in `pilot/tutorials/materials/narration.json` if needed. Keep its ID. For an accent correction keep the original text.
2. Generate only that line outside the web application. Listen to the take in German, checking vowels, word endings, pauses and consistency with its neighbours. Reject an awkward delivery even when the transcript matches.
3. From the shell project run e.g. `node pilot/recordings.mjs --lesson materials --accept open /path/to/reviewed.wav` with FFmpeg and ffprobe available. This converts the reviewed take to a mono MP3 and updates only its caption/audio fingerprint.
4. Run `node pilot/recordings.mjs`, restart the preview and run the checks below. Startup flags missing files and changed text or audio since review. Fingerprints cannot judge pronunciation.

## Checks and boundaries

After `npm run build`, run `node --test pilot/static-parity.test.mjs` to compare actual build files on the teacher and practice origins. Use `node --test pilot/practice-material.test.mjs` for the frozen HTML examples. These checks do not play back any lessons.

For integrated desktop checks run `node pilot/check-isolation.mjs --desktop`, `node pilot/check-marker.mjs --desktop` and `node pilot/check-welcome.mjs --desktop` against automatically created synthetic teacher archives. Append `--full` to the welcome check to exercise all cues. Include `pilot/desktop-practice.test.mjs` in server checks. These tests exercise the desktop HTTP entry in Chromium and WebKit. Separately verify native window behaviour before shipping.


Run `node --test pilot/practice-server.test.mjs pilot/registry.test.mjs pilot/samples.test.mjs pilot/sample-isolation.test.mjs` for lifecycle and module validation. Run `node pilot/check-isolation.mjs` against the standard preview for a saved parent board, guided restrictions, chapter jump and fresh re-entry. Use `--reference` for the editable practice catalogue on an authoring reference preview. Use the same `PILOT_PORT` for launcher and browser checks when overriding 51985.

With the **reference** preview running, use `node pilot/check.mjs` for the full run, `node pilot/check-jumps.mjs` for step navigation and pause, and `node_modules/.bin/tsc -p pilot/tsconfig.json`. Check the first handoff in Chromium and the plus button in WebKit. Confirm playback, cancel, repeat and return to the empty parent board. Physical touch input remains untested.

The two local landscape PNGs were drawn for this exercise. Each lesson opens in a modal frame on its own loopback port with a new synthetic archive. The parent stays mounted. Reloading the outer page starts over. The launcher expires idle sessions after an hour and removes temporary files on normal shutdown. Use sample material only. Agent, mobile capture and native services are absent. The desktop host keeps the original teacher workspace mounted. Only the child works in a temporary archive.
