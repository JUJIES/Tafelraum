# Local agent kit rules

- The kit’s `README.md` lists skills, references, starters and the checker.
  Keep the kit read-only and draft in a separate writable folder. Use a
  separate worksheet plugin only on explicit request.
- Resolve the target from the request and confirmed catalogue. Respect scoped
  teaching rules. No private history is required. Drafting, importing, canvas
  placement and starting a presentation each need a request. Honour clear
  combined and follow-up requests without asking twice.
- For a handoff through the external CLI, use the required
  [work phase](docs/implementation/47_TEACHING_AGENT.md#continuous-lesson-preparation-local-development).
  The integrated assistant handles it through product tools. Report verified
  outcomes and open checks.
- Use validated local commands with `--url` and, for archive operations,
  `--archive-root` from `status`. Never switch archives implicitly or edit
  board or archive files directly. Protect sources, names, notes and keys.
  A materials request does not authorise uploads or app installation.
- Before overwriting, moving or substantially restructuring existing data,
  follow `docs/implementation/03_BACKUP_UND_WIEDERHERSTELLUNG_LOKAL.md` (German).
  Run `scripts/create-archive-backup.mjs` and `scripts/verify-archive-backup.mjs`
  with explicit archive and output paths. Additive imports need no full backup.
  Use backups only for recovery.
- A worksheet defaults to fillable, printable HTML with a separate solution.
  An explicitly requested alternative takes precedence. Use the technical
  `--require-print` gate for printable HTML worksheets. The
  [teaching workflow](docs/unterricht/00_ARBEITSWEISE_UNTERRICHT.md#verbindliche-druckbarkeit-von-arbeitsblättern)
  explains visual review and formal print acceptance.
