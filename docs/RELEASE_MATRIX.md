# Keeping source, desktop packages and updates aligned

New Public packages target macOS Apple Silicon. Windows source and CI remain available.
Follow the [release workflow](RELEASE_WORKFLOW.md) and preserve historical links.

Use the [local Mac development build](DEVELOPMENT_MAC.md) for contributor testing. It has its own identity and never enters a release channel.

## Shared authoring resources

Verify each staged kit against its exact build source with
`node scripts/prepare-agent-kit.mjs --verify-desktop RESOURCES_DIRECTORY`.
Record its material revision and confirm that each packaged server accepts its
own kit and rejects a swapped manifest. See [contract 63](implementation/63_BUNDLED_AGENT_KIT.md).

## Desktop introduction

Public Mac stages only the welcome sample. Verify playback and return to the original board. The tutorial uses simulated chat independently of the optional teacher connection.

## Mac teacher chat

Public Mac, QA lesson chat, personal Mac and Colleagues stage FFmpeg and ffprobe.
The Public builder prepares a fresh TAFELRAUM_LESSON_CHAT_RUNTIME_DIR using the [shared recipe](MAC_BUILD_INPUTS.md). Historical Colleagues builds from 0.1.152 require a supplied clean directory. Both use the pinned
Codex ARM64 npm package and isolated CPython 3.12 file helper. Check the helper
and a cold Playwright install under a synthetic HOME. The app downloads Chromium
through the packaged Playwright CLI on first browser use. Verify the signed
updater independently. Pilot and manual packages omit the teacher host.
`scripts/prepare-chat-ffmpeg.mjs` verifies both source archives by SHA-256 before extraction.
The first build needs access to ffmpeg.org and downloads.sourceforge.net or the pinned
`ffmpeg-9.1.tar.xz` and `lame-3.100.tar.gz` in `local-data/ffmpeg/`. Xcode tools compile
the static LAME encoder library and the restricted FFmpeg subset using
`scripts/build-chat-ffmpeg.sh`. Keep both source archives, the rebuild recipe and
both licence notices together under `runtime/licenses/ffmpeg`. Verify both executables under
`experiments/agent-integration/runtime/media` when signing the app.
The Mac preparation step exercises the packaged Codex sandbox with a synthetic
audio edit, MP3 encoding and decoding through the native listening tool.
Repeat with `RESOURCES/runtime/node scripts/check-chat-ffmpeg.mjs RESOURCES`
from the source root, substituting the staged desktop resources path.
No login or personal archive is required.

## One Public Mac release

Build the ZIP and signed updater from the same clean public commit and version.
Compare their app bundles and confirm the teacher host is disabled on first use.
Test account replacement, logout and denied Room access with synthetic profiles.

New school deployments use the same verified Public ZIP, Mac signing identity
and GitHub updater. Keep the legacy school feed and archives intact. Check
managed-device policy, Room input after updates and the separate migration
of existing school installations before rollout.

## Corresponding updates

| Change | Required work |
| --- | --- |
| Common app/runtime | Relevant regression tests; Mac package acceptance and shared CI checks |
| Version | App `package.json`, root/app entries in `package-lock.json`, Tauri config, own Cargo package in `Cargo.toml`/`Cargo.lock`, versioned release notes. When publishing, update any direct Mac download links to the matching release assets and verify them. |
| Public desktop web resources | Keep both teacher (`index.html`) and Room (`room.html`) entries in the staged web directory. Check with `node --test scripts/desktop-download.test.mjs`. |
| Server/agent/material resource | Shared `stage-desktop-common.mjs`, kit/runtime notices as applicable; verify files in both packaged outputs |
| Platform adapter | Targeted native check and other-platform regression check; document capability differences |
| Storage/import | Saved-data compatibility, Room commands/projection, save/restart and backup implications |
| Installer/updater | First install, preserved archive, orderly exit, actual previous-to-candidate update and rejected bad signature using isolated QA identity |
| User-facing setup/capability | README, first lesson, data guide and platform installation guide as applicable; release notes |
| Shared canvas/Room code used by the hosted demo | Review demo applicability, run its constrained demo/Room checks, then deliberately deploy it or record its older source and the reason for deferral |
| Repository docs or test harness only | Links/content checks or the affected tests; no implicit rebuild/relabel of an unchanged app |

