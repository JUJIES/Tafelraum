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

For any combined handoff resolve the lesson and start the [work phase](../tafelraum-unterricht-organisieren/SKILL.md#sichtbare-arbeitsphase-in-tafelraum)
before preparation. Keep it active through confirmed saving.

## Read by task

For explanations and tutorials follow the [local guide](../../../docs/agent-video/README.md).
For an unchanged timed player use its generator, package and playback rules,
D-295 in [contract 04](../../../docs/implementation/04_INTERAKTIVE_HTML_MATERIALIEN.md)
and the checker. For a revision, keep the source package intact and follow the
[voice and revision guide](../../../docs/agent-video/README.md#add-voice-or-revise-an-existing-film).
Skip bridge internals unless debugging or changing the player.

For other packages, read applicable technical sections once (German).

- **Every package.** In [projection contract 02](../../../docs/implementation/02_VERTRAG_INTERAKTIVE_MATERIALPROJEKTION.md#unveränderliche-regeln)
  read the invariants, input, security, release checks and prohibited shortcuts.
  In [HTML contract 04](../../../docs/implementation/04_INTERAKTIVE_HTML_MATERIALIEN.md#kanonisches-paket)
  read the canonical package and technical author contract, then
  [authoring rules through checks](../../../docs/implementation/04_INTERAKTIVE_HTML_MATERIALIEN.md#autorungsregeln).
  Consult the specific capability sections below as needed. Skip historical reports.
- **New teaching decisions.** Use [teaching materials](../tafelraum-unterrichtsmaterial/SKILL.md)
  if needed. Reuse established context. Skip lesson planning for technical fixes.
- **Visible or interaction changes.** Apply the relevant [style guide](../../../docs/design/00_UI_UX_STYLEGUIDE.md)
  rules and [HTML brief](../../../docs/design/05_INTERACTIVE_HTML_MATERIAL_UI_BRIEF.md)
  through “Abnahme” plus applicable updates. Inspect the actual package in a browser.
- **Optional assets.** See [images or speech](../../../docs/agent-examples/MEDIEN.md)
  only as needed. If adapting a [starter](../../../docs/agent-examples/README.md),
  copy it to the work folder with a fresh ID. It carries no print approval.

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

## Choose the output before composing

Digital tools, games and simulations need no print capability unless requested.
For worksheets and solutions follow the [output decision and D-259](../../../docs/unterricht/00_ARBEITSWEISE_UNTERRICHT.md#verbindliche-druckbarkeit-von-arbeitsblättern)
and D-259 in 02 and 04. Default to hybrid unless explicitly digital or another
format. Record the exception and its source.

For hybrid sheets use one entry with `print.layout = shared-pages` and `data-tafelraum-page`
sections. Keep blank A4 breaks stable as digital fields grow. Set paper and
field colours explicitly. Leave room for native print rounding. A screen-sized
minimum height carried into print can push a footer onto an extra page in
macOS WebKit even when Chromium fits. Prefer content height in print and use
explicit breaks between planned sections. Exclude current answers, annotations and app chrome from
the blank printout. Separate solutions inherit mode, orientation, task references
and corresponding layout. Preserve legacy instances and styles until deliberate
migration on a compatible app. The sample CSS is optional.

## Validate and hand off

1. Before review or installation, inspect the staged package in a local browser
   and run the local checker. For worksheets the following gate is mandatory.
   Omit `--require-print` only for digital tools or documented digital-only worksheets.
   Never drop it to get a passing result.

   ```sh
   node scripts/check-interactive-material.mjs --source-dir "$PACKAGE" --require-print
   ```

2. For new or print-relevant changes, review all affected rendered print pages
   of both roles and the relevant digital states. Inspect the blank worksheet,
   test representative short and longer answers in an isolated copy, and
   report any open checks. Formal print acceptance follows the
   [target print procedure](../../../docs/unterricht/00_ARBEITSWEISE_UNTERRICHT.md#verbindliche-druckfreigabe-für-unterrichtsmaterial).
   When that check is pending, report it as pending. Authorised independent
   archiving and placement may proceed after successful technical preflight
   and agent quality review. Use isolated QA for writes outside the request.
3. Only on request, use [lesson organisation](../tafelraum-unterricht-organisieren/SKILL.md)
   and its confirmed target, work ID and backup rules. Install additively via
   `scripts/tafelraum-unterricht.mjs install-html --lesson ID --source-dir PACKAGE --mode worksheet --url APP_URL --archive-root ROOT`.
   Pass the active `--work-id` for a combined handoff. Worksheet mode enforces
   `--require-print`. Use `--mode digital` for digital-only material.
   Changed packages cannot overwrite an existing ID. For an authorised new copy, use a fresh ID.
   Verify the archived package and listing. Stop there for archive-only requests.
4. For requested placement use [canvas preparation](../tafelraum-canvas-vorbereiten/SKILL.md)
   and [canvas acceptance](../../../docs/unterricht/00_ARBEITSWEISE_UNTERRICHT.md#verbindliche-canvas-abnahme-für-ausfüllbare-arbeitsblätter).
   For hybrid worksheets verify installed `shared-pages` and a complete first A4
   page on fresh insertion, proportional corner sizing and no legacy inner zoom bar.
   Test input and removal per field type, reflow, pan/zoom handoff, reload,
   declared capabilities and confirmed saving in Tafelraum. Without placement
   authorisation use isolated QA and report the production insertion check as open.
