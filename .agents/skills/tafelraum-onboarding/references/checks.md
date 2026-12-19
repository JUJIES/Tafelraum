# Select checks by impact

Start with the changed action, cue ID or recording. Trace its use in the
lesson before widening scope. Keep normal app checks independent.

| Change | Proportionate evidence |
|---|---|
| Ordinary build, consolidation, unrelated styling | Usual app checks only. No automatic tutorial suite, screenshots, speech generation or audio review. |
| Icon, name or layout mentioned in a cue | Check the relevant wording and target. Inspect the affected step if meaning, geometry or visibility changed. |
| Single caption or pronunciation | Review only the affected take, with adjacent context if needed. Verify fingerprints and play the transition. |
| Interaction, timing or progression | Exercise the affected route, handoff, completion and exit with synthetic data. Check both engines for shared behaviour. |
| Step navigation | Jump ahead, back and to the same step during playback. Verify entry state, current label, collapsed controls, no stale effects and no duplicate external calls. |
| New lesson | Accept that lesson end to end, including recordings, restart, cancellation and return. |
| Explicit full tutorial acceptance | Run all available lesson routes separately from app acceptance. Reuse unchanged audio approvals unless a fresh listening audit is requested or evidence warrants it. |

Escalate only for a demonstrated dependency or failure. No automatic suite hook
in app builds. The existing browser script runs the entire single pilot. It has
no per-step flag. For a narrow visual review navigate directly through the preview.

## One recording

From `prototypes/surface-shell-a-b/`, keep the ID in `pilot/narration.json`.
For pronunciation only, preserve its text. For changed wording, update text
and take together. Use an authorised speech workflow outside the browser.
The pilot uses German speech with OpenAI Marin. Listen for accent, vowels,
endings, pace, pauses, clipping and consistent tone. Accept only a reviewed
take. Example for the cue `open` with FFmpeg and ffprobe available:

```sh
node pilot/recordings.mjs --accept open /path/to/reviewed.wav
node pilot/recordings.mjs
```

Check the diff for the intended MP3 and manifest entry. Never refresh hashes
to silence a failure. The second command checks local file and caption pairs
without listening or using a model. It cannot certify pronunciation or UI accuracy.

## Pilot verification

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
