# Wheel widget

## Context
During a lesson the teacher picks Widgets → Glücksrad and draws a participant.
The V12 jade ring, moving pegs, spring and centred shuffle control should feel
like the timer on both boards. Keep the comparison page and its controls out.

## Interaction
Only “Rad drehen” starts a draw. Dragging elsewhere moves the object.
“Namen” opens a local editor with one entry per line, “Alle ersetzen”, “Ohne
Wiederholung” and “Fertig”. Show the full result above the wheel even for
numbered segments. Offer “Neue Runde” in the centre only after exhaustion.

## Acceptance
Compare synthetic short and long lists, reduced motion and a second wheel.
Check cancellation, duplicate names, native movement and identical Room results.
Keep drafts and audio on the teacher device. Check actual touch targets,
contrast and frame pacing on a classroom display before rollout.

## Implementation decision · 2026-12-26

- The wheel and timer use `CanvasWidgetLayer` for positioning, selection,
  resizing and direct Room presentation. The transparent rectangle saves
  `surfaceKind: "wheel-widget"`, `wheelEntries` (2–32 lines, 60 characters
  each), `wheelOnce` and `wheelSoundEnabled`. Treat entries as lesson data.
- `src/widgets/wheel/runtime.ts` owns the current round per object. Matching
  duplicate labels by occurrence preserves used slots when adding a name.
  Switching lists starts over. Reloading starts a fresh round.
- Only committed entries for projected wheels go to local Room. Room can
  request a spin or a new round using an opaque ID and revision. The teacher
  chooses a slot once and sends motion parameters and a time anchor. Keep
  drafts, draw history and per-frame graphics out of the stored scene.
- V12 renders the liquid with WebGL 2 and keeps it moving when visible.
  A simple ring remains when WebGL is unavailable. Reduced motion on the host
  makes the result immediate in both windows.
- Size the ring with the timer's `jadeDensity` using the wheel's 380px
  disk for 220 design units. Keep the fluid simulation across zoom changes.
  Offscreen wheels return to the base resolution. The final film shader
  premultiplies RGB by alpha once for direct WebKit compositing. A bright
  cyan disk outside the ring indicates a rendering regression.
- Run `node --experimental-strip-types wheel-lab/verify.mjs` from the app
  for trajectories and fluid checks. Run `scripts/wheel-widget-browser-test.mjs`
  with the same isolated host and Playwright module argument as the timer
  browser test. Set `CHROME_EXECUTABLE` for a system browser.
