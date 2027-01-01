# Public development and releases

This checkout is the shared product source for Public and Colleagues. Run
`node scripts/check-distribution.mjs public` before building or changing the
application. Use a synthetic archive for tests. The historical `public`
profile identifies the common source. Its `remoteCanvas: false` marker records
the absence of Remote Canvas. Room Canvas is the active local presentation path.

`npm start` rebuilds and serves the optimised browser app through the normal local
archive server. For code iteration with Vite reload, use `npm run dev`. Both use
`local-data/public-lessons/`; this does not change installed-app or release state.

Changes here are made on Git branches and reviewed against this repository’s current main branch. Preserve public contributions. Keep private operating tools in the maintainer repository and private integrations such as Lerndeck outside the bundle in the local profile. Personal archives, credentials and release data stay outside the common source.


## Track development and delivery separately

Identify a source change by commit. Track local previews and their test
archives, native installations, frozen packages, the hosted demo and each
published update channel as separate states. A source version or successful
local check establishes only the state it actually tested. Use the exact
package receipt and commit when describing a release or installation.

## Release download contract

Download the Mac app from [GitHub Releases](https://github.com/JUJIES/Tafelraum/releases/latest). Each official package corresponds to a published commit. Track the separate download page independently. Sync it to the latest verified GitHub release when available.
New school deployments use the same Public ZIP and GitHub updater. Preserve the legacy Beelink updater and MDM ZIP for existing installations.
Local builds do not advance these links. See [release workflow](RELEASE_WORKFLOW.md).

### Local release storage

The local build-artifact preview recognizes complete Public Mac and historical dual-platform download descriptors independently of the colleagues' MDM channel. It keeps the two newest public versions, the installed version, and versions at or above the latest evidenced public release. For eligible older versions it removes only payloads whose size and SHA-256 match their manifests. It retains manifests, signatures, instructions and receipts. Incomplete public sets remain available for review. Run cleanup in preview mode before applying it.
