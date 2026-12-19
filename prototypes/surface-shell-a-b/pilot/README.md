# Material placement pilot

From the shell project run `node pilot/start.mjs` with the project Node runtime and dependencies. Open the printed loopback link. The normal desktop entry leaves the optional topbar slot empty.

## Reference and scope

**Materialien platzieren** at `8f56e39adc528c94d3871c38a95a4c0b18022701` is the first accepted interaction reference for new lessons. Carry forward the compact centred controls, content-sized step selector, optional captions, target-specific light pulses, deliberate pointer paths, speech-timed actions, handoff, restart and confirmed exit. Keep these shared and adjustable. The sample subject, seven steps, timings and browser launch mechanism belong to this example. See the [practice architecture proposal](PRACTICE.md) before extending storage or adding another lesson.

## Interaction brief

In the German browser preview, choose the graduation cap (**Lektionen**) between Settings and Fullscreen, select **Materialien platzieren** and start. **Tag und Nacht** is the sample classroom lesson. Keep the two landscape previews on the welcome card and audio controls in the floating bar. The guide introduces the canvas and toolbar, then contrasts the two stored resources with the still empty board. Both canvas cues highlight the entire workspace, including the area behind the floating material panel. The pulse is painted inside the workspace below the panel. During the empty-board comparison the panel stays visible and dimmed. Watch the sunrise illustration move onto the board and check its in-use indicator. When the pointer disappears, drag the night image or use its plus button. The target is anchored to the scene when the sunrise is dropped. Pan or zoom to see it follow that point. Drag the night image into the target for a glow and **Loslassen** prompt. Release to snap to its centre. Outside the target normal placement applies. The guide pulses the actual material button icon and the sunrise’s in-use check during their cues. Reduced motion keeps a static glow. Larger areas use their actual bounds and corner radius, a one-pixel inner line and a gentle light pulse without scaling.

Success follows both rows' in-use state. This confirms placement, independently of the precise drop position or a durable save.

The floating bar stays centred across the entire canvas even with the material panel open. The bar fits the active step, independently of caption and menu width. At 690 CSS pixels or less the lesson title gives way to the step and controls. Its step menu groups 16 cues into seven selectable steps. Opening the menu or exit confirmation pauses narration and motion. Escape closes the menu first. Toggle captions separately from sound. Use **Von vorne** to restart.

Selecting any step, including the current one, discards practice edits. The child frame unmounts its shell, requests a new synthetic lesson via `/seek`, clears its own cached session selection and restores the required scene. Steps six and seven prepare the morning image on the board. **Selbst ausprobieren** includes the handoff and completion.

Confirming exit returns to the original practice board. After free practice use the back arrow in the top bar. Replay starts with a new lesson. Escape gives open dialogs priority. The prototype targets desktop windows and respects reduced motion.

## Entering and leaving

Keep the picker visible while the isolated frame loads. After image decoding settles, the guide waits for the canvas connection and material button, closes the practice sidebar and signals readiness to its parent. Only the active frame at its expected origin can trigger the fade. A frame that fails to become ready within 15 seconds returns to the picker with a retry message. Reduced motion skips the transition.

The confirmation uses the shell dialog layout with lesson colours. **Weiter üben** resumes the previous state. **Übung beenden** discards the exercise.

## Demonstration pointer

The guide positions the pointer before showing it, then eases toward the live material button or thumbnail. The held drag starts at the same thumbnail and travels more slowly. Reduced motion skips travel. For new or changed demonstrations run `node pilot/check-motion.mjs` against the preview and review timing at normal speed. It samples visible movement in Chromium and WebKit and reports elapsed movement time, path length, direct distance and endpoint error in CSS pixels.

## Speech and action timing

Use the active clip as the default focus interval. Within a clip, `timing.json` holds reviewed millisecond offsets for focus shifts and actions. The guide waits on the Web Audio clock after decoding. Muting silences the output without restarting the cue. Pausing suspends the clock and a failed recording falls back to silent timing. The pickup approach precedes the spoken click. Practice actions remain user-driven.

The integrated `node pilot/check.mjs` run uses `check-sync.mjs` to compare observed UI changes and events against playback. Review the spoken anchors when replacing a take. The browser check measures implementation drift, not word recognition.

## Voice

The sixteen local MP3 clips use the OpenAI Marin AI voice. They were generated once with the project's Realtime speech helper from the German sentences in `narration.json`. The captions use those sentences. Update a changed sentence and its matching recording together. Playback needs no API key or online service. The speaker button silences the guide. Automatic steps leave a reading interval and wait for the recording to end. A separate timeout covers loading. A user action can interrupt a spoken hint.

### Replacing a single line

1. Edit the corresponding sentence in `pilot/narration.json` if needed. Keep its ID. For an accent correction keep the original text.
2. Generate only that line outside the web application. Listen to the take in German, checking vowels, word endings, pauses and consistency with its neighbours. Reject an awkward delivery even when the transcript matches.
3. From the shell project run e.g. `node pilot/recordings.mjs --accept open /path/to/reviewed.wav` with FFmpeg and ffprobe available. This converts the reviewed take to a mono MP3 and updates only its caption/audio fingerprint.
4. Run `node pilot/recordings.mjs`, restart the preview and run the checks below. Startup flags missing files and changed text or audio since review. Fingerprints cannot judge pronunciation.

## Checks and boundaries

With the preview running, use `node pilot/check.mjs` for the full run, `node pilot/check-jumps.mjs` for step navigation and pause, and `node_modules/.bin/tsc -p pilot/tsconfig.json`. Check the first handoff in Chromium and the plus button in WebKit. Confirm playback, cancel, repeat and return to the empty parent board. Physical touch input remains untested.

The two local landscape PNGs were drawn for this exercise. Each lesson opens in a modal frame on its own loopback port with a new synthetic archive. The parent stays mounted. Reloading the outer page starts over. The launcher expires idle sessions after an hour and removes temporary files on normal shutdown. Use sample material only. Agent, mobile capture and native services are absent. This is a local study, not a packaged desktop mode.
