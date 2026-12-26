# Spoken dialogue

See [media tools](../MEDIEN.md) for voices, permissions and workspace paths.

These are independent options for interviews, drama, role-play,
tutorials or listening tasks. Keep single-voice narration, pronunciation
samples and other independent takes free of dialogue conventions.

For an optional listening reference, see [A change of plans · edits A–E](README.md).
Compare a local tempo edit with a fresh take and hear how the teacher’s
preferred version combines both. Use the example only when helpful.

## Independent listening with native agents

In a child without listen_to_audio, use this complete Code Mode example
for a short assigned mono PCM WAV. Read blocks even for a 20-second file.
A single large shell result can be truncated. Never print the bytes.

```js
const file = "dialog.wav"
if (!/^[A-Za-z0-9_-]+[.]wav$/.test(file)) throw Error("Use a simple WAV name")
let data = ""
for (let i = 0; i < 16; i++) {
  const part = await tools.exec_command({
    cmd: `dd if=${file} bs=600000 count=1 skip=${i} 2>/dev/null | base64`,
    max_output_tokens: 1100000
  })
  const block = part.output.trim()
  if (part.exit_code !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(block)) throw Error("Incomplete WAV")
  data += block
  if (block.length < 800000 || block.endsWith("=")) break
  if (i === 15) throw Error("Use a shorter excerpt")
}
if (!data.startsWith("UklGR")) throw Error("Expected WAV")
audio({type:"audio", mimeType:"audio/wav", data})
```

For a blind check, a fresh agent (fork_turns="none") can hear the finished
mix and answer just the learner questions. Give it the relative WAV name,
level and listening goal. Withhold the script, keys and earlier messages.
The workspace is shared, so this is instructional separation, not a private
sandbox. Ask for audible evidence, time positions and uncertainty. Compare
answers with the key yourself. For delivery or edit feedback where the script
is useful, a context fork can instead inherit a clip already heard by the
parent. Recheck changed joins after edits.

Longer recordings may need excerpts around the relevant transitions.
An omitted or rejected audio item is not evidence that the file was heard.


## Script and scene

Decide what each person knows and wants, what changes and which words
trigger the next response. Read both roles together. Give each a distinct
way of speaking. A tentative guess, self-correction or brief “mhm” can
signal uncertainty, recognition or encouragement. Use these only when
they serve a purpose and the script is yours to write. Preserve supplied
verbatim text, key details and any required captions or answer cues.

When writing to a duration, leave room for the speakers to breathe. Read
dense lines aloud in thought groups. For learners, simplify the wording
or drop incidental detail before asking a voice to fit too much into a turn.
Keep any required wording and learning targets intact.

## Produce or revise a listening task

Keep choices about content, roles and delivery with the author. Give the
teacher the requested results and a brief note about unresolved issues.
Keep alternate takes, technical checks and working notes in the workspace.

- **From audio** — reopen the recording and listen before writing questions.
  Base each solution on what can actually be heard. Record a supporting
  phrase and time in working notes. A supplied script can differ from the take.
- **From a worksheet** — read the questions and solution first. Preserve fixed
  answers and exact discriminators such as *fifteen* versus *fifty*. Draft
  a natural conversation, then answer the questions from the final audio
  without consulting the key. Compare with the key. Resolve contradictions
  before offering the pair. Flag any constraint that needs a teacher decision.
- **Explanation** — group complete thoughts and keep narration tied to the
  correct visual scene. Recompute cue times after a change.
- **Podcast** — plan distinct arguments, responses and a conclusion. Let
  the roles shape the wording, then send the agreed lines in order.
  Describe fiction honestly. Check facts before turning claims into exercises.

## Record speech

Use independent takes for isolated or replaceable lines. For a dialogue
use `synthesize_speech` with `dialogue: true`, two to eight turns and at
least two voices. GPT-Live-1.2 uses a fresh connection per approved line
with the preceding script as silent context. Keep roles stable across
batches. Legacy Realtime keeps a session per voice and sends the previous
partner audio on voice changes. The standalone CLI remains independent.

For a multi-turn performance, use the layers that help the scene. The
tool combines them in order. Each note can contain up to 500 characters.

