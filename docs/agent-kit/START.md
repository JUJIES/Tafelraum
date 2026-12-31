# Prepare lessons with Tafelraum

For a **standalone draft** skip the connection and go to [your task](#follow-the-requested-task).
Work outside the read-only kit. Use the app connection for lesson
context, archive or canvas work and checks that require the running app.

## First connection

For development checks, use the kit root, Node runtime and app address supplied by the running host. Run these read-only commands from the kit folder.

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

Paths start at the kit root. Use the guidance that fits the request. For an
external CLI handoff, use the [work-phase contract](docs/implementation/47_TEACHING_AGENT.md#continuous-lesson-preparation-local-development).

| Task | Guidance |
| --- | --- |
| Find or create lessons, attach materials | `.agents/skills/tafelraum-unterricht-organisieren/SKILL.md` (German) |
| Continue a unit or develop teaching materials | `.agents/skills/tafelraum-unterrichtsmaterial/SKILL.md` (German) |
| Worksheet or solution | [Output and print rules](docs/unterricht/00_ARBEITSWEISE_UNTERRICHT.md#verbindliche-druckbarkeit-von-arbeitsblättern) (German), HTML skill for HTML. Optional [layout ideas](docs/agent-references/LAYOUT.md) (German). |
| Create or check HTML, including simulations and games | `.agents/skills/tafelraum-interactive-html/SKILL.md` |
| Tafelraum explanations or tutorials | `docs/agent-video/README.md` describes local HTML explanations and optional MP4 export. |
| Illustrations, ImageGen, audio or speech | `docs/agent-examples/MEDIEN.md`. External providers are optional. |
| Multi-turn dialogue and editing | `docs/agent-examples/dialogue/GUIDE.md` and optional listening examples in the same folder. |
| Prepare a canvas or clips | `.agents/skills/tafelraum-canvas-vorbereiten/SKILL.md` (German) |

Canvas changes use confirmed object IDs, removal capabilities and the current
revision. Inspect the active lesson when those facts need refreshing. Selection alone changes the teacher view for the
current session. Canvas edits need confirmed saving.

Examples are optional. Use the [reference guide](docs/agent-examples/README.md#adding-a-reference) only when considering a new example.

Use local Room Canvas for presentation. Remote Canvas is historical.
The optional Media API on supported Mac builds handles
approved sentence and translation checks. The teacher confirms each request.
Agents and materials never receive the key. ChatGPT sign-in is separate. The teacher controls file
permissions and what may be shared with external providers.

## Licence

Copyright © 2026 JUJIES and contributors. Original Agent Kit content is
licensed under the [GNU GPL version 3 or later](LICENSE) (`GPL-3.0-or-later`).
Third-party materials keep their own licences and attributions.
