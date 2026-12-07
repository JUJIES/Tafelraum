# Prepare lessons with Tafelraum

For a **standalone draft** skip the connection and go to [your task](#follow-the-requested-task).
Read `AGENTS.md` once. Work outside the kit. Use the app connection for lesson
context, archive or canvas work and checks that require the running app.

## First connection

Use the folder, Node runtime and app address from
**Settings → Connect agent**. With local file and tool access, run these two
read-only commands from the kit folder using the supplied values.

```sh
"$NODE" scripts/tafelraum-unterricht.mjs status --url "$APP_URL"
"$NODE" scripts/tafelraum-canvas-agent.mjs sessions --url "$APP_URL"
```

Report the actual archive and teacher sessions. Stop here for a connection-only
request. Pass the same address explicitly with `--url` on each subsequent
command that connects to the app. Use the relevant command’s `--help` as needed.
For version checks, select just `appVersion` and `revision` from `agent-kit.json`.
The file inventory is for automated integrity checks.

## Follow the requested task

Paths start at the kit root. For creation with import or placement, resolve the target and start
the work phase with the organisation skill before preparing materials.

| Task | Read |
| --- | --- |
| Find or create lessons, attach materials | `.agents/skills/tafelraum-unterricht-organisieren/SKILL.md` (German) |
| Continue a unit or develop teaching materials | `.agents/skills/tafelraum-unterrichtsmaterial/SKILL.md` (German) |
| Worksheet or solution | [Output and print rules](docs/unterricht/00_ARBEITSWEISE_UNTERRICHT.md#verbindliche-druckbarkeit-von-arbeitsblättern) (German), HTML skill for HTML. Optional [layout ideas](docs/agent-references/LAYOUT.md) (German). |
| Create or check HTML, including simulations and games | `.agents/skills/tafelraum-interactive-html/SKILL.md` |
| Tafelraum explanations or tutorials | `docs/agent-video/README.md` and the HTML skill. Use local HTML, no external Video Lab pipeline or automatic MP4 export. |
| Illustrations, ImageGen, audio or speech | `docs/agent-examples/MEDIEN.md`. External providers are optional. |
| Prepare a canvas or clips | After resolving the lesson, use `.agents/skills/tafelraum-canvas-vorbereiten/SKILL.md` (German) |

For canvas work, inspect the open lesson to get object IDs, removal capabilities
and the current revision. Selection alone changes the teacher view for the
current session. Canvas edits need confirmed saving.

Examples are optional. Use the [reference guide](docs/agent-examples/README.md#adding-a-reference) only when considering a new example.

Use local Room Canvas for presentation. Remote Canvas is historical.
The optional native AI connection on supported official Mac builds handles
approved sentence and translation checks. The teacher confirms each request.
Agents and materials never receive the key. Connecting an agent sets up no
provider account, speech service or extension. The teacher controls file
permissions and what may be shared with external providers.
