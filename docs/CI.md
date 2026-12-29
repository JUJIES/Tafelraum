# Public source CI

| Event | Checks |
| --- | --- |
| Push to a development branch | Public profile and version guards, production web build with app type checks, presentation type checks and the complete Node test suite on Ubuntu. |
| Pull request, push to `main`, tag push, or manual CI run | The source checks plus the mobile capture relay tests, npm and Cargo dependency audits, four Ubuntu browser groups and the macOS and Windows source checks. |

The Node suite also uses Chromium for offline reference materials and preview
generation. All three source jobs install the locked Playwright browser before
`npm test`. The offline state-transfer test additionally requires a working
Chromium sandbox. Ubuntu uses the runner's installed Chrome for this test
(`TAFELRAUM_REFERENCE_BROWSER=chrome`) because AppArmor blocks the downloaded
headless shell from creating user namespaces. Keep the sandbox enabled.

The browser groups take their commands from the app's `test:browser` npm
script. Add each core check there once. Run `node scripts/check-browser-plan.mjs`
at the root to preview the same plan and detect duplicates. If a
named group boundary or macOS check is removed, update the planner in the
same change. Groups run in parallel, with their checks sequential on each runner and
locked dependencies, Playwright Chromium and WebKit, and synthetic archives.
This isolates fixed ports, browser profiles and report paths across groups.
A failed group leaves the other groups running. Failure diagnostics are kept
for seven days.

The macOS and Windows jobs still run the complete Node suite, including its
platform-specific tests, and exercise `npm start`, saving, server restart and
Room in Chromium. The same macOS job also runs both engines for Canvas formatting
and Room input. A separate step on that job runs the native display selection
tests and the simulated Room host transitions in Chromium. Physical display
and adapter acceptance is separate. Archive navigation, HTML state, hardening,
developer startup, agent onboarding and UI checks run in the Ubuntu groups.
The HTML and hardening group also checks Room presentation and video playback in
Chromium. It exercises sentence approval, native settings invocation and sandbox
document changes in Chromium and WebKit. It uses a simulated native bridge, a
synthetic credential on the private pipe and a stub provider. The Node suite
continues to cover the provider and approval contracts.
The startup group stages the Public welcome tutorial and checks isolation, chapter changes and return to the teacher in Chromium and WebKit.
The startup group uses its clean build to start the staged desktop server on
loopback and check both HTML entries. It compares PDF decoder bytes in the
staged app, development server and production preview against the installed package.
The [offline agent integration suite](../experiments/agent-integration/README.md#offline-integration-tests)
uses a separately provisioned Mac runtime and runs outside the public CI jobs.

For local commands, see [Browser tests](../scripts/BROWSER_TESTS.md).

To start a Windows installer candidate, select **Actions → Windows release
candidate → Run workflow** and choose the intended source ref. The job still
checks the compiled native delivery context and the installed Agent Kit before
uploading the unsigned installer and its receipt. Follow the
[release matrix](RELEASE_MATRIX.md) for signing and release acceptance.

Workflow sources: [CI](../.github/workflows/ci.yml) and
[Windows release candidate](../.github/workflows/windows-package.yml).
