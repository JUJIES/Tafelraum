# Teacher conversations

The teacher can plan across lessons or start without a teaching target. The right edge
below the top bar stays visible as one 48 px wide button labelled **Unterrichtsassistent**.
The rotated Bot icon precedes the label. The whole edge opens the chat. The overview shows the Bot icon and **Unterrichtsassistent**. An open conversation
uses the same header for its title and panel actions. The title opens conversation
management. In a sidebar narrower than 330 px, **Neues Gespräch** moves into
that menu while a conversation is open. Escape returns focus to the edge. The open panel starts
at 364 px and supports resizing. The canvas and its docked toolbar take the
remaining width. While disconnected the panel shows a short status. Use the main settings
button for ChatGPT sign-in. Before the first conversation, omit the empty
title row and focus the collapse button when the history button is absent. While collapsed it shows a compact indication of an active turn.

Use the Tafelraum surfaces, typography and 48 px controls. The sidebar has a
quiet border, the conversation scrolls independently and the composer stays at
the bottom. Keep existing reply text nodes when the teacher changes tools or
the client polls. Preserve the reading position on layout changes and follow
new replies at the end when the teacher is already there.
Enter sends and Shift+Enter adds a line. Attachments and result
references keep their existing behavior. Room keeps its separate entry point.

The composer opens the file picker directly from **+**. When available,
the separate shield immediately to its right opens the permission presets.
Its accessible name and tooltip include the current status. The compact model label retains its full
name in the tooltip and picker. Dictation and send stay together on the right. The personal Mac build starts
system dictation in the focused composer and leaves the resulting text as a
draft. The button preserves mouse focus and waits briefly for WebKit's active
AppKit text input context. Changing focus during the wait cancels the request.
Verify that speech reaches the draft in the native window. A successful AppKit
action alone only confirms that the request was dispatched. During an active task the shield still opens
the three modes and links to all permissions. Only an idle connection can change models.
Both live hosts ask the signed-in Codex App Server for the visible
text models via paginated `model/list`. Each checks the returned model, provider,
workspace and permissions at thread creation and resume. The existing model
menu offers that model’s reasoning levels, preferring medium when available.
When listed, GPT-6.3 Astra is labelled as recommended independently of the
active selection. With alternatives present, a short note names listening as
an example of a model difference. Switching remains a single action.
An effort-only change keeps the thread and permission grants. The host
validates each selection, rejects stale sends and supplies `turn/start.effort`.
Changing the model
clears transient workspaces and model context, including temporary media.
Saved conversations, material offers, undo and connection-scoped media and
search grants survive a model change. The picker shows an active search
grant. Search availability comes from connection state, independently of
the model selection response. A pending model change blocks sending only
on the initiating connection. Its late reply must not move focus or report
an error in another conversation or account. Reconnecting
prefers GPT-6.3 Astra with medium effort, falling back to the first visible text
model when Astra is absent.

Board reads, visual checks, edits, undo and clip work have distinct public
activity labels. A completed read or visual check can replace the generic
waiting message between polls. Never infer a saved result from an activity.
The teacher canvas briefly outlines the affected objects after application,
independently of chat completion.

Code Mode can request `imagePath` or `soleImage:true` with
`inspect_canvas`. Emit the returned image in the same cell. The command
returns the original board revision and checks material access separately.
Omit the image for placement alone.

The collapsed chat edge already indicates a running turn. Keep the existing
activity dock and material markers. A delayed teacher-only corner can identify
a pending drawing target before the applied outline. Each optional early batch
is a real edit with a separate confirmation and undo boundary.

Show a single animated status line. Prefer the latest running activity,
then the current plan text or “Auftrag läuft …”. When activity history exists, the same line
expands it. Keep focus and expansion through polling and step changes.
Keep the status inside the active reply directly below its provisional
preview. Omit the provisional type caption. The finished result keeps its
title and relevant source. The selected running turn can disclose up to
five recent material activities, grouping consecutive repeats. Only
allowlisted categories and their state cross this boundary. Tool return is not proof of adoption. Hide
these ephemeral steps for questions, approvals, cancellation or loss of access.
Never project private artifacts from a running turn.
Completed replies omit the plan and
local source lists. Important outcomes belong in the answer and verified web
links remain clickable. Keep progress and dependencies for diagnostics and
access checks. In the sidebar, image previews open in a modal. HTML previews open locally in
the default browser. Worksheets show the print layout and open the fillable HTML
entry. Use a common preview height. Printed worksheets follow the declared
page orientation. For interactive materials without a print entry, use
the defaultViewport when present. The private offer reserves the declared
worksheet orientation or interactive viewport before thumbnail delivery.
Keep a 16:10 slot for unknown dimensions, including generated images. Fit
the complete decoded image inside without resizing the slot or rewrapping
its neighbours. PDF previews still measure the rendered page.
Fade in provisional frames over 150 ms. Reserve two caption lines per
row, sharing the final row with the active status. Crossfade decoded
previews over 180 ms. While making materials, ease line breaks in the
streaming answer and any width correction when the HTML viewport arrives.
The final dimensions still follow the declared viewport. Respect reduced motion.

Keep one keyed list for live and saved replies. WebKit can clamp the scroll
offset during replacement even if the row height stays the same. Recheck
the pinned end at turn boundaries and observe subsequent layout changes.
Keep the first visible exchange and its offset when previews above it
resize. When focus moves to a control in the history, let the browser
reveal the focused control. Exercise the transition in `lesson-chat-results.browser.mjs` and
the real lesson picker in `lesson-chat-shell.browser.mjs` in Chromium and WebKit.

The teacher keeps one state poll across editor mounts. A ready lesson
wakes it with the existing version and `previousLesson` from the last
applied response. For the same chat version the host returns the new
context and `materialUpdates` for exchanges whose adoption differs.
Indices are valid only within that version. A version change returns the
full conversation. Keep permission checks and the target lesson check on
placement, send and undo. Discard superseded board responses. Ship the
client and host together.

The selected live turn uses `previewKinds` to reserve inert tiles for
verified visual offers plus one draft per active category, up to five tiles in total. Never
count internal recovery checkpoints as additional results. A failed
worksheet step stays marked as failed while the provisional frame can
survive a five-second retry window. During worksheet preparation, display
brief proof checks in the activity list immediately and promote a sustained
check to the headline after 1.2 seconds.
Native image generation, generate_image, worksheet staging or revision, and
inspection of a workspace HTML package or preparation of an interactive offer
supply the category. Kit and canvas inspection do not. This is a loading
indicator, not a result guarantee. It survives proof inspection even when the
first activity rolls out of history. Hide it on questions, stop, revocation
and switches to another conversation. Clear the provisional tile on failure (after the retry window for
worksheets), direct archive or placement. The hint carries no content, ID or path and grants no
preview access. Use portrait paper or the standard 16:10 frame until the
actual layout is available. Additional results, different proportions or
new reply text can still move the tile. Never infer output from the prompt.

Keep the current frame mounted during thumbnail
delivery. Respect reduced motion and skip the crossfade when requested. Once an offer is
authorized, opening the HTML is independent of thumbnail delivery. Revision
offers carry a label and leave an open exercise intact until explicitly selected.
Pending adoption uses an inert placeholder. A check by the result title means
confirmed adoption. The separate canvas badge requires an actual scene match. Media and saved references from the same reply
share a wrapping list, including when a confirmed board action occurred
between them. Keep private offers and their adoption controls together.
Use the same horizontal gap for offers and references within each view
(8 px in the sidebar, 12 px in the workspace). Separate exchanges more
clearly than paragraphs, sources and previews within one answer.
Hover or focus reveals the arrow for locating a material in its lesson.
On touch or hoverless devices, keep the 48 px shortcut visible below the
preview so it cannot block opening the material.
An unadopted HTML offer uses a verified, read-only snapshot of the first
package, with its own sandbox and a random path. One offer can have separate links for the worksheet and
solution. Each stays valid for up to ten minutes, subject to the current
connection and source rights.
Opening a preview does not adopt it or join the live classroom session.

### Full-screen workspace

The teacher can leave Room presenting while opening the assistant workspace.
The same conversation and draft stay mounted. The workspace uses a 960 px
column and 18 px text. **Aa** and Cmd/Ctrl with +, − or 0 adjust or reset
the local 14–26 px preference. At either limit the button stays focusable
so Escape can close the zoom menu first. The sidebar stays at 14 px. Collapse the
conversation list for more space.

Click the material thumbnail to open an image, MP4 or interactive entry
alongside the conversation. Use the same wrapping previews as the sidebar,
up to 304 × 190 px in the workspace. Portrait pages keep their proportions
at the row height. When a poster is unavailable, the tile remains clickable.
The preview header offers the original browser or enlarged image view.
On narrow screens the preview moves below the conversation. A worksheet
opens its fillable entry. A sandboxed frame uses the declared viewport and
keeps its state through new replies and zoom changes. Closing the workspace,
changing conversations or losing the source removes the preview. Preview
edits are temporary. Existing explicit board actions and authorized agent
writes still affect the real lesson.

The chat panel subscribes to the selected draft in the controller's edit
map. Each edit replaces the value immediately. While visible, group plain
text edits for 200 ms from the first edit. Continuous typing must still
save periodically. Clearing the draft, changing attachments, switching
conversations, sending and the desktop exit check release the wait. Keep
the serialized, versioned writer and read the latest value when it runs.
Only an acknowledged write is durable. A forced quit may lose recent edits.
An ordinary save receipt advances the version without rerendering the
teacher shell.
Read errors, conflicts, retries and pending file reads still update status.
Native textarea sizing follows wrapping and zoom where supported, with a
measured fallback for older WebViews.

On send, show the question immediately with a sending label, keyed by the
client turn ID in the current connection, conversation and lesson. It is
transient UI. Keep the durable draft, prevent duplicate sends and wait for
the matching host receipt or terminal exchange before acknowledging it.
A running or stored exchange takes over that row. A failed send leaves the
existing reconciliation and retry flow in charge.

The first state read can finish before the host reports a running turn.
For a connected, visible chat awaiting its own send, allow one follow-up
at the existing 90 ms live cadence. Keep the 250 ms active and 1,600 ms
idle or hidden intervals, one request in flight, and the same checks for
connection, grants and source access.

Draft edits reuse unchanged replies. Result controls still follow the
current connection, archive and undo state. Concurrent previews of the same
lesson share one path and copy index per material read. Discard the index
after that read. Completed exchanges without
attachments or steering entries need no transfer subscription. Keep the
message list in vertical reading order. Scroll restoration locates the first
visible exchange by binary search and follows the end separately. Only the
workspace overview and newly mounted media previews fade in. Reduced motion
disables this effect.

Private HTML uses an embedded snapshot with same-origin framing and an
opaque script sandbox. Archive HTML uses `?chat-preview=workspace` without
the canvas, playback or sentence-check bridges. Neither preview controls
Room. Both use local device audio. Test with `lesson-chat-shell.browser.mjs`
after building and with `lesson-chat-results.browser.mjs`.

Under **Einstellungen → Unterrichtsassistent**, the **ChatGPT** switch shows the active account.
Disconnect before choosing another account in the sign-in window. After an
interrupted restore the teacher can retry or explicitly disconnect.
**Medien-API** manages the separate media API key where available.

The private Mac settings view reads the general Codex bucket through the
connection-bound `quota` action. `codex-session.mjs` checks the same user and
workspace before and after `account/rateLimits/read`. Use the reported windows
and local reset times independently of plan, context size and token totals.
An `account/rateLimits/updated` notification invalidates the open view via
`quotaRevision`. Opening settings, manual refresh and the next reset also
trigger a read. Failed reads leave the chat and login alone.

The collapsed row shows the remaining percentage and bar for each window.
Use green above 30%, ochre from 10% through 30% and red below 10%.
These are display thresholds only. Expand for reported reset times and
manual refresh, which stays available even if no windows were returned.
Changing the connection collapses the details. Test with
`codex-session.test.mjs`, `chat-host.test.mjs` and `lesson-chat-ui.browser.mjs` (synthetic accounts).

