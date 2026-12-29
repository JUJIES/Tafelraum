---
name: tafelraum-interactive-html
description: Build, revise, validate or integrate local Tafelraum HTML packages for printable worksheets, explanations, tutorials, quizzes, games and simulations.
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
For new games, quizzes and simulations, use the [digital examples](../../../docs/agent-references/README.md#digitale-aktivitäten)
as your design starting point. Adapt layout, color, typography and visual hierarchy
to the task. Choose whether a visual preview would help. For a preview, use
`search_kit` with `previewPaths` alone, e.g. `["docs/agent-references/digital-pairs"]`
for matching. In the same directory, `digital-order` shows sequencing and
`digital-coach` shows quiz feedback.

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
- **Room.** Ordinary fields use the form bridge. Scripted interactions need
  bounded semantic state via `tafelraumLive.getState()`, `applyState(value)`
  and `tafelraum:statechange`. Check actual actions in both directions before
  handoff. Keep focus and scrolling local, secrets and private answers out of
  package bytes. Local Room does not require Remote Canvas opt-in.
- **Synchronised playback.** Use the [HTML contract](../../../docs/implementation/04_INTERAKTIVE_HTML_MATERIALIEN.md)
  (D-295 and D-296) for room-v1, pause recovery and audio ownership.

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

## Required display contract for new HTML

Choose the material format freely. Once creating HTML, follow the
[display contract and snippets](display-density.md). Declare `displayDensity`
in the manifest. For **every new digital embed**, use `v1` with a single
`<div data-tafelraum-surface>` directly under body around the entire UI.
Start from the [interactive starter](../../../docs/agent-examples/starter-interactive/index.html).
This includes controls, text and scene content. The host owns scaling. Use px or percentages inside the surface. Viewport and container units can break Mac zoom.
The film generator supplies the same container. For new A4 sheets with a labelled passive SVG diagram or
canvas, require `v1`. Adapt the [chart starter](../../../docs/agent-examples/starter-chart/index.html)
including the screen rules and height tracking for the whole page.
This applies equally to single sheets offered as interactive HTML and to
print pairs. Preserve the A4 page marker. Check the actual zoom transition.
Keep wrapping prose and controls in normal flow. Reserve `native` for flowing worksheets without a separate paint layer and existing packages. Use the host bridge for v1. Check zoom and input in teacher and
Room views for v1 and report any untested behaviour. Existing packages
can still be read, imported or maintained without retrofitting this field.

For new worksheets and solutions, follow the worksheet zoom acceptance
check in the display contract. A changed line break, displaced input or
lost answer blocks zoom acceptance. If a target is unavailable, report
it as unverified. Do not claim a full zoom pass from package validation.

## Optional checks in the lesson assistant

Choose a likely learner action or a risky layout for the intended display.
For a first impression, a fresh agent could predict the first action from
a screenshot before seeing the intended solution.
When available, `browser` can replay a wrong answer, correction and reset
with `expect` checks, or compare the same state across `viewports`.
Review scrolling in context. For worksheets try synthetic `testAnswers`
that need realistic writing space. Reuse existing images with `view_proof`
and `additional` or `crop`. Check that the task is actually doable with the
available controls. Use a custom check if the tools leave a question open.

## Validate and hand off

The current package must pass the technical check. Both a printable worksheet
and its separate solution require the print gate. A confirmed result applies
only to the same bytes, checker version and mode. For every new HTML package
require a successful density check before handoff. In the lesson assistant,
verify that the package browser reports `material.displayDensity` matching
the chosen mode. A missing field is no proof. For standalone checks:

```sh
node scripts/check-interactive-material.mjs --source-dir "$PACKAGE" --require-density --require-print
```

Digital tools or explicitly digital-only worksheets omit only `--require-print`.
Review the affected digital states and rendered print pages of both roles for
new or print-relevant changes. Scope visual and interaction checks to the
concrete material. The [target print procedure](../../../docs/unterricht/00_ARBEITSWEISE_UNTERRICHT.md#verbindliche-druckfreigabe-für-unterrichtsmaterial)
defines formal print acceptance. Report an open check as open. Authorised
archiving and placement may proceed after technical preflight and quality review.

For CSS-only edits to an archived shared-page worksheet with a separate
stylesheet, [archive style revisions](../tafelraum-unterricht-organisieren/SKILL.md#nur-die-gestaltung-eines-arbeitsblatts-korrigieren)
in `archive_request` preserve placements and support rollback. Check the revised print layout.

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
