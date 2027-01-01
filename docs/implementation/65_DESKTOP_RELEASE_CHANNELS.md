# Desktop release channels and download operations

The source is shared by Public and Colleagues as of 2026-12-05. Both channels
build the same product features for each supported platform. Channel identity
selects local data and native capabilities. The build also sets the update
policy. Source commits, signed artifacts and deployments have separate evidence.

## Decision · 2026-12-30

New school, personal and individual installations share the same Public Mac ARM64 ZIP,
GitHub updater and pinned self-signed Mac identity. Preserve the old school
feed for existing clients. Signer continuity does not transfer permissions
between app identifiers. See the [release workflow](../RELEASE_WORKFLOW.md). Keep historical manifests and Windows
source separate from the new release set. The optional teacher host shares the
Mac implementation. Its native operations require the approved teacher window
and the exact delivery origin. Public uses its own archive, account profile,
website Keychain services and browser cache. Default manual builds omit the host. The [development build](../DEVELOPMENT_MAC.md) enables it with separate storage and credentials.

## Fixed boundaries

| Build | Identity and local port | Delivery |
| --- | --- | --- |
| Local Development Mac ARM64 | `app.jujies.tafelraum.public.development`, 49326 | Local only, no updater |
| Default source desktop build | `app.jujies.tafelraum.public`, 49318 | Manual updates |
| Official Public Mac ARM64 | `app.jujies.tafelraum.public`, 49318 | GitHub updater using `tauri.public-release.conf.json` |
| Legacy Colleagues Mac ARM64 / MDM | `app.jujies.tafelraum`, 49317 | Existing Beelink updater using `tauri.colleagues-release.conf.json` |
| Legacy personal Mac ARM64 | `app.jujies.tafelraum`, 49317 | Local bundle replacement |

`distribution/desktop-channels.json` binds each official lane to its identifier,
loopback port, HTTPS endpoint and verification key. The historical catalog key
`personal` identifies the Colleagues lane. It also appears in older personal
build evidence. Current shared builds retain the `public` source profile.
The native host validates the effective Tauri configuration and its local
window capabilities at startup. Native overview IPC supplies both channel
identity and whether updates are enabled. Browser source use remains
`npm start` with manual source updates.

Feedback belongs to the teacher window (`main`). Keep `allow-open-feedback-email`
out of the shared Room capability. Public Mac uses `capabilities/teacher-feedback.json`
for the Public and local development origins. Each explicit Tauri override appends
a separate feedback capability for its own loopback URLs after the shared and
optional teacher AI capabilities. Check the same scope in `desktop-release-config.mjs`
and `desktop_release.rs`. The native command also verifies the calling window
before opening a draft in the system mail application.

Each identity retains its archive, browser drafts, credentials and service
configuration. On supported Mac desktop builds, the approved sentence and translation
checks use the Keychain entry for that identity. Public 0.1.88 used the older
identity. Its migration guide records the deliberate move required for archives
created by that build.

The historical personal Mac override uses `plugins.tafelraum-personal: {updates:false}`
with no updater configuration or update artifacts. The app keeps the Colleagues
origin and Keychain selection. Startup and manual checks are gated by the same
native policy, and the settings entry shows only the version. The embedded
delivery record carries `updatesEnabled: false`, and the official package
checks reject it. External Finder or MDM replacement remains possible.

## Release integrity

The resource build writes desktop-release.json from the same Tauri config used
for compilation. It records profile, channel, identity, version and source commit;
the signed bundle and ZIP packager validate it. Official public releases require
a clean published commit, exact source tag, separate signing key, ZIP/guide,
updater archive/signature, download.json and both GitHub feed files. Secrets stay in
the maintainer's external encrypted key file and macOS Keychain, never Git.

New Public Macs check `releases/latest/download/latest-mac.json`. The local
release directory and Public download server still call this file `latest.json`.

