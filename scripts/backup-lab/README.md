# Encrypted archive lab (macOS, synthetic data only)

The Node harness creates a disposable marked directory immediately under
the system temporary directory. The Rust worker accepts only that layout.
The lab executable has no app entry point or access to the default archive.
Its container crate now lives in the desktop source at
`src-tauri/src/archive-container`. Both consumers run `archive-backup-check.mjs`.
The Mac teacher settings expose create, verify and separate extraction.
The live swap and recovery journal are strictly laboratory-only.
Existing operational backups continue to use their separate tar.gz workflow.

Run from this directory with Node 24, the app dependencies installed, Rust
1.93 and Cargo. The harness passes its current Node executable to the worker and uses the source
tree in which the worker was built.

```sh
cargo build --release --locked
cargo test --release --manifest-path ../../prototypes/surface-shell-a-b/src-tauri/src/archive-container/Cargo.toml
cargo clippy --release --locked --all-targets -- -D warnings
node --test scenarios.mjs
node measure.mjs small media128 catalog media1024
RUNS=1 node measure.mjs zip64 many replace1024
COMPARE=1 RUNS=3 node measure.mjs small catalog media128 media1024 mixed
COMPARE=1 RUNS=1 node measure.mjs many
AUTO=1 RUNS=1 node measure.mjs small mixed media1024 zip64 many replace1024
```

The last commands generate real disk traffic. The ZIP64 fixture restores
5 GiB of zeros. Allow at least 7 GiB free. The small-file case creates
100,000 synthetic history records. The test removes its own temporary
directory on exit. If the harness itself is killed, its temporary directory
may remain. The worker emits phases, bytes, source hold time and total time.
The harness reports elapsed milliseconds including process startup and peak
worker RSS from macOS time. File generation and independent comparisons
are outside those times. Restore benchmarks include a verified encrypted safety backup of the
destination. All start with a fresh destination except replace1024, which
keeps the existing 1 GiB archive in place. See [measurements](RESULTS.md).

## APFS comparison (macOS)

`COMPARE=1` runs direct and clone mode on the same input in alternating
order. Each backup is independently verified. The harness restores the
last file in each pair. The pause in milliseconds covers acquisition of the
cooperative writer lock through its release, including startup recovery.
The native app does not participate in this lab lock.

`backup-clone` uses rustix fclonefileat for each admitted file under a private
0700 sibling. No copying fallback is hidden in this measurement. Hold the
writer guard through enumeration, cloning and source metadata comparison.
Then validate and pack only the detached tree. Discard it before verifying
the encrypted result. The next recovery removes orphaned temporary trees
after a worker crash. Clones contain readable data until cleanup and may
consume additional free space if the source changes. The worker does not
use this mode for the pre-restore safety copy. Keep direct backup available
when cloning is unsupported or the inventory has many tiny files.

## Prototype contract

- One age passphrase stream around a ZIP64-capable ZIP. No plaintext ZIP
  on disk. A random test passphrase travels on stdin. The worker uses the
  age library with scrypt log N 17. This is a lab parameter, not a released
  password policy. The format is experimental and can change.
- Regular files below archive/ plus manifest.json with an ordered inventory,
  sizes, SHA-256 and empty directory support. Fixed media extensions use
  STORE. Other entries use DEFLATE level 3. Reject links, ambiguous paths,
  unknown top-level and private stores. Exclude native runtime threads.
  Limits are 150,000 paths, 128 GiB expanded data and a 48 MiB manifest.
- The worker serializes jobs. Cooperative writers must hold the same write
  lock and present the current generation. Save scans before and after the
  read, releases the write lock, verifies the encrypted file in a streaming
  pass and publishes without overwriting. The harness can interrupt via
  a cancel marker or kill the process at a named checkpoint.
- Use `backup-auto` to choose a clone on macOS for up to 512 paths or
  at least 32 KiB per path. These experimental cutoffs protect the short
  pause for small archives and avoid cloning each tiny history file.
  Explicitly fall back on unsupported or cross-device cloning. Other errors
  stop the job. The initial inventory supplies size and manifest estimates
  before cloning. Monitor available space every 16 MiB. Check the ZIP
  footer and central directory bounds before opening the index.
- `verify` reads only the encrypted container under the operation lock.
  `extract` validates an isolated copy without starting a server. It takes
  the writer lock for recovery and refuses to replace an earlier extraction.
  Neither operation requires a readable live catalogue.
- `restore` stages and validates incoming files. An existing healthy archive
  gets its own verified backup using an independent local passphrase on
  stdin. The fixture keeps both secrets in memory. A missing destination
  needs no rescue copy. Recognized damaged data stays intact locally in
  `previous` without being advertised as a valid backup. Unknown stores,
  unsafe paths, unexpected validator failures and rescue I/O errors stop
  replacement. Existing recovery trees rotate to unique retained names.
  These trees remain readable inside the private sandbox until fixture cleanup.
- The journal records the original generation and both directory identities.
  After the marker, cancellation is disabled. On restart call `recover`
  before initialization. Roll back an interrupted swap, including a return
  to an absent archive. Refuse ambiguous identities. Only the marked
  `.lab-work` directory is disposable. A failed final sync after publication
  or activation reports uncertain durability. Inspect the destination with
  `verify` or `recover` before retrying.
- The lab host inherits the OS writer lock across exec. It owns the lease
  until the desktop server process exits, including outstanding requests.
  Reject stale request generations. Stop the host before a backup and
  reopen after the worker releases its lock. An active host blocks the
  backup. The tests exercise actual catalogue, board, material and note
  routes, including edits while the clone is being packed.
- The read-only checker uses product readers for removals, virtual links,
  interactive package entry points and current or legacy notes. It checks
  synthetic conversation metadata, material references, hashed lesson
  contexts and text sources. Preserve style history and private archive
  content. Exclude native thread storage. No HTML execution or network
  request to a material link is needed.

## Boundaries before deployment of live replacement

The lab replacement protocol runs in an isolated host. The installed desktop,
other processes and browser caches do not use it. Add maintenance mode,
drain unsaved drafts, isolate browser storage by generation and coordinate
agent work before exposing it for live replacement. Arbitrary external editors can
race the metadata checks. Test physical power loss, detached drives, memory
limits on untrusted inputs and every supported filesystem separately.
Define user-owned recovery credentials, damaged-tree handling, retention
and deletion. Treat every backup as sensitive, including conversation text,
attachments and embedded metadata. The archive checks do not certify every
historic application schema or validate every interactive resource.
