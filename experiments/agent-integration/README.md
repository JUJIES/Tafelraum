# Tafelraum agent integration experiment

Local source preview based on 0.1.126. Use a disposable synthetic archive. The
teacher view and archive server are the ordinary Tafelraum build. The experiment
adds a browser shell beside that view under a separate loopback origin. Build
and serve from this experimental checkout only.

## Interface brief

A teacher can see which lesson the assistant will use, submit a preparation
request and verify the saved result in the ordinary teacher view. Test whether
the lesson title and concise progress messages establish which lesson changed.
The teacher view stays dominant. The panel contains the conversation, prompt
and send control. The experiment label identifies the synthetic archive and
the scripted test model. The panel is absent from Room. Keyboard operation,
status feedback and 48 px controls are required. No smartboard test is claimed.

## Run the preview

Tested on macOS ARM64 with Node 22.18. Run from the repository root.

```sh
npm --prefix prototypes/surface-shell-a-b ci
npm --prefix prototypes/surface-shell-a-b run build
node scripts/prepare-agent-kit.mjs prototypes/surface-shell-a-b/agent-kit
npm install --prefix local-data/agent-experiment/runtime --save-exact @openai/codex@0.174.0
node experiments/agent-integration/start.mjs
```

Open [the experiment](http://127.0.0.1:18746/_agent-experiment/). Send the
example worksheet request, then ask for a sentence starter in task 2. The
first version and its saved input stay on the canvas. The new version has
its own material ID. Both solutions are in the lesson's material archive.
Other prompts get a short explanation of the available demonstration.
The test endpoint runs in-process, and the standalone Codex App Server runs
as a child process with a fresh home and private stdin/stdout.

Stop with Ctrl+C in the terminal that launched it. The startup line gives the
preview address, process ID and report directory. Each launch creates its own
archive, workspace and Codex profile under `local-data/agent-experiment/`.
Use `TAFELRAUM_EXPERIMENT_PORT` to run a fresh preview on another loopback port.
The built app uses the normal archive server. Its interactive frame policy
also applies in the experimental preview. The room surface has no assistant
panel. Source fixtures are synthetic and the external packages are snapshotted
into each run.

## Checks

With a fresh preview running, use:

```sh
node experiments/agent-integration/check.mjs chromium --external
```

Repeat with `webkit` and a fresh preview. The browser check tests the tool
handoff, reload, revision, archive paths and repeat placement. The existing
`test:agent-onboarding` and `test:agent-switch-browser` app checks remain the
baseline for the canonical product workflow. [Audit and limits (German)](AUDIT.de.md)

## Personal ChatGPT plan preview

Use this on a personal, unmanaged Mac with a synthetic archive. The
experimental launcher uses the separate loopback port 18764 and a fresh
profile. The usual launcher still starts the offline fixture.

```sh
npm install --prefix local-data/agent-experiment/runtime --save-exact @openai/codex@0.174.0 jose@6.3.0
node experiments/agent-integration/start.mjs --chatgpt
```

Open [the live preview](http://127.0.0.1:18764/_agent-experiment/), choose
**Continue with ChatGPT**, and grant plan usage in the system browser. The
local host checks the signed identity and the plan scope, requires the listed model `gpt-6.2-sol`,
and runs a short streamed check before enabling the composer. It keeps both
OAuth tokens in process memory and passes the access token to the standalone
App Server. **ChatGPT trennen** ends the child process and attempts revocation.
The test session does not persist accounts or refresh tokens across restarts.

While the signed-in teacher view is open, run the focused live check with the
record directory printed by the launcher:

```sh
node experiments/agent-integration/check-studio.mjs RECORD_DIRECTORY
```

Run this once in a fresh profile with one teacher window. Optionally append
`--wait-for-login` to wait up to 30 minutes before starting. Five plan turns
exercise a series agreement, archive discovery and canvas preparation, recall
from the other lesson, a freely themed worksheet and a targeted follow-up.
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
The adapter has no general shell or desktop access. A fresh connection can recover matching live-kit worksheet pairs
from the active archive. With multiple pairs, select a source ID. Source checks
cover the manifest, HTML and shared CSS before staging and placement. A revision receives new package IDs. Restarting the preview
creates a new archive and requires a new sign-in. External Codex chats and
other users' sessions are outside this context.

## Lesson chat design brief

The teacher prepares the open lesson while the board stays visible. Test
whether a compact side panel makes the scope obvious when switching lessons.
Compare a persistent column and a collapsible panel using the same synthetic
measurement lesson. Keep the canvas, lesson catalogue, material operations,
projection and sign-in contract stable.

Show the selected lesson, its subject and series, the current exchange and
one composer. Use “Stundenchat”, “Nachricht zur Stunde”, “Senden”,
“Chat ausblenden” and “Chat öffnen”. Keep connection and account actions
secondary. Show relevant sources on demand. Keep internal logs, model commands,
other lessons' transcripts and private notes out of the default view.

The panel follows teacher navigation, restores a draft per lesson, and
keeps a pending response bound to its task. An agent-requested lesson switch
routes the completed task to the confirmed destination. Prefer same-series
context before looking farther afield. Test switching back, a fresh lesson,
a rejected stale request, narrow and wide layouts, keyboard focus, light and
dark appearance and 48 px targets. Classroom reach needs a physical board.


## Evaluating the studio

The panel keeps drafts per lesson in the page. Each connection owns separate
lesson histories and model threads. After an agent opens another lesson,
rebuild the model context from the destination's recent exchanges. Retrieval
uses the current archive catalogue, the same class and series or subject,
up to five other lessons and three excerpts each. A source indicates access,
not proof that a particular sentence affected the answer.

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
arbitrary checkout files. Opening a target returns its recent exchanges as
historical context. Search ranks other matching lessons by recent activity
within this connection. Keep a single teacher view connected on a fresh
origin per profile. Reusing a browser origin can mix stale browser drafts and
the synthetic catalogue. Never overwrite a conflicting board automatically.

After login, with a fresh synthetic profile and empty lesson chat, run
`node experiments/agent-integration/check-natural.mjs RECORD_DIRECTORY`.
This separate seven-request trial checks recall, creation, worksheet authoring,
material clipping, archive order, a targeted revision and swapping both frames in a shared clip. The comparison
uses a second isolated archive and the same short request in an external
archive chat. Record actual evidence separately from claims in the reply.
A tool failure sets the run status to `review` even if the model recovered.
Duplicate staging of an unchanged draft within a turn reuses the initial
visual proof. Headless A4 PDFs remain preliminary until the target print
dialog has been checked at both zoom levels.
