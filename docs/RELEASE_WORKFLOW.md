# Tafelraum release and download workflow

New Mac packages for individuals, colleagues and school deployment use one
Public release. Publishing, installation and data migration each require
explicit authorization. Never advance the legacy school feed for a new build.

For Public Mac releases follow [the release matrix](RELEASE_MATRIX.md).
The shared GitHub endpoint was retired on 2026-12-30. Users of earlier Public
Mac versions through 0.1.98 must install the first new Mac build manually.
Keep the [compatibility response](implementation/65_DESKTOP_RELEASE_CHANNELS.md#release-integrity)
in every future GitHub release.

Use the [local Mac development build](DEVELOPMENT_MAC.md) for contributor testing. It has its own identity and never enters a release channel.

## One Mac package and legacy installations

| Channel | Source | Distribution |
| --- | --- | --- |
| Existing school installations | Historical signed school bundle | Preserve Beelink feed and downloads |
| Public | Clean, published commit of the same product source | GitHub tag, release files and updater. The separate Beelink download page can follow later. |

New school deployments use the same Public ZIP and its German school notes.
Official Public packages use an English guide and the GitHub updater. Default
source builds use manual updates. Platform support and update identities are
listed in [channel contract 65](implementation/65_DESKTOP_RELEASE_CHANNELS.md).
Mac ZIPs include the app and guide. Public targets Apple Silicon with a pinned self-signed
identity and no Apple notarization. Windows remains available in source.

Direct new users and schools to [GitHub Releases](https://github.com/JUJIES/Tafelraum/releases/latest) for the Mac ZIP. [Earlier releases](https://github.com/JUJIES/Tafelraum/releases) remain available.

For maintenance, verify the [existing Public landing page](https://updates.jujies.app/tafelraum-public/download/) and the [legacy school download](https://updates.jujies.app/tafelraum/download/) separately. Keep the legacy service available for the one-time transition.

Machine-readable channel definitions: scripts/downloads/release-policy.json.
The Mac packager validates the embedded distribution profile, app version,
ARM64 binary and codesign, includes the correct guide, rejects private runtime
files and verifies the extracted ZIP. download.json binds version, edition,
filename, ZIP hash/size, guide hash and the source commit for new shared-source packages.
The Public validator requires exactly the signed Mac target.

## School deployment

Use the approved Public ZIP unchanged, with the same SHA-256, GitHub updater
and app identity. Check school policy and test the download on a managed Mac.
Test two successive builds with the same certificate and identifier. After one
initial grant, verify Room pen and touch without another Input Monitoring
prompt, with the mouse still at the desk. Keep evidence of the result.

Existing Tafelraum.app installations share an identifier with personal builds.
Keep their apps and data intact. A channel switch needs a separately approved
migration, including a test with an existing Public archive. Never infer the
owner from the old identifier. Use the same ZIP for new personal deployments. Keep the old personal installation until its migration is approved and verified.

## Teacher-facing release notes

The coding agent preparing the version writes the notes without asking the
maintainer for copy. Run this step before the source commit, and repeat if
the candidate changes. The signed build and publisher only read frozen files.

1. Identify the last published Public Mac release and verify its source
   commit against the release record. Review `git log --oneline BASE..HEAD`
   and `git diff BASE` from that commit, including the intended pending changes.
   Check relevant decision entries and tests against the actual code. Ignore
   unmerged work, reverted changes, CI chores and private operational details.
2. Summarize the result in typically one to three short German bullets for
   teachers. Explain what they can do, what works better or what action they
   need to take. Mention stability or speed only when supported by evidence.
   Keep essential migration instructions. Never paste commit titles.
3. Set the target version's array in `prototypes/surface-shell-a-b/release-notes.json`
   and translate each bullet into `src/i18n/en.json` in the same app directory.
   Replace the candidate entry on reruns, preserve published entries and
   exclude experiments. Use numeric versions only for real release candidates.
4. Run `node scripts/check-public-versions.mjs` and review the diff before
   freezing. The same array supplies GitHub, updater and the offline
   **Settings → About Tafelraum → What’s new** view. The view starts at 1.0.0
   and ends at the bundled version. Earlier editions had separate channels.

## Public Git release

1. Generate the [teacher-facing notes](#teacher-facing-release-notes).
   Review/test the public source and release version. Commit/push the intended
   public source as explicitly authorized, preserving existing public content.
   Build from a clean checkout of that exact published commit.
2. Record the [Mac input plan](MAC_BUILD_INPUTS.md) and review
   [media provenance](../ASSET_PROVENANCE.md) and [library checks](MAC_LIBRARY_CHECKS.md).
   Build Mac ARM64 with the Public configuration and pinned lesson chat runtime.
   Verify the Public identity, signed update and isolated account as described
   in [the release matrix](RELEASE_MATRIX.md).
3. The maintainer's `scripts/publish-public-desktop.mjs SOURCE COMMIT RELEASE_DIRECTORY`
   performs a read-only preflight. Add --publish only on an authorized release.
   It checks the published main commit and stages a GitHub draft release.
4. Upload the Mac ZIP, guide, download manifest, updater and signature,
   the Mac manifest as `latest-mac.json` and the frozen response as `latest.json`. Existing assets are
   immutable: a retry must match their GitHub SHA-256 digests and source commit.
   Publish on GitHub. Verify the latest tag, all seven public downloads and
   both stable GitHub feeds. A cached redirect may briefly return the old
   version. Retry verification with the same files if needed.
5. Check the exact source ZIP link on GitHub.
   Match the full commit to the source links in the guide, update notes and
   the app's license folder. Download and rebuild that source before declaring
   the package verified. Use the same commit throughout, never a moving branch.
   The publisher records GitHub success in `publication-proof.json`.
   Public release and update checks work without SSH, Tailscale or Beelink.

### Separate Public download page

Keep the existing page and historical redirects. Run the same command with
`--sync-page` instead of `--publish` to refresh it from the exact signed package
of the current GitHub release. This checks the published tag, digests and feeds
again, then transfers only the guide and two metadata files. It cannot publish
a GitHub release. Verify the page and its source ZIP link and record
`download-publication-proof.json`. Check the legacy school feed independently.
If Beelink is offline the page can lag behind. Link to GitHub Releases until
the sync succeeds.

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

Track GitHub publication and page sync separately. A failed page sync leaves
the GitHub release intact. Retry the sync only for the current release.
Preserve existing bytes, previous download links and the legacy MDM channel.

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
