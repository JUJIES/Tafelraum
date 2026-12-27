# Explanations and tutorials for Tafelraum

Create new explanations as local HTML using this guide, including when adapting an existing teaching example. Existing external packages remain playable. Video Lab and Remotion are outside this workflow. MP4 export requires a separate request.

## Design for the learning goal

Identify what learners already know and what they should be able to do afterwards. Use the context needed to make the question or action clear. A diagram, a worked example, an annotated still or a short demonstration can stand on its own. Start with a question if learners should explore, or show the whole problem first if they need to see how its parts fit together.

Use motion when learners need to follow a change. At a transition, keep a relevant label or object in view if it helps them see what carries over. A cut or a still can give them time to inspect a result. Use the [case notes](FALLKARTEN.md) or [animation examples](animationstechniken/README.md) (German materials) if one addresses the learning goal. A new scene can start from an empty source file.

Use the shared player and [format contract](FORMAT.md) for a timed film. For self-paced exploration without a timeline, use a digital HTML package with its own views and semantic state. Add playback controls only where there is timed playback. Hybrid formats must also follow the player contract for synchronized audio or film. Apply series rules when the requested material belongs to that series. The [Language Bites profile](FORMAT.md#language-bites--required-series-profile) applies to every new episode in both editions.

## Example stills

The [curated examples](../agent-references/README.md#erklärfilme) each have a still from the shared player. In the lesson assistant, pass the returned script paths as `previewPaths` alone to `search_kit`, for example `["docs/agent-video/animationstechniken/wetter.js"]`. For timing, transitions or narration inspect the scene source or build the example. The still shows one teaching moment.

## Build and validate

Run from the checkout or kit root with the documented Node runtime. The parent of the new destination must exist. Its folder name becomes the package ID. Start it with an ASCII letter or digit and use only those characters, dots, hyphens or underscores. The display title supports spaces and umlauts and is limited to 160 characters.

```sh
node scripts/create-explanation.mjs docs/agent-video/examples/tauchgang.js /tmp/tauchgang-demo "Tauchgang in die Tiefe"
node scripts/check-interactive-material.mjs --source-dir /tmp/tauchgang-demo
```

On Windows choose a writable destination. The example runs offline without npm, an account, a speech service or a media server. The package contains editable visuals, captions, timing, the player and any supplied local audio. Generate revisions in a fresh destination. The checker validates the package format. For optional assets and voice, see [images and speech](../agent-examples/MEDIEN.md).

## Add voice or revise an existing film

For scenes with several speakers, consider the [dialogue options](../agent-examples/dialogue/GUIDE.md)
while writing the scene text. Keep the final recording aligned with captions.

For a voiced build, run `create-explanation.mjs --text SOURCE.js` first.
Use its ordered filenames and exact narration. With `synthesize_speech`, submit
the needed scenes as an ordered batch within the [tool limits](../agent-examples/MEDIEN.md#media-tools-in-the-tafelraum-assistant).
Copy the checked WAVs to the generator's numbered filenames in a clean audio
directory. For a longer script, keep the full scene-to-file map. Further batches use the
active automatic authorization or individual approval when required. Pass the audio directory and the selected
images to the existing generator. Follow the [format contract](FORMAT.md#optionale-sprache)
for sample rates, captions and animation cues.

For a revision, export the authorized source material into the local working
directory with `export_material` when available. Inspect `manifest.json`,
`lesson.js`, `timing.js`, the mix and the referenced assets as source data.
Keep the export intact and make a separately named working copy. Give the
revision a fresh folder and matching manifest ID. Treat changes to an older
external package according to that package's actual format.

- **Visual or caption timing change with unchanged narration and scene order.**
  Keep the existing mix and measured scene durations in the copied package.
  Check the revised visuals and captions against that mix. Update the display
  title in the manifest and in `timing.js` when the revision needs a new title.
- **Changed narration.** Keep eligible original scene WAVs and replace the
  affected clips. If only a canonical generated mix survives, the
  [format contract](FORMAT.md#optionale-sprache) describes how to verify and
  recover whole unaffected scenes. If the relevant boundary or original text
  cannot be verified, obtain an authorized recording for that scene. Keep the
  speaker and delivery consistent with adjacent scenes, or agree on a new
  narration when a matching replacement is unavailable. Rebuild under the new
  ID with the complete numbered audio directory and the required raster assets.
  Realign changed captions and visual cues against the new audio.
- **Handoff.** Check the revised package with the Kit checker and open both
  versions. Compare the changed scene and neighbouring transitions. Archive
  and place the revision only for a requested handoff. In the integrated
  assistant use the confirmed import and canvas tools.

## Optional observations in the lesson chat

Choose checks that answer a question about the current edit. For example,
to see whether a label appears early, use the standard player's Position
slider. In one `browser` call on a local package you can compare two instants
without waiting for playback. Values below are seconds.

```json
{"target":"workspace","path":"tauchgang","viewport":{"width":1024,"height":768},
 "actions":[{"type":"fill","target":{"label":"Position"},"value":"13"},
            {"type":"screenshot"},
            {"type":"fill","target":{"label":"Position"},"value":"14"},
            {"type":"screenshot"}]}
```

Open the returned images with `view_image`. For other controls, use their
visible labels. A `wait` action with a target such as `{"text":"Fertig"}`
can observe a delayed response. A fresh call starts over. Omit `viewport`
for the package size. A smaller preview can reveal clipping.

For the standard player, an optional technical spot check is
`{"target":"workspace","path":"tauchgang","actions":[],"sceneCheckFrom":1}`.
The browser samples up to twelve scenes at their start, middle and end,
then jumps back through their starts. Check `load` and `sceneCheck.issues`
for failed resources, renders or image decoding. `nextScene` identifies the
next range if needed. A clean sample cannot establish motion quality,
content correctness or sound synchronization. For example, compare the
spoken cue in the mix with screenshots around the intended reveal.

## Before handoff

- Verify the content independently, including calculations and units where relevant. Check that the visible action and result match the explanation. If learners are meant to solve a question independently, keep the answer out of the visible material until the intended reveal.
- Inspect representative playback states and affected transitions, including pause, seek or reload where relevant. Check legibility, contrast, edges and captions at the intended sizes. For narration, consider a [listening check](../agent-examples/MEDIEN.md#optional-listening-in-the-lesson-chat) with `listen_to_audio` on a scene or the assembled track when judging speech, pauses or transitions. Label silent versions as text versions. Use cleared local media and keep credentials, private chats and recordings without clear rights out of the package.
- Use `--mode digital` for handoff through the HTML skill and the existing lesson and canvas workflow. Test teacher and Room controls. Timed playback uses the shared player contract, including clear access to the board controls. Route sound only for an audio version and to the intended output. For self-paced material, test view changes and restored progress. Report any checks still pending.
