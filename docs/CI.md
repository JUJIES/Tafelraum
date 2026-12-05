# Public source CI

| Event | Checks |
| --- | --- |
| Push to a development branch | Public profile and version guards, production web build with app type checks, presentation type checks and the complete Node test suite on Ubuntu. |
| Pull request, push to `main`, tag push, or manual CI run | The source checks plus the mobile capture relay tests, npm and Cargo dependency audits, five Ubuntu browser groups and the macOS and Windows source checks. |

The browser groups take their commands from the app's `test:browser` npm
script. Add core browser checks to that script to include them in CI. If a
named group boundary is removed or moved out of order, update the planner in the
same change. Each group runs its checks sequentially on its own runner with
locked dependencies, Playwright Chromium and WebKit, and synthetic archives.
This isolates fixed ports, browser profiles and report paths across groups.
A failed group leaves the other groups running. Failure diagnostics are kept
for seven days.

The macOS and Windows jobs still run the complete Node suite, including its
platform-specific tests, and exercise `npm start`, saving, server restart and
Room in Chromium. The macOS runner also verifies that Playwright WebKit can
launch. The full browser regression suite runs on Ubuntu. For a local
macOS browser regression, use the commands in [Browser tests](../scripts/BROWSER_TESTS.md).

To start a Windows installer candidate, select **Actions → Windows release
candidate → Run workflow** and choose the intended source ref. The job still
checks the compiled native delivery context and the installed Agent Kit before
uploading the unsigned installer and its receipt. Follow the
[release matrix](RELEASE_MATRIX.md) for signing and release acceptance.

Workflow sources: [CI](../.github/workflows/ci.yml) and
[Windows release candidate](../.github/workflows/windows-package.yml).
