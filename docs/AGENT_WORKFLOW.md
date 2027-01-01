# Prepare a lesson with an assistant

You can [teach without AI](GETTING_STARTED.md). The hosted demo shows
a read-only sample chat in the German lesson. It does not connect to your account.

## Built-in assistant on Mac

These steps apply to the official Mac download. If **ChatGPT** is
missing, check your version. Running the browser app from source does
not install the desktop integration.

If your account offers **Astra 6.3**, we recommend it for the built-in assistant, especially for listening exercises. [How to choose a model and what happens when you switch](CHATGPT.md#which-model-should-i-choose).

1. Open a sample lesson with a photo of a cold glass. Use material cleared
   for sharing. Leave the projector off while preparing.
2. In **Settings → Teaching assistant**, turn on **ChatGPT**. Choose
   **Sign in with a browser** and use your own ChatGPT account with Codex
   access. Alternatively, select **Sign in with a device code** if allowed
   by your account. Follow the displayed link or QR code and enter the code
   there. Keep it private. Codex handles sign-in within this workflow.
3. Return to **Agent permissions** in the same section. Verify the account
   and choose **Draft**. Leave **Search the archive**, automatic web search
   and automatic media off for this example. Even drafts can send messages,
   attachments and retrieved lesson content to ChatGPT.
4. Open the assistant at the edge of the board and send this request.

> Make a worksheet for Year 8 about the cold glass. Ask for a prediction,
> then an observation that could distinguish condensation from a leak.
> Give me a separate answer key. Leave both as drafts.

Check the science, answer fields and blank print layout. To have the
assistant make changes, select **Ask first**. Ask it to save the worksheet
in this lesson, place it next to the photo and make a clip around the task.
Review the proposed changes before approving. Check the saved board and
start the presentation yourself. **Independent** allows authorised lesson
edits without individual confirmation. It does not grant archive search,
web or media permissions.

### Which tasks need a key?

| Task | Connection |
| --- | --- |
| Draw, import a PDF, teach with clips or open a local worksheet | No AI account or key |
| Draft worksheets, solutions or presentations, arrange the board, generate images where available | Your ChatGPT account through Codex. Account limits apply. No separate API key or Codex window. |
| Generate directed speech or run a supported direct sentence or translation check | Separate OpenAI API key. API usage can cost extra. Tafelraum sets no spending limit. |

[Set up an OpenAI API key](MEDIA_API.md) · [Anleitung auf Deutsch](MEDIA_API.de.md)

On supported Macs, **Settings → Teaching assistant → Media API** opens
the native dialog. Use **Save** to store or replace the key in Keychain,
or **Remove** to delete it. Never paste it into a chat or worksheet.
The key cannot extend ChatGPT limits or replace sign-in. Image generation
has no API fallback. Leave automatic media off to review individual requests.
Image-only automation still asks before speech generation.

To stop sharing across lessons, turn off **Search the archive**. To sign
out, turn off **ChatGPT**. Saved conversations and imported materials
remain on the Mac. Review [what each permission shares](DATA_AND_PRIVACY.md#can-an-ai-assistant-read-my-data)
before using real lessons.

## Reference an existing source in the built-in chat (development branch)

Keep the chat open and drag a material from the tray into the chat. For
selected objects on the open board, choose **Add board selection**. Check
the source labels above the message and remove any unwanted entries. Add
an instruction before sending. If the board changed, select the objects again.

With **Search the archive** enabled you can also stay in the destination
lesson and ask “Read the saved board in my Tools lesson. Which quiz is next
to the timeline? If there is more than one, ask me first.” A follow-up could
be “Use that quiz as a template for the French Revolution. Keep its styling
and scoring. Create a separate version in this lesson and keep the original.”
Check the result and the destination before approving changes.

## What the agent can do

The links below describe the current source. For work in an installed app,
follow its bundled instructions and validators. Keep drafts outside the
read-only kit. Confirm the target lesson before importing or placing work.

| Task | How it works |
| --- | --- |
| Find or create a lesson | The [lesson organisation skill](../.agents/skills/tafelraum-unterricht-organisieren/SKILL.md) resolves the class, subject, unit and lesson against the current archive. |
| Create materials | The [teaching material skill](../.agents/skills/tafelraum-unterrichtsmaterial/SKILL.md) helps turn the learning goal into a draft in a separate working folder. |
| Prepare an interactive activity | The [HTML package skill](../.agents/skills/tafelraum-interactive-html/SKILL.md) documents validation, input state, Room Canvas and optional A4 output. Inspect the rendered page as well as the package checks. |
| Create an explanation or tutorial | Use the [local HTML guide](agent-video/README.md) with editable scenes, captions and optional recorded speech. Playback uses local Room Canvas. No account or package installation is required for the captioned version. |
| Arrange the board | The [canvas skill](../.agents/skills/tafelraum-canvas-vorbereiten/SKILL.md) uses the open teacher window to place materials, text and shapes, create clips and confirm that the app saved the lesson. |

Drafting a worksheet, adding it to the archive and placing it on the board are separate actions. Export new Word documents to PDF before asking an agent to add them. Agents can use PDFs from earlier Word imports directly from the lesson's materials. You can request all three together. A printable worksheet includes a separate answer key by default. Ask for “no solution” to keep just the fillable and printable student sheet. For printable worksheets, review the blank print output as well as the digital version.
In independent preparation, authorised archiving and placement can follow successful
technical preflight and agent quality review while [formal print acceptance](unterricht/00_ARBEITSWEISE_UNTERRICHT.md#verbindliche-druckfreigabe-für-unterrichtsmaterial)
is still pending. Report that status explicitly.

For worksheet design, use the [curated reference index](agent-references/README.md)
as a starting point. Adapt strengths across subjects to the learning activity.
Teacher instructions take priority. An approved archive item may be enough
for a continuation or revision. For new HTML sheets with passive diagram details, start with the
[v1 chart example](agent-examples/starter-chart/index.html). The
[native starters](agent-examples/README.md) cover ordinary forms and choices.
Check magnified detail, field positions and blank print layout separately.

For digital activities, use the [interactive examples](agent-references/README.md#digitale-aktivitäten)
to guide touch targets, decision feedback and retries. Choose by learning
activity. Check the actual state changes and restoration in the new package.

For timed explanations, start from the [case notes](agent-video/FALLKARTEN.md)
and [animation examples](agent-video/animationstechniken/README.md). Adapt
motion, visual cues and timing to what learners need to understand. Use
the [film guide](agent-video/README.md) for generation and playback checks.

### Explore sources on demand

Use earlier lessons to gauge prior knowledge and familiar routines. Use the
curated references as a design starting point for worksheets, explanations
and interactive activities. Adapt them to the task. The assistant decides
whether a reference image helps. This choice does not change validation or
print requirements for the actual material.

Search by learning activity with `search_kit` and `overview=true`. To compare
up to four images, send the returned `previewPaths` alone to `search_kit`.
A package directory gives the first worksheet page or opening screen. A film
script gives a selected frame. Read the Kit directly, inspect selected source
sections with `paths` and a literal `query`, or pass a returned package
directory to the local browser.

For a worksheet photo, distinctive printed words can identify a previous
original. `search_materials` searches lesson titles, material names, HTML entry
text, PDF text layers and authorised saved text files. Try a short phrase
such as `{"query":"Feldbahn Leni"}`. Words may span the lesson title and
material, for example `Station 4 Fahrzeit`. A lesson-only hit identifies a
material by its parent lesson. Read it to confirm the actual task.
When `hasMore` is true, continue with `next` as `after` even on an empty page.
Otherwise use the results or refine the terms. An unchanged repeat keeps
references and omits excerpts. Optional filters include class, subject, series,
lesson ID and scheduled dates (`from`, `to`). Use the returned lesson and
path with `read_material` or `export_material`. Saved context uses
`lesson_context` with the lesson and file ID. Compare plausible versions
with the photo before adapting a working copy under a fresh package ID.
Text agreement alone cannot establish a visual match. When no original
is available, describe the photo as the source of the reconstruction.

Use `lesson_context` for attachments and authorised context files.
For continuity, look up the unit with `archive_request` and `find`.
Use `query` for a literal substring of the lesson breadcrumb. Class, subject
and series filters match exact labels or IDs. Compare dates and titles before
choosing a previous lesson. A `search_materials` hit already carries the
lesson ID and source. In Code Mode, `sources__lesson_status` checks the live
view when it is uncertain. A visible
catalogue entry does not grant access to materials. For a selected lesson,
`materials` accepts e.g. `{"lesson":"demo","compact":true,"query":"map pdf"}`
in the `options` object. In Code Mode, check `result.isError` and use
`result.structuredContent` for archive, material and chat search results.
Omit the query to browse. The response includes provenance,
up to 20 items and a continuation offset. Use `read_material` for content.
The same route works for older authorised lessons in other units.
Use `search_lesson_chats` for past decisions in the conversation or, with
archive access, authorised collection chats. Earlier requests grant no rights.

## Contribute a teaching example

Use the [selection guidance](agent-examples/README.md#adding-a-reference) only for a proposed contribution.
For a new worksheet file, update [the reference inventory](agent-references/files.json).
For video examples, add the source to [the kit file list](../prototypes/surface-shell-a-b/agent-kit-contract.mjs)
and select a scene and phase in [the frame renderer](../scripts/video-reference-previews.mjs).
Link each example in the [catalogue](agent-references/README.md).

Building the kit refreshes missing, modified or outdated previews before
checking the material fingerprint. Run `node scripts/reference-previews.mjs`
for just the refresh. Rendering uses the app's local Playwright and Chromium.
Use `--force` to render all examples again after a browser or font change.
Use `--check` for a read-only comparison of sources, renderers and PNGs
against the two receipts under `docs/agent-kit/`. This works without a browser.
Commit the reviewed receipts and images with the sources. The historical
contact sheet is separate from the live catalogue.

Check rights, index links and the built example before accepting a changed
material fingerprint in `docs/agent-kit/material.sha256`. Run
`node --test scripts/agent-kit.test.mjs scripts/create-explanation.test.mjs`
from the repository root. Keep growing catalogues out of required skill text.

## Check the connection from a checkout

From the repository root, the following commands show the available operations:

```sh
node scripts/tafelraum-unterricht.mjs --help
node scripts/tafelraum-canvas-agent.mjs --help
```

Use the address printed by **your** running instance for each command. For example, if it is listening on port 5173:

```sh
node scripts/tafelraum-unterricht.mjs status --url http://127.0.0.1:5173
node scripts/tafelraum-canvas-agent.mjs sessions --url http://127.0.0.1:5173
```

Pass the confirmed address explicitly with `--url` on every command that connects
to the app. Check that `status` reports your intended archive. Use the returned
archive path with `--archive-root` for writes. Canvas operations require an active
teacher session. Agents use the validated commands and the app’s save path.

The teaching CLI confirms `open` only after the selected teacher reports the
target ready and its exact Canvas session appears in the connected list for
that lesson. A painted board can precede registration. If the switch remains
unconfirmed, check `context` in the same teacher session before acting.
Never pick a different window solely by matching a lesson ID.

## Public Mac 0.1.98

Version 0.1.98 has no built-in ChatGPT sign-in. Adding an API key
cannot enable it. If you already use an external assistant that can read
local files and run tools, keep the teacher window open and choose
**Settings → Connect agent → Copy starting prompt**. Review the prompt
before pasting it into that assistant. Check the reported archive and
teacher session before requesting edits. A web chat alone cannot run these
local commands. The external tool has its own file permissions, account
and data policies. Follow the [0.1.98 guide](https://github.com/JUJIES/Tafelraum/blob/v0.1.98/docs/AGENT_WORKFLOW.md)
and use the kit supplied by that app.

## Compatibility and privacy

The local commands above support development and testing. Use synthetic data. They do not sign you in to a model provider.

To reproduce the reference workflow with synthetic data, install the app’s Playwright browsers, then run `npm run test:agent-onboarding` from `prototypes/surface-shell-a-b/`. It exercises lesson creation, material import, canvas edits, clips, saving and reopening the lesson.

Private lesson notes are excluded from normal canvas inspection, not from an
assistant’s separate file-access permission. See [Data, privacy and backups](DATA_AND_PRIVACY.md)
for storage locations, backup contents and external-service boundaries.


## Historical Windows command checks

The installed Public 0.1.92 kit was checked on Windows 11: help, status, sessions,
lesson create/open, ordinary file import, canvas inspection/apply and clips used
the embedded Node and the real local app API. The file-based HTML package
installer needs a filesystem view of the same archive used by the native app.
On the tested PC, a packaged automation app could see a virtualized AppData
catalog under the same logical path. Confirm the active archive with the app API
and **Open local data folder** before filesystem work; never initialise a second
archive to make a command appear successful.

The final native HTML test validated the package with the installed checker and
placed it additively through Explorer. It confirms rendering, Room and saved form
state, and does not claim that the file-based installer was exercised from that
packaged assistant context. A normal non-virtualized execution context and each
agent/tool combination need their own check. See [Windows scope](WINDOWS_QA.md).
