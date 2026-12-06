---
name: tafelraum-ui-review
description: Review or refine Tafelraum UI briefs, mockups, screenshots, UI copy, and frontend changes against the project's style guide and current application scope. Use for Tafelraum GUI/UX design, ImageGen mock evaluation, and visual browser review; do not use for non-UI code work.
---

# Tafelraum UI Review

Review Tafelraum interfaces without duplicating the product's design rules.

## Choose context by change

Use the [style guide](../../../docs/design/00_UI_UX_STYLEGUIDE.md) and the
[change map](../../../docs/ARCHITECTURE.md#change-map) for the affected action.
Select the matching [brief](../../../docs/design/) (mostly German).

- **Copy or a single control** — Check interface text, accessible names, the
  relevant brief section and both languages. Follow the existing control.
- **Layout or interaction** — Check the affected states, focus, touch targets
  and gesture rules. For the main shell read only the relevant section of
  [Surface Lab (German)](../../../docs/design/01_SURFACE_LAB_UI_BRIEF.md).
- **New surface or major state** — Cover the full guide and write a short
  [brief](../../../docs/design/UI_BRIEF_TEMPLATE.md) before implementation.
  For review alone report missing scope without creating files.

Use [current distribution rules (German)](../../../docs/implementation/61_DISTRIBUTION_BOUNDARY.md)
for feature availability. Consult historical decisions only to resolve a specific
question. A dated pilot does not establish today's supported platforms.

## Review workflow

1. Identify the single user action and design question being tested.
2. Check the artifact against the brief's required elements, exact copy, forbidden elements and invariants.
3. Review hierarchy, unnecessary text, discoverability, feedback, touch spacing, contrast and state clarity.
4. Flag features, navigation or explanatory content that entered the artifact without product authorization.
5. For implementations, inspect the relevant route in a real browser at the stated viewport. Treat screenshots as visual evidence, not as touch validation.
6. Prioritize only material findings. Avoid long lists of subjective polish preferences.

## Change workflow

When the user asks for implementation or refinement:

- make one focused visual change at a time;
- preserve behavior, data flow, scope and unrelated styling;
- reuse established components, tokens and icons once they exist;
- verify the changed state in the browser before proposing the next adjustment;
- do not add a design dependency, component system or new UI abstraction unless the current task demonstrates the need.

When the user asks only for review, report findings without editing files.

## Output

Return:

- verdict: `ready`, `revise` or `hardware validation required`;
- the few highest-impact findings with concrete evidence;
- the next single design change, if one is justified;
- any assumption that still requires validation on target hardware.

