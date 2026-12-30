# Onboarding implementation map

Paths are relative to `prototypes/surface-shell-a-b/`.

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
