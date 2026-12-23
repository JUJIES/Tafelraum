# Product decisions for guided lessons

## Authoring

Teach one useful classroom outcome per short lesson. Write down its starting
state, goal, cue sequence, allowed actions, completion evidence and exit path.
Use these as planning questions, without introducing a second runtime schema.

- Start with the goal and orient the teacher. Explain what an object means and
  why to use it before showing the gesture. Give one instruction at a time in
  friendly German. Leave time to look, listen, try and see the result.
- Example — The material panel floats above the whole canvas. Stored images
  become visible on the board through placement. Show pressing, holding,
  dragging and releasing. Point out the in-use check, then hand over the night
  image. Both items in use count as success, including the plus-button route.
  A precise drop is optional here.
- Use the live UI and semantic targets. Read current geometry after layout changes.
  Prefer stable action names over translated text, coordinates and positional
  narration. Check overflow menus when docking changes. Adapt a changed flow
  directly instead of adding runtime computer use.
- Drive focus, movement, actions and visible results from the same speech
  clock. A cue may have several targets. Muting preserves position, pausing
  freezes the timeline, and seeking cancels pending actions. Keep user-driven
  results responsive throughout handoff. See [timing checks](checks.md#speech-and-action-timing).
- Position the hidden pointer before fading it in. Approach the real control or
  thumbnail in one readable stroke. Ease in and brake before pressing. Avoid
  arbitrary screen waypoints, random jitter and decorative loops. Use a longer
  movement for a held drag. Match the visual pickup, drop and actual event
  coordinates. Pause and cancel movement with the lesson. With reduced motion,
  indicate the destination without sweeping across the screen.
- Pulse the actual icon or check. For larger surfaces match bounds and corner
  radius. Paint the pulse below floating panels and dim those panels when the
  underlying canvas is the target. Use a fine inner line and a soft light pulse with no scaling. Respect
  reduced motion and both themes. Anchor drop hints to scene coordinates,
  show hover feedback and snap on release. Clear effects and input restrictions
  on step change, restart and exit.

## Current pilot and intended desktop behaviour

The personal desktop and QA entry and the browser preview use the same teacher
components and separate temporary loopback frames. Launch inside the existing
teacher window. Keep the demo pointer, guidance and chapter switching inside
that window. Use normal UI components for examples, including the assistant
sidebar with a read-only synthetic exchange. Only simulate unavailable external
outputs, such as a second display, and label that preview.
The parent stays mounted and keeps the picker visible until the child signals readiness. The twelve-step welcome demonstration keeps input locked, uses a local worksheet preview and a saved assistant exchange, and returns to the parent. The seven-step material placement menu pauses playback and lets teachers
rebuild any step from a fresh synthetic lesson, discarding practice edits. The demo locks input, then the practice step permits
only the permitted actions. Free practice after success stays in the disposable archive. Escape respects dialogs. The pilot has no live assistant or native
services. Verify implementation before treating the following targets as shipped.

- Open from the hat. Protect pending personal work and handle active presentation
  or agent work before entering. Use a fresh writable copy of an immutable sample
  archive with a defined entry state per lesson. Keep it out of normal archive
  selection. Use normal archive operations, including deletion, within the copy.
- Isolate files, settings changes, chat history, conversation IDs, tools, jobs and
  search scope. Keep personal preferences intact. Preserve theme and compatible
  layouts. Discard practice changes on restart or exit, cancel outstanding jobs
  and clean up abandoned sessions safely. Restore the personal workspace.
  Track completion separately if implemented.
- Demonstration owns control. Hand over only at defined steps. In guided practice
  keep context visible, dim unrelated items and restrict actions across buttons,
  shortcuts, menus and drag routes. Keep exit reachable. Pause for exit confirmation
  with “Weiter üben” and “Übung beenden”. Resume safely on cancellation.
  Free practice belongs at an explicit endpoint. Later challenges can allow
  different solutions and check real outcomes. Prefer local checks over AI grading.

## Desktop targets for practice and navigation

- Grow one sample archive as lessons need real examples. Avoid filler and
  unlocks. Let teachers discover material used in other lessons. Dim unrelated
  items during guided steps when needed. Each lesson starts independently,
  even if earlier lessons were skipped or their contents deleted. Keep edits
  within the session as the teacher proceeds normally.
- Reuse the app's archive format, storage and trash behaviour. Limit imports
  to lessons that need them and exports to explicit user actions. Disable archive
  switching, backup, restore, mobile capture and Room initially. Never resume
  practice after app restart. Return to the personal archive.
- Use a compact, low-contrast surface with readable text in the app's visual
  style. Centre the single-line “Lektion: Materialien platzieren” bar across the
  full canvas below the top bar. Keep an exit control and optional unboxed captions.
  Show the current step number and short title in a stable position. Activating
  that control reveals a collapsible list with the current step marked.
  Every step is reachable at any time, including future steps. Navigation
  keeps the current guidance rules for the destination.
- Give each selectable step a known entry state. For example, jumping to
  “Selbst ausprobieren” needs the morning image on the canvas, the panel
  open and the night image available. Stop the previous narration and motion,
  ignore stale callbacks and restore the required practice state before
  starting the destination cue. Never reissue live AI or external actions
  to reconstruct state. Visiting a step alone does not prove task completion.

## Assistant lessons

Separate ordinary offline lessons, clearly labelled recorded demonstrations
and live exercises. Recordings use reviewed authentic examples with synthetic
data, sanitised events and bundled results rendered in current UI. Never replay
external calls. Live exercises require a working existing connection and new
practice-only context. Explain usage costs before submission. A restart must
never resubmit a paid request. Wait for actual job and artifact states, handle
failure and cancellation, and avoid depending on exact generated prose.
Local cleanup gives no guarantee about provider retention. Use synthetic
counterparts for automated tests. Keep credentials outside lesson assets.

Keep the graduation cap in its regular top-bar position during practice, visibly active. Point back to this control when naming lessons. Use one demonstration pointer. For embedded explanations show what the teacher actually clicks and let the material animate its own solution. Highlight the real examples on the canvas during the closing recap.