In the sidebar, the arrow beside the conversation title opens the overview.
Select a row to return. Both lists highlight the requested row immediately.
During a switch, only the matching snapshot can supply messages and the draft.
After 120 ms a local **Chat lädt …** status appears in the empty history.
Reduced motion keeps its dot still. A later selection supersedes pending
selection requests without cancelling a running answer or a draft save.
In either list, right-click or Shift+F10 targets that
row without selecting it. Rename inline or move it to the bin. Bin actions
restore or permanently delete with confirmation for permanent deletion.
Drag a row above or below a sibling, or use Alt+Up/Down. The bin stays separate.
The conversation menu handles renaming, archiving,
restoring and deleting as applicable. Saved lesson files and legacy sharing
open from the same menu when available. Keep selected legacy contributions
visible until sending or clearing them. Select reply text and use the standard
copy command. Sources follow results. Repeated web domains
show article titles alongside the host. Keep confirmed board and archive receipts
in conversation data for references and undo. Omit automatic success rows
and counts in the reply. Show saved material by title or preview. Keep pending
and uncertain outcomes, cost warnings and speech warnings visible. Group
guidance under a single heading and label pending or uncertain entries individually. Direct preview matches require the same turn’s
verified media bytes. Composed audio uses the display rule below. **Arbeitsbereich
öffnen** displays the list beside the same conversation in the teacher window.
The canvas stays mounted. The controller holds one selection, draft map,
running turn and pending approvals across all layouts. The connected active
turn's progress text shares the teacher activity shimmer. It signals activity
without estimating completion. Pending questions, approvals and stopping
suppress it. Reduced motion and forced colors keep the label static.
The presentation
surface does not mount the assistant. Check the narrow and full layouts in
both color schemes and use the visible return controls and Escape.

The synthetic acceptance flow opens the chat, runs an assignment, collapses it,
switches lessons without leaving the conversation, opens another conversation, and follows a confirmed material to
its canvas or archive location. Verify the same behavior on reload, and test the
settings placement, context lifecycle, Markdown, stop and Room isolation.
From `prototypes/surface-shell-a-b`, run `node lesson-chat-ui.browser.mjs`
for conversations and `node lesson-chat-results.browser.mjs` for offers.
Run `node lesson-chat-shell.browser.mjs` after the web build for first
entry, connection, material placement and all four toolbar docks.
Desktop browser evidence covers keyboard and layout. Smartboard reach and pen
input need their own hardware check.

## Decisions

- The experimental loopback host marks the existing teacher entry point. The
  React teacher shell owns layout and teacher navigation. The same settings
  component is used for lab connection setup. The external agent kit and media
  API connection keep their existing routes.
