# Script catalogue

For coordinated Mac/Windows artifacts, `public-release-set.mjs RELEASE_DIRECTORY
VERSION SOURCE_COMMIT` verifies the complete set, source/version agreement,
hashes, both updater targets and separate guides. It does not sign, install or
publish. See [release matrix](../docs/RELEASE_MATRIX.md).

Run these scripts from the repository root unless a command specifies the app directory. Use a synthetic lesson archive when testing.

| Task | Tool and effect |
| --- | --- |
| Images and speech | [Media guide](../docs/agent-examples/MEDIEN.md) and [optional speech CLI](lesson-speech.mjs). Local preview by default. |
| Mac lesson-chat media | [Build and sandbox checks](../docs/RELEASE_MATRIX.md#mac-chat-previews) for the bundled FFmpeg and ffprobe commands. |
| HTML explanations | [create-explanation.mjs](create-explanation.mjs) creates a new local package from a scene script and optional local speech. [Guide](../docs/agent-video/README.md). Run `npm run test:browser:explanation` in the app directory for Chromium and WebKit. |
| Verify the public edition | `node scripts/check-distribution.mjs public` checks the shared profile, native updater configuration and private file exclusions. In a Git checkout it also checks indexed paths and source content. |
| Test the app | From the app directory, run the [unit and browser checks](BROWSER_TESTS.md). |
| Check third-party evidence | [Source hashes](check-source-distribution.mjs), [PDF notices](check-pdf-license-notices.mjs), [web fonts and notices](check-web-license-notices.mjs), [project licence](check-project-license.mjs). The [inventory tool](audit-dependency-licenses.mjs) writes a report from installed dependencies and lockfiles. |
| Check a local agent workflow | Run `npm run test:agent-onboarding` from the app directory. The test supplies its own archive and uses real local commands and browser windows. |
| Organise a lesson or prepare its canvas | [Lesson commands](tafelraum-unterricht.mjs) and [canvas commands](tafelraum-canvas-agent.mjs). Specify the running app URL and confirm the target archive or teacher session. These tools can change the selected lesson. |
| Validate or install HTML material | [Package checker](check-interactive-material.mjs) and [additive installer](install-interactive-material.mjs). Checking a package does not install it. Use `--require-print` for printable worksheets. |
| Diagnose or back up an archive | [Archive doctor](archive-doctor.mjs), [create backup](create-archive-backup.mjs), [verify backup](verify-archive-backup.mjs), [prune backups](prune-archive-backups.mjs). Specify the intended data target. Backup creation writes files and can trigger retention at the configured destination. |
| Freeze or prune build outputs | [Source snapshot](snapshot-build-source.mjs) writes under `output/`. [Build retention](prune-build-artifacts.mjs) previews the selection by default; `--apply` removes eligible artifacts. Do not reinstall dependencies into a snapshot that links them. |
| Prepare runtime notices | [Runtime notices](prepare-runtime-notices.mjs) checks generated desktop resources and writes the complete Node licence into the build destination. |
| Check optional components | [document image QA](document-image-qa.mjs) and [mobile capture QA](mobile-capture-qa.mjs) need their documented runtimes or configuration. They are outside the basic browser setup. |
| Inspect a font source | [Liberation source check](verify-liberation-source.py) uses Python and fontTools; the normal app startup does not need it. |

The public [preview build](../preview/README.md) has its own read-only hosting procedure. Interface language, settings and neutral button states have dedicated npm checks (`test:ui-language`, `test:ui-settings`, `test:button-states`). See the [source distribution guide](../SOURCE_DISTRIBUTION.md) for the distinction between source and packaged runtime evidence.



### Use the optional speech CLI

The OpenAI provider uses `gpt-realtime-2.1` through the Realtime API.
Choose a supported [Realtime voice](../docs/agent-examples/MEDIEN.md#media-tools-in-the-tafelraum-assistant). ElevenLabs still takes its provider voice ID. Preview
locally by omitting `--send`. With `--send`, each scene is sent once and
saved as a numbered 24 kHz mono PCM16 WAV. If the CLI reports scene numbers
in `transcriptReview`, listen to those WAVs before using them. The model
transcript can differ from what the audio actually says.

### Test local Room clips and ink

Run `node scripts/room-clip-edit-browser-test.mjs` from the repository root.
It starts a disposable archive in Chromium and checks that Room and its preview
follow an active clip during a drag, restore its geometry after undo or resize
cancellation, and keep both canvases mounted. From the app directory,
`npm run test:browser:clips` also covers keyboard selection, persistence,
teacher-camera independence, clip-bound gestures and Room startup recovery.
`npm run test:live` covers incremental pen updates and bounds extreme marker
geometry.

### Test Room display switching on macOS

Run `npm run test:room-displays` in the prototype directory to check how the Room host, window and display adapter handle display changes. From the repository root, `bash scripts/room-display-probe/build.sh` builds the standalone native probe for testing on a physical hub. See the [Room display test protocol](../docs/implementation/22_NATIVE_APP_UPDATE_0_1_20_ROOM_CANVAS.md#room-am-mac-hub) for the setup and acceptance steps.
