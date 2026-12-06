# Explanations and tutorials for Tafelraum

Create new explanations as local HTML using this guide, including when adapting an existing teaching example. Existing external packages remain playable. Video Lab and Remotion are outside this workflow. MP4 export requires a separate request.

## Design for the learning goal

Identify what learners already know and what they should be able to do afterwards. Use the context needed to make the question or action clear. A diagram, a worked example, an annotated still or a short demonstration can stand on its own. Start with a question if learners should explore, or show the whole problem first if they need to see how its parts fit together.

Use motion when learners need to follow a change. At a transition, keep a relevant label or object in view if it helps them see what carries over. A cut or a still can give them time to inspect a result. Use the [case notes](FALLKARTEN.md) or [animation examples](animationstechniken/README.md) (German materials) if one addresses the learning goal. A new scene can start from an empty source file.

Use the shared player and [format contract](FORMAT.md) for a timed film. For self-paced exploration without a timeline, use a digital HTML package with its own views and semantic state. Add playback controls only where there is timed playback. Hybrid formats must also follow the player contract for synchronized audio or film. Apply series rules when the requested material belongs to that series. The [Language Bites profile](FORMAT.md#language-bites--required-series-profile) applies to every new episode in both editions.

## Build and validate

Run from the checkout or kit root with the documented Node runtime. The parent of the new destination must exist. Its folder name becomes the package ID. Start it with an ASCII letter or digit and use only those characters, dots, hyphens or underscores. The display title supports spaces and umlauts and is limited to 160 characters.

```sh
node scripts/create-explanation.mjs docs/agent-video/examples/tauchgang.js /tmp/tauchgang-demo "Tauchgang in die Tiefe"
node scripts/check-interactive-material.mjs --source-dir /tmp/tauchgang-demo
```

On Windows choose a writable destination. The example runs offline without npm, an account, a speech service or a media server. The package contains editable visuals, captions, timing, the player and any supplied local audio. Generate revisions in a fresh destination. The checker validates the package format. For optional assets and voice, see [images and speech](../agent-examples/MEDIEN.md).

## Before handoff

- Verify the content independently, including calculations and units where relevant. Check that the visible action and result match the explanation. Keep answers out of the picture and captions while learners should still be thinking.
- In the browser, watch the beginning, middle and end of the film, seek in both directions, pause and reload. Check legibility, contrast, edges and captions on a small viewport and at board size. Listen to the full audio when present and check scene boundaries and cues against it. Label silent versions as text versions. Use cleared local media and keep credentials, private chats and recordings without clear rights out of the package.
- Use `--mode digital` for handoff through the HTML skill and the existing lesson and canvas workflow. Test teacher and Room controls. For a film, click pause and seek in the material clip as well. Keep the bottom centre clear for the tool button. Route sound only for an audio version and to the intended output. For self-paced material, test view changes and restored progress. Report any checks still pending.