On GitHub only, `releases/latest/download/latest.json` stays frozen at 0.1.89
using the original signed Mac artifact URL and signature in Tauri's single-target
response format. All released Windows builds (0.1.92–0.1.98) are newer.
Every previous auto-updating Mac is at least 0.1.89. Tauri 2.12.0 resolves
the target even when no update is due. Removing this response, adding a
platform map or advancing its version could break old clients. Preserve it
in every new latest release. Existing Mac users need one manual upgrade.

GitHub Releases alone serves Public downloads and updates. The optional page
sync runs independently after publication. Beelink holds stable landing pages,
small manifests/guides and fixed redirects for historical public file links.
Public links must identify the exact repository/tag/filename: no open redirects.
Keep the legacy colleagues updater and MDM download at their existing Beelink
addresses. Only the Public feed advances for new Mac releases. A local installation has its own receipt.

Both official channels share startup/background checks, confirmation, signature
verification, presentation deferral and the canonical flush-before-install path.
Do not implement a second installer or bypass a failed save. An unavailable
update server leaves the app usable. Channel changes require a separate installation and deliberate data migration.

## Operational protection and statistics

Download service exposes only a dedicated artifact root with GET/HEAD, directory
listing disabled, loopback listener, no public admin/upload API and hidden staging
paths. Logs are size/age bounded; private reports aggregate bytes, status codes
and package requests. Origin bytes are not total visitor bytes when Cloudflare
serves cached files. GitHub asset download_count is a separate source, not a count
of unique people or successful installations. HEAD/latest polling and our release
verification are not user installations.

Cloudflare rules must be limited to the update hostname and tolerate school NAT,
resumes and retries. Never put a browser CAPTCHA in front of native updater URLs.
Audit actual rule activation separately; unavailable dashboard access is not an
active rate limiter. Emergency binary-download pause must retain manifests/pages
and must not alter other products hosted on the same service.

## Checks

- desktop-release-config.test.mjs: manual/official builds, wrong key/URL/identity.
- Rust desktop_release tests: same native channel boundaries.
- desktop-update-channels-browser-test.mjs: official, personal, manual and update
  QA controls, once-per-version hints and presentation deferral in Chromium/WebKit.
- Clean official public build: native overview, separate origin/archive, signed
  package and real update from a disposable previous-version probe.
- After publication: exact Git commit/tag, asset digests, HTTPS ZIP/update/signature,
  stable GitHub feeds. Verify the separate download page and colleagues manifest
  independently when the server is available.

[Release workflow](../RELEASE_WORKFLOW.md) remains the delivery checklist.

## Historical records

The channel decision of 2026-11-02 still used separate Public and full product
profiles. The full profile used the existing Colleagues identity and Beelink
updater. The shared source workflow keeps that delivery identity.

### Native dependency checks · 2026-12-01

At that checkpoint both source editions used tauri-plugin-updater 2.14.1 and zip 9.9.0 in the Windows updater dependency graph. The Windows print adapter uses the same WebView2 and windows-core versions as the Tauri runtime. CI audits the committed Cargo.lock against RustSec on pushes and pull requests. The local macOS native tests cover channel configuration and persistence acknowledgement. Windows installer, update, rollback and print acceptance still use the native Windows release workflow.

The public source pins the JavaScript API at 2.13.0 and the Tauri CLI at 2.13.1 for the locked Tauri runtime 2.13.1. The CLI enforces matching API/runtime minor versions before the native build. The dialog and filesystem plugins require Rust 1.94 or newer.

### Persönlicher Unterrichtsassistent

Mit explizitem Runtime-Eingang kann der persönliche Mac-Build den
optionalen Stundenchat-Dienst bündeln. Das Paket behält Bundle-ID, Port
und deaktivierte Updates der persönlichen Auslieferung. Der Reiter ist in diesem Build sofort sichtbar.
Der ChatGPT-Schalter verbindet und trennt das Konto. Der vorhandene Desktop-Server besitzt
Archiv und Canvas-Verbindung. Der separate QA-Kanal verwendet weiterhin
synthetische Archive. Siehe [Stundenchat-Integration](../../experiments/agent-integration/LESSON_CHAT.md).
