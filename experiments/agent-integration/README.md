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
local host checks the signed identity and the plan scope, discovers a model,
and runs a short streamed check before enabling the composer. It keeps both
OAuth tokens in process memory and passes the access token to the standalone
App Server. **ChatGPT trennen** ends the child process and attempts revocation.
The test session does not persist accounts or refresh tokens across restarts.

While the signed-in teacher view is open, run the focused live check with the
record directory printed by the launcher:

```sh
node experiments/agent-integration/check-live.mjs RECORD_DIRECTORY
```

This runs one worksheet assignment against the active synthetic lesson. The
agent opens the actual kit entry, instructions, skill files and reference index.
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
product archive and canvas contracts. The live path is deliberately bounded
to readable kit files and the authorized synthetic worksheet operation.
