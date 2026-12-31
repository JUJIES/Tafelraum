# Working on Tafelraum

Public and Colleagues share this source. Before product changes run
`node scripts/check-distribution.mjs public` at the root. Work on a branch.
Keep private integrations, operating tools, credentials and real lessons outside
this repository. Use synthetic archives only, including for reports and screenshots.

- **Develop or debug** — Start at the [change map](docs/ARCHITECTURE.md#change-map).
  For ownership questions use the [development skill](.agents/skills/tafelraum-entwicklung/SKILL.md).
  Use [Contributing](CONTRIBUTING.md) for checks and [README](README.md) for setup.
  The app lives in `prototypes/surface-shell-a-b/`.
- **Change UI** — Use the [style guide](docs/design/00_UI_UX_STYLEGUIDE.md)
  and the relevant brief section. Follow [UI review](.agents/skills/tafelraum-ui-review/SKILL.md).
- **Interactive product onboarding** — Use the [onboarding skill](.agents/skills/tafelraum-onboarding/SKILL.md)
  for guided app lessons, narration and separate tutorial checks.
- **Prepare lessons** — Use the [teaching workflows](docs/AGENT_WORKFLOW.md).
  [Tutorials](docs/agent-video/README.md) use local interactive HTML.
- **Change desktop resources, versions or delivery** — Consult
  [working states](docs/WORKING_STATES.md), the [release matrix](docs/RELEASE_MATRIX.md)
  and [channel contract 65 (German)](docs/implementation/65_DESKTOP_RELEASE_CHANNELS.md).
  When preparing a release, automatically write or refresh the bilingual
  teacher-facing notes from the final change set before freezing source.
  Follow [release notes](docs/RELEASE_WORKFLOW.md#teacher-facing-release-notes).
  For releases follow the [workflow](docs/RELEASE_WORKFLOW.md) and
  [download policy](scripts/downloads/release-policy.json). Installation,
  publication and archive migration each require explicit authorization.

Preserve older snapshots. The teacher edits the scene, Room receives a safe
projection and the local archive confirms writes. Protect [private data](docs/DATA_AND_PRIVACY.md).
Test the affected path through its normal entry point. Report source commit,
target, synthetic data, checks, limitations and actual delivery separately.
Update the relevant guide when behaviour changes. Write public guidance in
English, label German records and preserve classroom language and licence notices.
