# Local HTML material examples

Start with what learners should do and what they should see as a result.
They might test a prediction by changing a variable, compare outcomes by
rearranging items, or revise a choice after seeing feedback. Pick an interaction
that fits the learning goal and make the result visible on the canvas.

Use a starter package as a technical reference. If you reuse code, work in a
separate directory with a new package ID.

- [Temperature chart](starter-chart/index.html) is the preferred starting point
  for new sheets with bounded passive details. It uses v1 for the unit, SVG
  axes and canvas line. The complete SVG supplies the path for screen and print.
  The semantic table makes each value accessible.
  Its screen-only full-page rules keep the A4 layout stable across zoom.
  Verify wrapping and field geometry after replacing the content.
  Two labelled answers travel through Room and leave blank space in print.
  Update the path, table, scale and labels together when changing the data.
- [Worksheet](starter-worksheet/manifest.json) shows ordinary form fields and a
  shared A4 screen and print layout. Tafelraum's form bridge handles field state.
- [Interactive activity](starter-interactive/manifest.json) shows how a choice
  travels between teacher and Room Canvas using `getState`, `applyState` and
  `tafelraum:statechange`.

Exercise the activity from both canvases. Try each action that changes shared
state and check that the other canvas displays the resulting selection, phase
or feedback. Reopen the material after saving and check that it restores the
saved state. Follow the [HTML skill](../../.agents/skills/tafelraum-interactive-html/SKILL.md)
for offline packaging, state and validation. The
[teaching workflow](../unterricht/00_ARBEITSWEISE_UNTERRICHT.md#verbindliche-druckbarkeit-von-arbeitsblättern)
covers the worksheet format and print acceptance in the actual target dialog.

Run the package checks from the checkout or agent kit root:

```sh
node scripts/check-interactive-material.mjs --source-dir docs/agent-examples/starter-worksheet --require-density --require-print
node scripts/check-interactive-material.mjs --source-dir docs/agent-examples/starter-chart --require-density --require-print
node scripts/check-interactive-material.mjs --source-dir docs/agent-examples/starter-interactive --require-density
```

For design ideas, see [digital activities](../agent-references/README.md#digitale-aktivitäten),
[worksheet references](../agent-references/README.md)
and [images and speech](MEDIEN.md). All three starters are covered by the project
licence and contain no personal data or third-party assets.

## Adding a reference

Only consider a contribution when requested. What does it teach that the
nearest example misses? A different topic or colour alone rarely helps.
Keep personal feedback local. For public use recreate the idea with synthetic
content, clear rights and credits, and check files and metadata for private
details. Never copy a lesson archive or chat into the kit.

Check accuracy and try the intended use. For example, seek across a transition
in the shared player and compare narration, captions and motion. For a sheet,
check the actual print path. Distinguish a promising idea from tested behaviour
and classroom feedback. If evidence is missing, keep the candidate separate.

Link a useful contribution where people look for that problem, such as
[worksheet layout](../agent-references/README.md), [explanation choices](../agent-video/FALLKARTEN.md)
or [animation techniques](../agent-video/animationstechniken/README.md).
A short searchable note on the learning action, transferable idea and limits
usually suffices. No new required reading. Teachers can suggest a technique in a [public issue](https://github.com/JUJIES/Tafelraum/issues)
using a shareable example. Agents need explicit permission to post. Leave the
installed kit untouched.
