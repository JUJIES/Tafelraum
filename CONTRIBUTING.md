# Contributing to Tafelraum

[Deutsch](CONTRIBUTING.de.md) · [English](CONTRIBUTING.md)

## Share classroom feedback

[Suggest an improvement or report a bug](https://github.com/JUJIES/Tafelraum/issues/new/choose) in English or German. What were you trying to teach? What happened? A short example helps. Use invented content and keep student data, credentials and real lesson archives out of public posts. [Report security issues privately](SECURITY.md).

## Make a change

1. Fork the repository, clone your fork and create a branch from the latest `main`. You can use your GitHub noreply address for commits.
2. Follow the [local setup](README.md#try-it-on-your-computer) in your clone. For a documentation change, check the links and preview the page. If you change a bilingual guide, update both versions.
3. Open a pull request against `JUJIES/Tafelraum` on `main`. Describe the problem, your change, what you tested and any checks still outstanding. Use invented examples in screenshots.

## Work on the app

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
