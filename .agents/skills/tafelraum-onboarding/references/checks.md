# Select checks by impact

Start with the changed action, cue ID or recording. Combine applicable rows
for the affected work. Keep normal app checks independent.

| Change | Proportionate evidence |
|---|---|
| Ordinary build, consolidation, unrelated styling | Usual app checks only. No automatic tutorial suite, screenshots, speech generation or audio review. |
| Icon, name or layout mentioned in a cue | Check the relevant wording and target. Inspect the affected step if meaning, geometry or visibility changed. |
| Single caption or pronunciation | Review only the affected take, with adjacent context if needed. Verify fingerprints and review the transition as described under [One recording](#one-recording). |
| Interaction, timing or progression | Exercise the affected route, handoff, completion and exit with synthetic data. Check both engines for shared behaviour. |
| Step navigation | Jump ahead, back and to the same step during playback. Verify entry state, current label, collapsed controls, no stale effects and no duplicate external calls. |
| New lesson | Check that lesson end to end, including speech/action timing, pointer motion, recordings, restart, cancellation and return. |
| New lesson, substantial rewrite or requested editorial review | Include [editorial review](lesson-review.md) for the affected story. For a concept or transcript alone, identify what remains unverified in playback. |
| Explicit full tutorial acceptance | Run all available lesson routes separately from app acceptance. Reuse unchanged audio approvals unless a fresh listening audit is requested or evidence warrants it. |

Escalate only for a demonstrated dependency or failure. No automatic suite hook
in app builds. Use `node pilot/check-welcome.mjs` for the live overview, adding `--full` for all cues from the chapter list. The separate `check.mjs` exercises material placement on an authoring preview started with `node pilot/start.mjs --reference`. For a narrow visual review navigate directly through the preview.

## Speech and action timing

Apply this by default to every new onboarding lesson, including demos and
guided practice. The author handles the timing, without asking the teacher
for timecodes. Ordinary product builds stay separate.

1. Listen to the accepted local recording. For a cue with one subject, use
   clip-level focus by default. For changes within a line, identify the spoken
   nouns and verbs and listen around each boundary. Save only needed offsets
   in milliseconds from decoded audio start. After cuts or retakes, check
   the marks against the actual words in the final decoded clip. Source
   offsets and estimated word counts cannot establish sync.
2. Trace the full sequence. Reveal the relevant target when it is named.
   Allow a short pointer approach before a click. Align press, hold, drag,
   release, opening and closing to the verbs. Verify the visible result before
   its explanation. Keep the prior focus until a change of attention is spoken.
   At handoff make the controls usable and the target clear. Never schedule
   a learner's own action or wait for speech before accepting success.
3. Use the shared narration clock, including pause, mute and fallback. Extend
   the integrated browser probe with observable effects for new actions.
   Measure rendered bounds, icons, movement, actual events and resulting state
   against audio start. Report missing, early or late actions. The pilot allows
   350 ms for frame sampling, easing and rendering. This tolerance does not
   validate incorrect authoring marks. Inspect the result at normal speed.
4. Check pause/resume, mute, a direct chapter jump and a slower load. Verify
   no duplicate actions. For an edited take review only its marks, affected
   outcomes and adjacent transition. A fingerprint is not timing evidence.
   If a take is unavailable, state the gap rather than certifying synchrony.

## Pointer motion

For each new lesson or revised motion, identify the demonstrated approaches,
presses, drags and releases. Watch each at normal speed with the narration.
Check that the tip arrives before the click, holds at pickup and releases at
the intended spot. Look for unexplained turns, apparent jumps from a previous
cue, overshoot, long idle waits and distracting movement during explanations.

Keep the pointer visible between related clicks across spoken cues. Let the
teacher see the opened menu before moving to its option. Check that outgoing
highlights fade without a full-window flash. When a sidebar opens, check
captions and controls against its bounds in both window sizes. For the archive
sequence run `node pilot/check-welcome.mjs --full`.

Run `node pilot/check-motion.mjs` against the running preview for material
placement. Extend the cue and target mapping for new demonstrations. Sample the
visible tip on animation frames, including fade-in. Compare travelled length
with the start-to-end distance and measure the final error against live controls
or the drop event. Check acceleration and braking, not just endpoint accuracy.
The pilot's direct strokes allow 4% extra path plus 2 CSS pixels and less than
2 pixels of endpoint error. These are regression tolerances for this lesson.
Review intentional detours individually. Compare compact and wide layouts,
pause mid-drag, jump away and check reduced motion. Keep this separate from
ordinary app builds. Judge naturalness visually as well as numerically.

## One recording

From `prototypes/surface-shell-a-b/`, keep the ID in `pilot/tutorials/<id>/narration.json`.
For pronunciation only, preserve its text. For changed wording, update text
and take together. Follow the [voiceover workflow](../../../../scripts/voiceover/README.md)
for authorised capture, editing and retakes. For Welcome use the current
Flitz profile and retain direction notes during pickups. Listen before
consulting similarity metrics, then replay flagged joins in context.
Check the rendered master and encoded clips against the speech clock. Run
`check-welcome.mjs --full` and chapter jumps with the silent test output.
Match the lesson’s German voice.
**Willkommen im Tafelraum** uses GPT-Live (`gpt-live-1.2`, `flitz`) and
**Materialien platzieren** uses Marin. Choose the voice for each new lesson.

Do not play narration through system speakers. Use isolated audio review
or provide local files for manual listening. Check the first and last sounds
of each edit against the caption, then review adjacent cuts and pauses in
context. Check accent, vowels, pace, clipping and consistent tone. If listening
is pending, report it and leave approval open. Run `--accept` only after
manual review. Example for the cue `open` with FFmpeg and ffprobe available:

```sh
node pilot/recordings.mjs --lesson materials --accept open /path/to/reviewed.wav
node pilot/recordings.mjs
```

Check the diff for the intended MP3 and manifest entry. Never refresh hashes
to silence a failure. The second command checks local file and caption pairs
without listening or using a model. It cannot certify pronunciation or UI accuracy.

## Continuous gestures

- Trace a real action from the first visible affordance through the result.
  For related clicks keep the pointer visible between targets. For a new scene
  let the shared entrance glint finish naturally. Never teleport a visible tip.
- Select the real tool. Show approach, press, intermediate motion, release and
  the resulting edit. Inspect a frame during the operation. For a marker the
  ink must grow under the tip on the real canvas. Verify both stored geometry
  and direct chapter re-entry. Only skipped prerequisites may be built instantly.
- For an assistant example open the actual sidebar, show the matching question,
  scroll to its answer and close it using the regular controls. Confirm zero live
  requests. Never replay a real account operation as part of a demonstration.
- Test pause, mute, cancellation and reduced motion. A presentation popup or
  baked-in graphic cannot stand in for an available teacher control.

## Pilot verification

- After `npm run build` check shared build assets with `node --test pilot/static-parity.test.mjs`. For browser acceptance use `node pilot/check-marker.mjs --desktop`,
  `node pilot/check-isolation.mjs --desktop` and `node pilot/check-welcome.mjs --desktop`
  for affected paths. Append `--full` to the last command for continuous playback.
  These checks launch the desktop server with synthetic data. Report native
  WebView, external screen and installed Safari checks separately.

- For target or toolbar changes run `node pilot/check-targets.mjs` with both lessons. For entry readiness run `node pilot/check-loading.mjs`. Both accept `--desktop` after a build.
- For session or discovery changes run `node --test pilot/practice-server.test.mjs pilot/registry.test.mjs pilot/samples.test.mjs pilot/sample-isolation.test.mjs` and `node pilot/check-isolation.mjs` against a running preview for the browser part.
- Type check changed pilot code with `node_modules/.bin/tsc -p pilot/tsconfig.json`.
- Start `node pilot/start.mjs` from the shell directory. It builds once and
  checks fingerprints. Use the printed URL. Restart your own preview after edits.
  Avoid interrupting another session or relying on a stale build.
- Run `node pilot/check-jumps.mjs` for all seven destinations, repeats and mid-drag pause.
- For the integrated run use `node pilot/check.mjs` in a second terminal.
  Set `PILOT_SCREEN` to a temporary path prefix only when screenshots are useful.
  Check the real hat entry, target bounds, narration, handoff, drag and plus
  routes, replay, mute and return. Review relevant visuals separately.
- For isolation changes test destructive actions only in synthetic copies.
  Compare parent state before and after, verify a fresh restart and check
  late writes or jobs. Flag desktop, hardware and live-service gaps explicitly.
