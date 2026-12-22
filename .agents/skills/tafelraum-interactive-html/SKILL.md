---
name: tafelraum-interactive-html
description: Create, revise, validate, or integrate local Tafelraum interactive HTML packages, including printable worksheets, local explanations, tutorials, quizzes, games, and simulations, under one subject-neutral technical contract. Use for local Tafelraum HTML material work in a checkout or bundled agent kit; do not decide subject content or pedagogy unless the user asks.
---

# Local Tafelraum HTML

Use the running app’s read-only kit or this checkout. Use the local checker
and a separate writable directory (usually `output/interactive-materials/<id>/`
in a checkout). A draft, revision or review alone authorises no lesson creation,
import or canvas change.

For a requested handoff resolve the lesson through the product tools and check
the confirmed saving result. The external CLI uses the
[standalone kit rules](../../../AGENTS.md) and its own work phase.

## Reference for the task

The [projection contract](../../../docs/implementation/02_VERTRAG_INTERAKTIVE_MATERIALPROJEKTION.md)
and [HTML contract](../../../docs/implementation/04_INTERAKTIVE_HTML_MATERIALIEN.md)
define the product requirements. Consult the sections needed for the package's
capabilities. For QR codes, use a local PNG in the package and check the rendered result
with `read_qr_code` when available. See [media tools](../../../docs/agent-examples/MEDIEN.md).
The [local film guide](../../../docs/agent-video/README.md) covers
timed explanations and revisions. The [HTML design guide](../../../docs/design/05_INTERACTIVE_HTML_MATERIAL_UI_BRIEF.md),
[starter examples](../../../docs/agent-examples/README.md) and
[media guide](../../../docs/agent-examples/MEDIEN.md) are available when useful.
A starter carries no print approval. Give an adapted copy a fresh ID.

## Package and interaction

Use one `tafelraum-interactive-html` manifest per package. Match ID and directory.
Declare only implemented, testable capabilities. Do not infer them from names,
appearance or folders. A new capability requires a central manifest and renderer
contract first. Keep layout, language and interaction specific to the task.

- Keep all entries and assets package-relative and offline. Respect the opaque
  sandbox and CSP. No external requests, CDNs, trackers, remote fonts, frames,
  secrets, archive paths, symlinks or path traversal. Tafelraum owns persistence,
  provenance, geometry, clipping, shadow and outer controls. Avoid nested browser
  or paper chrome. Leave neutral areas for pan, use semantic controls and mark
  custom pointer targets with `data-tafelraum-interactive`.
- **Revisions with answers.** The canvas can carry answers across layout and
  wording changes. It matches the control tag, input type and first available
  identifier (`data-tafelraum-state-key`, `id`, `name`, then `aria-label`).
  An unchanged question can keep its unique identifier even when rows or
  columns move. New or repurposed fields need distinct keys so an old answer
  cannot silently become the answer to a different question. A possible loss
  prompts the teacher. Actual answers are absent from the source package.
- **Room.** Ordinary fields use the form bridge. Every scripted package must expose
  `window.tafelraumLive.getState()` and `applyState(value)`, round-trip bounded
  semantic JSON including phase, feedback and scores, and signal semantic changes
  via `tafelraum:statechange`. Keep focus and scrolling local. Test real actions
  teacher → Room and Room → teacher before handoff. Source
  validation cannot prove that every action signals a change.
- **Playback.** Follow D-295 and D-296 in 04. For synchronised playback declare
  `playback.protocol = room-v1` and bounded `initialState`. Use the same original
  HTML on both views, `window.tafelraumPlayback.getStatus()`, `execute(command)`
  and the shared Mirror contract. Persist semantic paused position through
  `tafelraumLive`. Running playback is transient. Only Room is audible when
  connected, otherwise the teacher.
- **Compatibility.** D-124 in 04 describes historical Remote Canvas. Local Room
  sync does not require `live.state = v1`. Keep private data and secret answers
  out of package bytes. A manifest cannot grant host capabilities.

## Print and screen

Digital tools, games and simulations need no print capability unless requested.
For worksheets and solutions follow the [output decision and D-259](../../../docs/unterricht/00_ARBEITSWEISE_UNTERRICHT.md#verbindliche-druckbarkeit-von-arbeitsblättern)
and D-259 in 02 and 04. Default to hybrid unless explicitly digital or another
format. Page count and layout follow the material as it develops.

For hybrid sheets use one entry with `print.layout = shared-pages` and `data-tafelraum-page`
sections. Keep blank A4 breaks stable as digital fields grow. Set paper and
field colours explicitly. Leave room for native print rounding. A screen-sized
minimum height carried into print can push a footer onto an extra page in
macOS WebKit even when Chromium fits. Prefer content height in print and use
explicit breaks between planned sections. Exclude current answers, annotations and app chrome from
the blank printout. Separate solutions inherit mode, orientation, task references
and corresponding layout. Preserve legacy instances and styles until deliberate
migration on a compatible app. The sample CSS is optional.

## Optional checks in the lesson assistant

Choose a likely learner action or a risky layout for the intended display.
When available, `browser` can replay a wrong answer, correction and reset
with `expect` checks, or compare the same state across `viewports`.
Review scrolling in context. For worksheets try synthetic `testAnswers`
that need realistic writing space. Reuse existing images with `view_proof`
and `additional` or `crop`. Check that the task is actually doable with the
available controls. Use a custom check if the tools leave a question open.

## Validate and hand off

Run the technical package check for the current version. A printable worksheet
and its separate solution require the print gate.

```sh
node scripts/check-interactive-material.mjs --source-dir "$PACKAGE" --require-print
```

Digital tools or explicitly digital-only worksheets use the base package check.
Review the affected digital states and rendered print pages of both roles for
new or print-relevant changes. Scope visual and interaction checks to the
concrete material. The [target print procedure](../../../docs/unterricht/00_ARBEITSWEISE_UNTERRICHT.md#verbindliche-druckfreigabe-für-unterrichtsmaterial)
defines formal print acceptance. Report an open check as open. Authorised
archiving and placement may proceed after technical preflight and quality review.

Archive or place only as requested, using the confirmed target and verified
package. The integrated host starts any necessary work phase for those writes.
The [external CLI contract](../../../docs/implementation/47_TEACHING_AGENT.md)
covers its own work IDs and worksheet or digital mode. Changed packages cannot
overwrite an existing ID. For an authorized new copy, use a fresh ID.

For a requested placement, apply the
[canvas acceptance criteria](../../../docs/unterricht/00_ARBEITSWEISE_UNTERRICHT.md#verbindliche-canvas-abnahme-für-ausfüllbare-arbeitsblätter).
Hybrid worksheets show the complete first A4 page on fresh insertion, use
proportional corner scaling and omit the legacy inner zoom bar. Check the
relevant input, reflow, pan/zoom, reload and Room behaviour, and confirm saving.
Without placement authorization, use isolated QA and report the live insertion
check as open.
