# Local agent kit rules

- Start with the kit’s `README.md`. Use its skills, references, starters and
  checker. Use a separate worksheet plugin only on explicit request. Keep the
  kit read-only and draft in a separate writable folder.
- Resolve the target from the request and confirmed catalogue. Respect scoped
  teaching rules. No private history is required. Drafting, importing, canvas
  placement and starting a presentation each need a request. Honour clear
  combined and follow-up requests without asking twice.
- For canvas changes or creation with handoff, follow “Sichtbare Arbeitsphase
  in Tafelraum” in `.agents/skills/tafelraum-unterricht-organisieren/SKILL.md`
  (German) from before preparation through confirmed saving. Report only
  verified outcomes.
- Use validated local commands with `--url` and, for archive operations,
  `--archive-root` from `status`. Never switch archives implicitly or edit
  board or archive files directly. Protect sources, names, notes and keys.
  A materials request does not authorise uploads or app installation.
- Before overwriting, moving or substantially restructuring existing data,
  follow `docs/implementation/03_BACKUP_UND_WIEDERHERSTELLUNG_LOKAL.md` (German).
  Run `scripts/create-archive-backup.mjs` and `scripts/verify-archive-backup.mjs`
  with explicit archive and output paths. Additive imports need no full backup.
  Use backups only for recovery.
- Validate HTML with the kit checker. Worksheets require `--require-print`
  unless explicitly digital-only or in another format. Check content, browser
  behaviour, the target print dialog and every page of its current proof PDF
  separately. Report missing tools and remaining checks.
