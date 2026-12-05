---
name: tafelraum-interactive-html
description: Create, revise, validate, or integrate local Tafelraum interactive HTML packages, including printable worksheets, local explanations, tutorials, quizzes, games, and simulations, under one subject-neutral technical contract. Use for local Tafelraum HTML material work in a checkout or bundled agent kit; do not decide subject content or pedagogy unless the user asks.
---

# Local Tafelraum HTML

Use this checkout or the running app’s read-only kit. Follow its
[AGENTS.md](../../../AGENTS.md) and local checker. Never substitute a global
worksheet plugin or remote computation. Work in a separate writable directory
(usually `output/interactive-materials/<id>/` in a checkout). A draft, revision
or review alone authorises no lesson creation, import or canvas change.

## Read by task

For a draft using the unchanged local explanation player, start with the video
guide, the package and playback rules below and D-295 in contract 04. The
player already implements the bridge. Read its technical details only for
changes or debugging. Skip print-only and checkout-only instructions.
For other packages read each relevant section once. The technical records below are in German.

- **Every package.** In [projection contract 02](../../../docs/implementation/02_VERTRAG_INTERAKTIVE_MATERIALPROJEKTION.md#unveränderliche-regeln)
  read the invariants, input, security, release checks and prohibited shortcuts.
  In [HTML contract 04](../../../docs/implementation/04_INTERAKTIVE_HTML_MATERIALIEN.md#kanonisches-paket)
  read the canonical package and technical author contract, then
  [authoring rules through checks](../../../docs/implementation/04_INTERAKTIVE_HTML_MATERIALIEN.md#autorungsregeln).
  Consult the specific capability sections below as needed. Skip historical reports.
- **Teaching content.** Use [teaching materials](../tafelraum-unterrichtsmaterial/SKILL.md)
  for context, scoped rules, learner tasks and examples. For a combined handoff
  resolve the lesson and start the [work phase](../tafelraum-unterricht-organisieren/SKILL.md#sichtbare-arbeitsphase-in-tafelraum)
  before preparation. Keep it active through confirmed saving.
- **Visible or interaction changes.** Apply the relevant [style guide](../../../docs/design/00_UI_UX_STYLEGUIDE.md)
  rules and [HTML brief](../../../docs/design/05_INTERACTIVE_HTML_MATERIAL_UI_BRIEF.md)
  through “Abnahme” plus applicable updates. Inspect the actual package in a browser.
- **Tafelraum explanations and tutorials.** Always follow the
  [local guide](../../../docs/agent-video/README.md) and contract 04, including
  D-295 for playback. Build local HTML. No external Video Lab pipeline or automatic
  MP4 export. Never assume speech synthesis or a provider connection.
- **Starting from an example.** Copy the relevant [technical starter](../../../docs/agent-examples/README.md)
  to the work directory and assign a new ID. Starters have no print approval.
  For new or redesigned worksheets use the reference selection below.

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
- **Room.** Read “Lokaler Inhaltszustand” and “Room-Eingabe nach Hostbestätigung”
  in 04. Ordinary fields use the form bridge. Every scripted package must expose
  `window.tafelraumLive.getState()` and `applyState(value)`, round-trip bounded
  semantic JSON including phase, feedback and scores, and signal semantic changes
  via `tafelraum:statechange`. Keep focus and scrolling local. Test real actions
  teacher → Room and Room → teacher before updating an installed copy. Source
  validation cannot prove that every action signals a change.
- **Playback.** Follow D-295 and D-296 in 04. For synchronised playback declare
  `playback.protocol = room-v1` and bounded `initialState`. Use the same original
  HTML on both views, `window.tafelraumPlayback.getStatus()`, `execute(command)`
  and the shared Mirror contract. Persist semantic paused position through
  `tafelraumLive`. Running playback is transient. Only Room is audible when
  connected, otherwise the teacher. No Remote playback.
- **Remote.** Only where supported and explicitly required, consult D-124 in 04
  before declaring `live.state = v1`. Room sync alone never needs this flag.
  Participants can inspect package bytes. Exclude private data and secret answers.
  A parsed manifest does not confer host capabilities.

## Choose the output before composing

Digital games, quizzes, tools and simulations use a compact, responsive,
touch-friendly layout without `print` unless paper use is requested. Respect
explicit requests for other formats such as Word, PDF or an image.

For **Arbeitsblatt, AB or hybrid**, record target print path and intended page
count in the brief. Only an explicit digital-only or other-format request
overrides the hybrid default. Record its source. Current canvas use, an earlier
digital example or no immediate printing does not qualify.

1. For a new or redesigned sheet use the [layout guide](../../../docs/agent-references/LAYOUT.md)
   once. References are optional. Check that hints and labels do not give away
   the intended learner action.
2. Read D-259 in 02 and 04. Build one fillable package with a fresh, script-free
   blank A4 print template. Use `print.layout = shared-pages`, the same entry
   and explicit `data-tafelraum-page` sections. Match initial proportions,
   typography, tasks and breaks across teacher, Room and print. Screen fields
   may grow vertically and scroll without changing blank print space or breaks.
   Exclude current answers, annotations, covers and app controls from print.
3. Set paper and field colours explicitly. Use the regular A4 margins once,
   10 mm top/bottom and 13 mm left/right. Document requested deviations.
   `shared-pages.css` is illustrative. Size each response area for realistic
   handwriting. Check with a representative answer. Prefer another deliberate
   page over shrinking, cropping or relying on digital growth.
4. Solutions, filled copies and model answers inherit the source mode,
   orientation, numbering and corresponding layout. For hybrid solutions
   use their own matching screen/print entry and shared pages. Plan continuation
   pages for longer answers. Keep solutions separate from student packages.
5. Preserve existing instances and legacy entries/styles. Convert older worksheets
   deliberately before reimport on a compatible app. Check the actual layout,
   proof PDF and fresh insertion. Apply the same strict gate to worksheet starters
   and references.

## Optional artwork

For optional [illustrations or speech](../../../docs/agent-examples/MEDIEN.md), read only the relevant section. Use an available image tool only when useful. Choose the smallest effective
asset, preserve real alpha for cutouts, optimise resolution for screen and print
and move final files to `assets/`. Keep discarded variants outside. Prefer HTML
for exact words, numbers and answer-critical labels. Use established icons and
accessible labels for controls. Record prompt and date in the package README
when useful for revision or provenance.

## Validate and hand off

1. Before review or installation, inspect the staged package in a local browser
   and run the local checker. For worksheets the following gate is mandatory.
   Omit `--require-print` only for digital tools or documented digital-only worksheets.
   Never drop it to get a passing result.

   ```sh
   node scripts/check-interactive-material.mjs --source-dir "$PACKAGE" --require-print
   ```

2. For every printable template complete the [print acceptance procedure](../../../docs/unterricht/00_ARBEITSWEISE_UNTERRICHT.md#verbindliche-druckfreigabe-für-unterrichtsmaterial).
   In Tafelraum use **Material drucken** at two zoom levels. Check orientation,
   page count, edges and writing space at 100% in the actual target dialog.
   For multiple pages compare printer profiles as specified there. Export the
   current proof PDF from that dialog outside the package and archive, render
   and visually inspect **every page**. For regular A4 run the checker above
   again with `--print-pdf "$PDF" --pages "$EXPECTED"`. Record settings,
   evidence and results. Repeat after print changes. Screenshots, headless
   PDFs and other browsers are preliminary only. If blocked, report the open
   acceptance check and deliver a prechecked draft. Never change a lesson for QA.
3. Only on request, use [lesson organisation](../tafelraum-unterricht-organisieren/SKILL.md)
   and its confirmed target, work ID and backup rules. Install additively via
   `scripts/tafelraum-unterricht.mjs install-html --lesson ID --source-dir PACKAGE --mode worksheet --url APP_URL --archive-root ROOT`.
   Pass the active `--work-id` for a combined handoff. Worksheet mode enforces
   `--require-print`. Use `--mode digital` for digital-only material.
   Verify the archived package and listing. Stop there for archive-only requests.
4. For requested placement use [canvas preparation](../tafelraum-canvas-vorbereiten/SKILL.md)
   and [canvas acceptance](../../../docs/unterricht/00_ARBEITSWEISE_UNTERRICHT.md#verbindliche-canvas-abnahme-für-ausfüllbare-arbeitsblätter).
   For hybrid worksheets verify installed `shared-pages` and a complete first A4
   page on fresh insertion, proportional corner sizing and no legacy inner zoom bar.
   Test input and removal per field type, reflow, pan/zoom handoff, reload,
   declared capabilities and confirmed saving in Tafelraum. Without placement
   authorisation use isolated QA and report the production insertion check as open.
