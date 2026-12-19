---
name: tafelraum-onboarding
description: Plan, author, revise or specifically test Tafelraum’s interactive product onboarding (Doktorhut, Lektionen, Übungsmodus, Tutorial-Videos, narration and guided demos). Excludes classroom HTML materials, ordinary app builds and unrelated UI reviews.
---

# Tafelraum onboarding

Resolve this skill’s real directory if linked. The [project instructions](../../../AGENTS.md)
and [pilot guide](../../../prototypes/surface-shell-a-b/pilot/README.md) belong to
that checkout. Confirm the target branch, commit and current implementation before
editing. If the current checkout lacks the pilot, locate the onboarding worktree
with `git worktree list` in the shared product repo. Never switch an unrelated
working tree or copy a private archive into the pilot.

- For a discussion, capture recommendations and tradeoffs without building features.
- For lesson changes, start with the affected cue and its observable outcome.
  Use [product decisions](references/product.md) for authoring, control, isolation or AI.
- For every new lesson or demonstration, own the [speech and action review](references/checks.md#speech-and-action-timing)
  and [pointer review](references/checks.md#pointer-motion) without waiting for a separate request.
  Derive timing from the actual take. Include all focus changes, UI actions,
  their visible results, handoff and completion, even without a pointer.
  Repeat the affected section after narration or action changes.
- For audio, maintenance or acceptance, use [targeted checks](references/checks.md).
  Ordinary builds and cosmetic app edits do not trigger tutorial acceptance or listening.
- For classroom explanations shown to students, use the [HTML workflow](../../../docs/agent-video/README.md).

## Reference standard

Use [Materialien platzieren](../../../prototypes/surface-shell-a-b/pilot/README.md#reference-and-scope)
as the evolving interaction reference. Keep lesson-specific examples separate
from shared behaviour. For storage, session lifecycle or a second lesson read
the [practice architecture](../../../prototypes/surface-shell-a-b/pilot/PRACTICE.md).
Follow [tutorial authoring](../../../prototypes/surface-shell-a-b/pilot/README.md#adding-a-tutorial). Keep new content in one automatically discovered module.

## Find the owner

Work from `prototypes/surface-shell-a-b/`. The current reference is the German
browser pilot **Materialien platzieren** (sample lesson **Tag und Nacht**). Check these files before assuming a capability exists.

| Change | Entry point under `pilot/` |
|---|---|
| Hat, lesson choice, frame and return | `lessons.tsx`, `lessons.css` |
| Sample archive, loopback isolation and lifetime | `practice-archive.mjs`, `practice-server.mjs`, `bootstrap.ts` |
| Contract and discovery | `tutorial.ts`, `registry.ts`, `validate-tutorials.ts` |
| Cues, demonstration, handoff and completion | `tutorials/<id>/index.ts`, shared `guide.tsx` |
| Speech clock, reviewed offsets and browser observations | `voice.ts`, `tutorials/<id>/timing.json`, `check-sync.mjs` via `check.mjs` |
| Pointer movement and path checks | `timeline.ts` (glide), `check-motion.mjs` |
| Highlights, pointer styling and dialogs | `guide.css` |
| Caption, sound and playback | `tutorials/<id>/narration.json`, sibling `audio/`, `voice.ts` |
| Floating bar, menu and captions | `controls.tsx`, `controls.css` |
| Recording acceptance and browser regression | `recordings.mjs`, `tutorials/<id>/recordings.json`, `check.mjs`, `check-jumps.mjs` |

Keep UI and placement behaviour in the app’s actual owners. For code use
[development](../tafelraum-entwicklung/SKILL.md), for visible changes use
[UI review](../tafelraum-ui-review/SKILL.md). Prefer the smallest working change.
Update the pilot guide and affected reference when a decision or capability changes.
Report changed cues, checks actually run and limits briefly. Distinguish browser
preview, desktop integration and installation. This skill grants no delivery permission.
