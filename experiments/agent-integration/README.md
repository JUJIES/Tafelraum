# Tafelraum agent integration experiment

Local source preview with independent conversations. Use a disposable synthetic archive.
The ordinary teacher view enables the lesson chat when the experimental
loopback host marks its page. The Room entry point and standard launchers
use their usual surfaces. [Interface brief and decisions](LESSON_CHAT.md)

## Run the preview

Tested on macOS ARM64 with Node 22.18. Run from the repository root.

```sh
npm --prefix prototypes/surface-shell-a-b ci
npm --prefix prototypes/surface-shell-a-b run build
node scripts/prepare-agent-kit.mjs prototypes/surface-shell-a-b/agent-kit
npm install --prefix local-data/agent-experiment/runtime --save-exact @openai/codex@0.174.0
node experiments/agent-integration/start.mjs
```

Open [the teacher preview](http://127.0.0.1:18746/), then use the chat
edge at the right side of the teacher view. Send **Erstelle ein Arbeitsblatt und platziere es auf
dem Canvas.** Then ask for a sentence starter in task 2. The
first version and its saved input stay on the canvas. The new version has
its own material ID. Both solutions are in the lesson's material archive.
Other prompts get a short explanation of the available demonstration.
The test endpoint runs in-process, and the standalone Codex App Server runs
as a child process with a fresh home and private stdin/stdout.

Stop with Ctrl+C in the terminal that launched it. The startup line gives the
teacher address, profile name, process ID and report directory. The same port
and mode reopen the last synthetic profile under `local-data/agent-experiment/`.
Use `--fresh` for a new profile, `--resume profile-XXXXXX` for a particular
profile created with this launcher, and `TAFELRAUM_EXPERIMENT_PORT` for a
separate port.
The built app uses the normal archive server. Its interactive frame policy
also applies in the experimental preview. The room surface has no assistant
panel. Source fixtures are synthetic and the external packages are snapshotted
into each run.

## Checks

With a fresh preview running, use:

```sh
node experiments/agent-integration/check.mjs chromium --external
node experiments/agent-integration/check-chat-lifecycle.mjs chromium
node experiments/agent-integration/check-chat-lifecycle.mjs chromium --approval
```

The first command uses the running preview. Repeat it with `webkit` and a
fresh preview to check worksheet placement and revision, material references,
reload and Room isolation. The lifecycle command starts its own fixture, checks
native streamed Markdown, switches lessons with an open turn, interrupts a
second turn, restarts the server and checks the restored context. The approval
variant uses the studio fixture and checks a real local App Server tool call. The existing
`test:agent-onboarding` and `test:agent-switch-browser` app checks remain the
baseline for the canonical product workflow. [Audit and limits (German)](AUDIT.de.md)

## Personal ChatGPT plan preview

Use this on a personal, unmanaged Mac with a synthetic archive. The
experimental launcher uses the separate loopback port 18764 and a synthetic
profile. The usual launcher still starts the offline fixture.

```sh
npm install --prefix local-data/agent-experiment/runtime --save-exact @openai/codex@0.174.0 jose@6.3.0
node experiments/agent-integration/start.mjs --chatgpt
```

Open [the live teacher preview](http://127.0.0.1:18764/). Under **Einstellungen →
Verbindungen → ChatGPT verbinden**, use **Mit ChatGPT anmelden** and grant plan
usage in the system browser. The
local host checks the signed identity and the plan scope, requires the listed model `gpt-6.2-sol`,
and runs a short streamed check before enabling the composer. It keeps both
OAuth tokens in host memory. The standalone App Server uses a per-connection
loopback capability for the Responses broker. **ChatGPT trennen** closes
that capability, ends the child process and attempts revocation.
After disconnect, choose a registration to sign in again or choose a different
account to start a new registration. Settings identify the verified active
account. The test session does not persist accounts or refresh tokens across
restarts. [Account and context boundaries](LESSON_CHAT.md#chatgpt-account-continuity)

While the signed-in teacher view is open, run the focused live check with the
record directory printed by the launcher:

```sh
node experiments/agent-integration/check-studio.mjs RECORD_DIRECTORY
```

Run this once in a fresh profile with one teacher window and review the
requested source approvals there. Optionally append
`--wait-for-login` to wait up to 30 minutes before starting. Five plan turns
exercise a series agreement, archive discovery and canvas preparation, recall
from a selected earlier exchange, a freely themed worksheet and a targeted follow-up.
The check compares the saved board, both pairs of packages and tool traces.
The previous single-assignment check remains available as `check-live.mjs`
for the authoring fixture.

The agent opens the actual kit entry, instructions, skill files and reference index.
It chooses and reads a specific worksheet reference, authors the complete
HTML and CSS for the worksheet and matching solution, and starts the ordinary
Tafelraum work phase. Its staged package goes through the Kit checker and the
same browser print host used for the shipped example checks. The model receives
screen and print images before it requests archive installation and canvas
placement. The record lists opened kit paths, reference notes and proof files.
The test can consume ChatGPT plan usage. [Plan usage](https://chatgpt.com/settings/usage)

The reference workflow can also be rehearsed with `--authoring-fixture` and
its own preview port. That uses fixed local model responses. The standard
offline fixture still tests the technical starter path. Both use the same
product archive and canvas contracts. The live adapter uses the active synthetic archive and the standard teaching
and canvas commands. It supports lesson lookup, opening and creation, material
lists, reading HTML entry text, PDF text or small images, copying listed
materials, links, renaming, ordering, and validated canvas edits and clips.
Only use synthetic data. Selected content is sent to the connected model.
The native shell can run scripts and edit files in its isolated working
directory. The host keeps the archive and checked drafts outside it.
A fresh connection can recover matching live-kit worksheet pairs
from the active archive. With multiple pairs, select a source ID. Source checks
cover the manifest, HTML and shared CSS before staging and placement. A revision receives new package IDs. Restarting the preview reopens its archive
and requires a new sign-in. External Codex chats have access only when the
teacher grants filesystem access to this synthetic archive.

## Context and navigation

Use **Kontextdatei anhängen** or drop a file on the chat, then preview or remove
it before sending. A turn accepts up to four text, PDF or image files. The host
limits each file to 3 MB and the combined size to 8 MB. PDFs contribute text from
up to eight pages and text inputs contribute up to 12,000 characters per file.
Scanned PDFs need an image. An unsent draft may retain the upload locally.
**Zur Stunde speichern** saves it directly. Agent requests to save or import a
file require confirmation in the chat. The saved files can be previewed, reused
or removed under **Gespeicherte Kontextdateien**. Import through the existing
material workflow supports images and PDFs.

Completed responses can link to actual archive materials, lessons and clips.
The teacher app focuses a placed material or selects its archive entry when
it is unplaced. Lesson links use the regular guarded switch. Clip links focus
the teacher canvas without starting Room.

## Evaluating the studio

Signed-in QA runs bind to the initial connection. Keep the teacher view
available for source approvals, including explicit retrieval of prior
exchanges. Restart the check after a change of account.

The private archive holds drafts and exchanges per conversation. The tests bind
to the selected conversation and verify the turn ID across lesson changes.
Confirmed operations carry their own target references. A manual switch
invalidates operations that require the previous active teacher view.
Use **Archivzugriff** in the teacher assistant to allow collection reads for
the current account. Test a lesson change within one warm conversation, a
cold search of an archived conversation, and revocation during a request.
Check that the same file name and timestamp cannot mask changed file bytes.
The [teacher contract](LESSON_CHAT.md#personal-host-boundaries) defines
eligibility and the separate historical search. In the synthetic studio, legacy retrieval can use the same class and series or
subject, up to five lessons and three excerpts each. The personal preview
checks source permissions separately and omits automatic dialogue replay
on fresh threads. See the [host contract](LESSON_CHAT.md).

Run `node experiments/agent-integration/report-runs.mjs RECORD_DIRECTORY`.
The local `runs.jsonl` contains one row per attempted model turn, including
failures, without messages or tool arguments. Compare elapsed time, errors,
repeated identical tool calls, serialized tool result size and token deltas
when reported. Cache hits are part of input. A dash means unavailable or
fixture. Repeated reads can verify a write. Inspect the trace before removing
them. Completion describes the turn, not acceptance of the lesson outcome.
The separate turn JSON and proof files can contain synthetic text and
materials. Keep profiles local. Disconnect clears chat memory but leaves
these evaluation files on disk.


## Starting from a short request

Each new lesson thread receives the active class, subject, series, lesson,
local date and the four skill descriptions from the verified Kit. Full reads
use `read_kit`. Use `search_kit` for path discovery and bounded excerpts of
contracts, examples and the bundled CLI or protocol source. It cannot inspect
arbitrary checkout files. Opening a target returns navigation context only.
Legacy search ranks authorized imported histories by recent activity.
Keep a single teacher view connected on a fresh
origin per profile. Reusing a browser origin can mix stale browser drafts and
the synthetic catalogue. Never overwrite a conflicting board automatically.

After login, with a fresh synthetic profile and empty conversation, run
`node experiments/agent-integration/check-natural.mjs RECORD_DIRECTORY`.
This separate seven-request trial checks recall, creation, worksheet authoring,
material clipping, archive order, a targeted revision and swapping both frames in a shared clip. The comparison
uses a second isolated archive and the same short request in an external
archive chat. Record actual evidence separately from claims in the reply.
A tool failure sets the run status to `review` even if the model recovered.
Duplicate staging of an unchanged draft within a turn reuses the initial
visual proof. Headless A4 PDFs remain preliminary until the target print
dialog has been checked at both zoom levels.

## macOS desktop test bundle

Build from this checkout on an Apple Silicon Mac. Prepare the existing Codex
and JOSE dependencies from the plan preview instructions, then run from the
app directory with its freshly installed npm dependencies.

```sh
CARGO_TARGET_DIR=/absolute/path/to/lesson-chat-test-cache \
  npm run tauri build -- --target aarch64-apple-darwin \
  --config src-tauri/tauri.lesson-chat-qa.conf.json --bundles app
```

Open **Tafelraum Stundenchat Test.app** from the build output. Its identity
`app.jujies.tafelraum.qa.lessonchat`, WebKit data, logs and Application Support
directory are dedicated to this bundle. The default fixture uses port `49324`
and `--chatgpt` uses port `49325`. Each mode has a distinct WebView origin and
opens its existing archive profile. The app
writes only to its own synthetic profile and has no updater or teacher API
key permission. The native process starts its bundled Node, Codex App Server,
web build and Agent Kit. The regular app can stay open.

The default test uses fixed local model responses. Open the chat and send
**Erstelle ein Arbeitsblatt und platziere es auf dem Canvas.** The same
synthetic lesson, canvas and conversation are restored on reopening. To test
ChatGPT, quit the test app and start its executable with `--chatgpt`, or use:

```sh
open -n '/path/to/Tafelraum Stundenchat Test.app' --args --chatgpt
```

This mode keeps a separate synthetic profile. **Mit ChatGPT anmelden** opens
consent in the system browser. When the callback page asks you to return,
switch back to the test app and wait for the connection status. The plan flow
uses the same OAuth and model selection as the browser experiment. For model
tasks that render worksheets or inspect standalone HTML packages, the studio
uses the existing Playwright Chromium browser revision installed on the Mac.
PDF extraction and print checks use local Poppler. Close the test app normally
so it can stop the local service and App Server.