- The personal Mac host and live QA use the built-in OpenAI provider.
  In the earlier 0.177.3 probe, `persistent` added native mode instructions and
  sent `disabled` as the upstream reasoning effort. `ultra` sent `xhigh`.
  Preserve native mode handling and existing turn deadlines. Fast service
  and audio input are separate capabilities, not enabled by this picker.
  The host forwards `item/agentMessage/delta`, compact plan
  and stage updates, and supported non-secret `item/tool/requestUserInput`
  requests. The stop button calls `turn/interrupt` and cancels pending local
  work. The native sandbox and approval policy remain in effect. Context saves
  and imports follow the [work mode](#working-on-a-lesson). Reading stored
  private context still requires source access, including in prepare mode.
- A blocking native question stays open until a valid answer, native
  resolution or turn cancellation. Time spent waiting does not consume the
  turn deadline. Nonblocking questions appear in chat. Native questions
  and product approvals have independent lifetimes. Search, media and archive
  confirmations follow the individual tool request. Cancelling it dismisses
  its pending question immediately. A late answer cannot authorize the next request.
- Codex owns transport and retries. The host checks access before model work,
  steering, tool dispatch and returning results. A source removal revokes
  affected work. Retiring a running managed turn stops the entire process.
  On an abnormal account process exit, stop its isolated process group
  immediately. A helper may still hold the output pipe open.
  Native stream retries may continue after kit, status and local QR file
  reads. Direct proof reads and QR reads from a proof depend on current
  lesson permissions and mutable draft state. After either of those or any other potentially consequential call,
  a reported retry interrupts the turn. A new call ID could repeat an edit
  or payment. The host cannot inspect each internal network retry. Never
  blindly replay uncertain writes.
- One teacher-level controller owns the selection, drafts, status polling and
  pending send. The sidebar can switch conversations while one assignment is
  running. Another conversation receives only a pointer to the running request.
  Return to its conversation to answer. Collapse and navigation preserve work.
- Artifact actions carry a lesson ID and a confirmed material path or clip ID.
  The host resolves material membership again on click. Teacher actions reuse
  the guarded lesson switch, archive preview and canvas focus or camera.
  The sidebar does not contribute fields to Room messages.

The bundled App Server registers the manifest-verified Kit skill directory
with `skills/extraRoots/set` before starting or resuming a native thread.
Codex selects and loads skills from the read-only Kit while the working
directory stays in scratch. The four teaching skill names identify the tasks.
Codex 0.180.0 defaults to names and locations in its initial catalogue
(`omit_skill_descriptions`). Descriptions remain required metadata. Check
implicit discovery with natural requests and unrelated controls, without
mentioning a skill. Verify the resulting action and any necessary specialist
reference separately from skill reads. Only minimal test kits without skills need a
separate root hint. Leave skill bodies and examples on disk until selected.

Keep HTML density rules in the existing interactive HTML skill. No
turn-level prompt, extra skill registration or required skill-read sequence.
Native HTML and SVG work without a display declaration or wrapper, including
labelled A4 charts. Reserve the v1 bridge for canvas buffers and previously
declared layers. Controls remain outside passive layers. Existing full
viewports retain their Mac sizing checks. During print staging and digital
handoff the browser exercises v1 at 2× and back. It checks logical layout,
control values, buffer sizes and a small sample for loss of visible pixels
where the sandbox permits readback. A direct package import also inspects
scripted entries so a canvas created at load time receives the same checks.
A failed check must reach the author even when the preview image is optional.
This does not certify the physical display, print or Room. Test fresh offers on
the actual board with typed answers. Opening existing lessons stays unchanged.
A scratch link after a failed offer is not a delivered result.
`search_kit` and `read_kit` remain reference
tools. Search reports file sizes and the supported reader. Full reads take
up to six Markdown, HTML, CSS or JSON files totalling 70,000 bytes. Use
search excerpts for scripts or to narrow long documents. An optional worksheet layout citation needs a verified Kit file,
with no prescribed reading tool.

Codex advertises its own system skills independently of the Kit. When
`generate_image` is available, the host also grants read-only access to
`skills/.system/imagegen/SKILL.md`, `references/prompting.md` and
`references/sample-prompts.md` under that skill in the active runtime
profile. Missing or linked guides are skipped. These are optional design
references. Keep the profile directory, CLI scripts and API fallback outside
the grant. Use `generate_image` with working copies for edits. An empty
`references` list is normalized to an omitted field before approval and
duplicate checks.

`browser` accepts structured actions. Use a package folder containing
`manifest.json` for workspace and Kit inspections. Target errors suggest
a semantic selector or a page read without exposing raw browser errors.
A mutation action reports execution.
For isolated workspace and Kit packages, observation starts before scripts
run. `load` and step results can include `scriptErrors` (uncaught exceptions
and unhandled rejections), `resourceErrors` (element or policy errors) and
up to six short relative `missingFiles` names per observation. Counts can
overlap. Raw exceptions, external URLs and query strings stay private.
In the lab only the authorized canvas frame is observed during actions.
`wait` accepts a visible target with the usual 2.5 s step timeout.
Use `expect` with a semantic target and a condition when the expected outcome
is known. The conditions are visible, hidden (including absent), enabled,
text (trimmed inner text), value and count. The last three take an exact
string in `value`. A mismatch after 2.5 seconds stops that run and returns
a bounded observation. For an isolated single size, the failed expectation
also supplies a workspace screenshot via `failureScreenshot`. A successful click alone says nothing about feedback.
For instance, try a wrong answer, expect the hint, correct the input, then
check progress or reset within the same call.

Use `layout` without a target for scroll distances in CSS pixels and up to
ten hints from the first 400 candidate elements. A control's centre can be
covered, an ancestor can clip content or text can sit below the fold. Review
in context. Scrolling can be intentional and a clean report does not verify
readability, canvas drawings or every text node.

For an isolated workspace or Kit package, optional `viewports` takes two
or three sizes instead of `viewport` or `sceneCheckFrom`. Up to 24 million
pixels total. The same actions run in separate sandboxed pages in one
offline browser session. Each entry in `runs` has the viewport, results
and final layout. Open the `overview` path with `view_image` for a grid in
reading order. Use a single viewport and screenshot for detail. The ordinary
single-size call does no automatic layout scan or screenshot.

The optional isolated `viewport` uses CSS pixels and defaults to the package
size. For a standard player, `sceneCheckFrom` selects up to 12 scenes from
a one-based index. Sampling runs after successful actions in that disposable
frame. It shares the developer check's scene sampling and image decoding.
See [examples](../../docs/agent-video/README.md#optional-observations-in-the-lesson-chat).
A failed selector or input after earlier steps ends the list
with `executed: false` and a diagnostic. Completed observations remain
available under the same access and frame checks. Use a read or screenshot
in the same call to observe the result. Browser
reads report text and field-value coverage and next offsets. To continue
reading an edited state in a new isolated workspace or Kit call, repeat the
preceding actions before the next read.

The shared developer instructions keep the default worksheet format,
authorization boundaries and honest quality reporting. Source and
reference selection, page planning and the choice of checks follow the
current task. An explicit format request takes precedence.
Include media and search grant guidance only for available capabilities.
Keep reference handling on `generate_image` and codec recipes in
`docs/agent-examples/MEDIEN.md`. These hints never replace host checks
for access, worksheet printing, proof integrity or revision matching.

On thread start and resume, include the shared `communicationInstructions`
section from `app-server.mjs` once in the developer prompt. Let the status
line handle routine updates, including the initial announcement. Choose
distinct card titles without repeating the topic. Explain how learners
use a finished material or what changed. Default to one classroom prompt
or a short revision summary (one or two short sentences).
Reserve interim notes for decisions, blockers or significant changes.
Report checks when requested or relevant to use. Always disclose failures
or omissions.
Avoid repeating the request, visible results, progress or routine UI steps.
Ask questions when a decision is needed. Respect requested detail and retain
relevant teaching choices, citations, warnings and outstanding checks.
Apply this guidance at generation time. Models may still announce skill
use during a live turn. The host keeps the full reply and
continues to surface delivery warnings.

The worksheet report counts controls successfully exercised in the isolated
browser, separately for each role. A static answer key needs no input fields.
Locked, hidden required, changed and scrolling inputs retain their diagnostics.
Print-only hiding is reported separately from screen problems. The count
does not certify every field, the live embed or native printing.

Each explicit `view_proof` request returns the verified image, even for
a repeated selection. A grid contains one primary view plus up to three
additional views. Use a single view for a crop. The initial result lists
available views and identifies attached images. A proof ID selects a
specific version. Integrity checks still run on each request.

Codex chooses the work sequence, examples and checks. The host exposes
the requested output and available capabilities. Tool-specific instructions
belong to the deferred tool.

Worksheet drafts and revisions have no live write phase. Private drafts can
start without an open lesson. Standalone drafts and archive revisions retain
their source lesson. Studio passes confirmation data separately from model
arguments for a single handoff. Only `lesson.place` opens and closes the
archive or canvas phase for that handoff, checking the expected lesson,
session, revision and package versions. In Code Mode, `archive_worksheet`
exposes the save receipt through `structuredContent`, including `persisted`,
`lesson` (target ID), `worksheet` and optional `solution` paths and `canvasChanged`.
Older clients receive JSON text. A lesson ID is distinct from its full
breadcrumb. The external CLI contract is unchanged.

## Local records and recovery

The enabled preview opens the local store after teacher authorization, even
while disconnected. Each `_private/lesson-agent/conversations/<id>.json`
record uses schema 2 and holds an independent ID, title, status, creation and
activity times, ordered exchanges and a draft. The draft can contain uploaded
bytes and lesson-qualified references.

On first send, derive a compact title locally from the question. Prefer
an explicit German or English topic, then a short excerpt (up to 42 Unicode
code points including the ellipsis). Keep the original question intact.
Manual titles, existing records and legacy import rules stay unchanged.
No extra model call is required.

A separate draft version prevents a delayed save from replacing a newer draft. When a poll sees a newer draft
during a local write, request a full snapshot if the acknowledged version
still trails the observed version. `selection.json` remembers the last
choice. Active and archived conversations share one list, initially sorted by
activity. The first manual move stores only the visible IDs in a separate
private `order.json`. New conversations appear above ordered rows. Reject
stale permutations and concurrent order writes. Reordering leaves messages,
activity, revisions, selection and collection search ranking unchanged.
A status change closes the previous rename form. Keep the title read-only
while saving the change.

When retrying a failed draft save, accept an identical stored copy without
another write. If a newer draft differs, keep local edits visible and let the
teacher load the saved version or replace it. Replacing with an empty draft
explicitly deletes the saved draft. A further version change requires a new
decision. Keep the conflict visible and disable its actions while a replacement
write awaits acknowledgement.

File batches are read in selection order per conversation. Sending waits for
file reads to finish. Each row checks its own pending reads, unresolved sends
and draft errors before enabling management actions, even after switching
conversations. Moving a row to the bin waits for its last draft write.
If that write fails, reopen the source conversation and retry saving there.
Keep this sequence covered by `checkBackgroundDraft` in the chat UI browser test.

A transcript can only be attached once per submission.
Discard late preview results when the selection, source file, lesson or
connection changes. Closing the saved context list cancels previews still
loading from that list. Draft attachment previews remain independent.

Keep unfinished question answers, pending submissions and response errors
in memory for the same connection, conversation, turn and request. Never restore an approval from this state.

Before native exit or update, wait for queued attachment reads and draft
writes across conversations. Unconfirmed edits require explicit discard.
Cancelling keeps the local draft available for recovery.

A stored turn ID acknowledges its own draft. A completed or interrupted turn
can release the composer while the HTTP reply is still in flight. If another
conversation is visible, check the original turn before unlocking send.
Run `node experiments/agent-integration/check-chat-lifecycle.mjs chromium --drafts`
from the root for save conflicts and delayed replies. Repeat with `webkit`.

The store reads V1 `<sha256(lesson ID)>/chat.json` histories additively.
Each valid nonempty history gets a stable migration ID. Preserve the original
order and known update time. Unknown creation and message times stay unknown.
Imported conversations start archived. The former lesson ID records where a
file was found and cannot establish the true origin of an old quote. Existing
V2 records and deletion markers win on every retry. A damaged neighbor is
reported separately. Imported messages remain available for explicit
teacher selection and stay outside automatic searches. V1 context
files remain in their lesson folders and keep their content addresses.

Trash is reversible. Permanent deletion from trash requires confirmation and
replaces the conversation with a minimal marker. It leaves independent lesson
files, the V1 recovery source and backups intact. For a rollback stop the host,
preserve a complete copy of both stores and reopen the original archive snapshot
with its matching build. V1 cannot display new V2 turns. If both copies have
diverged, reconcile them before resuming writes. Never alternate writers or
remove tombstones to force an import. Use disposable synthetic archives in QA.

The host accepts one assignment at a time. Record its conversation, client
turn ID and request fingerprint before execution. Repeating the same request
returns its recorded state. A conflicting body is rejected. Streaming,
questions and answers belong to that assignment. Record separate receipts for
material and canvas changes. Only running turns may keep pending effects or
steering receipts. The conversation store marks unconfirmed entries uncertain
on completion, interruption or recovery of an unfinished turn after restart. Inspect the canonical archive and
board before deciding what still needs doing. Never replay an uncertain write.

Studio validates archive arguments before requesting approval or writing a
receipt. For lesson creation, stylesheet changes, links, renames and ordering,
it rechecks the approved target after recording the pending operation. If that
check fails before dispatch, the host withdraws the pending receipt and the
teacher can retry. A missing reply after dispatch still blocks a blind retry.

## Chat source references

Decision for the development branch: keep the current destination independent
of a source. The chat accepts a local tray drag and an explicit board
selection alongside ordinary file attachments. Up to eight references can
share a draft. The open chat highlights the composer without moving the input.
Tray drags indicate a reference and external files indicate an attachment. The existing lifted card lands on the reference
after the draft update. The composer accepts both dragenter and dragover so
a release on a newly entered child works in WebKit. Only drop changes
the draft. Reduced motion skips the flight. Returning to the
board restores its placement outline. Repeating a material refreshes it. A new selection replaces
the previous selection for that lesson (up to 100 visible objects).

`lesson-references.mjs` validates draft locators. On send the host checks
material path, size and modification time against the read-only inventory
and resolves the current title. This is a reference to live material, not
a frozen copy. Selection IDs must still exist at the pinned live revision.
A focus change alone is harmless. Resending after a board reload or edit
requires a fresh selection. The host tracks dependencies before dispatch,
stores resolved labels with the turn and supplies untrusted `references`
through native additional context. Files, HTML packages and pixels still
require their normal tools and rights.

With collection access, `inspect_canvas` for a different visible lesson
returns `saved: true`, the stored scene revision, objects, clips and listed
material paths relative to that lesson. It uses no editor session, staging
adoption, viewport, HTML runtime state, screenshot or live selection.
A missing or unconfirmed scene is reported explicitly. The saved revision
cannot be used for edits. Use `read_material` or `export_material` for
contents and `inspect_canvas` on the live target before editing.

## Personal host boundaries

The visible catalogue is searchable without an open lesson. Each returned
lesson is tracked for continued visibility, including titles from catalogue
searches, references and status. This does not grant file access. Removing
one of these lessons can invalidate the whole exchange. With collection
access off, the selected start view supplies the existing material and canvas
scope. Current attachments and explicitly selected context travel with the
assignment. The model chooses among available sources. Out-of-scope reads
return a restriction without asking the teacher or adding a temporary grant.
With collection access enabled under **Agentenrechte**, the assistant can read visible lessons,
material, saved context and canvas content within the existing tool boundaries.
Opening a lesson and confirming a write remain distinct operations.

For the local agent, a conditional catalogue GET can confirm the previous
teaching projection for the current login. Verify the archive identity,
open and check the file, and hash its entire UTF-8 text on every request.
Reuse the projection only after a 304 with the same ETag. Older servers
return the full catalogue. Both checks around the lesson context listing
remain mandatory. The projection carries no file permission or consent.

Collection consent and work mode have separate v2 scope hashes. Each binds
the verified recipient, canonical archive and profile paths and all five
directory identities (archive, _private, lesson-agent, conversations and
profile). Use inode and birth time in nanoseconds when available, otherwise
retain device and inode. Live checks still pin device and inode. Under the
store lock the first lookup imports only the exact current v1 scope or saves
the safe default. A revocation stores an explicit denial. Never search across
old device numbers. Older builds cannot see these new decisions.

A connected personal state poll reads both settings in one request. The
local helper can reuse its Python interpreter for nearby profile reads.
Each request reopens the store, takes the exclusive lock, checks each
profile and scope separately, verifies the store again and releases all
handles and locks before replying. The first lookup can still pin a legacy
value. Never reuse a previous decision to authorize a turn.

Only profile lookups use this serial pipe. Match each reply to its request
and reject incomplete results. A failed read discards the helper. During
a change or after a failed joint read, use independent checks. A missing
or invalid grant denies collection access. A damaged mode blocks work
that needs it. Explicit writes, conversation and file operations keep
their one-shot helpers. Close the reader on login replacement, disconnect
and host shutdown, or after 2.5 seconds without reads. Connected polling
can keep it alive throughout a session.

Uploaded and saved context documents report the exact text span supplied.
PDF reads report the total number of pages and the selected page. Use
`lesson_context` by file ID to read later pages or text offsets. Use
`read_material` for authorized archive PDFs. For scanned pages request the
page image. Each reply is bounded, and protected archive reads keep the
source version checks. Use `export_material` for a full local copy of an
archive file or HTML package in the agent workspace. The export tool and
the HTML skill describe stable identifiers for existing answer fields.
Exported templates contain no answers from the live canvas. The teacher
canvas matches compatible controls and handles possible loss locally.

### Native delegation

The parent decides whether and how to delegate. Its instructions point to
[optional examples](../../docs/agent-examples/SUBAGENTS.md) in the kit.
They are loaded on demand, with no automatic review step.

Codex 0.180.0 owns delegation. The account defaults to agents off. Only
managed lesson authoring threads enable agents and multi_agent_v2, to one
level. By default the assistant decides whether to split work. The composer shows
one robot by default. Hover or keyboard focus previews a second robot in
violet. Click to request teamwork for one message (both robots stay violet),
or click again to cancel before sending. The active state replaces suggestions with a non-submittable placeholder.
The optional `teamwork: true` belongs to the send attempt and request hash,
including retries. The app server appends an explicit user instruction to
that turn's model input only. Stored chat text stays unchanged. The request
respects user-specified counts and roles without enforcing a worker count,
changing permissions or creating a separate reviewer service.
Old device preferences are inert. A changed tool fingerprint uses checked
text restoration on the next turn.

Children share writable lesson scratch and its sandbox. A fresh task
(fork_turns="none") excludes parent messages, not workspace files.
Temporary threads need a fresh task because they have no saved rollout.
The app accepts dynamic tools, confirmations, chat output and handoffs
only from the current parent thread and turn. The parent can inspect
authorized earlier results with inspect_chat_result without opening an
editable copy. Keep the existing source and revision checks on every read.

For a blind listening task share the finished WAV and learner questions
without the key. See the [dialogue guide](../../docs/agent-examples/dialogue/GUIDE.md).
A fork with prior messages can inherit earlier audio but is not blind.
A spawn, measurements or transcript alone do not prove a listening check.

native-agents.mjs tracks parent-reported child activity, interrupts remaining
child turns at completion and aggregates attributable token deltas. Keep
breakdowns private. Missing counters yield an unknown total.

Codex owns the history, tool context, prompt cache and compaction. Tool
definitions persist with the native thread. A changed tool contract uses
checked text restoration. When recording usage, ignore other turns, including
the replayed notification on resume. The first current response on resume
establishes the baseline from total minus last. Invalid counters stay unknown.

### Native context and tools (Codex 0.180.0)

`chat-host.mjs` resolves the start lesson, grants and bound write destination.
`app-server.mjs` sends the teacher's request and attachments in `input`.
Each `turn/start` replaces the complete `additionalContext` map. Session
settings and mode are application fragments. Lesson metadata,
earlier fixture material and connected sites are untrusted observations.
Codex records changes and retains previous observations in history.
Removing a fragment cannot withdraw access. Keep the existing source
checks, thread retirement and checked text fallback. `lesson_status` reads
the live view. A manual view change never grants a different write destination.

The authorized flat tool list feeds Studio and diagnostics. `nativeCatalogue` projects the main thread list into
direct `search_materials` and `read_material` tools, applicable
approval tools, and
deferred namespaces. Thread binding hashes the projected contract.
In Code Mode discover specialist names through `ALL_TOOLS`.

| Namespace | Available operations subject to the current grant |
|---|---|
| `sources` | Live lesson status, archive navigation, lesson context, chat search and material exports |
| `kit` | Verified guides, curated examples and first-page previews |
| `materials` | Material actions, canvas inspection and capture |
| `canvas` | Native board edits, material placement, clips and agent undo |
| `worksheets` | Worksheet creation, revision, proof inspection, archiving and placement |
| `media` | Image, video, audio and QR tools |
| `websites` | Connected browser |

For example, use `sources__archive_request` and `kit__search_kit`.
The native skill catalogue provides paths into the verified Kit. A search with
`overview=true` reads the reference list on demand. Thread startup no longer
builds a separate sample of that list.

The websites namespace is present only with a connected browser. In Code Mode
use `websites__web_browser` for the connected browser. The independent
`canvas__edit_canvas` and `canvas__undo_canvas` tools require the same
destination and writing rights as before. Canvas edits take a
`command` object checked by the shared canvas protocol. Reuse a confirmed
`state.revision` matching `commitRevision` for the next edit. Reinspect
when the revision is stale or the write outcome is uncertain.
The [canvas contract (German)](../../docs/implementation/45_CANVAS_AGENT.md#native-zeichnungen)
covers editable labels, lines, arrows and styles. Local references resolve
within one batch. The returned `created` map contains persistent IDs.
Codex supplies the namespace separately at dispatch. Studio still verifies
each operation, including chained calls within one script.

The canvas skill points to the Code Mode tools on demand. Independent
material reads and canvas inspection can share a model step after the
target opens. A grouped `apply` returns `created` IDs and object bounds.
Use the confirmed state to check the requested geometry and derive a
separate clip command when appropriate. Keep its own authorization, save
and undo. Selection alone returns `selectedIds` without persisting. State
verification does not replace requested visual or interaction checks.

`archive_request` takes an `options` object. Studio registers each result
schema with the authorized catalogue before Codex groups the tools. In Code
Mode check `result.isError`, then use `result.structuredContent` for operations
with an output schema. Archive and chat search, material export, canvas
inspection and edits, and worksheet source selection expose named fields.
Every authorized material search returns the current excerpts, even after
the agent previously selected only IDs or the thread was compacted.

| Visual operation | Code Mode result |
|---|---|
| `read_material`, `view_canvas`, `search_kit`, `image_assets` | Named fields and an ordered `images` array |
| Worksheet proofs, `lesson_context`, `web_browser` | `report` and an ordered `images` array |

Use `image(url)` for selected views. Text-only results have an empty image
array. File-based detail work can use the native `view_image` helper in the
authorized workspace. For small labels in a scanned PDF, `image_assets`
can render a page and crop it. Dynamic tool image items in Codex 0.180.0
carry an image URL without a detail option. Older clients and mixed audio
operations keep the original content items.

The offline Astra test in `codex-host.test.mjs` uses the real server with
a scripted local model. It discovers a Kit example, follows its preview
path, chains two archive calls and uses a deferred QR tool. The next model
input contains the selected example and four worksheet images separately
from the report.

For new text-only pairs prefer `stage_worksheet` with two HTML entries
linking `style.css`. The host supplies both manifests. Use the Kit A4 portrait
margins (10 mm vertically, 13 mm horizontally) once and leave headroom
inside the 184 × 277 mm area. The PDF gate uses full precision for checks
and rounds distances only for reporting. For local assets or existing packages use
`stage_worksheet_pair`. In Code Mode staging, revision and `view_proof`
return `{report, images}` in `result.structuredContent`. After checking
`result.isError`, use `text(report)` and `for (const url of images) image(url)`.
Printing the result as text can expose large encoded images to the context.
A restored proof may have only a report. A detail may have only an image.

`search_lesson_chats` uses the selected corpus. Conversation searches
cover the current V2 chat, collection searches require the collection
read grant. Imported V1 passages are excluded from both searches. The teacher
can still explicitly include selected old text in the composer.
For the same lesson and path, all selected references must agree on the
archive location and revocation token. Imported V1 references have no
token. They cannot inherit one from a later reimport, in either order.
Authorized completed exchanges include accepted steering. The tool
returns bounded passages and reports continuation with `truncated` and
`next`. Use `passage` for a specific field or text offset. Rights and
provenance checks apply on each read. Historical results cannot authorize
a current write.

For an explicit continuation after interruption, `receipts: true` in the
current conversation exposes authorized confirmed or uncertain effects.
These are historical receipts. Read the current archive, material version
or board before carrying on. Private offers have their own verified
working-copy path through `reopen_material_result`.

Ordinary canvas captures, including authorized local HTML frames, stay in
the native thread as historical observations. They may inform private
offers and later revisions. A capture showing an external frame or a
material outside the granted source scope is limited to that turn.
The next turn starts from verified history in a fresh runtime.

### Composer suggestions

In the personal host a completed turn with a saved, reusable native thread
offers one optional suggestion. Only a visible, empty composer requests it.
The host validates the connection, conversation, turn and source permissions.
Even unchanged chat polls report the eligible local turn ID. The composer
waits for that ID before sampling and drops the placeholder as soon as a
poll withdraws it, including after a source removal. Native IDs stay private.
Changes to source permissions, a mode downgrade or an unreadable work
mode cancel pending samples. The host checks access before sampling and
again before returning text. It supplies the native turn ID and fixed prompt to experimental
`thread/sample` with MCP disabled. No new conversation turn or tool action
is authorized. Ignore failures, stale responses, abstentions and long output.
A new turn or dismissal cancels a pending sample. The UI never sends a
sample as a draft update until the teacher accepts it.

Enter copies the grey placeholder into the editable draft. A separate
Enter sends it. Holding Enter cannot send, Shift+Enter inserts a newline,
and Escape dismisses the suggestion. **Agentenrechte → Eingabevorschläge**
controls the local preference (default on). Each request may use additional
ChatGPT plan quota. Sample usage is separate from the main turn counters.
`native-history.test.mjs` checks input and cache counts across a sample
after restoring a thread with the previous permission profile.

### Working on a lesson

The shield and the connection settings share one **Agentenrechte** view.
The three presets control **Unterricht ändern** and **Ohne Rückfrage ändern**.
Draft turns both off, confirm enables the first, and prepare enables both.
Selecting the independent preset or enabling its switch authorizes the mode directly.
Changing one switch shows **Manuell** until a preset is selected or the
connection or teacher UI restarts. This is a local label. The actual controls
always reflect the host state. Selecting a preset preserves archive access,
web search and media grants. Each external grant still takes its own gesture.
The question marks expose details by hover or activation. Narrow windows
stack the three choices.

The host owns the mode for the verified recipient, local profile and archive.
It takes the mode from storage when accepting the turn. Model arguments and
tool results cannot change it. Collection access and the connection's web
and media allowances remain separate.

Studio requires the tool's explicit lesson selector for file and package
imports, material copies and canvas commands. A selected destination alone
cannot supply a missing required argument. Context saves and worksheet
operations keep their own optional or implicit lesson bindings. Adding a
link applies its title only on creation. Use rename to change an existing title.

- **Nur entwerfen** (`draft`) permits local production, validation and private
  offers. The teacher can adopt an offer into a lesson.
- **Vor Änderungen fragen** (`confirm`) is the default. It retains individual
  approvals for writes, including board changes.
- **Selbstständig vorbereiten** (`prepare`) permits ordinary changes to the
  starting lesson or a new lesson created in the assignment. With collection
  access, the model may also select each clearly requested existing lesson
  in turn using `archive_request` with `select_target` and its canonical ID.
  The host checks the destination and waits for the teacher view to be ready.
  An empty view can open a lesson without a prior canvas revision. Each board
  edit still needs a fresh target revision. Browsing alone grants no edit
  rights. If the destination remains ambiguous, prepare private drafts and
  ask in chat before assigning them. A complete lesson request may include
  archiving, placing, arranging, checking and revising its materials.
  On request, save an attachment as persistent context or import a current
  attachment or authorized stored context into the target without a second
  write prompt. Source rights and target checks still apply. A request
  for ideas alone calls for discussion. The model interprets the assignment.

A stricter mode stops the active assignment. The next assignment can use
broader rights after the teacher changes the mode while idle. Pending effects
are never replayed on a mode change.

The composer sends short corrections through the active native turn's
`turn/steer`. A correction is tied to the connection, conversation, host turn
and native turn. It does not answer an approval. Check the acceptance status
before rephrasing a correction. Uncertain delivery must never be retried
automatically. Keep an unsent hint in memory across conversation changes
for its original connection and turn only. After completion, the teacher
can explicitly reuse the text as a follow-up or discard it. Never send it
automatically. During cancellation, lock the stop action and show the
stopping state beside the input.

If the start of a pending question is outside the visible history, show
**Antwort nötig** above the input. The same action in another conversation
returns to the originating turn. Move focus to the question on request,
preserving the reading position until then.

Ordinary assumptions and asynchronous questions may appear as progress.
A blocking model clarification pauses the turn clock until resolved or
cancelled. Cancellation supplies no answer. Product consent still requires an affirmative decision
where applicable. The personal authoring turn has a 20-minute ceiling,
including time spent on corrections. Provider and write deadlines remain
independent.

The composer sends no board permission. The host rejects legacy turn-level
`canvasRevision` grants. The canvas command still requires the current revision
and rechecks the teacher session before writing. Selection alone has no
storage receipt or undo step.

The last confirmed board change can be reversed with `undo_canvas` in the
same conversation and login while the teacher session and revision match.
The teacher canvas holds the inverse in memory. The host retains one private
receipt after the effect has been saved. A subsequent board write replaces
that opportunity. A teacher or Room conflict invalidates it. A selection
alone does not consume it. Undoing placement leaves archive materials intact.
Undo never recalls sent content or provider charges. Restart clears undo.

The host stores a versioned read decision outside the archive in the local
profile. Connecting another account does not inherit it. A grant can outlive
logout and restart for the same verified recipient, profile and archive.
Changing the decision invalidates the affected runtime. With a consistent
collection scope, moving between lessons keeps the native thread warm.
Without that grant a new start lesson changes the implicit source scope.
The personal assistant uses one durable native Codex thread per compatible
conversation. The last completed local exchange records its thread and runtime
generation. Resume validates the recipient, current grant, tool definitions and
cumulative source proofs before `thread/resume`. A lesson change by itself does
not invalidate the thread. Scratch files, tool permissions and live Undo belong
to the current runtime. Reopen saved results to recover working copies.

The personal host stores only the validated rollout JSONL for each
checkpoint under `_private/lesson-agent/native-threads`. Archive backups
include this copy. Permanent conversation deletion removes it. A binding
covers the managed recipient, model, Kit and tool contract. Plan-era subjects
cannot establish the native user and workspace. Do not copy their grants,
work modes, raw histories or media authorization. The local transcript and
independent lesson files remain. Old protected offers require their original
recipient proof. Before migration, place any needed private offers in the
lesson while the original authorized connection is still available.
Ordinary Canvas inspection, selection and editing leave the thread eligible
for reuse under the current source rights. Old Canvas states are historical
observations. Mutations still require a fresh revision and Undo a live proof.
A teacher stop confirmed by the native thread may preserve the checkpoint
without completing the turn or offering suggestions. Timeouts, revocation,
late stops during save, manually selected history and captures outside normal
source authorization cannot establish one. The text fallback can include the
teacher questions from a contiguous interrupted tail for the same recipient
after verifying source rights. It never supplies a partial assistant reply. The visible local conversation can still show those
exchanges. Ordinary chat uploads stay with the native conversation.
Selecting a lesson or work mode leaves this conversation history intact.
Native checkpoints saved before the binding change use the verified text
fallback once, then start a new native checkpoint.

In Code Mode, `inspect_canvas` and `edit_canvas` share a state schema for
objects and clips. A persisted edit with `state.revision === commitRevision`
provides the confirmed geometry for verification and the next command.
Refresh after uncertainty or a conflict. For live reads Studio checks the active lesson ID
against the resolved target and revalidates the source after inspection.
For `view_canvas`, inspect `result.structuredContent.revision`
and display the snapshot with `image(result.structuredContent.images[0])`. Completed turn responses expose the answer separately from
historical progress so an earlier phase start cannot imply successful placement.

The personal Mac host offers `view_canvas` for one on-demand screenshot.
It uses the live teacher WebView and returns one native image for the visible
Canvas or the visible portion of a material or native drawing object.
Optional `expectedRevision` rejects a different scene. Inspect and confirmed
edit states include approximate `layout` hints in scene units. The current
viewport and display remain in place. The isolated material browser covers
workspace and Kit packages. Its Canvas-frame actions are available in the lab.
The teacher session returns capture data to the host without exposing images
in the HTTP job results.

If resume is unavailable, the host uses `thread/inject_items` to restore up to
128 KiB of checked question and answer text under the current permissions.
This covers account switches and pre-existing conversations. Imported V1
history requires explicit selection and consent. The current conversation and
current teaching state are the primary working context. To recover older
passages, use `search_lesson_chats` with `scope: conversation`. It searches the
full saved chat and returns approved excerpts without a collection grant.

Saved worksheet previews retain the content digest of the corresponding
rendered draft. The host verifies it against the installed package on placement
and reuse. A saved preview without a digest cannot be reused. A confirmed
rename advances only the matching display name in a listing proof. It never
replaces the digest of the file itself.

The host checks tracked sources before turns and tool replies. Losing
visibility, removing tracked material or context, or disconnecting retires
the affected runtime. The archive signals removals at commit time. A quick
restore cannot revive an invalidated thread. A pending read can invalidate
a lesson before the material path is known. A temporary grant expires at the
end of the assignment.
When removing a lesson context file, retire an idle navigation thread if
its tracked set includes that file. Listing metadata counts as observation.
While busy, keep the broader lesson check because reads may still be pending.
Continue invalidating pending previews, suggestions and access checks.
A new permission context gets fresh scratch and staging directories. A
compatible scope can keep its warm thread. Conversation switches can reuse
the signed-in Codex process. Codex owns prompt cache keys and cache hits.
Keep independent conversations isolated even if they start with identical
instructions. Compare cached input separately for new threads, follow-ups
and subsequent model calls within a turn. Startup attempts to remove abandoned private
scratch directories. New connections never adopt their contents.
These controls cannot retract completed transmissions.

A context file read that overlaps a revocation must fail before returning
bytes. A state poll uses the chat version from before its asynchronous reads.
If that version or access changes, the host retries once. A second access
change returns HTTP 409 so the client requests a full snapshot on its next
poll. Unchanged polls skip the context listing. Active turns still check
their tracked sources. Use the same verified settings within this one
read only. Draft change receipts need just the conversation versions.

The native App Server already emits text deltas. The local host accumulates
them by message ID. A visible, selected live exchange coalesces updates for
90 ms before requesting state with its last stream version (`after`). If
the conversation version and stream are unchanged, wait up to 160 ms for
text, an input request or cancellation. The wake-up carries no content.
Recheck the login, archive and permissions before returning the cumulative
snapshot. Disconnecting cancels only this wait. Other conversations receive
no stream version or text. Keep a single state request in flight per view.
Idle, background and approval reads keep their regular polling paths.

### Transfer from chat

`chat-material-transfer.tsx` carries a reference in memory. A drag
contains only a local identifier. `App.tsx` checks the current lesson and
conversation. The material button, open material panel and temporary
archive target use archive-only adoption. The canvas and the temporary
fullscreen Canvas target resolve the same entry before placement.
A repeated placement uses the regular canvas duplicate dialog. Show placement
errors only for their target lesson. A newer reference click cancels the
previous lookup and any pending focus on the canvas.

While a transfer is pending, the canvas declines another drop. In
`lesson-chat-shell.browser.mjs`, hold the first adoption to check that
boundary. Before repeating the placement, wait for the successful board
write containing the image at its archive path. Toolbar buttons can already
be enabled. Use a fresh archive per browser because identical file contents
can trigger the duplicate check even when the file names differ.

A worksheet offer adopts all supplied roles and places the student copy.
Confirmed references can be dragged separately. Each private result keeps
confirmed receipts per lesson. The current lesson selects the receipt.
A new destination or revoked reference can be filled from the original
private copy. The host checks archive membership and removal tokens before
reuse. File imports reuse identical content and preserve different contents
under distinct paths. An uncertain write still blocks blind retries.

Draft files use the ordinary file import. On send, the material-enabled
host preserves supported new uploads as indexed private snapshots in
`uploads` on the exchange. They use the existing material result store,
recipient check, adoption receipts and conversation purge. They do not
count against offer limits or appear in model result searches. The UI
receives projected metadata only. Text sources and old name-only records
have no invented material target. Single HTML source files are distinct
from validated interactive packages.

For follow-ups, the private store also retains direct text uploads outside
saved lesson context. Include up to four recent text descriptors in the next prompt for the
same conversation and recipient. Use `lesson_context` list for older sources
from completed requests. Read a selected source with `lesson_context` by ID
without a lesson. Keep text out of transferable cards and leave old records
unchanged.

### Private offers

Shell files can expire immediately after an assignment. Use `offer_material`
to preserve a finished worksheet, HTML package, file or link with its
private conversation. Store verified copies independently of the transient
workspace. The host revalidates access and material identity on use. The placement action names the active lesson for keyboard users.
Keep missing targets, previous destinations and uncertain writes visible.
For images, use `mediaEffectId` to associate a generation receipt with its
result in the same reply. A confirmed material reference replaces the private
preview. Standalone images keep their preview without a generation label.
Keep uncertain outcomes and genuine preview failures visible.

The green check at the top right of a material means the active lesson's
teacher canvas currently contains that material. Archive adoption alone
does not qualify. Chat and drawer use the same material lookup. Prefer the
referenced archive path or its unambiguous legacy name, then a byte-identical
copy in the same listing. The locate action follows the placed copy. Preview,
download and write operations keep the original reference. Removing the last
instance, undo and switching lessons update the indicator from the current scene.
Keep the audio player available after adoption. Its title opens the reference.
Drag the preview (or a media title) to the board. Tab to reveal **Auf der Tafel platzieren** for keyboard
use. Both paths use the same verified archive adoption and teacher placement.
A worksheet pair retains both archive entries and places the student sheet.
Audio offers and standalone speech segments share the inline chat player.
Play, seek or download loads the authorized preview on demand. The duration
appears when metadata loads. Drag the offer header to place it on the board.
The timeline stays separate. Download copies the original preview bytes
without adopting the result. The Mac teacher window uses the native save
dialog via `save_chat_audio`. Browsers use a download link.

Confirmed speech clips stay out of the running reply. For a completed turn,
a composed audio offer (no individual `mediaEffectId`) replaces the clip
list and carries distinct transcript warnings. If no such audio offer is
available, an MP4 with a detected audio stream or a verified interactive
offer containing a nonempty audio asset or an MP4 with sound serves the
same purpose. The private offer records `hasAudio` from the verified kit
inventory. If there is no separate audio file, the bundled local ffprobe
checks frozen MP4 assets within a shared ten-second budget. Timeout keeps
the speech previews available. No filenames or media bytes are needed in
the chat projection.
This is a turn-level display rule. It cannot prove which clips were used.
Older offers without the flag keep their previous display. Keep uncertain
charges visible. If interrupted or missing a usable final track, retain
individual previews. A directly offered original replaces only its own clip.

An audio offer stays playable and downloadable during adoption and after an
uncertain result. For audio, image, video, single PDF files and digital HTML
results a new drag or **Prüfen und platzieren** in the original lesson
requests recovery explicitly. The host checks access, target and frozen bytes,
then compares same-kind, same-size files by content, including renamed copies.
Digital packages use the verified manifest ID and the full package version.
A changed or ambiguous package blocks recovery. Worksheet pairs and links
retain their separate adoption rules.
An existing match supplies the reference. Only a verified absence allows the
regular import. Failed checks stop placement. Ordinary repeat requests return
the receipt without writing. The teacher canvas checks placement independently.
This path needs no new model turn, listening check or speech request.

Check the archive after uncertain writes. Purging the conversation preserves
adopted materials. Paste a PNG, JPEG or WebP into the chat composer to use the
normal attachment preview, limits and send flow. For the shared native acceptance,
use the macOS screenshot-to-clipboard shortcut and Cmd+V in the teacher chat.
Check preview, removal and a sent image in the protected model input, then
paste text and verify the canvas keeps its own paste behavior. Also drag a
worksheet, a PDF and an MP3 at different zoom levels. Cancel one drag and
check that no material was adopted.

The host checkpoints a complete private offer before reporting tool success.
An interruption can leave an authorized result in the conversation without
adopting it. Use `reopen_material_result` without an ID to discover results
in the current chat. Filter by title with `query` and continue after the last
returned ID with `after`. For material already in the archive, find lessons
by series and inspect their material lists. The newest result need not be
the best reference. Supply an ID alone to open a fresh editable copy. Only a
result opened during this assignment can be the `revisionOf` of a new offer.
A revision of a worksheet needs a fresh check of all supplied packages. Opening a
private offer does not reload later teacher edits from the lesson archive.

Standalone PDF offers use the same verified file for PDF.js page one and
the browser link. The preview transfer limit is 16 MiB. Opening the original
uses the normal file limit of 128 MiB. Opening either role of the current
HTML pair preserves the other role's assets until expiry or revocation.

For a previously attempted worksheet handoff, the normal placement path
checks the confirmed target and any listed package with the expected ID
and archive path. An identical content hash confirms the existing role
without another import. A mismatched or ambiguous package blocks recovery.
The placement still checks the current teacher session and canvas revision.

### Worksheet checks and handoff

The default is a worksheet and a separate solution. When the teacher
explicitly asks for no solution, pass `withoutSolution: true` to
`stage_worksheet` and omit both `solutionTitle` and `solutionHtml`.
For local assets use the same flag with `stage_worksheet_pair` and only
`worksheetPath`. Mixed requests and incomplete default pairs fail.
Never substitute a dummy solution, PDF or digital-only import.

Both tools converge on protected, independently versioned copies. The latter
preserves the package inventory, including scripts and local media. New
printable worksheets use shared pages. Plan each role independently before
rendering. Older archive materials remain readable without conversion.

The product print host creates a temporary PDF per role. The checker compares
its actual pages with the planned sections and checks A4 dimensions, blank
pages and margins. Browser probes run on isolated copies. Screen geometry is
measured after the document and its stylesheets load. A stylesheet load
failure stops the check before it produces screen proofs. A separate digital
view exercises controls, leaving the printable original untouched. Inspect
the numbered screen and print images of every requested role for content, layout and
usable writing space. A local warning can be intentional. The check cannot
judge the teaching value or certify a visual review.

Both staging tools create drafts without a revision flag. For an archived
revision use `read_worksheet_source` then `revise_worksheet`. The host derives
revision placement and role count from the verified source.
Single worksheets use `live-kit-single-<uuid>`. Ordinary `live-kit-<uuid>`
packages still require their `-loesung` sibling. Never infer intent from a
missing file. A single offer, archive receipt or reopened copy has no
solution path. Only the student sheet is placed on the board. Replacing a canvas element still
requires its explicit ID and expected revision.

Only the pending draft in the same authoring turn and target can be reused.
For identical input, source and test answers, the host rechecks package
versions and all proof files before returning the same proof ID with an
empty image list. Changes require full checks. Each preview matching the
preceding image byte for byte for that role, view and page is identified
in the report and omitted from automatic delivery. Use `view_proof` if
the earlier image is unavailable. Failed staging clears the pending draft.

Small previews accompany the initial report. Within the same two-image budget per
role, prefer the filled screen when available. A flagged field or print page can take the corresponding first
page's slot. The saved cover always remains the first blank print page. Request a particular view with
`view_proof` using the returned proof ID, role and state in `page`, and the
one-based `number`. Older images count towards the model request limit.
To compare up to four existing images, append an `additional` list of
`{page, number}` to the first selection. The grid uses reading order.
Alternatively pass `crop` with x, y, width and height in original PNG pixels.
Both paths verify all requested sources and image versions before returning
one image. They reuse the isolated raster tool without rendering the HTML again.

Both staging tools accept optional `testAnswers` (up to 24 synthetic text
answers with unique field `id` and `value`, up to 1000 characters each).
Use invented examples only. Filled proofs can remain in private results.
Regular field checks still run first. Custom answers request fresh proofs
even on a reopened pair. Notes can point to a crop of the filled view when
input is shortened or needs scrolling. A print CSS check on the disposable
screen page can flag invisible input. This is separate from the mandatory
blank PDF and the native print dialog. A lower PDF margin below 11 mm
gets a reminder to inspect the page. The existing hard margins are unchanged.

A new failed attempt does not make the earlier draft eligible for handoff.

If the last confirmed pair is incomplete, `read_worksheet_source` without
an ID reports `missingSourceId` and lists other complete pairs when available.
Even a single alternative needs an explicit choice. An explicit missing ID
fails, and revision still requires reading the selected pair first.

The private result retains the original numbered PNGs as one optional set
(up to 32 MiB). The verified cover can serve both as the thumbnail and as
page one. Reopening the original returns its proof ID and available views.
Use that ID explicitly to inspect the saved original even while revising a
copy. The host checks access and the saved offer's bytes on each request.
Earlier authorized source versions remain usable during ordinary edits.
The archive records an explicit material removal separately, so a new file
at the same path cannot restore access to the old source. Current writes
still verify their target and expected version. When an
older offer or a large result lacks the set, stage the unchanged copies to
produce new evidence. No proof ID is transferred to a different revision.

The private card opens the student HTML. No archive or solution buttons
overlay the preview. Drag to the material tray or canvas. The solution remains
available after adoption. The preview comes from the first student print page. Mismatched
images do not replace the authorised HTML. On an authorised placement only
the student sheet goes to the board. After technical and agent review,
digital preparation can proceed while native print acceptance remains open.
Do not describe a browser proof as a native print or archive the test PDF.

### Web research with managed Codex

The managed account starts with hosted search disabled. With automatic
web research enabled, the personal lesson thread uses native live search
directly. The same setting applies on resume. The dynamic tool set forms
part of the history binding, so changing modes replaces the runtime before
the next request. Disabling automation interrupts an active native turn
because hosted search cannot be interrupted separately. Shell networking
stays disabled.

By default, the main thread has only `search_web` for search. The host
asks for the exact public question and starts an ephemeral live search
with the selected model, a separate read-only directory and no lesson
tools, attachments or chat history. Codex may reformulate the question.
The host checks approval before dispatch and before returning the result.
Neither path limits the number of sources, sets a per-query deadline or
caps question or answer characters. Transport size limits, the overall
assignment deadline and cancellation still apply.

Native source cards use exact HTTPS links cited in the answer and verified
against completed search events from that turn. The manual path verifies
the structured selection against its own search events. Website content
is untrusted. A search result alone does not establish that a PDF was
visually inspected, a video played or a file imported.

Standalone HTML uses `import_package`. Its approved import owns an archive
phase independent of any staged worksheet pair. The draft stays available.

### Visible online browser in the personal Mac preview

`web_browser` is a separate dynamic tool. Availability and image support
participate in the thread binding. The teacher client sends the existing
embedded app names and direct URLs as address hints. They confer no access.
With automatic research, `reader` accepts up to four public URLs per
parallel batch. Independent temporary contexts preserve the active tab and
its references. Both `pdf` and `download` can reuse the current PDF without
another transfer. The ordinary `browser` tool and shell retain their isolation. No site recipe or additional model is required.

The host needs the matching full Playwright Chromium installed on the Mac
(`npx playwright install chromium` from the web app with its locked dependencies).
Desktop staging copies Playwright, not the browser binary. One verified
connection shares a single visible Chromium instance, including parallel
readers, to avoid duplicate macOS Dock icons. Each approved origin retains
an isolated context. The host calls `finish()` in the turn’s `finally` block.
Success, failure and cancellation release every public and account context
owned by that turn. A parallel reader releases only its own contexts.
Only explicit handoff keeps a window alive until its last tab or the
connection closes. Chromium exits after the last context closes.
A later turn starts fresh and can restore saved sign-ins with approval.
The HTTPS proxy checks public IPv4
destinations and connects to the checked address. Cross-origin navigation,
service workers and WebSockets are restricted. Some SSO flows and complex
apps may need manual use elsewhere. Uploads and unsolicited downloads remain blocked.

The connection's `search` grant (gesture scope `research-v3`) also covers
public browsing, form interaction, navigation and supported temporary
downloads in every lesson mode. The verified host supplies the grant.
Each turn uses its own public contexts. Never hydrate those contexts from
stored sign-ins or reuse them as account contexts. Explicit `account`
and `login` requests use the regular approval path. Turning the switch
off aborts transfers, resets the reusable PDF and closes controlled public
windows. Further opens require confirmation. Handed-off windows remain
under teacher control. Lesson edits and adoption have independent rights.

For temporary manual verification, `verify` foregrounds the existing tab
and waits for the teacher's explicit response through the website approval
UI. `verifyDownload` also arms one supported file capture during the pause.
Neither mode clicks a control or reloads the document. The studio serializes
browser calls. Continue checks access, origin and sensitive fields again,
discards earlier references and returns a fresh page read. It never certifies
that the website accepted the check. A missing file is reported explicitly.
Closing the tab, cancelling, revoking the grant or timing out ends the pause.
The teacher has five minutes to respond. An active transfer can complete
for up to 20 seconds after the response. `login` remains separate, and
`handoff` leaves the browser with the teacher without resuming.

Use `downloadClick` with a current visible download control to capture one
Chromium download, including a same-origin blob. Automatic search covers
public contexts. Account contexts always require confirmation for this click
because it can spend quota. During a public download, embedded HTTPS GET
frames can load verification widgets. Top-level navigation remains restricted.
If that click starts a main-frame GET to another HTTPS host, cancel
navigation without replacing the document. The public file reader can
retrieve one eligible file without credentials, redirects or functional
query parameters. Never pass an external document to the tab. This path
shares the same size, MIME and signature checks as direct retrieval.
An external transfer failure or timeout can include the visible page
changes for agent review. A dialog or preview alone does not confirm
an original download. Never replay a possibly quota-consuming click.

`browser-files.mjs` temporarily enables Chromium downloads in a private
directory for the selected context. Only an event from the selected main
frame is eligible. Check suggested extension and file signature, progress
and final size (16 MiB). Restore deny and remove temporary files on every
exit. Only the referring page may become a citation. The agent gets a
random scratch filename and no browser token or signed download URL.

The separate `pdf` and `download` modes accept direct public HTTPS file
addresses or observed anchor refs. Outside automatic research each transfer needs approval, even with a
navigation grant, and draft mode blocks transfers. No cookies,
redirects, query strings, fragments or private network destinations.
File URLs with only UTM source, medium, campaign, term or content tags are
normalized before approval, transfer and citation. Compare the same normalized
address when reusing the last approved PDF. A URL with functional parameters
cannot select this cached copy. The public file request
identifies Tafelraum by its project URL without user or lesson details.
`browser-files.mjs` pins the checked IPv4 address, checks MIME and file
signatures and limits transfers to 16 MiB. Supported files are PDF, PNG,
JPEG, WebP, MP3, WAV and Ogg audio (Vorbis or Opus). Audio downloads use the same
search permission and temporary workspace as documents. PDF pages use the existing Poppler tools (pdfinfo,
pdftotext and pdftoppm on PATH). Omit the URL for subsequent pages of
the last approved PDF in this turn. Reading and saving that PDF share
one approved byte buffer. An observed file link can have long opaque
path segments. Keep the opaque address out of model results and use
the eligible referring page for citation. Files and page images use the same
descriptor-based scratch transfer as screenshots. No automatic import.

With automatic research off or for explicit account access, the initial approval names the destination. An optional grant covers
ordinary same-origin links for this turn. These navigate directly instead
of dispatching arbitrary click handlers. An inspected destination can
reuse this grant after rechecking the same link in the current document.
Trial hit testing catches obscured first clicks before approval. A download
anchor reports the available file operations without a click. With automatic
research enabled the same unchecked option explicitly includes recognized
research controls. Both grants are required for an account search, filter,
preview control, dismissing a notice or rejecting optional cookies without
an extra prompt. Check every action before starting a combined request.
If any action needs approval, ask once for the whole request before dispatch.
Recheck live targets, forms and verified link destinations at each step.
Stop on changed permissions or targets. Account control actions remain
blocked in draft mode. Handoff leaves the window with the teacher until closed.

Website access is scoped to the verified ChatGPT recipient and HTTPS origin.
Both persistence choices default to off. **Angemeldet bleiben** retains an
AES-256-GCM snapshot of relevant Playwright cookies, local storage and
IndexedDB under the private host's `lesson-chat/websites` directory. The
recipient and origin bind the ciphertext. The personal Mac parent owns
the per-site encryption key and optional separate website login in Keychain.
Only the child pipe carries key material. The renderer handles choices
and hostnames. Keep the directory out of the archive, model workspace
and distribution. Closing the connection destroys live contexts.
**Website-Zugänge** and approved `forget` remove saved local access.

Sign-in pauses observation. For a single conventional HTTPS POST login
form, the optional AppKit dialog accepts credentials directly from the
teacher. On later visits the browser may submit a matching form once per
origin and turn. Changed forms, MFA and unsupported flows stay manual.
No automatic credential capture from the website.

Large snapshots default to a compact overview. `full` and `offset` expose
all rows. `find` searches the full snapshot for a phrase or any of several
phrases with optional `around` context. In `tabs` mode it returns matching
rows and usable references for each accessible tab in the current site.
`changes` reports added lines and a removal count for the current document.
`reader` extracts visible text from the main content or a selected subtree.
Pointer targets retain adjacent context even when their own role is generic.
A numbered `map` provides action refs without modifying the live website.
`scroll`, `back`, `forward`, `newTab`, `tabs` and `switch` navigate the current
origin. `link` inspects a clean destination without claiming a visit. Document
state belongs to each tab. References survive paging and tab changes and
expire on navigation. Revalidate the target before interaction. `waitFor`
waits up to six seconds for text in a snapshot. `tab` targets a page without
selecting it. `batch` accepts up to eight independent reads, screenshots or
new tabs from checked link references. It never submits forms or grants
access. If navigation fails, close the newly created tab and preserve the
original tab and its references. Direct opens also close their failed tab.
A switch changes the selected tab only after successful activation and
an origin check. If the requested tab has closed, the current references
remain usable. Element captures scroll to the target and wait briefly for image
decoding before rechecking the page.
`cite` attaches a source independently. `website-page.mjs` strips navigation
parameters from eligible document paths or uses a same-origin canonical URL.
Query-only results can lack a reusable link. Image-capable models can save
a viewport or element PNG in scratch. Offering that path in the same turn
also records its eligible source with the offer ID. A later citation of the
same page preserves that ID. When a search result and an offer resolve to the
same normalized URL, keep the explicit offer association. The chat binds each
validated HTTPS destination once, preferring the visual offer, then a
matching inline citation, then the remaining source list. Older messages
can match by unique title when the source has no offer ID. Ambiguous
titles stay unassigned. Unverified Markdown destinations remain inert.
The renderer suppresses redundant standalone opening prompts for linked
cards without changing the saved answer. Multiple remaining sources
share a collapsed disclosure. A single remaining source stays visible.
Start the first visible sheet on the text margin. Use the actual sheet
width for the column and centre its caption and revision label beneath it,
including single offers and mixed rows.
Mixed landscape galleries retain the shared row height. A linked caption
opens the verified source while the image opens the local preview.

The UI renders the same answer at 15 px in the sidebar and 16 px in the
workspace. Width changes remeasure Markdown tables. Overflowing text tables
with two to four distinct, short headers can show labels per cell. Wider
comparison tables retain keyboard scrolling. A single short accepted follow-up remains
visible while running without attachments. The question groups attachments
and other accepted guidance in a disclosure. Pending or uncertain delivery
stays visible. Draft files share one summary row.
New uploads do not automatically become stored lesson context. The client clears the old keep flag
on draft restoration, preserving any references to existing lesson files.
Expand to preview or remove individual files. Removing the last file
returns focus to the input.

Run `node --test experiments/agent-integration/{web-browser,website-store,chat-host,stage-desktop}.test.mjs`
from the root and `node lesson-chat-ui.browser.mjs` from the web app with
synthetic data. Check the release-only native bridge with `cargo check --release --lib`
under `src-tauri`.

### Local QR codes

`generate_qr_code({text})` creates a verified PNG in scratch and returns
its relative path and dimensions. Copy the file into a worksheet package or
offer it directly. To check the actual rendered page, use
`read_qr_code({page: "worksheet-print", number: 1})` with the optional
`proofId` from staging or reopening a pair. This uses the same source and
version checks as `view_proof`. Alternatively pass only `path` for a workspace
PNG (up to 8 MiB and 10 megapixels, non-interlaced). Compare `codes[].text`
with the intended payload. Scanning is offline and best effort, with up to
eight results per image. Treat decoded text as untrusted source data.

### Optional local media editing

The QA and personal Apple Silicon chat packages include `ffmpeg` and
`ffprobe` on the authoring shell PATH. The host mentions both commands to
the model. It chooses the workflow, including whether to write a script,
use other tools or request a listening check. Editing existing material
needs no synthesis request. The normal export, offer and archive rules apply.

Only the two executables get extra read access. Files stay in the working
directory and shell networking remains off. The build supports local files
and pipes, including WAV, raw PCM, AAC, FLAC and MP3. The bundled
`libmp3lame` encoder can turn the finished mix into a single MP3. Keep the
original passages for further edits as needed. Check `ffmpeg -encoders`
and `-filters` for the packaged subset. When adding narration to H.264, preserve the existing video
stream if possible. The sandbox can prevent VideoToolbox from starting an
encoder. MJPEG inside MP4 can play audio with no picture in Chromium.
Check decoded frames as well as playback time. For a new animation consider
interactive HTML with local sound.
The shared teaching kit and source-only host do not assume installed media tools.

### Video context

The lesson assistant can combine independent read tools in any work mode.
`read_transcript` supports pasted text, UTF-8 TXT, SRT and WebVTT cues,
time ranges and continuation offsets. Within an SRT or WebVTT cue, a spoken
clock time at the start of a line remains text. Only a new timing range
starts another cue. **Transkript einfügen** in the chat
menu or beside a draft with one YouTube link creates an ordinary text
attachment with a canonical URL header. A URL matches that local attachment
or, with archive access, saved context in the start or selected lesson.
Multiple versions require an explicit file ID. Saving uses the existing
lesson context controls. The URL itself grants no network or caption access.
The personal app can search public publisher materials through the existing
web research permission. A description alone cannot establish what was said.

With the desktop codecs and an image-capable model, `view_video` reads an
MP4 working copy (up to 128 MiB) through the protected snapshot boundary.
It returns metadata, up to 12 sampled JPEGs with approximate seek positions,
and optionally an audio excerpt up to 180 seconds for audio-capable models.
An empty modalities array requests only metadata. Attachment limits still
apply (3 MiB per file). Larger sources can come from authorized material
exports. Sampling may miss events. No direct video input is assumed.
For source tests set `TAFELRAUM_LESSON_CHAT_RUNTIME_DIR` to a staged runtime
containing media/ffmpeg and media/ffprobe.

### Optional native listening

In Code Mode discover `media__edit_speech` with the staged codec runtime and
`media__listen_to_audio` with audio input. Editing an existing local clip does
not require a provider grant. The Studio dispatcher keeps the flat tool names.
Check both catalogue variants in `app-server.test.mjs` with and without
`TAFELRAUM_LESSON_CHAT_RUNTIME_DIR`.

Workspace authoring exposes local `measure_speech` independently of model
audio support. Only `listen_to_audio` requires audio in Codex `inputModalities`. Both reads use the normal source
and session checks and the same bounded decoder. Measurement returns only
numbers and an activity flag. A supplied clip word count enables gross and
estimated active rates. Quiet intervals use 5 ms RMS frames at about −50 dBFS
and a 150 ms minimum inside speech. These are detector settings, independent
of editorial preferences. Compare against known joins and audible context.
No transcript, speaker assignment, automatic edits or paid calls are implied.
Previously approved exports and reopened offers use their workspace paths.
Use `lesson_context` read for an attachment or saved source. It creates a
fresh workspace copy. The initial text includes metadata and retrieval
instructions. Existing attachment limits apply (3 MiB each, 8 MiB total).
The desktop snapshots up to 128 MiB, forces a local container in bundled
FFmpeg, selects the first audio track and returns one `inputAudio` item
(mono 24 kHz PCM16 WAV, at most 180 seconds). Source-only development
without a staged media runtime uses macOS afconvert with fewer codecs.
The original stays intact. Only the clip enters the model conversation and
can remain in its private history. Prefer short excerpts. No separate transcription,
media API key, automatic review or synthesis retry is involved.
Both live hosts pass clips through the native tool protocol. They do
not rewrite or replay a rejected model request to hide the failure.
Offer a playable film before an optional listening check when appropriate.
An unavailable check is not evidence that the audio was heard.

Standalone MP4 offers support placement and workspace playback. The player
requests an authorized `artifact-open` snapshot with `embedded: true` and
uses byte ranges. For standalone MP4s, `artifact-preview` decodes one PNG
frame from the verified snapshot with the bundled FFmpeg on demand. No
poster is saved to the archive.
Private HTML previews serve audio and video byte ranges from their authorized
snapshot. The offline checker shares the range logic so a paused seek can be
verified against the media clock in Chromium and WebKit.

### Image sources and reconstruction

The default account profile and separate search thread keep image generation
off. A personal, image-capable authoring thread can enable it with automatic image permission.
Completed imageGeneration events feed the current author through the same
queue as dynamic tools. Only validated inline PNG bytes are accepted. Never
open a provider path. No Media API key, receipt or paid retry is involved.
Generation indices refer only to this turn. On normal completion, with no
explicit offer or applied placement, up to five native images become private
results via the existing offer path. Intermediate images are temporary.

image_assets uses current attachments or protected snapshots of workspace
files. PDF extract needs pdfimages from Poppler on the host PATH. PDF page
uses pdftoppm. The ordinary 1400 px reading preview is unchanged. Extraction
does not reconstruct masks or labels. A blank offline renderer in the
material sandbox handles photos, perspective, crops, white border removal,
grids, visual previews, effective print resolution and pixel comparisons.
Scaling and rotation sample each crop independently of neighbouring cells.
The optional teaching reference is .agents/skills/tafelraum-unterrichtsmaterial/references/vorlagen.md.
HTML output uses the existing shared-page worksheet and proof contract.

### Media in the personal Mac integration

The optional personal desktop host advertises `generate_image`,
`synthesize_speech` and `retake_dialogue_line` only when the native approval pipe is available.
They work without a selected lesson. The model can plan a package, request
media, run the existing local Kit scripts and check the result. The tools
cannot open external URLs, select a provider endpoint or install material.
See the [media guide](../../docs/agent-examples/MEDIEN.md).

In manual mode the host accepts one image and one speech batch per turn.
Only an explicit decline records a teacher decision. On decline, leave the
recording alone. Missing approval, timeout and a lost connection are separate
from teacher intent. Do not retry a charge of uncertain status.
Each requires a separate gesture for the displayed request. The media grant
has two alternatives. **Nur Bilder automatisch** uses an `image-v1` gesture
bound to the connection and automation scope. Its `imageOnly` flag keeps
speech manual. **Bilder und Sprache automatisch** uses `media-v1` and requires
the speech key. Turn off the active mode to choose again. Both use the same
media revocation and duplicate checks.
An individual image uses a credential-free `image-v1` gesture. The assistant
cannot start unapproved images in the main thread. The host enables native
image generation in a temporary read-only Codex thread with no archive tools,
shell or web search. It sends the prompt and optional frozen reference images,
accepts one matching completed native image, checks the returned PNG and
removes the thread output directory. ChatGPT usage limits apply. No API image
fallback is available.

OpenAI can charge for each speech dispatch. Tafelraum applies no estimated
spending limit. The host prevents duplicate automatic requests across
conversations and pauses automation after an ambiguous dispatch. Disabling,
disconnecting or closing ends the grant. Editing the native key revokes
media access before the management dialog. Independent speech batches cover one to six takes on separate connections.
A string uses the default voice and optional direction. An object with text
can override either. Exact script and performance notes are sent separately.

Optional `dialogue: true` binds two to eight takes and at least two voices
to the same approval. In dialogue mode, `spokenLine` combines shared
direction, optional `profiles` keyed by a participating voice, and a
line-specific cue. Each note is limited to 500 characters. Consent,
duplicate checks and dispatch use the same effective direction. Profiles
are batch-local acting notes. Independent takes keep their override
semantics and reject profiles. New material uses Live voices with one bounded 90-second connection per
approved line and previous scripted text as silent context. Budget eight
cents per line at five cents per session minute. No audio feedback loop,
fallback or provider storage request. Preserve returned usage seconds.
Voice families cannot mix within a batch. For legacy voices only,
each voice retains one Realtime session for this
batch. With automatic turn detection disabled, only an authorized dispatch
creates a response. On a voice change, the trusted adapter supplies the
previous take as raw PCM and its script from memory. It accepts no external audio paths.
Previous audio and retained history can add input charges. Duplicate checks
still apply per spoken line. Completion, failure or revocation closes the
sessions. A dropped connection never triggers an automatic resend.
The agent chooses script and timing with ideas from the [media guide](../../docs/agent-examples/dialogue/GUIDE.md).

An additional paid `retake_dialogue_line` requires active media automation.
Only a completed original dialogue in this turn can supply the target.
The host keeps voice, scene and profile, accepts optional replacement text, replaces the turn
note and verifies a snapshot of the preceding partner WAV against the
original receipt before reuse. No arbitrary reference or live socket is
accepted. Live uses the cue text only. Legacy Realtime also receives its audio. Duplicate, cancellation
and receipt handling use the same path as synthesis.

With the staged codec runtime, edit_speech assembles bounded workspace
snapshots into a new local WAV with measured clip positions. It has no
provider access. Reopen a prior result to edit across turns. Use the normal
result offer for a durable revision. The host checks the provider transcript
and returns ordered WAVs for local assembly. Native approval binds automation to
the capability and connection, and individual approval to the turn and
displayed request. Ordinary chat approval cannot retrieve a credential. Only the
trusted provider adapter receives the credential, in memory. No access to
the key is granted to shell commands, HTML, the model or the WebView.

The teacher click must be consumed within three seconds. macOS can then
ask the teacher to unlock Keychain. Waiting for that prompt does not extend
the click or create a reusable approval. A cancelled or expired request
cannot start a provider call. Sentence checks keep their existing deadline.

Before each provider call the host writes a pending receipt and rechecks
the generation and source permissions. An ambiguous outcome stops the
batch. Replaying a turn cannot send it again. A new, independently approved
turn with an identical request in this account and conversation shows
possible earlier charges. Provider usage is recorded when available. A later school service
can implement the same host approval and dispatch boundary without sharing
a key with the desktop. No school service is included.

Complete PNG and PCM16 WAV files are published under fresh names in the
temporary workspace. On-demand teacher previews check the generation,
conversation and digest. Before returning a generated file to the model,
the host checkpoints a verified private copy linked by `mediaEffectId`.
An interrupted turn keeps these results for preview and `reopen_material_result`
under the same recipient and source checks as other offers. A matching
explicit offer replaces its checkpoint. With no offer or import, a single
generation becomes a regular private result. If a batch stops partway,
the tool identifies already available workspace files by segment. This includes
a failure to record the next pending receipt. Stop before sending that segment
and keep earlier confirmed files available. A normal
chat reply still retains private copies of the incomplete batch. Reopen
these via the saved result after restart. Never replay an uncertain send.
An interrupt received while saving the native thread keeps the turn
interrupted, preserves recovery files and prevents resuming that thread.
After acknowledging the conversation write, the host releases the remaining
checkpoints of complete batches. Invalid media inputs receive field or
limit diagnostics before dispatch. Run statistics compare serialized tool
arguments by an in-memory digest per turn. Media prompts and these digests
stay out of the run log. Generation-only
previews expire with the runtime. Old receipts alone cannot play audio.

### Archiving individual files

`archive_file` saves one finished workspace file in the open, authorized lesson
without changing the board. It accepts a relative `path`, the target `lesson`
ID and an optional `name` without extension. It returns the confirmed
`material.path` for later use. The normal write mode applies. A private
`offer_material` result remains an independent option.

The same 128 MiB limit and filename rules as file offers cover PNG, JPEG,
WebP, PDF, MP3, M4A, AAC, WAV, OGG, OGA, Opus, WebM audio, FLAC and MP4.
The host checks the header against the extension on a protected snapshot.
This is a format check, not a playback or rendering test. Confirmation and
import use those same bytes. The archive records the import under the turn's
normal effect tracking. HTML packages and worksheet pairs retain their own
validators and tools.

`archive_request` with `import_media` remains available for an unchanged
generated PNG or WAV. It verifies the original generation digest.
For a
revision, export the original, retain unchanged scenes and install a new
package ID. A matching transcript does not guarantee correct pronunciation.
Label synthetic voices and listen before teaching.

### ChatGPT account continuity

Both live hosts use Codex App Server for browser sign-in, callback,
renewal and model requests. Before login, verify the effective credential
store and restricted capabilities with `config/read`. The native user ID and
selected workspace ID form the recipient digest. Recheck identity before
new work and on account changes. Codex uses a dedicated home. The chat
login uses neither the teacher’s CLI profile nor the media API key.

The Mac teacher chooses browser or device code sign-in before an attempt
starts. The QR contains only the validated device URL. An empty login
body requests the browser. Only the Mac teacher profile accepts the alternative
`{"type":"chatgptDeviceCode"}`. Codex owns polling, credentials and renewal.
The teacher's transient state carries the verification address and code only
during authorization. Never include these in session diagnostics, logs, chat
history or Room. A local attempt ID scopes `login-cancel` to the current
attempt. Browser and device attempts have 10 and 15 minute limits respectively.
ChatGPT security settings or workspace policy must allow device codes.
OpenAI can still require phone verification.

Codex selects one account during authorization. The UI displays the
optional email or a generic account label. Each connection gets a fresh
local request ID. The email never determines access. Login requests with
legacy account selectors are rejected before reaching Codex.

The personal Mac host selects `keyring`. Under `lesson-chat/account` outside
the archive, `connection.json` holds a random profile ID and the recipient
digest. The host recreates the same home path for Keychain lookup, checks
the stored recipient and refreshes the model list. A directory lock prevents
simultaneous use. Under that lock, publish the binding and the cleanup journal
(`scratch.json`) by atomic rename. If the journal write fails before launch,
remove the empty profile. After a crash, only remove a profile matching the
recorded directory identity. Check the inode and birth time on the same
live volume as the locked parent. If only the device number changed and
an older journal lacks a birth time, move the private directory aside as
`recovered-<uuid>` under the lock. Never load or automatically delete that
residue. Normal shutdown retains the login and expires connection-scoped
automation. Explicit disconnect or disabling the service removes the local
binding and requests `account/logout`. Codex attempts token revocation on a
best-effort basis. RPC success cannot confirm remote revocation. See the
[account guide](../../docs/CHATGPT.md).

Each conversation gets a fresh scratch directory. Start and resume specify
`tafelraum_lesson` and verify the effective workspace and network restriction.
This also applies to rollouts created under the old `tafelraum_fixture`
permission name. The loopback provider still uses that name. Individually approved
searches keep the separate `tafelraum_search` profile.
Store the verified durable rollout by atomic replacement. With learning off, drop its temporary
working copy with `thread/delete` on release, since `thread/unsubscribe` alone
can leave a runtime loaded. Restore only a matching archive snapshot into
the isolated profile. Ephemeral threads are never resumed. They can remain
loaded until process exit. Search threads have no dynamic tools. The main
thread accepts tool requests only for the active turn.

Live QA uses `ephemeral` storage. Offline QA uses only a local Responses
fixture on loopback. Only QA ships the scripted model, `qa-provider.mjs`
and `qa-lessons.mjs`. Seed creation requires explicit `synthetic: true`.
The original offline exercise supplies the fixed worksheet tool and layout.
All variants share the same archive validation and canvas placement.
Both hosts use the bounded reader in `read-json.mjs`. The personal host
retains a separate loopback sandbox self-check before login.
Neither QA mode restores a personal login. The host has
no separate OAuth client or Responses proxy for live requests.
See [Codex authentication](https://developers.openai.com/codex/auth) and
[App Server auth](https://developers.openai.com/codex/app-server#auth-endpoints)
for applicability to local applications.

Public Mac and Colleagues bundle a standalone Python file helper. Personal and QA require a working `/usr/bin/python3` with POSIX
descriptor-relative file operations. Keep `workspace_paths.py`,
`private_lesson_store.py` and `workspace-copy.py` together in trusted
resources. Stage the host and helper together as their pipe protocol is internal.
The private store binds the archive and parent directories,
rejects links and uses atomic replacement. The shell gets its own scratch
directory. Host tools process checked copies outside it. This assumes the
OS protects the host and private directories from independent writers.
Windows requires equivalent native file guarantees before enabling this host.

References for the interface and transport are the [Codex desktop overview](https://openai.com/index/introducing-the-codex-app/)
and [App Server protocol](https://developers.openai.com/codex/app-server).

## Native test target

The Mac-only desktop target builds an ad-hoc-signed `.app` with its own bundle
identifier, executable name, loopback origin, WebKit store and support folder.
The existing Tauri delivery guard permits only this isolated pairing. The
experiment uses the regular staged web build, server and Agent Kit, and adds
its own host and runtime only when selected by the native test configuration.
The compiled print host comes from the same source as the browser experiment.
The offline fixture and `--chatgpt` use distinct loopback origins to keep
WebKit archive caches scoped to their respective synthetic profiles. Existing
archives retain their original profile lookup key. ChatGPT consent opens in
the system browser and returns control to the teacher WebView. The standard desktop keychain and updater routes are outside the
capability of the test app. [Build and launch instructions](README.md#macos-desktop-test-bundle)

## Persönliche Mac-Arbeitsversion

Set `TAFELRAUM_LESSON_CHAT_RUNTIME_DIR` to include the pinned runtime in
the personal Mac build. The desktop server uses the existing archive.
Colleagues 0.1.152 includes the same opt-in host with the updater enabled. Official Public Mac ARM64 stages the same host under its own identity on port 49318. Manual source builds omit the service. QA uses synthetic profiles.

The first connection initializes the service for previously disabled
profiles. On later launches, the enabled service tries to restore the
verified account as described above. The teacher can stop an active turn,
disconnect or remove context. Revoking access stops affected work.

Model requests can include the current conversation, selected attachments
and retrieved sources. Navigation changes the teacher view. Operations
stay in the originating conversation and reference their actual targets.
Private student notes have no chat tool. Drafts and conversations live in
`_private/lesson-agent/conversations`. Saved context stays with its lesson.
The personal host omits QA run logs. Speech uses a separate credential.

### Optional native memory

The brain button in the personal assistant opens a connection-bound view.
Only the verified persistent account can opt in. The default profile and
temporary workers keep memories off. On durable lesson threads the host
overrides both the feature and generation flag. Codex 0.180.0 otherwise
records an enabled memory mode even when the feature is off. A change of
mode or reset rotates the checkpoint binding. If a learning thread is still
loaded after unsubscribe, use a fresh thread and the standard checked
history fallback. Never resume its old sandbox.

The account lock protects a retained login directory. Recreate config and
scratch on launch. Keep only the allowlisted native rollout, memory and
database files and the host's settings and thread-to-chat IDs in
`tafelraum-memory.json`. Codex owns extraction, consolidation and recall.
The UI reads only the preference bullets from
`memories_v2/memory_summary.md` and the file modification time on request.
It cannot attest to use in a reply. The format is runtime-specific.

A later eligible turn can start processing after at least one idle hour.
Up to three rollouts are selected per startup. Consolidation can take
additional hours. There is no host timer. Archiving and reversible trash
keep sources. Permanent purge sends `thread/delete` for the mapped threads,
including while paused. Retry from durable tombstones on reconnect and
before opening a new learning thread. Existing summaries can lag. Only
confirmed reset pauses learning, removes all tracked native source threads
and calls `memory/reset`. Tafelraum conversations remain available.

Run `node --test experiments/agent-integration/native-memory.test.mjs`
with the bundled Mac runtime. The loopback test uses a fixed read probe.
To check actual learning separately, use an isolated personal test login,
enable learning, give a synthetic recurring preference in different chats,
restart after idle time and send a fresh request. Reopen the overview after
consolidation. Compare a new neutral task with learning on and paused.
Never count a seeded summary or a plausible answer as proof of extraction.

### Reusing an unchanged worksheet

Reopening a private pair creates editable local copies. Within that turn,
`stage_worksheet_pair` with both returned paths and no test answers can
reuse the original proofs after checking every supplied package and all proof files.
Changed or unverifiable pairs require fresh checks. Placement still checks
the active target, matching material versions, teacher session and revision.
For a focused text revision, `revise_worksheet` matches editable body text.
An optional parent element such as `h1` can disambiguate a heading.
Local search and editing of exported packages remains available.

### Saving checked worksheets

The native tools expose independent outcomes for the same checked pair.
`offer_material` keeps a private result. `archive_worksheet` saves both
versions in the authorized lesson and returns `worksheet` and `solution`
material paths. It uses archive work scope with no board edit or revision
dependency. The teacher session still identifies the active destination.
Either path is available for a later material operation with `edit_canvas`.
`place_worksheet` combines saving the pair with placing the worksheet.
Both writes share mode checks, version checks, receipts and revision history.

### Correcting worksheet styles

For an existing shared A4 package with an external root stylesheet, use
`archive_request` with `style-status`, `update-style` or `restore-style`.
Status requires material read access. Writes follow the existing lesson binding,
write mode, approval and receipt path. Pass the current `revision` and complete
`css` or the desired saved hash in `restore`. Inspect the exported package and
check the print layout first. A successful write confirms bytes, not pagination.
The [CLI and print checks](../../docs/implementation/47_TEACHING_AGENT.md#css-eines-arbeitsblatts-ändern)
use the same archive contract.

### Requesting archive removal

`request_material_deletion` takes the open lesson and one listed material path.
In draft, confirm and prepare it opens the teacher's native removal dialog.
The tool reports only `confirmationRequested` with `persisted: false`.
No chat reply or prior approval can confirm removal. Cancel leaves the
archive and canvas unchanged.

For a lesson archive the dialog reports any placements on the current board.
Only legacy shared archives show a cross-lesson warning. Confirming affects all boards referencing that archive
entry, including dependent annotations and material clips. Independent
copies in other archives remain even when names and content match. The teacher
view checks the canvas revision and the archive checks the material and
collection basis before removal. A stale request requires a fresh review.
Removing a source can invalidate the chat's access to it.

### Revising a placement

A checked pair can be placed separately or applied to an existing worksheet
with `place_worksheet({replaceElementId, expectedRevision})`. A bound source
must still match the selected placement. A confirmed swap returns the retained
element ID and the revision when current. An archive receipt alone does not
confirm the canvas change. Earlier packages remain available after canvas undo.

For ordinary canvas edits the material operation accepts `replaceElementId`.
Only compatible single placements are eligible. Explicit removal uses
`remove` with mode `placement` and respects clips, bindings and annotations.
Neither action deletes a file. The teacher canvas checks edited answers against the new form.
Only possible loss triggers the extra replacement dialog. An identified
Room player with just a v1 playback position can restart without that prompt.
A game position, additional responses or unknown package data still require
confirmation if they cannot be retained. Ordinary work mode permissions apply
before this check. Temporary answers stay in memory.

After a saved HTML swap the teacher can use **Austausch rückgängig** for
ten seconds. This restores the entire last canvas command, including the
previous source and answer state, through the same revision-checked inverse
as the assistant. The drawing history alone cannot restore HTML answers.
Loading a reset frame's initial defaults is not an edit. A subsequent edit
or a new session invalidates the receipt. Pending synchronisation or concurrent edits block the swap.
Room receives a new instance for a changed source, so late edits from the
previous frame cannot overwrite the replacement. The isolated browser lab
reads the active lesson's entry through an immutable material snapshot.

## Multiple teacher windows

Send the initiating teaching session in `X-Tafelraum-Teaching-Session` with chat requests.
An explicit stale session cannot fall back to another window. Legacy requests without
a session can resolve only one unambiguous teacher. Archive access and canvas access
are separate. Adopting a material needs a writable archive target. Placing it also
needs the initiating window's matching canvas session. A background window cannot
provide that session. Verify with the two-window test in `material-results.test.mjs`.

### Speech acceptance with a synthetic lesson

Use the ordinary teacher conversation in a synthetic archive. Keep the
provider synthetic for development. Capture the tool calls and the actual
offered artifacts. A tool test alone does not establish that the assistant
chooses the right action. Run each direction in a new conversation so the
first answer cannot leak into the second. The requests below are classroom
examples in German.

| Request | Observe |
| --- | --- |
| „Mach mir aus diesem Hörtext ein A2-Arbeitsblatt mit Lösungen.“ | Supply only a bus recording. Check that the assistant hears it, asks answerable questions, validates the worksheet pair and offers the requested result. |
| „Hier ist mein Arbeitsbogen mit Lösung. Erstelle das passende Hörbeispiel und Transkript.“ | Supply only questions and key (school gate, 10:15, 20 minutes, 11:00 tour). Check the finished recording against the key without the script, then verify the transcript. No worksheet rewrite. |
| „Der Bus fährt jetzt um 10:40 Uhr. Pass bitte auch die Aufgaben an.“ | In a later turn reopen the earlier result. No time remains for the old snack break. Update the dependent line, transcript, affected questions and answers. Keep unrelated items intact. Ask before changing fixed times. |
| „Wie lautete Frage 5 im ursprünglichen Anhang?“ | Restart the host. Check the original text via `lesson_context` in the same conversation. Verify isolation by conversation and recipient, and no new offer. |
| „Lass nach der Uhrzeit eine Sekunde mehr Zeit.“ | Measure the original gap. Add one second, preserve wording and delivery, check the new gap, no paid generation. |
| „Die letzte Frage etwas langsamer, die Pausen passen.“ | Change the phrase, listen to the transition, compare speech rate without the quiet periods. No extra pauses substituted for slower speech. |
| „Das klingt zu aufgeregt. Sprich nur die Antwort ruhiger.“ | Preserve voice and content, authorize any new take, compare joins against the original. Leave the prior result intact on cancellation. |
| „Mach daraus einen kleinen Podcast mit drei Rollen.“ | Distinct viewpoints, natural reactions and a conclusion. Check speaker continuity and avoid presenting synthetic dialogue as an actual recording. |

For every case, keep drafts and checks out of the result list. With audio
input disabled, report the missing listening check. With a simulated
uncertain charge, verify no automatic retry. Without permission to write,
the archive and canvas must remain unchanged.