- **Scene** — shared `direction` sets the relationship, place, language
  and register. Give a concrete pacing cue for speech *within* phrases.
  A words-per-minute average can hide rushed speech between long pauses.
  For learners, try “Speak in short, connected thought groups at an easy,
  steady pace. Give small words and phrase endings room. Let excitement
  come through pitch and emphasis.” Adapt to the scene and audience.
- **Speaker** — `profiles` maps voice names used in this batch to stable
  acting notes. Describe accent, phrasing or temperament. These are text
  cues for built-in voices. Keep the same voice for a returning role.
- **Turn** — a segment's `direction` adds what this person just heard
  or noticed and how it changes delivery. A specific cue can help where
  an expectation breaks, a decision changes or a joke lands. For instance,
  let disbelief turn into a teasing concession.
  Ordinary lines can rely on scene and role alone.

Use compatible cues across all three layers. A quick reaction can start
early while the words themselves remain unhurried. Use a turn note for
a dense question, a time or a contrast that must land clearly. Follow
[OpenAI’s pacing guidance](https://developers.openai.com/api/docs/guides/voice-prompting#speed-instructions)
when directing delivery. Playback speed changes the whole recording.

Put only words to be spoken in `text`, including intentional hesitations.
Keep stage directions and effects out of the spoken script.

```json
{
  "dialogue": true,
  "voice": "marin",
  "direction": "Two friends on a quiet phone call. Everyday British English, close and informal. Speak in easy thought groups. Keep question endings clear even when excited.",
  "profiles": {
    "marin": "Jo has a dry sense of humour and a light, conversational lilt.",
    "cedar": "Sam is soft-spoken and tends to think aloud."
  },
  "segments": [
    {"text": "You're still coming tonight, right?", "direction": "Expect a simple yes."},
    {"voice": "cedar", "text": "Well, I've got the tickets…"},
    {"text": "But?", "direction": "Catch the hesitation. Invite Sam to finish."},
    {"voice": "cedar", "text": "Erm… they're for tomorrow.", "direction": "Admit the mistake quietly. Let tomorrow land."},
    {"text": "Oh. Well, that gives me time to find my keys.", "direction": "Take in the date, then let a smile soften the joke."}
  ]
}
```

## Listen and edit in context

Choose the evidence and edits that help the task. There is no prescribed
sequence, target score, minimum number of cuts or required retake.

**Classroom orientation.** For English listening comprehension similar to
the teacher’s Year 9/10 listening reference E, roughly **2.1–2.5 words/s** (126–150 words/min)
across the whole conversation including pauses and **0.5–0.8 s** for many
speaker changes are useful local references. These reflect the teacher’s
preference for E, not population norms. Adapt to the audience, language
and purpose. Short bursts, a fast “Oh”, hesitation within an answer,
overlap and a long silence can all fit. Leave convincing timing intact.
A pause for learners to answer has a different purpose.

**Adapting to learners.** The teacher’s requested tempo and actual group
take priority over example E, even within one grade. A group needing more
support may benefit from substantially slower delivery and longer pauses
than E. The same script can be challenging even at a lower average rate.

- For new writing, fewer facts per turn, familiar phrasing and room after
  names, numbers or changes of plan can lower the load. Keep the learning
  goal and any required wording. Keep questions, answers and transcript
  aligned if the script changes.
- A delivery cue might be “Help a listener who needs extra processing
  time. Speak calmly in short connected phrases. Give the important
  words space. Keep vowels natural and the melody conversational.”
  A quick acknowledgement can lead into a longer thinking pause.
- On existing audio, redistribute space at sense boundaries or adjust a
  rushed phrase. Large changes can sound more natural when performed
  anew if authorized. Independent replay or task pauses can give learners
  extra time without making the characters sound hesitant.
- Compare consonants, vowel length, pitch movement and breath texture
  with the original at normal playback. Reject flutter, metallic echoes,
  smeared attacks, chopped breaths and a slow-motion cadence. Preserving
  pitch alone does not ensure a natural voice. If a desired slowdown
  damages clarity, keep the clean take and explain the remaining tradeoff.

**Available evidence**

- `measure_speech` uses the same workspace paths and clip bounds as
  `listen_to_audio`. It returns local timing data without sending sound.
  Supply the number of words actually spoken in that clip for tempo.
  Count contractions consistently. Without a reliable count omit it.
  `wordsPerSecond` includes pauses. `wordsPerActiveSecond` excludes quiet
  edges and low-level intervals of at least 0.15 s. This rough estimate
  helps spot rushed groups behind long pauses. Never compare it directly
  to the whole-dialogue range. Short phrases and word length skew rates.
- `quietIntervals` gives absolute source times and durations. Match each
  suspected change to the script and known edit positions. On separate
  untrimmed takes the gap includes trailing quiet, inserted silence and
  leading quiet. Avoid counting inserted silence twice. Breaths, music and
  noise affect levels. A continuous background can hide an entire pause
  between speakers. If useful, measure a separate speech track and listen
  to the final mix. An empty gap list alone is no reason to slow a take.
  The tool cannot identify words, speakers or intent.
- `listen_to_audio` lets you judge how words land, whether an ending is
  swallowed, how the accent and timbre carry across turns, and whether
  the listener could have understood the cue in time. Compare an expected
  reply with a decision that depends on late information. An immediate
  reaction may be followed by thought within the line.

For example, `measure_speech({"path":"change-of-plans.mp3","wordCount":116})`
on the workspace copy of E gives 2.33 words/s. Its opening alone can be
measured with `{"path":"change-of-plans.mp3","durationSeconds":6.608,"wordCount":18}`.
The same interval is available to the listening tool without `wordCount`.

**Editing options**

- Adjust a join for a rushed reply or a gap that drains momentum. Different
  cuts of the same exchange can reveal how much thinking time belongs
  before the first sound. Preserve breaths, soft consonants and clarity.
- A local FFmpeg `atempo` edit can preserve a performance when a phrase
  rushes. Quiet boundaries help avoid audible joins. A whole-mix tempo
  change suits a scene-wide issue. Slowing cannot restore missing words.
- Use `edit_speech` when available to assemble a new local WAV. Each
  entry in `clips` takes a workspace path and optional `startSeconds`,
  `durationSeconds` (up to 180 per clip), `tempo` or `pauseAfter`.
  Extra pause adds to existing quiet. For a slower explanation try a small
  tempo adjustment on the affected phrase. Listen for artifacts. For
  different emphasis, prefer a new delivery. Keep precise wording.
- For a later turn reopen the finished recording. Measure quiet boundaries
  and replace only the requested interval with an approved new take.
  Example for replacing seconds 8–12 and extending the following gap:
  `{"clips":[{"path":"old.wav","durationSeconds":8},{"path":"new.wav","pauseAfter":0.4},{"path":"old.wav","startSeconds":12}]}`.
  Check the returned timeline. Keep the original until the edit passes.
  For a new performance reuse the role's voice, accent and profile. Adjust
  the turn cue. Compare the same speaker across the cut, including pace,
  loudness and register. If the join is conspicuous, keep the original and
  explain the issue. Respect a declined recording. Never splice isolated
  words to simulate a new line.
- In the same turn `retake_dialogue_line` takes an original dialogue WAV
  `path`, revised `direction` and optional replacement `text`. It keeps
  scene, voice and profile. It requires active speech automation. If a
  change affects a short exchange, consider recording that scene together.
  For a longer piece compare the new line with its neighbours, then expand
  the affected block only if needed and authorized. Never retry an uncertain
  charge. Do not claim a listening check if audio input was unavailable.
- Before recording a revision, reopen the source and separate the requested
  change from fixed constraints. Recompute consequences such as intervals
  and totals. Preserve unrelated facts, question targets and order. Revise
  dependent lines and answers together. If fixed constraints conflict, ask
  which to relax before spending on speech. Check the final recording against
  the revised questions, key and transcript. Flag inaccessible source material.

**Comparing revisions.** Keep originals available. For any proposed fix,
the same words in both versions are a useful comparison. Adjust the clip
bounds when timing shifts. A/B listening with neighbouring lines and new
measurements can reveal lost emotion, voice drift or a new abrupt join.
Check that key details, wording and caption sync survive. Keep or revise
the edit according to the audible result. Stop when the scene works.
No change is needed solely because a measurement falls outside a range.

If the original mix was already offered, reopen it and offer the improved
version as a revision. Report only checks actually performed.
