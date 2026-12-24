# Product decisions for guided lessons

## Live UI and playback

- The material panel floats above the whole canvas. A stored item can be
  absent from the board. The in-use check reflects actual placement.
- Use the live UI and semantic targets. Read current geometry after layout changes.
  Prefer stable action names over translated text, coordinates and positional
  narration. Check overflow menus when docking changes. Adapt a changed flow
  directly instead of adding runtime computer use.
- Drive focus, movement, actions and visible results from the same speech
  clock. A cue may have several targets. Muting preserves position, pausing
  freezes the timeline, and seeking cancels pending actions. Keep user-driven
  results responsive throughout handoff. See [timing checks](checks.md#speech-and-action-timing).
- Clear step-specific input restrictions on navigation, restart and exit.
  For visible behaviour see [direction](direction.md).

## Current pilot and intended desktop behaviour

The personal desktop and QA entry and the browser preview use the same teacher
components and separate temporary loopback frames. Launch inside the existing
teacher window. Keep the demo pointer, guidance and chapter switching inside
that window. Use normal UI components for examples, including the assistant
sidebar with a read-only synthetic exchange. Only simulate unavailable external
outputs, such as a second display, and label that preview.

The parent keeps the picker visible until the child signals readiness.
The welcome demonstration keeps input locked, uses a local worksheet
preview and a saved assistant exchange, and returns to the parent. In the
placement exercise, the step menu pauses playback and rebuilds the selected
step from a fresh synthetic lesson. Free practice after success stays in
the disposable archive. Escape respects dialogs. The pilot has no live
assistant or native services. Verify implementation before treating the
following targets as shipped.

- Open from the graduation cap. Keep it visibly active in its regular top-bar
  position during practice. Point to it when naming the lesson picker.
  Protect pending personal work and handle active presentation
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
  using the labels for the current mode. Resume safely on cancellation.
  Free practice belongs at an explicit endpoint. Later challenges can allow
  different solutions and check real outcomes. Prefer local checks over AI grading.

## Desktop targets for practice and navigation

- Grow one sample archive as lessons need real examples. Avoid filler and
  unlocks. Let teachers discover material used in other lessons.
  Each lesson starts independently, even if earlier lessons were skipped
  or their contents deleted. Keep edits
  within the session as the teacher proceeds normally.
- Reuse the app's archive format, storage and trash behaviour. Limit imports
  to lessons that need them and exports to explicit user actions. Disable archive
  switching, backup, restore, mobile capture and live Room output initially. Never resume
  practice after app restart. Return to the personal archive.
- Use a compact, low-contrast surface with readable text in the app's visual
  style. Centre the single-line lesson bar across the full canvas below the top
  bar. Use the actual lesson title. Keep an exit control and optional unboxed captions.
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
