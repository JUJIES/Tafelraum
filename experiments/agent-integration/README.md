# Tafelraum agent integration experiment

Local source preview with independent conversations. Use a disposable synthetic archive.
The ordinary teacher view enables the lesson chat when the experimental
loopback host marks its page. The Room entry point and standard launchers
use their usual surfaces. [Interface brief and decisions](LESSON_CHAT.md)

## Run the preview

Tested on macOS ARM64 with Node 22.18. Run from the repository root.
Use a dedicated runtime directory. Never run npm install through a symlink
into an installed application. Personal desktop staging requires the same
0.180.0 macOS ARM64 package. The personal Mac host and live QA use
[Codex sign-in](LESSON_CHAT.md#chatgpt-account-continuity). Only the personal
build can restore the connection from the macOS Keychain. Its brain button
opens [optional native memory](LESSON_CHAT.md#optional-native-memory).
Memory starts off. Test with synthetic conversations only.

```sh
npm --prefix prototypes/surface-shell-a-b ci
npm --prefix prototypes/surface-shell-a-b run build
node scripts/prepare-agent-kit.mjs prototypes/surface-shell-a-b/agent-kit
npm install --prefix local-data/agent-experiment/runtime --save-exact @openai/codex@0.180.0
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
node experiments/agent-integration/check-chat-lifecycle.mjs chromium --drafts
```

The first command uses the running preview. Repeat it with `webkit` and a
fresh preview to check worksheet placement and revision, material references,
reload and Room isolation. The lifecycle command starts its own fixture, checks
native streamed Markdown, switches lessons with an open turn, interrupts a
second turn, restarts the server and checks the restored context. The approval
variant uses the studio fixture and checks a real local App Server tool call. Run
`--drafts` in Chromium and WebKit for concurrent edits and lost or delayed
save acknowledgements. The existing `test:agent-onboarding` and
`test:agent-switch-browser` app checks remain the
baseline for the canonical product workflow. [Audit and limits (German)](AUDIT.de.md)

## Offline integration tests

Run the following command from the repository root on Apple Silicon macOS.
Use the [preview setup](#run-the-preview) through the pinned Codex install,
with a current web build and Agent Kit. Leave the preview stopped. The suite
uses synthetic archives and local model fixtures without a ChatGPT login.
Install the locked Chromium and WebKit builds with
`npm --prefix prototypes/surface-shell-a-b run test:browser:install`.
PDF reads and print checks use local Poppler tools on PATH (tested with
26.12.0). Check `pdfinfo -v`, `pdftotext -v`, `pdftoppm -v` and
`pdfimages -v` separately from the app's PDF.js worker.

For full media coverage, set `TAFELRAUM_LESSON_CHAT_RUNTIME_DIR` to an
absolute staged runtime directory containing `media/ffmpeg` and
`media/ffprobe`. Without it, some tests skip media assertions. The Codex
binary still comes from `local-data/agent-experiment/runtime`.

```sh
node --test --test-concurrency=1 "experiments/agent-integration/*.test.mjs"
```

Keep the test files sequential. Concurrent browser and worksheet jobs can
exhaust the time budgets of the archive and material tests. Finish the web
build before starting the suite and keep its output in place throughout.
This suite runs separately from the app's `npm test`. The browser preview
checks above exercise additional UI workflows.

Studio and material tests use `test-support/lesson-fixture.mjs` to open a
fresh synthetic archive, desktop server and teacher page per test. Register
dependent resources with the fixture's `cleanup` function. It runs callbacks
in reverse order before removing the archive, even if a close fails.

Run the private result lifecycle from the repository root with
`node --test --test-name-pattern='private results survive' experiments/agent-integration/material-results.test.mjs`.
Its six sequential subtests share one conversation, archive and teacher.
Read the phase times separately for generation, board access, restart and
revision, previews, adoption and recovery. Each phase has its own deadline.
A failure stops dependent checks. Run the parent to preserve the original
offers, host replacement and receipts across these boundaries.

Run `node --test --test-name-pattern='host process loss' experiments/agent-integration/chat-host.test.mjs`
for process recovery. It keeps the same restarted host across recovery,
pagination of 26 offers with a damaged copy, and a final account switch.
Both lifecycle tests use `test-support/phases.mjs` to stop on an incomplete
prerequisite. Keep the fixture cleanup on the parent.

For host polling, use `test-support/poll.mjs` with the suite's existing attempt
count and interval. Label the expected event without including request data.
For one-shot browser requests, use `holdChatRoute` in the shell's
`lesson-chat-test-helpers.mjs` and release the returned route in the test.
Register response listeners before releasing a request or triggering a competing write.

## Live ChatGPT preview

After the setup above, run the following command on a personal, unmanaged
Mac. This mode uses a synthetic archive on a separate port. The default
launcher uses a local model fixture without sign-in.

```sh
node experiments/agent-integration/start.mjs --chatgpt
```

Open [the live teacher preview](http://127.0.0.1:18764/). Turn on **ChatGPT**
under **Einstellungen → Unterrichtsassistent**, complete sign-in and return to the
teacher view. Codex App Server owns the browser callback, credentials and model
requests. The host checks the user and workspace via `account/read` and lists
available models via `model/list`. The QA process uses ephemeral credentials.
The preview server routes private `/__chat_material/` links to the chat
host before the teacher proxy. Verify that opening an offered exercise
shows its content in the workspace and in a new tab. An unknown link
must return 404.
A restart reopens the synthetic archive and requires a new sign-in.
Use **ChatGPT trennen** before switching accounts.

Live checks use the connected preview's model catalogue and connection
ID and compare the selected model with the recorded turn. They require
no separate login probe file.

While the signed-in teacher view is open, run the focused live check with the
record directory printed by the launcher:

```sh
node experiments/agent-integration/check-studio.mjs RECORD_DIRECTORY
```

Run this once in a fresh profile with one teacher window and enable **Archiv durchsuchen**
for the synthetic archive before starting. Optionally append
`--wait-for-login` to wait up to 30 minutes before starting. Five live turns
exercise a series agreement, archive discovery and canvas preparation, recall
from a selected earlier exchange, a freely themed worksheet and a targeted follow-up.
The check compares the saved board, both pairs of packages and tool traces.
The previous single-assignment check remains available as `check-live.mjs`
for the authoring fixture.

The reference exercise explicitly asks for a Kit example. General requests
can use optional references, an authorised archive example alone or a fresh
design. A catalogue of up to 1,500 characters is derived from the verified
Kit index for authoring. Search by learning activity with `search_kit`, compare
up to four first pages with `previewPaths` alone, read selected text, or
inspect a verified example folder with the `browser` tool and target `kit`.
When the index lacks the requested subject but matches the remaining activity,
`relatedBy` flags a cross-subject suggestion after stronger matches.
The original is never edited. For an archive package, inspect an exported
working copy. [Worksheet checks and handoff](LESSON_CHAT.md#worksheet-checks-and-handoff)
cover both authoring inputs, reuse of verified previews and the explicit
source selection for archived revisions.
For visual tool results see the [Code Mode contracts](LESSON_CHAT.md#native-context-and-tools-codex-01800).
Live tests can consume [ChatGPT usage](https://chatgpt.com/settings/usage).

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
cover the manifest, HTML and shared CSS before staging and placement. A revision receives new package IDs. External Codex chats have access only when the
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

## Evaluate teaching skills

Run from the repository root with Node and an authenticated Codex CLI for live
trials. The default prints the plan. Only `--live` starts billable model work.
The runner creates a fresh Kit, uses ephemeral read-only CLI sessions and
deletes the Kit afterwards. Keep the printed temporary directory outside
the checkout for comparisons. It contains the manifest, synthetic answers,
usage and filtered command evidence. Treat answers as local test data.

```sh
runner=experiments/agent-integration/check-skills.mjs
node "$runner"
node "$runner" --live --cases css,copy --mode auto --rounds 1
node "$runner" --live
node "$runner" --replay "$run"
node "$runner" --replay "$run" --baseline "$previous"
node "$runner" --live --baseline "$previous"
```

Set `run` and `previous` to saved run directories. Replay uses today's
checks on both samples without model calls. Compare identical CLI versions,
models, effort, prompt hashes and rounds across Kit revisions. Deltas are
current minus previous. Time is summed wall time including CLI startup.
Uncached input excludes cached tokens. Log machine load and cache conditions
when interpreting small samples.

Following [OpenAI's skill eval guide](https://developers.openai.com/blog/eval-skills),
pair implicit and explicit requests in alternating order for css, room,
dialogue and canvas. Keep copy and arithmetic as implicit controls. Default
is two rounds (20 trials). Select 1–10 rounds and auto, explicit or both.
A missing required term or incorrect exact control fails the content check.
Review failed commands and tool use on controls separately. A header in
successful output is stronger evidence than a path in a successful command.
Neither proves use. A skill can be supplied without any shell read. Command
timestamps are elapsed milliseconds at completion.

Review shuffled answers without mode labels for correct revisions and rollback,
Room event direction, targeted listening and saved canvas IDs across sessions.
A keyword hit alone cannot establish correctness. Retain the studio's live
artifact checks for actual writes, print layout and playback.

## Evaluating the studio

Signed-in QA runs bind to the initial connection. Keep the teacher view
available for write approvals. Select prior exchanges explicitly. Restart the check after a change of account.

The private archive holds drafts and exchanges per conversation. The tests bind
to the selected conversation and verify the turn ID across lesson changes.
Confirmed operations carry their own target references. A manual switch
invalidates operations that require the previous active teacher view.
Use **Archiv durchsuchen** in the teacher assistant to allow collection reads for
the current account. Test a lesson change within one warm conversation, a
cold search of an archived conversation, and revocation during a request.
Check that the same file name and timestamp cannot mask changed file bytes.
The [teacher contract](LESSON_CHAT.md#personal-host-boundaries) defines
eligibility. Only the teacher can select imported passages for sharing.
The personal host checks current
source permissions before resuming a compatible thread or restoring eligible
question and answer text.

Run `node experiments/agent-integration/report-runs.mjs RECORD_DIRECTORY`.
The local `runs.jsonl` contains one row per attempted model turn, including
failures, without messages or tool arguments. Compare elapsed time, errors,
repeated identical tool calls, serialized tool result size and token deltas
when reported. Cache hits are part of input. A dash means unavailable or
fixture. Repeated reads can verify a write. Inspect the trace before removing
them. Completion describes the turn, not acceptance of the lesson outcome.
The separate turn JSON and proof files can contain synthetic text and
materials. Keep profiles local. Disconnect ends the active session. Saved conversations
and QA evidence remain on disk.


## Search archive materials

`search_materials` is available on navigation threads. The personal host
limits search to start-lesson materials unless collection access is enabled.
Collection access also enables saved text and PDF context. Chat history has
its own search. Each call checks at most 16 lessons and 40 entries, returning
up to 10 matches with excerpts of at most 300 characters. Exact phrases rank
first within that batch. Pass `next` as `after` with unchanged filters.
Restart after catalogue changes. `unavailable` counts failed extractions.
HTML search decodes German umlaut and ß entities, preserves comparisons
and joins inline text such as `H<sub>2</sub>O` into `H2O`.
Lesson titles and names can match even without readable text. A full
lesson-title match (`match: "lesson"`) returns the material without opening
its document. Mixed hits are labelled `lesson+name` or `lesson+text`.
Lessons without materials remain discoverable through archive navigation.
`hasMore` indicates another batch. Each call checks current access and rereads
the inventory. Within a turn, an identical query with the same result
returns `unchanged: true` and keeps the references without repeating
excerpts.
HTML uses the static package entry
(up to 200,000 bytes), omitting scripts and styles. PDF extraction is bounded
to 2 MiB of text. Scans need a separate visual read. Search never runs HTML.
Read-only inventory and ordinary inventory share removal and reimport rules.
Only ordinary inventory persists restored paths. Run the synthetic tests
with Node 22.18 after the web build.

For an optional live check use a fresh synthetic draft session with archive
access. Give two neutrally named packages identical tasks and different
styles. Attach a tilted image of one and ask for another sheet in that style
without mentioning the archive. Record search, exports and final styling
separately. Do not equate exports with visual inspection or code reuse.

## Starting from a short request

Each new lesson thread receives the active class, subject, series, lesson,
and local date. The host registers the verified read-only Kit for native
discovery of four teaching skills. Codex loads the [tool schemas](LESSON_CHAT.md#native-context-and-tools-codex-01800)
for archive navigation, examples and canvas operations on demand.
Material search and reading stay directly callable. Use
`kit__search_kit` with `overview=true` in Code Mode for curated examples. Native shell
reads and `read_kit` are available. For [compact Kit and archive results](../../docs/AGENT_WORKFLOW.md#explore-sources-on-demand)
use the existing Studio tools. Use `search_kit` for path discovery and bounded excerpts of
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
An unchanged reopened pair can reuse verified proofs. For new pairs the
[Code Mode proof contract](LESSON_CHAT.md#native-context-and-tools-codex-01800)
separates reports from images. Headless A4 PDFs remain preliminary until the target print
dialog has been checked at both zoom levels.

## macOS desktop test bundle

Build from this checkout on an Apple Silicon Mac. Prepare the pinned Codex
runtime and app dependencies under [Run the preview](#run-the-preview).
Run the build from the app directory.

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

This mode keeps a separate synthetic profile. Turn on **ChatGPT** in
connection settings, sign in through the system browser and return to the
test app. Both live previews use the same ephemeral Codex login. For model
tasks that render worksheets or inspect standalone HTML packages, the studio
uses the existing Playwright Chromium browser revision installed on the Mac.
PDF extraction and print checks use local Poppler. Close the test app normally
so it can stop the local service and App Server.
