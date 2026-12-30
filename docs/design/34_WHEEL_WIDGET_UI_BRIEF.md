# Wheel widget

## Context
During a lesson the teacher picks Widgets → Glücksrad and draws a participant.
The V12 jade ring, moving pegs, spring and centred shuffle control should feel
like the timer on both boards. Keep the comparison page and its controls out.

## Interaction
Only “Rad drehen” starts a draw. Dragging elsewhere moves the object.
The list button opens a local editor with one entry per line, “Alle ersetzen”, “Ohne
Wiederholung” and “Fertig”. Show the full result above the wheel even for
numbered segments. Offer “Neue Runde” in the centre only after exhaustion.

## Acceptance
Compare synthetic short and long lists, reduced motion and a second wheel.
Check cancellation, duplicate names, native movement and identical Room results.
Keep drafts and audio on the teacher device. Check actual touch targets,
contrast and frame pacing on a classroom display before rollout.

## Draw modes · 2026-12-28

- Use the shared [widget footer](00_UI_UX_STYLEGUIDE.md#widget-footer-controls--2026-12-28)
  for the four teacher actions. Put list editing and sound on the outside.
  Keep the list name and remaining count in the edit tooltip and accessible name.
  The middle pair selects “Mit Wiederholung” or “Ohne Wiederholung” (default).
  Both controls use the saved `wheelOnce` flag. Changing mode starts a full round.
- Keep the original list and ticket indices, including repeated labels.
  `spinPool` reconstructs the slots at launch from the same history on both
  displays. Use the visible position for the trajectory and the original
  index for labels, colours and results.
- After the 220 ms launch, bearing friction and the spring at each stud
  govern deceleration. Keep the final release, rebound and click timing
  on the same clock without stretching the last approach.
- Hold the winner for 440 ms, then close the gap over 420 ms. Only SVG
  sectors and labels move during removal. Keep the existing ring renderer.
  Apply the resting angle from `afterRemoval` in the same layout pass as
  the new paths and labels. It also starts the next spin between studs.
  Reduced motion skips both delays. Keep the result above the empty wheel.
- Run `node scripts/widget-browser-test.mjs` from the root with Node 22.18+
  to check teacher and Room using a disposable synthetic archive.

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
