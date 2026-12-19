# Material placement pilot

From the shell project run `node pilot/start.mjs` with the project Node runtime and dependencies. Open the printed loopback link. The normal desktop entry leaves the optional topbar slot empty.

## Interaction brief

In the German browser preview, choose the graduation cap (**Lektionen**) between Settings and Fullscreen, select **Tag und Nacht** and start. The guide introduces the canvas and toolbar, then contrasts the two stored resources with the still empty board. Both canvas cues highlight the entire workspace, including the area behind the floating material panel. Watch the sunrise illustration move onto the board and check its in-use indicator. When the pointer disappears, drag the night image or use its plus button. The target is anchored to the scene when the sunrise is dropped. Pan or zoom to see it follow that point. Drag the night image into the target for a glow and **Loslassen** prompt. Release to snap to its centre. Outside the target normal placement applies. The guide pulses the actual material button icon and the sunrise’s in-use check during their cues. Reduced motion keeps a static glow. Larger areas use their actual bounds and corner radius, a one-pixel inner line and a gentle light pulse without scaling.

Success follows both rows' in-use state. This confirms placement, independently of the precise drop position or a durable save.

The close control returns to the original practice board. After free practice use the back arrow in the top bar. Replay starts with a new lesson. Escape gives open dialogs priority. The prototype targets desktop windows and respects reduced motion.

## Voice

The sixteen local MP3 clips use the OpenAI Marin AI voice. They were generated once with the project's Realtime speech helper from the German sentences in `narration.json`. The captions use those sentences. Update a changed sentence and its matching recording together. Playback needs no API key or online service. The speaker button silences the guide. Automatic steps leave a reading interval and wait for the recording to end. A separate timeout covers loading. A user action can interrupt a spoken hint.

### Replacing a single line

1. Edit the corresponding sentence in `pilot/narration.json` if needed. Keep its ID. For an accent correction keep the original text.
2. Generate only that line outside the web application. Listen to the take in German, checking vowels, word endings, pauses and consistency with its neighbours. Reject an awkward delivery even when the transcript matches.
3. From the shell project run e.g. `node pilot/recordings.mjs --accept open /path/to/reviewed.wav` with FFmpeg and ffprobe available. This converts the reviewed take to a mono MP3 and updates only its caption/audio fingerprint.
4. Run `node pilot/recordings.mjs`, restart the preview and run the checks below. Startup flags missing files and changed text or audio since review. Fingerprints cannot judge pronunciation.

## Checks and boundaries

With the preview running, use `node pilot/check.mjs` in a second terminal and `node_modules/.bin/tsc -p pilot/tsconfig.json`. Check the first handoff in Chromium and the plus button in WebKit. Confirm playback, cancel, repeat and return to the empty parent board. Physical touch input remains untested.

The two local landscape PNGs were drawn for this exercise. Each lesson opens in a modal frame on its own loopback port with a new synthetic archive. The parent stays mounted. Reloading the outer page starts over. The launcher expires idle sessions after an hour and removes temporary files on normal shutdown. Use sample material only. Agent, mobile capture and native services are absent. This is a local study, not a packaged desktop mode.
