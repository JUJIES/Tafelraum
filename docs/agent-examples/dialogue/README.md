# A change of plans · dialogue editing history

Two fictional friends change their plans over the phone. The original
brief was Year 7 (A2–B1). After listening, the teacher identified E as
a pace reference for Year 9/10. Learners needing more support may need
a much gentler pace and more processing time. The AI voices are Marin
(Mia) and Cedar (Ben). Listen for how
much time individual words get and whether the same person seems to
be speaking throughout. Choose the delivery for your own scene.

## Listen selectively

| File | What to compare |
| --- | --- |
| [Final dialogue E](change-of-plans.mp3) · 50 s | Hear the exchange in context, especially the opening, the baking idea and the time they agree on. |
| [Ben A → B → C](ben-abc.mp3) · 22 s | Same line three times. Listen to “you could wear them at my house” and the question about cookies. |
| [Mia C → D → E](mia-cde.mp3) · 39 s | Opening three times, then from about 19 s the cookie exchange three times in the same order. Compare accent and the final words of each question. |

In the lesson chat, read this file via `read_kit` if useful. For audio,
copy only the desired MP3 from the verified kit under
`docs/agent-examples/dialogue/` to a new scratch path in the workspace.
Use `listen_to_audio` on that relative workspace path when available.
Keep these examples out of the learner deliverable. No synthesis is
needed to audition them.

## Measurements from the same words

The complete E mix covers 116 scripted words in 49.83 s (2.33 words/s).
Matching the quiet intervals to the seven known joins gives about 0.52,
0.63, 0.79, 0.68, 0.64, 0.72 and 0.58 s. Other quiet intervals belong
inside turns. The pause after “Well” is longer than some speaker changes.

| Mia’s opening (18 words) | Length | Words/s with pauses | Words per active second, estimated |
| --- | ---: | ---: | ---: |
| C | 5.65 s | 3.19 | 4.52 |
| E | 6.61 s | 2.72 | 3.79 |

The whole mix changed only from 2.42 to 2.33 words/s. The local comparison
shows the larger change in the opening. It still runs faster than the
overall classroom reference and sounded right to the teacher. The short
comparison file has its own timeline and extra breaks between versions.

## What changed and why

1. **A · First recording.** Eight turns with a shared scene, voice profiles
   and individual cues. The partner heard the previous turn. Ben's baking
   suggestion sounded rushed even though he paused between sentences.
2. **B · Local edit chosen by the agent.** After comparing gaps the agent
   adjusted the joins and used FFmpeg `atempo=0.90` on Ben's fourth turn
   alone. The 6.10 s take became 6.77 s. The performance survived, but
   the teacher still found the words too compressed.
3. **C · Directed retake.** A separate comparison used
   `retake_dialogue_line` on that original turn. Ben heard Mia's goggles
   line. The new cue kept the teasing tone and asked for room around
   short words in the first suggestion and the final question. The 8.05 s
   take sounded more relaxed. Both later versions keep this Ben.

### Two alternatives starting from C

- **D · Retake Mia.** Re-record all four of her lines with the same voice,
  scene and profile, giving each a more specific articulation cue. Each
  fresh session heard its preceding Ben line where one existed. The opening
  improved in places, but the accent shifted between takes. Listen for
  the change between the greeting and “The ones we burnt?”.
- **E · Keep Mia from C.** Return to her original takes. Slow only the
  rushed phrases and preserve her reactions, including “You're joking!”.
  The final question “Have you got everything we need?” gained clarity
  while retaining her voice. Compare the full result with the short clips.

For example, on Mia's opening take the editor left the greeting alone,
processed 1.11–3.26 s at 0.80× and 3.34–5.45 s at 0.83×, then joined
the pieces at quiet boundaries. These coordinates refer to the unedited
take. Find boundaries by ear on new material. Check the joins, timing
of the partner response, intelligibility of the answer cues and caption
sync after editing.

Use the [dialogue guide](../MEDIEN.md#spoken-dialogue) for current tool
and approval rules. This history illustrates options. A convincing take
can stay as recorded. A new performance can change accent or timbre even
with the same voice. A tempo edit cannot restore a missing syllable.
