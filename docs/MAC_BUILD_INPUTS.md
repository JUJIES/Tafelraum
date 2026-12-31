# Inspect the Mac product build before signing

Use Node.js 22.18+ at the root of a fresh checkout. These commands read the
source tree, validate both delivery configurations in memory and print a JSON
plan. They do not download dependencies, run Tauri, read signing credentials
or activate an updater.

```sh
git rev-parse HEAD
git status --porcelain
node scripts/check-distribution.mjs public
node scripts/mac-build-inputs.mjs
node --test scripts/mac-build-inputs.test.mjs scripts/desktop-release-config.test.mjs
```

Record the full commit alongside the output. A nonempty status means the plan
describes the working tree. For a release, repeat in a fresh checkout of
the exact published commit. An empty status alone misses ignored build inputs.
Compare the version, Agent Kit revision and SHA-256 values between checkouts.
The hashes identify selected locks, configuration and recipes. The commit
identifies the rest of the product source.

## What Tauri consumes

Both builds use the app in `prototypes/surface-shell-a-b`. Install with
`npm ci` there. The local Tauri CLI builds the `app` bundle for
`aarch64-apple-darwin` using the checked-in Cargo manifest and lock.
It loads `src-tauri/tauri.conf.json`, the `tauri.macos.conf.json` platform
hook and the selected delivery overlay.

| Input | Public | Development |
| --- | --- | --- |
| Overlay under src-tauri | tauri.public-release.conf.json | tauri.macos-development.conf.json |
| App identifier | app.jujies.tafelraum.public | app.jujies.tafelraum.public.development |
| Loopback port | 49318 | 49326 |
| Updater | Public key and GitHub endpoint from the channel catalog | Off |
| Signing | External release identity and updater credentials | Local ad hoc |

Use the [Development wrapper](DEVELOPMENT_MAC.md) for a runnable test.
It consumes the inspected target, bundle list and Development overlay,
passes Cargo `--locked` and remaps build paths. The Public plan is descriptive.
The external builder supplies its signing identity during bundling. No unsigned
Public app is required for this comparison.

## Shared inputs and checks

1. The build host supplies a fresh absolute `TAFELRAUM_LESSON_CHAT_RUNTIME_DIR`.
   [prepare-chat-runtime.mjs](../scripts/prepare-chat-runtime.mjs) provides the
   public recipe for the Codex ARM64 package and isolated CPython helper.
   Use this recipe for both builds to fix the archive hashes and file selection.
2. Tauri invokes `npm run prepare:desktop`. The app's
   [resource script](../prototypes/surface-shell-a-b/scripts/prepare-desktop-resources.sh)
   builds the web app, stages resources and installs the pinned Node runtime.
   [Common staging](../scripts/stage-desktop-common.mjs) selects the server,
   web assets, Agent Kit and lesson content. The plan calls the same
   `desktopContent` function. Both Mac identities use the welcome lesson,
   teacher host and bundled helper. The host stages the media tools and notices.
3. Before release signing, verify the staged Agent Kit against this checkout,
   exercise the bundled media tools with synthetic data and follow the
   [build path checks](DEVELOPMENT_MAC.md#packaging-checks). Record the
   toolchain versions and actual runtime hashes alongside the plan.

An externally supplied runtime can use a different Python ZIP layout or vendor
build despite matching version strings. Compare its actual files before
claiming identical runtime inputs. The plan cannot attest to an external
builder's environment, command flags, runtime bytes, signatures or final ZIP.
Follow the [release matrix](RELEASE_MATRIX.md) and
[release workflow](RELEASE_WORKFLOW.md) for separate package evidence.
