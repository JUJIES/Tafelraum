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

## Review criteria

Assess the requested action against its brief, copy, invariants and scope.
Check hierarchy, discoverability, feedback, touch spacing, contrast and state
clarity. Flag unauthorized additions. Inspect implementations in a real browser
at the target viewport. Screenshots alone cannot verify touch behaviour.

## Change workflow

When the user asks for implementation or refinement:

- group related adjustments to the same action when they can be verified together;
- preserve behavior, data flow, scope and unrelated styling;
- reuse established components, tokens and icons once they exist;
- verify all affected states in the browser, isolating independent risks as needed;
- do not add a design dependency, component system or new UI abstraction unless the current task demonstrates the need.

When the user asks only for review, report findings without editing files.

Report the verdict (`ready`, `revise` or `hardware validation required`),
material findings with evidence and outstanding hardware checks. Recommend a
focused change when justified.
