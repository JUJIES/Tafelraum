# Build Tafelraum Development on Apple Silicon

Use a fresh checkout on an ARM64 Mac. Install Git, Xcode Command Line Tools,
native Node.js 22.18+ with npm and a Rust toolchain for aarch64-apple-darwin.
Tested with Node 22.24.0 and Rust 1.94.0. Allow several GB of space and
network access to public package registries and upstream source archives.

Run from the repository root:

```sh
(cd prototypes/surface-shell-a-b && npm ci)
node scripts/build-development-mac.mjs
```

The last line prints the app path. By default it is
`local-data/development-target/aarch64-apple-darwin/release/bundle/macos/Tafelraum Development.app`.
An explicit CARGO_TARGET_DIR overrides the target directory. The build replaces
the generated desktop-resources and frontend output. Use a separate checkout
for other desktop builds. No installation or release account is needed.

## What runs

The wrapper checks the public profile and prepares fixed, hash-checked Codex
0.180.0 and CPython 3.12.16 downloads in a new temporary directory. The desktop
step stages Node 22.24.0, builds FFmpeg and LAME, stages notices and runs a
synthetic local Codex audio test. The Rust build uses Cargo.lock. Source
archives may be cached under local-data/ffmpeg and local-data/voice.
The wrapper checks the resulting identifier, update policy, bundled Agent Kit,
ad hoc signature and local paths. This reproduces a functional development
app. Vendor binaries are downloaded. Official signatures and byte-for-byte
reproduction of release packages are outside this workflow.

## Try it safely

Open the generated app. Use a disposable lesson. Check the welcome lesson,
the teaching assistant panel and Tafelraum → Open licenses. Restart and check
that your test lesson reopens. The assistant uses its own profile. Live
requests require a separate sign-in or the appropriate API access. First
browser use downloads Chromium. The build needs neither credentials nor a
running Tafelraum installation.

- Identifier `app.jujies.tafelraum.public.development`, loopback port 49326,
  no updater. The normal public app uses port 49318.
- The development archive and lesson-chat profile live under
  `~/Library/Application Support/app.jujies.tafelraum.public.development/`.
  Playwright uses the corresponding Library/Caches directory. The API key
  has a separate Keychain service ending in `.development.openai`.
- Never copy a real archive, account or key into test fixtures. The ordinary
  browser start and default manual desktop build remain separate workflows.

## Packaging checks

Compare the [Mac input plan](MAC_BUILD_INPUTS.md) for both builds. Test
[replacement libraries and fonts](MAC_LIBRARY_CHECKS.md) only on a disposable
copy. Public packages link to the exact source commit in the license folder
and installation guide. Development builds may include local edits.

See [third-party notices](../THIRD_PARTY_NOTICES.md). After dependency changes
review the pinned texts, checksums and source packages together. Run
`node --test scripts/build-development-mac.test.mjs scripts/check-mac-build-paths.test.mjs scripts/prepare-chat-runtime.test.mjs scripts/mac-notices.test.mjs`.

For other Mac packaging pipelines, pass the environment returned by
`macBuildEnv()` from scripts/check-mac-build-paths.mjs to the build. Run
`node scripts/check-mac-build-paths.mjs "/path/to/Tafelraum.app"` before
re-signing any vendor executable. Only exact upstream hashes at approved
paths may contain upstream home paths. The check covers Mach-O files and
the bundled Python source ZIP. Review other resources separately. Never
publish a Development bundle as a Public update.
