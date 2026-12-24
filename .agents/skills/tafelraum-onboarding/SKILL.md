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

Teach a practical classroom task in the live application. Help teachers
understand why a feature matters, how to use it and how to recognise the result.
For a discussion or concept, stop at recommendations or a plan.

## Choose the relevant guidance

- For narration, use the target checkout’s `scripts/voiceover/README.md`.
  A linked skill can belong to a different worktree. For the Welcome B+
  development baseline locate `scripts/voiceover/welcome-bplus-v1.json` in
  the requested source and follow its offline preparation, contextual retakes
  and chapter review. Keep it provisional. Run playback checks with isolated
  audio output. Keep the user's system volume unchanged.

- Plan a lesson, select materials or write German narration with
  [didactics](references/didactics.md).
- Stage the live demonstration with [direction](references/direction.md).
  Use [product decisions](references/product.md) for UI behaviour, control,
  navigation, isolation and assistant sessions.
- For every new lesson include [speech and action timing](references/checks.md#speech-and-action-timing),
  [pointer motion](references/checks.md#pointer-motion) and the applicable
  [gesture checks](references/checks.md#continuous-gestures). For revisions
  start with the changed cue and its observable outcome. Use the
  [impact table](references/checks.md) to select checks and editorial scope.
- For an editorial assessment use [lesson review](references/lesson-review.md).
- For classroom explanations shown to students, use the [HTML workflow](../../../docs/agent-video/README.md).

## Reference standard

- [Willkommen im Tafelraum](../../../prototypes/surface-shell-a-b/pilot/README.md#willkommen-im-tafelraum)
  models a connected classroom story, live demonstration and closing recap.
- [Materialien platzieren](../../../prototypes/surface-shell-a-b/pilot/README.md#reference-and-scope)
  models guided interaction, handoff, feedback and success. This authoring reference is available via `node pilot/start.mjs --reference` only.

Borrow the relevant pattern. Choose the subject, duration and chapter count
for the new goal. For storage, session lifecycle or adding a lesson read
the [practice architecture](../../../prototypes/surface-shell-a-b/pilot/PRACTICE.md).
Follow [tutorial authoring](../../../prototypes/surface-shell-a-b/pilot/README.md#adding-a-tutorial). Keep new content in one automatically discovered module. Declare required
sample contributions in `sample.json`. Keep optional `seed.mjs` and `assets/`
in that module. Reuse prepared examples by ID. Seeds may run again during
recovery and must only modify the supplied template, catalogue and index.

## Find the owner

Work from `prototypes/surface-shell-a-b/`. Check these files before assuming a capability exists.

| Change | Entry point under `pilot/` |
|---|---|
| Desktop entry, hat, lesson choice, frame and return | `../src/main.tsx`, `../src/App.tsx`, `lessons.tsx`, `lessons.css` |
| Sample archive, loopback isolation and lifetime | `practice-archive.mjs`, `practice-server.mjs`, `bootstrap.ts` |
| Contract and discovery | `tutorial.ts`, `registry.ts`, `validate-tutorials.ts` |
| Cues, demonstration, handoff and completion | `tutorials/<id>/index.ts`, shared `guide.tsx` |
| Speech clock, reviewed offsets and browser observations | `voice.ts`, `tutorials/<id>/timing.json`, `check-sync.mjs` via `check.mjs` or `check-welcome.mjs` |
| Shared UI targets and actions | `targets.ts`, `actions.ts`. Reuse app roles and record IDs. Avoid labels, style classes and fixed coordinates. Reveal clipped toolbar items before measuring live bounds. |
| Pointer movement and path checks | `timeline.ts` (glide), `check-motion.mjs` |
| Highlights, pointer styling and dialogs | `highlights.ts`, `guide.css` |
| Caption, sound and playback | `tutorials/<id>/narration.json`, sibling `audio/`, `voice.ts` |
| Floating bar, menu and captions | `controls.tsx`, `controls.css` |
| Recording acceptance and browser regression | `recordings.mjs`, `tutorials/<id>/recordings.json`, `check.mjs`, `check-jumps.mjs` |

Keep UI and placement behaviour in the app’s actual owners. For code use
[development](../tafelraum-entwicklung/SKILL.md), for visible changes use
[UI review](../tafelraum-ui-review/SKILL.md). Prefer the smallest working change.
Update the pilot guide and affected reference when a decision or capability changes.
Report changed cues, checks actually run and limits briefly. Distinguish browser
preview, desktop integration and installation. This skill grants no delivery permission.
