---
name: tafelraum-entwicklung
description: Develop, debug or review Tafelraum application code and tests. Find existing implementation paths, ownership boundaries and focused checks. Excludes lesson preparation, material authoring and desktop delivery.
---

# Tafelraum development

Use the [change map](../../../docs/ARCHITECTURE.md#change-map) to locate the
owner of a change when unclear. Reuse an established trace for unchanged code.
Run the relevant check. For visible changes use [UI review](../tafelraum-ui-review/SKILL.md).

## When crossing a boundary

- Before adding state, distinguish an editable value from a projection, a
  pending write and a confirmed record. Identify who can replace it on reload.
  Extend an existing operation where it already owns the transition.
- For concurrent input, trace the last unconfirmed edit through acknowledgement.
  Test delayed replies and a return to the starting value with synthetic data.
- For saved data, check an older snapshot and reopen the result. For Room or
  agent output, check which fields must stay private. Use the corresponding
  [data flow](../../../docs/ARCHITECTURE.md#data-and-command-flow).
- For a new dependency or adapter, check the [contribution criteria](../../../CONTRIBUTING.md#choose-checks-by-risk)
  and the affected platform before committing to it.

If a proposed change conflicts with an existing product guarantee, describe
the conflict and the smallest decision needed. Keep the regression case close
to the existing owner. Record any browser or hardware coverage still missing.
