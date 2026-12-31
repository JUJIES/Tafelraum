# Contributing to Tafelraum

Use the [README](README.md) to start your own local checkout. Create a branch for your change and use a lesson with invented content when reporting a problem or taking screenshots.

Read [the current architecture](docs/ARCHITECTURE.md) for state ownership and the
teacher/Room/archive/agent boundaries. Use npm and the app's `package-lock.json`
for the documented setup and CI workflow; do not refresh the historical pnpm
lockfile or change package managers incidentally. Cargo uses its own lockfile.

For shared/platform changes, use [the release matrix](docs/RELEASE_MATRIX.md) to
identify the corresponding resource, test, documentation and package updates.

Use `npm run dev` from the app directory for development with automatic reload.
Use `npm start` for an optimised browser-use build with the normal local archive
server. Each start rebuilds the source; both modes keep lessons in the same
checkout-local archive. Neither command packages or installs a desktop app.

## Choose checks by risk

Run `node scripts/check-distribution.mjs public` at the root. For a small change,
one contributor can follow the [change map](docs/ARCHITECTURE.md#change-map)
and run the relevant check in `prototypes/surface-shell-a-b/`. Check links for
docs, rendered states for UI, and save/reload with synthetic data for persistence.
For concurrent edits also test delayed replies. See [browser setup and coverage](scripts/BROWSER_TESTS.md).

The Node suite renders reference materials and previews in Chromium. After
`npm ci`, run `npm exec -- playwright install chromium` from the app directory.
On Linux use `npm exec -- playwright install --with-deps chromium`.
Before submitting application changes run `npm test` and `npm run build`.
The build includes the app typecheck. Use `npm run typecheck` for faster iteration
and `npm run typecheck:live` for presentation types. [CI](docs/CI.md) retains
the full platform checks. Node tests belong at the app root, under `src/` or
in the repository's `scripts/` as `*.test.{js,mjs,cjs,ts}`.
The full suite includes the files selected by `test:live` and `test:html-playback`.
Use these shorter runs during iteration.

When changing direct npm packages, update the [notices](THIRD_PARTY_NOTICES.md)
with the locked versions, licences and dependency groups. Check the inventory
from the repository root with `node --test scripts/distribution-notices.test.mjs`.

Before adding a dependency, check existing capabilities and weigh the user
benefit against shipped size, platform support, security updates, licences and
removal cost. The [Office converter removal](docs/implementation/DECISION_LOG.md#2026-12-06--word-materials-use-the-pdf-import)
shows why preserving existing documents matters even after a dependency is gone.

## Contribution terms

By submitting original work, you offer it under the [GNU GPL version 3 or later](LICENSE) (`GPL-3.0-or-later`) and confirm that you have the right to do so. You retain your copyright. Identify the source, licence and any changes for material from others. Keep third-party attributions with their assets and list new dependencies in the [notices](THIRD_PARTY_NOTICES.md). Contact the maintainer at mail@jujies.app.

## Repository privacy maintenance (8 November 2026)

The maintainer's personal author metadata was removed from nine post-release
commits. All existing desktop release tags and their source trees are unchanged.
Published application packages, signatures and update manifests retain their
original hashes. This is repository maintenance, not a new app release.

If your clone predates this maintenance, start from a fresh clone or rebase
unpublished work onto current main. Do not merge the previous history back into
the public repository. Use your GitHub noreply address if you want to keep your
email private.
