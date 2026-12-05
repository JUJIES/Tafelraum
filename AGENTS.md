# Working on Tafelraum

This repository is the shared product source for Public and Colleagues.
Start with `node scripts/check-distribution.mjs public` and the
[working states](docs/WORKING_STATES.md). State the source commit, target,
synthetic test archive and delivery scope. Use the same feature source for both
channels. Keep private integrations in external personal build copies.

For Tafelraum explanatory videos and tutorials use the local [HTML explanation workflow](docs/agent-video/README.md) with the teaching material and interactive HTML skills. No dependency on a separate video project, no automatic MP4 export. The source and the packaged workflow use the same tools.

Use the local teacher canvas, lesson archive, Room Canvas and agent kit as the shared product model. Preserve saved lessons and older snapshots. Keep the public edition independent of private services, credentials and release tooling. Scope tests to a synthetic archive. Never ask contributors for real lesson data to reproduce an issue.

Start with the [README](README.md) and [contributing guide](CONTRIBUTING.md). For UI changes read the [style guide](docs/design/00_UI_UX_STYLEGUIDE.md) and the relevant brief. For materials and canvas preparation use the repository-local skills. Test through the normal entry point and update the relevant guide when behaviour changes.

Use [the current architecture](docs/ARCHITECTURE.md) for runtime ownership and
the teacher/Room/archive/agent boundaries. User-facing storage and backup rules
are in [Data, privacy and backups](docs/DATA_AND_PRIVACY.md). Historical concept
documents do not override current local storage or delivery contracts.

Write public guides, README files and GitHub-facing instructions in English. Keep commands, identifiers and paths exact. Preserve upstream licence notices and the intended language of classroom examples. Label links to German technical records so readers can identify their language before opening them.


## Release completion includes the corresponding app download

Before a release, read [the release workflow](docs/RELEASE_WORKFLOW.md) and
scripts/downloads/release-policy.json. Public releases bind their clean,
published Git commit/tag to the Public app package, GitHub release and public
Beelink download, with the English guide. A source push alone does not complete
a desktop release. The colleagues updater and MDM download belong to the
separate Colleagues channel. A Public package requires its own channel identity.
Report an explicitly omitted delivery step as pending. A local build does not
authorize publishing. Official publisher tools run from the maintainer workspace.

Before app/version/resource/installer changes also read
[the Mac/Windows release matrix](docs/RELEASE_MATRIX.md). Both public packages
must bind to the same app-release version and exact source commit. Never replace
the shared updater manifest with a single-platform manifest. Source-only docs
publication does not silently rebuild desktop artifacts.


## Official desktop delivery channels

Read [channel contract 65](docs/implementation/65_DESKTOP_RELEASE_CHANNELS.md)
before desktop builds, updates or download operations. Official Public packages
use GitHub updates. Colleagues use the existing Beelink updater and MDM ZIP.
Each channel retains its app identity, loopback origin, data location and
signing key. Default source builds use manual updates. Any archive migration
requires a deliberate choice. See the [release matrix](docs/RELEASE_MATRIX.md)
and [Windows QA](docs/WINDOWS_QA.md) for recording acceptance and coverage.

## Release evidence and download statistics

The documented Public 0.1.92 release bound Mac Apple Silicon and Windows x64
to commit `c370dbba60a3d14989a41bc572e0d9caa9934b15` and one signed update
manifest. Treat this as a historical receipt. Verify the actual release
commit, tag and receipts before delivery. Record the deployed state of each
channel, the installed app and the hosted demo separately.

In the maintainer checkout, `node scripts/download-stats.mjs 14` reports fresh
GitHub asset counts and private Beelink aggregates. Raw origin logs omit client
IP/headers, rotate daily/by size and are bounded; daily summaries persist up to
one year. GitHub increments are sampled every six hours. Counts include tests,
retries and updates; never present them as unique users or installations.
Public source users need no Beelink access.
