# Desktop app and local development

Tafelraum uses Tauri, React, Excalidraw and a local Node service. In a desktop installation, lessons live in the user profile outside the app bundle. Replacing a program and changing a lesson archive are separate operations.

For a local browser checkout, follow the [project README](../../README.md). The native packaging path has been tested on macOS with Apple Silicon. Other platforms require their own runtime and packaging checks. A native test build needs a separate identifier, port and archive. Signing keys and personal configuration stay outside Git.

Room Canvas is the active local presentation path. Public and Colleagues use
the common product source and keep separate desktop identities and updaters.
Release and installation claims refer to the exact artifacts and receipts.
See [channel contract 65](65_DESKTOP_RELEASE_CHANNELS.md) and the
[desktop build guide](../../prototypes/surface-shell-a-b/RELEASE.md).

## Local Mac build cache

When an absolute `CARGO_TARGET_DIR` (or `CARGO_BUILD_TARGET_DIR`) selects the
marked `local-data/native-release-cache-public` cache, Tauri's pre-bundle hook
keeps the regular Public app and the most recently created additional app in
each Mac release bundle directory. The pending build can add one further app.
Copy QA bundles needed for longer acceptance runs to their dedicated output
directory. Busy apps, open updater files and ambiguous package groups are
preserved. Updater archives must contain the same Info.plist as their app.
Debug builds skip retention. The hook only inspects finished Mac bundles.
Run `node --test scripts/native-cache-bundles.test.mjs` for the synthetic
macOS packaging and retention check.

The public source-start test removes its private dependency copy after server shutdown, including failed checks. New macOS source snapshots reclaim idle physical dependency copies with matching package and lockfile metadata after 24 hours. Completed dated Office size probes are eligible after 24 hours when their receipt confirms a size-only test. Sources, reports, shared caches and preview copies remain available.