Main may contain newer repository documentation or test-harness corrections than
the latest desktop build. Keep the desktop source commit identifiable. Docs
included in the packaged Agent Kit count as resources, not repository-only
changes; verify the closed kit selection before classifying a follow-up. Preserve
historical migration versions.

`node scripts/check-public-versions.mjs` checks the source version surfaces and
release notes. Its regression checks run in both Mac and Windows CI. Both CI jobs run the
complete shared unit suite. Directory-link tests use Windows junctions; only
file-link subtests may skip after an actual Windows EPERM capability failure,
with the missing coverage reported explicitly. Never skip other assertions in
their parent tests or enable system-wide link privileges just to obtain green tests.

## Acceptance and release set

1. Select/review changes against current public main, preserving unrelated work.
   Check profile, types, tests and synthetic browser flows on Mac/Windows. npm is
   the documented JavaScript workflow; native checks use locked Cargo dependencies.
2. Freeze version/source. The build receipt identifies commit, profile, platform,
   runtime version and hashes. No productive archive, key or private configuration
   enters a package. Use separate QA identities/archives for native/install/update
   tests. State hardware/OS and missing stylus, offline or fresh-machine checks.
3. Official packages use Public identity/key/endpoint, never QA or colleagues.
   Private signing keys stay on the signing host. Verify signatures against the
   embedded public key. Tauri signatures do not establish Apple notarization or
   Windows Authenticode/SmartScreen reputation; state actual signing status.
4. Stage a complete GitHub draft with the following files:

| File | Role |
| --- | --- |
| `download.json` | Existing Mac metadata retained for compatibility |
| `INSTALLATIONSANLEITUNG.txt` | English guide |
| Versioned Mac ZIP | Direct download |
| `Tafelraum-Public.app.tar.gz` and its `.sig` | Signed update |
| `latest-mac.json` | Only `darwin-aarch64`. Called `latest.json` locally and on the Public download server. |
| `latest.json` | Frozen GitHub compatibility response for old installations. Never advance its version. |

Run `node scripts/public-release-set.mjs RELEASE_DIRECTORY VERSION SOURCE_COMMIT`.
It rejects missing or extra platforms, mixed version/source/channel, unsafe filenames,
hash/guide drift and inconsistent updater links/signatures. This complements
cryptographic verification (`verify_update` with platform argument) and actual
install/update tests; it does not replace them.

The manually dispatched Windows packaging check exercises the installer on CI.
It uploads no candidate. Windows has no role in the Public release set.

Bundled Node pins are explicit per platform in `scripts/desktop-node-runtime.json`.
Mac retains the Node22 LTS line compatible with the app's macOS12 minimum;
Windows uses Node24 LTS. These runtime versions are deliberately different, not
separate application source versions. Verify vendor checksums and complete
licences on every pin change. The Mac builder checks the actual Mach-O minimum
against the declared app minimum; Node24's macOS13.5 requirement must not silently
exclude existing Macs. Re-run native/material/save tests after a runtime change.

Verify immutable GitHub assets, the source tag and both live GitHub feeds.
Record the Public receipt and retain rollback artifacts. Track the optional
Beelink page sync and legacy colleagues check separately. A page outage does
not block a Public release. Source push, successful build or draft upload alone is not
release completion.

## Deliberately independent states

Track source commit and actual deployment separately for the hosted read-only
demo, local development previews, installed apps and the Colleagues channel. Do not redeploy them merely because Public advances. For each shared
fix, record applied / not applicable / pending with its target source. Embedded
agent kits and server resources are regenerated as part of both desktop builds;
they must not be updated independently inside an already released package.
