# Material placement pilot

From the shell project run `node pilot/start.mjs` with the project Node runtime and dependencies. Open the printed loopback link. The normal desktop entry leaves the optional topbar slot empty.

## Interaction brief

In the German browser preview, choose **Lektionen** between Settings and Fullscreen, select **Tag und Nacht** and start. Watch the sunrise illustration move onto the board. When the pointer disappears, drag the night image or use its plus button. Success follows both rows' in-use state. This confirms placement, independently of the precise drop position or a durable save.

The close control returns to the original practice board. After free practice use the back arrow in the top bar. Replay starts with a new lesson. Escape gives open dialogs priority. The prototype targets desktop windows and respects reduced motion.

## Voice

The eight local MP3 clips use the OpenAI Marin AI voice. They were generated once with the project's Realtime speech helper from the German sentences in `narration.json`. The captions use those sentences. Update a changed sentence and its matching recording together. Playback needs no API key or online service. The speaker button silences the guide.

## Checks and boundaries

With the preview running, use `node pilot/check.mjs` in a second terminal and `node_modules/.bin/tsc -p pilot/tsconfig.json`. Check the first handoff in Chromium and the plus button in WebKit. Confirm playback, cancel, repeat and return to the empty parent board. Physical touch input remains untested.

The two local landscape PNGs were drawn for this exercise. Each lesson opens in a modal frame on its own loopback port with a new synthetic archive. The parent stays mounted. Reloading the outer page starts over. The launcher expires idle sessions after an hour and removes temporary files on normal shutdown. Use sample material only. Agent, mobile capture and native services are absent. This is a local study, not a packaged desktop mode.
