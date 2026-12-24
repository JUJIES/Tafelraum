# Editing a spoken demonstration

Authoring tools only. The app plays local MP3 clips with the original captions.
Keep scripts, unedited takes, alignments, selection history and reviews in a
separate production folder. Only publish reviewed clips and lesson timings
through the [pilot workflow](../../prototypes/surface-shell-a-b/pilot/README.md#voice).
A browser demo never needs the production key, microphone or models.

## Welcome B+ v1 (provisional)

Use this baseline for **Willkommen im Tafelraum**. Keep it revisable. The
[delivery profile](welcome-bplus-v1.json) stores the voice and direction for
future requests. It summarises the reviewed B+ performance. A future recording
can sound different even with the same profile. Preserve approved source audio.

Prepare chapter requests offline from the current lesson in a clean production
folder. Set V as below and LESSON to the tutorial directory. An optional final
argument names a JSON object of cue IDs and short unspoken delivery notes.

```sh
node "$V/prepare.mjs" "$LESSON" requests "$V/welcome-bplus-v1.json"
node "$V/retake.mjs" requests/02-overview.json organize pickup.json
```

Record only when authorised. Keep natural phrasing and clear word endings at
source speed. Compare alternatives in context. For a rough join or changed
intonation include the preceding and following sentence when available. Keep
only the needed portion. Retain normal breathing. Lower an intrusive breath
locally, leave quiet samples intact and avoid a global gate or tempo pass.
Record take hashes, cut positions, gain, quiet gaps and the listening decision
in the production folder. Keep the edit independent of UI timing.

For a single original take use continuous segmentation below. For an edited,
auditioned chapter export a mono 24 kHz PCM16 `master.wav` and keep its signed-off
selection in `review.json` beside it. Include the exact `cues` array of IDs and
texts, `sha256` of the WAV, `reviewed` set to true after listening, and `pauseMs`
for the gap following the chapter. Keep source transcripts and decisions. A
master review supplements the source checks. It does not replace them.

```sh
python "$V/chapter.py" chapter "$MODEL" "$VOCAB"
node "$V/render.mjs" chapter/plan.json chapter/mix
python "$V/qc.py" chapter/mix > chapter/levels.json
```

To assemble the whole lesson, keep one folder per chapter ID beneath
`masters/`. Each contains master.wav, review.json and plan.json as above.
The combined plan follows chapters.json and checks captions, hashes, sample
coverage and pauses. Use a fresh staging directory for a revision.

```sh
python "$V/chapter.py" masters --lesson "$LESSON"
node "$V/render.mjs" masters/plan.json mix
python "$V/qc.py" mix > levels.json
node -p 'JSON.stringify(require("./masters/plan.json").words)' > after.json
python "$V/retime.py" before.json after.json "$LESSON/timing.json" > candidate.json
```

The plan retains every master sample exactly once and exposes cue-relative
`words` for retiming. Verify the raw recognition, caption order and edge warnings.
Within a chapter use zero extra pause. Preserve the reviewed gap only once
between chapters. Check reading and motion waits in the actual player.
Recheck word anchors, including inline beats in the guide, after encoding.
Review the combined voice, keys, clicks and drops on an isolated audio path.
Run full playback and chapter navigation in both engines with silent output.
Keep a dated local listening master and the source selection for later changes.
A new edit does not need a new synthesis. A visual change does not require
recapture of the voice.

## Record

Use Node 22.18 or newer, Python 3.12, FFmpeg and an isolated Python environment
with numpy, onnxruntime and praat-parselmouth. Optional speaker comparison uses
sherpa-onnx. Supply local German wav2vec2 CTC ONNX and vocabulary files
(tested with RafaelMStori/wav2vec2-base-german-cv9-onnx, input_values, 16 kHz,
20 ms stride, [PAD] blank). Spell out digits and abbreviations in the spoken
script, preserving meaning and cue IDs. Keep public assets free of private data.

Set V to the absolute scripts/voiceover directory. Work outside the source tree.
Create a request per coherent passage in chapter order. Example request.json

```json
{"provider":"live","voice":"flitz","instructions":"Sprich ruhig auf Deutsch. Lies wortgetreu. Lass zwischen Absätzen eine kurze Pause.","cues":[{"id":"goal","text":"Herzlich willkommen bei Tafelraum!"}]}
```

For [GPT-Live delivery](https://developers.openai.com/api/docs/guides/live-prompting),
keep one voice and a stable register across chapters. Set the overall tempo in
`instructions`, e.g. “Sprich etwas langsamer, mit gleichmäßigen Silben und kurzen Satzpausen.”
For individual cues add an optional `"direction":"Freundlich, Canvas leicht betonen."`.
Live wraps each note in silent brackets. Keep brackets out of the spoken text.
Check the returned transcript against plain text, then listen for spoken notes,
pace drift and breaths. Tempo is a request, so measure durations before retiming.
Capture waits for both transcript and audio activity to settle before normal close.

Only capture calls a paid API. Use OPENAI_API_KEY from a trusted process
environment for that invocation. Do not log or persist the key. Live uses
gpt-live-1.2 with silence as the input clock. Optionally supply a third argument,
a short authorised start prompt in raw PCM16 LE mono 24000 Hz for delayed starts.
The alternative provider realtime uses the existing lesson speech transport,
e.g. marin, maximum 500 characters per request including separators.
For Live, optional maxSeconds caps the started session including close at up to 175 seconds. The take records model, format, UTC start, elapsed time, script hash and available usage. Missing usage stays null. No automatic provider switch or paid retry. Use a new directory for every take.
A transcript mismatch retains the recording for diagnosis and blocks alignment.

```sh
node "$V/capture.mjs" request.json first
python "$V/align.py" first "$MODEL" "$VOCAB"
python "$V/segment.py" first
python "$V/assemble.py" first > master.json
node "$V/render.mjs" master.json mix
python "$V/qc.py" mix > review.json
```

Append further complete take folders to the assemble command in script order.
Review clip IDs against chapters.json. Use the provider transcript for the text
gate. Its event times are diagnostic only. Local alignment estimates words and
quiet edit points. Inspect warnings, initial consonants, final syllables and
both sides of every boundary. Forced alignment alone cannot prove the wording.

## Continuous narration trial

For linear narration recorded in one take per chapter, use
`python "$V/segment.py" --continuous first` **instead of** the default segment
command in a fresh take directory. Assemble and render as usual. Compare the
rendered master with the original PCM between the first and last retained
samples. Use a single gain for the whole chapter. Keep separate takes apart
with a reviewed chapter pause. This mode does not add one.

Every internal boundary is shared by adjacent cues. The first stretch of at
least 60 ms below −50 dBFS (10 ms RMS frames, 40 ms margins) is preferred so
an inhale can stay with the next sentence. This is a heuristic. A warning means
there is no reliable gap and the midpoint is only a navigation marker. Internal
samples survive because there are no per-cue fades, trims or inserted pauses.
Listen before moving a marker or replacing a cue. Recheck both sides after edits.

Use the linear PCM master to assess continuity. Independently encoded clips,
player wait times and UI actions can change spacing. Keep each lesson’s reviewed gaps until timings and chapter jumps have been checked.
A matching transcript alone misses pronunciation and breath artifacts. Compare
the raw take first, then the rendered join. For a bad take repeat the affected
passage with context. For a bad join fix the edit locally.

## Revise and synchronise

Edit a copy of the plan. Clip bounds are half-open sample indices in the hashed
24 kHz mono WAV. gainDb, fadeMs and pauseMs are nondestructive. Rendering writes
a listening master, individual cues without trailing pauses and edit.json.
Copy the generated pauseAfterMs.json into the lesson and bind it to Tutorial.pauseAfterMs for custom gaps (0–10000 integer ms).
The default gap is 900 ms. Live playback also waits for reading time and actions.

```sh
node "$V/retake.mjs" request.json goal replacement.json
# Capture, align and segment replacement.json into second as above.
node "$V/retake.mjs" --select request.json goal master.json second revised.json
python "$V/assemble.py" --words master.json > before.json
python "$V/assemble.py" --words revised.json > after.json
python "$V/retime.py" before.json after.json timing.json > candidate.json
node "$V/render.mjs" revised.json revised-mix
python "$V/qc.py" revised-mix "$SPEAKER_MODEL" > revised-review.json
```

A retake includes one neighbour on each available side. Only the chosen cue
changes. To change the text, edit the current request first. Use the optional
text file argument after replacement.json for a draft. Selection requires the
current text to match. Retiming interpolates cue-relative action offsets between
word centres. A changed script needs manual timing. Review other in-code marks
and gesture durations too. Preserve enough lead time to reach each real button.

For a breath edit, add an optional `attenuations` array to a timeline clip,
e.g. `[{"start":2400,"end":6000,"gainDb":-18,"ramp":720}]`.
Use sorted, disjoint ranges in samples relative to the trimmed cue, end exclusive.
Use negative gain and positive cosine ramps shorter than half the range.
At the exact cue boundary the reduction holds through the cut. This preserves
sample counts and existing gesture times. Recheck edits after changing a take.
Listen across adjacent clips and check the decoded delivery files with qc.py.

## Acceptance

Inspect LUFS, true peak, clipping, silence and pitch. Optional CAMPPlus speaker
similarity is relative to this batch. Neither pitch nor similarity proves a
voice or accent. Review flagged passages and their neighbours, confirm the
spoken words independently, then check the final MP3s against actions, captions,
highlights and pointer paths in both browser engines. Human listening and
visual approval remain separate from the fingerprint check. Never play to the
system output without permission. Run this workflow only for narration work.

Offline checks from the repository root

```sh
node --test scripts/voiceover/*.test.mjs
python -B -m unittest discover -s scripts/voiceover
```

## Other outputs and comparison runs

For an HTML lesson use `node "$V/html.mjs" master.json NEWDIR`. This exports
numbered voice files, narration.wav and timing.js for the existing player.
Each scene includes its following pause exactly once. Optional plan.title
defaults to Tafelraum. HTML authoring and delivery remain separate.

Before setting a cross-lesson default, repeat three substantial chapters on
different days. Include questions, numbers, abbreviations and long sentences.
Keep a reference take. Compare blind with multiple listeners across lessons.
Track all attempts, timeouts and billed usage. Divide actual invoice cost by
approved spoken minutes. Leave unknown usage and costs unreported until verified.
