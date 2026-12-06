# Tafelraum release and download workflow

This release contract reflects the shared source workflow as of 2026-12-05. Publishing requires explicit authorization.
An explicit colleagues-update or public-release request includes all corresponding
downloads below. A local build/install never advances a public pointer.

For coordinated Mac/Windows development and Public releases,
follow [the release matrix](RELEASE_MATRIX.md). Both platform artifacts and their matching guides/metadata must pass the
complete release-set checks before advancing the stable feed.

## Shared source and separate delivery channels

| Channel | Source | Distribution |
| --- | --- | --- |
| Colleagues / MDM | Clean shared product commit bound to the locally tested signed bundle | Automatic updater AND manual ZIP on Beelink |
| Public | Clean, published commit of the same product source | Git source/tag + GitHub app/update files AND stable Beelink download page/metadata |

MDM uses the school-specific German guide and existing Beelink updater.
Official Public packages use an English guide and the GitHub updater. Default
source builds use manual updates. Platform support and update identities are
listed in [channel contract 65](implementation/65_DESKTOP_RELEASE_CHANNELS.md).
Mac ZIPs include the app and guide. Windows uses a per-user NSIS installer
and separate guide. Public targets are macOS Apple Silicon and Windows x64.
Ad-hoc Mac signing is not Apple notarization; the Windows installer has no
Authenticode certificate. Intel Mac and Windows ARM are not supported packages.

Stable entry points are the [Colleagues download page](https://updates.jujies.app/tafelraum/download/),
the [Public download page](https://updates.jujies.app/tafelraum-public/download/)
and [Public GitHub releases](https://github.com/JUJIES/Tafelraum/releases/latest).

The corresponding /releases/ pages retain older versioned packages.

Machine-readable channel definitions: scripts/downloads/release-policy.json.
The Mac packager validates the embedded distribution profile, app version,
ARM64 binary and codesign, includes the correct guide, rejects private runtime
files and verifies the extracted ZIP. download.json binds version, edition,
filename, ZIP hash/size, guide hash and the source commit for new shared-source packages.
The Windows receipt and `windows-download.json` bind the x64 installer to the
same version/source, runtime pin, hash and platform guide. The complete-set guard
requires both platform manifests and update targets before publication.

## Colleagues release

1. Freeze a clean commit of the common product source. Build and sign the
   Mac app using `src-tauri/tauri.colleagues-release.conf.json` in the app
   directory. Use the maintainer release tools to produce the MDM ZIP and
   `download.json` bound to that commit.
2. Install and verify that exact signed bundle locally. Keep the installation
   receipt and rollback copy required by WORKING_STATES and desktop protocol09.
3. On an authorized Colleagues update, use the maintainer's Colleagues publisher.
   It requires the updater archive/signature, latest.json, MDM ZIP, download.json
   and guide. It extracts both packages and compares their signed bundle identity
   with the verified local installation. Missing or mismatched files block publication.
4. The Beelink publisher validates hashes and profile/version, installs immutable
   versioned files, then advances latest.json. The download page follows that
   SAME updater manifest, so no separate manual-download latest can drift.
5. Verify the Colleagues updater archive and signature, plus the downloadable MDM ZIP.
   A release is incomplete until both checks pass and the receipt is recorded.

Record the installed app and the published Colleagues package independently.
A personal build with external additions is outside both release inputs.

## Public Git release

1. Review/test the public source and release version. Commit/push the intended
   public source as explicitly authorized, preserving existing public content.
   Build from a clean checkout of that exact published commit.
2. Build Mac ARM64 and Windows x64 from that same clean commit, using their
   official Public configurations and separate Public updater identity. The
   maintainer's Mac builder packages the signed bundle; the manually dispatched
   Windows candidate workflow uploads the unchanged installer and build receipt.
   Assemble and sign the Windows updater on the signing host, then validate the
   complete two-platform set as described in [the release matrix](RELEASE_MATRIX.md).
   Verify the Public identity in the binary and receipt before assembling the release.
3. The maintainer's scripts/publish-public-desktop.mjs SOURCE RELEASE_DIRECTORY
   performs a read-only preflight. Add --publish only on an authorized release.
   It checks the published main commit and stages a GitHub draft release.
4. Upload both platform downloads, guides, manifests, updater files/signatures
   and one Tauri latest.json containing both platform targets. Existing assets are
   immutable: a retry must match their GitHub SHA-256 digests and source commit.
   Publish the GitHub release, then publish small metadata/guides on Beelink.
   Public binary downloads use GitHub; historical Beelink binary links redirect
   to the matching GitHub asset.
5. Verify both public downloads, guides, hashes, signatures and source commit,
   plus the platform choices on the stable download page. Record publication
   receipts and confirm that the colleagues channel has not changed.
   Neither a source push alone nor a successful app build completes this flow.

Official server/colleagues publishers remain in the maintainer workspace;
public users need neither Beelink access nor signing credentials. Public source
can contain uncommitted development work; it must not leak into a tagged app.
Bump the release version for changed app bytes. A docs-only commit need not
silently republish an unchanged app; identify the current source release clearly.

## Server and recovery

scripts/beelink/Publish-TafelraumRelease.ps1 serves only the two Tafelraum
channels. It validates staged files, rejects different bytes under an existing
version and rejects a downgrade of latest. It never writes lesson archives.
The existing update HTTP service remains read-only; no upload endpoint or
directory browsing is exposed.

scripts/beelink/Deploy-TafelraumDownloads.ps1 installs the static download pages
and publisher. Changing those pages does not advance either version pointer.
The pages use a fresh manifest request and refuse mismatched editions/versions.

If publication stops between GitHub and Beelink, report it as incomplete and
resume the same verified version. Do not invent another version or overwrite
different files to hide the partial state. Preserve successful asset uploads.
Each channel's completion requires a download-publication-proof.json receipt.

## Historical initial activation

The initial MDM download reuses the already released 0.1.90 app unchanged; its
ZIP now includes the MDM guide. It does not publish the locally installed0.1.92.
The initial Public download is0.1.88, from published public Git commit
e9db7f8a562bebdeb8a210a58dddee67463e1ac0. Separate local agent/Room changes are not
part of that published Git version. Receipts live under output/download-workflow/
and output/public-desktop-first/ on the maintainer machine.


Official public channel rules and native identity: [contract65](implementation/65_DESKTOP_RELEASE_CHANNELS.md).
The maintainer uses scripts/build-public-release.mjs SOURCE NEW_RELEASE_DIRECTORY
for a clean signed build, then scripts/publish-public-desktop.mjs for publication.
Public download counts come from GitHub asset statistics; Beelink logs cover only
origin traffic and cannot count all cache hits. In the maintainer checkout,
`node scripts/download-stats.mjs 14` combines GitHub counts and private aggregates.
Counts include retries, tests and updates. They do not measure unique users or
installations. Origin logs omit client IPs and headers and rotate daily or by size.
Daily summaries persist for up to a year. GitHub increments are sampled every six hours.


### Redirect-aware colleagues verification (2026-11-03)

The existing MDM binary URLs with a version query may return a canonical302
redirect. Download verification must follow HTTPS redirects and hash/verify the
final bytes. The maintainer publisher now uses curl with `-L`; a302 response body
is not a package and must never be reported as an artifact mismatch. Failed or
incomplete transfers still block completion. Do not overwrite a published version
to repair a verification-client error. The signed package and channel stay unchanged.
