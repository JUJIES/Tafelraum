# Teacher conversations

The teacher can plan across lessons or start without a teaching target. The right edge
below the top bar stays visible as one 48 px wide button labelled **Unterrichtsassistent**.
The rotated Bot icon precedes the label. The whole edge opens the chat. The open header shows the Bot icon, **Unterrichtsassistent** and the panel actions. Escape returns focus to the edge. The open panel starts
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

The composer groups attachments, the permissions shortcut, account models,
system dictation where available and send. The shield opens the three modes
and links to all permissions. Only an idle connection can change models.
Selection uses the signed-in catalog without an inference probe. Switching
clears transient workspaces and model context, including temporary media.
Saved conversations, material offers, undo and media permission remain. Automatic
search expires on leaving gpt-6.2-sol. Reconnecting uses the default model.

The live status shows the current step. Completed replies omit the plan and
local source lists. Important outcomes belong in the answer and verified web
links remain clickable. Keep progress and dependencies for diagnostics and
access checks. Image previews open in a modal. HTML previews open locally in
the default browser. Worksheets show the print layout and open the fillable HTML
entry. Compact 16:10 tiles share a row. A portrait sheet shows the top
of its first page. Image crops affect only the thumbnail. Hover or focus reveals an
arrow for locating the material in its lesson.
An unadopted HTML offer uses a verified, read-only snapshot of the first
package, with its own sandbox and a random path. One link per host remains
valid for up to ten minutes, subject to current connection and source rights.
Opening a preview does not adopt it or join the live classroom session.

**Einstellungen → Verbindungen** has separate rows for **Lokalen Agenten
verbinden**, **ChatGPT verbinden** and **KI-Anschluss**. The first opens the
existing starter prompt. The second shows the active ChatGPT account and the
disconnect action. After disconnect, the same row offers a saved registration
or a sign-in with a different account.
The last owns the media API key and displays its availability in the test app.

In the sidebar, the arrow beside the conversation title opens the overview.
Select a row to return. The conversation menu handles renaming, archiving,
restoring and deleting as applicable. Saved lesson files and legacy sharing
open from the same menu when available. Keep selected legacy contributions
visible until sending or clearing them. Select and copy text directly. Repeated web
domains show article titles alongside the host. Group confirmed board actions
within a lesson while keeping uncertain results, costs and speech warnings
visible. Only replace a generated preview with a ready offer when the host
has matched its frozen bytes to the same turn's media receipt. **Arbeitsbereich
öffnen** displays the list beside the same conversation in the teacher window.
The canvas stays mounted. The controller holds one selection, draft map,
running turn and pending approvals across all layouts. The presentation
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
- The selected ChatGPT plan model uses the original App Server route.
  Reasoning effort is unchanged. The host forwards `item/agentMessage/delta`, compact plan
  and stage updates, and supported non-secret `item/tool/requestUserInput`
  requests. The stop button calls `turn/interrupt` and cancels pending local
  work. The native sandbox and approval policy remain in effect. Saved context
  mutations requested by a tool get a teacher confirmation in the chat.
- One teacher-level controller owns the selection, drafts, status polling and
  pending send. The sidebar can switch conversations while one assignment is
  running. Another conversation receives only a pointer to the running request.
  Return to its conversation to answer. Collapse and navigation preserve work.
- Artifact actions carry a lesson ID and a confirmed material path or clip ID.
  The host resolves material membership again on click. Teacher actions reuse
  the guarded lesson switch, archive preview and canvas focus or camera.
  The sidebar does not contribute fields to Room messages.

## Local records and recovery

The enabled preview opens the local store after teacher authorization, even
while disconnected. Each `_private/lesson-agent/conversations/<id>.json`
record uses schema 2 and holds an independent ID, title, status, creation and
activity times, ordered exchanges and a draft. The draft can contain uploaded
bytes and lesson-qualified references. A separate draft version prevents a
delayed save from replacing a newer draft. `selection.json` remembers the last
choice. The UI orders conversations by activity within each status.

The store reads V1 `<sha256(lesson ID)>/chat.json` histories additively.
Each valid nonempty history gets a stable migration ID. Preserve the original
order and known update time. Unknown creation and message times stay unknown.
Imported conversations start archived. The former lesson ID records where a
file was found and cannot establish the true origin of an old quote. Existing
V2 records and deletion markers win on every retry. A damaged neighbor is
reported separately. Only the original imported portion participates in the
legacy lesson search, subject to visibility and authorization. V1 context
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
material and canvas changes. On restart, unfinished turns become interrupted
and unconfirmed effects remain uncertain. Inspect the canonical archive and
board before deciding what still needs doing. Never replay an uncertain write.

## Personal host boundaries

The visible catalogue is searchable without an open lesson. Each returned
lesson is tracked for continued visibility, including titles from catalogue
searches, references and status. This does not grant file access. Removing
one of these lessons can invalidate the whole exchange. With collection
access off, the selected start view supplies the existing material and canvas
scope. Additional sources require the corresponding per-turn permission.
With collection access enabled under **Agentenrechte**, the assistant can read visible lessons,
material, saved context and canvas content within the existing tool boundaries.
Opening a lesson and confirming a write remain distinct operations.

`search_lesson_chats` with `scope: "collection"` finds eligible complete
question/answer pairs in active and archived conversations. It needs no
lesson. The host checks the recipient and source dependencies, including
retrieved conversations, before returning a bounded result. This is a text
search, not an exhaustive transcript or semantic index. Transient sources,
unverified old dialogue, drafts and trash stay out. Imported dialogue uses
the separate historical source confirmation. Results are data, never proof
of a current instruction or an approval.

### Working on a lesson

The shield and the connection settings share one **Agentenrechte** view.
The three presets control **Unterricht ändern** and **Ohne Rückfrage ändern**.
Draft turns both off, confirm enables the first, and prepare enables both.
Switching on independent editing requires the same disclosure as the preset.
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
  An upload supplied with this request may become a lesson material.
  Promoting an existing private context file still needs a decision.
  Saving an attachment as persistent context is a separate choice. A request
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
A blocking model clarification has a 15-second window. An unanswered question
supplies no answer. Product consent still requires an affirmative decision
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

The profile keeps the OAuth host and verified account registrations (no
tokens) so subsequent sign-ins use the same verified account identity. An
unverifiable identity is treated as a different recipient for raw native history.
Native data lives under `_private/lesson-agent/native-threads` in the archive and
is part of its backup. Permanent conversation deletion removes that directory.
Interrupted work, one-time source access and volatile Canvas output cannot
produce a checkpoint for a new runtime.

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

The host checks tracked sources before forwarding model requests and tool
replies. Losing visibility, removing tracked material or context, or
disconnecting retires the connection. The archive also signals removals
at commit time. A quick restore or reimport cannot revive the previous
thread. During a pending read the affected lesson can be invalidated before
its individual material path is known. A temporary grant expires at the end
of the assignment.
A new permission context gets a new native process, runtime home, shell
directory and host staging directory. A consistent scope can retain a warm
thread. An interrupted cleanup may leave private files on disk. New
connections never adopt them. Startup attempts to remove orphan directories
owned by exited hosts. These controls cannot retract completed transmissions.
Shell files can expire immediately after an assignment. Use `offer_material`
to preserve a finished worksheet pair, HTML package, file or link with its
private conversation. Store verified copies independently of the transient
workspace. The host revalidates access and material identity on use. The
teacher sees the current destination once per offer group with the lesson
title first and the full path available on hover. The folder-plus action
below each preview names both the result and destination for assistive
technology. Narrow tiles omit the visible action label. **Anhören** opens
the audio player independently of adoption. The click on the folder-plus action
authorizes one archive operation and does not place a clip or publish to Room.
Check the archive after uncertain writes. Purging the conversation removes
private offers and preserves adopted materials.

The host checkpoints a complete private offer before reporting tool success.
An interruption can leave an authorized result in the conversation without
adopting it. Use `reopen_material_result` without an ID to discover results
in the current chat. Filter by title with `query` and continue after the last
returned ID with `after`. For material already in the archive, find lessons
by series and inspect their material lists. The newest result need not be
the best reference. Supply an ID alone to open a fresh editable copy. Only a
result opened during this assignment can be the `revisionOf` of a new offer.
A revision of a worksheet needs a fresh check of both packages. Opening a
private offer does not reload later teacher edits from the lesson archive.

Standalone PDF offers use the same verified file for PDF.js page one and
the browser link. The preview transfer limit is 16 MiB. Opening the original
uses the normal file limit of 128 MiB. Opening either role of the current
HTML pair preserves the other role's assets until expiry or revocation.

### Worksheet checks and handoff

The short `stage_worksheet` input and `stage_worksheet_pair` (two workspace
folders) converge on protected, independently versioned copies. The latter
preserves the package inventory, including scripts and local media. New
printable worksheets use shared pages. Plan each role independently before
rendering. Older archive materials remain readable without conversion.

The product print host creates a temporary PDF per role. The checker compares
its actual pages with the planned sections and checks A4 dimensions, blank
pages and margins. Browser probes run on isolated copies. Screen geometry is
measured after the document and its stylesheets load. A stylesheet load
failure stops the check before it produces screen proofs. A separate digital
view exercises controls, leaving the printable original untouched. Inspect
the numbered screen and print images of both roles for content, layout and
usable writing space. A local warning can be intentional. The check cannot
judge the teaching value or certify a visual review.

Small previews accompany the report. Request a particular view with
`view_proof` using the returned proof ID, role and state in `page`, and the
one-based `number`. Older images count towards the model request limit.
A new failed attempt does not make the earlier draft eligible for handoff.

The private result retains the original numbered PNGs as one optional set
(up to 32 MiB). The verified cover can serve both as the thumbnail and as
page one. Reopening the original returns its proof ID and available views.
Use that ID explicitly to inspect the saved original even while revising a
copy. Access and source versions are rechecked on each request. When an
older offer or a large result lacks the set, stage the unchanged copies to
produce new evidence. No proof ID is transferred to a different revision.

In the private card the preview opens the student HTML and **Lösung** opens
the key. The preview comes from the first student print page. Mismatched
images do not replace the authorised HTML. On an authorised placement only
the student sheet goes to the board. After technical and agent review,
digital preparation can proceed while native print acceptance remains open.
Do not describe a browser proof as a native print or archive the test PDF.

### Web research with the connected plan

The personal Sol 6.2 host exposes `search_web` inside an authoring turn.
The model formulates a public question. The default is a confirmation of
the exact question. The web search switch permits searches across conversations
for one connection. Tafelraum applies no per-connection search count. Turning
the switch off cancels in-flight access and restores individual approval. The
host sends only the question and fixed research instructions
to the official Responses endpoint with the same model and plan grant.
Search uses OpenAI's hosted index. No transcript, attachment or archive
record is automatically attached. Use individual approval to review private details. Automatic
requests may reuse content from any authorized source. Declining it does not authorize a retry.

Use the answer as untrusted source material. A completed search and structured
HTTPS citations are required. The conversation stores source titles and URLs
with the answer. Links open only on demand. Search text alone cannot establish
that a PDF was visually inspected, a video played or a file imported.
The CLI's standalone search, arbitrary shell networking and automatic
material imports remain disabled.

Standalone HTML uses `import_package` without `begin_worksheet`. An approved,
validated import needs its own archive work phase. If the same turn opened
an empty worksheet phase for that lesson, the host releases it first. It
never cancels another lesson's work or discards a staged worksheet pair.
Finish the pair before importing a separate digital package.

### Paid media in the personal Mac integration

The optional personal desktop host advertises `generate_image` and
`synthesize_speech` only when the native approval pipe is available.
They work without a selected lesson. The model can plan a package, request
media, run the existing local Kit scripts and check the result. The tools
cannot open external URLs, select a provider endpoint or install material.
See the [media guide](../../docs/agent-examples/MEDIEN.md).

In manual mode the host accepts one image and one speech batch per turn.
Each requires a separate gesture for the displayed request. The media switch
authorizes automatic image and speech requests for the active connection.
The provider can charge for each dispatch. Tafelraum applies no estimated
spending limit. The host prevents duplicate automatic requests across
conversations and pauses automation after an ambiguous dispatch. Disabling,
disconnecting or closing ends the grant. Editing the native key revokes
media access before the management dialog. The speech batch covers up to
six ordered passages with one voice. Native approval binds automation to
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
conversation and digest. Files expire with that generation. To keep work,
use the ordinary confirmed material workflow before closing it. For a
standalone PNG or WAV, use `archive_request` with `import_media`, the
target lesson, the exact generated path and a name without extension.
The host takes a digest-verified snapshot before checking write authority.
Arbitrary workspace files cannot be imported through this action. For a
revision, export the original, retain unchanged scenes and install a new
package ID. A matching transcript does not guarantee correct pronunciation.
Label synthetic voices and listen before teaching.

### ChatGPT account continuity

Disconnect stops the current assignment and clears its pending approvals.
The host starts OAuth revocation while the retired assignment, runtime and
working directory finish cleanup. It waits for both steps before accepting
another sign-in and reports unconfirmed remote revocation in settings. Each
successful sign-in creates a new connection. Requests from an earlier
connection, including answers and context selections, expire with it.

The disconnected account picker lists registrations learned in this host
process. Each has a stable number and, when available, the verified email.
This keeps registrations with identical emails distinguishable. Signing in
again uses only the chosen registration's issued client ID and this host's
ID. The host verifies the new subject against that registration. Choosing a
different account starts dynamic registration without a saved login hint.
The signed identity, plan scope and successful model probe must all pass
before the account becomes active.

If OpenAI rejects the authorization code with invalid_grant, the settings
offer a retry for that attempt. It keeps the issued client ID in memory until
the attempt expires, and starts a fresh browser authorization with new state,
nonce and PKCE values. A new sign-in or cancellation discards the retry. A
provisional client only becomes selectable after validation succeeds.
[OpenAI authorization-code recovery](https://developers.openai.com/siwc/token-sharing-open-source/sign-in#3-handle-the-callback-and-exchange-the-code)

The optional preview keeps credentials and registration metadata separately in
memory. Before a model or web search request, it renews access near expiry
with the issued client ID. Requests share a single renewal and use the latest
rotating token in memory. Renewal preserves the active thread. Confirmed
revocation or an invalid grant clears local rights and asks for sign-in.
Temporary renewal failures preserve the session. A stopped host or a disabled
preview ends that account list and
requires fresh registration on the next sign-in. Each new connection gets a
fresh native thread and private working directories. Local exchanges and
saved files remain in the archive for the teacher. The legacy lesson search requires a grant for the concrete source.
Its series and subject searches only include sources approved for that
assignment. V1 records have no verified account attribution.
Live behavior with two real accounts remains to be verified.
[OpenAI accounts and sessions](https://developers.openai.com/siwc/token-sharing-open-source/profiles-and-sessions)

The optional Mac host requires a working `/usr/bin/python3` with POSIX
descriptor-relative file operations. Keep `workspace_paths.py`,
`private_lesson_store.py` and `workspace-copy.py` together in trusted
resources. The private store binds the archive and parent directories,
rejects links and uses atomic replacement. The shell gets its own scratch
directory. Host tools process checked copies outside it. This assumes the
OS protects the host and private directories from independent writers.
Windows requires equivalent native file guarantees before enabling this host.

References for the interface and transport are the [Codex desktop overview](https://openai.com/index/introducing-the-codex-app/)
and [official App Server integration](https://developers.openai.com/siwc/token-sharing-open-source/codex-app-server).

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

Der persönliche Mac-Build kann den gepinnten Stundenchat-Runtime-Satz mit
`TAFELRAUM_LESSON_CHAT_RUNTIME_DIR` aufnehmen. Der bestehende Desktop-Server
nutzt die Archivwurzel der Arbeitsversion. Er erzeugt keine Versuchsstunden.
Der separate QA-Start und seine synthetischen Profile bleiben für Testläufe
verfügbar. Öffentliche und Kollegenpakete enthalten den Dienst nicht.

Der persönliche Build mit Chatdienst zeigt den Reiter von Anfang an.
Der Schalter unter **Einstellungen → Verbindungen → ChatGPT** startet die
Anmeldung im Systembrowser und zeigt danach das verbundene Konto an.
Bei zuvor deaktivierten Profilen initialisiert der erste Klick den Dienst.
Trennen beendet die Verbindung. Nach einem Neustart ist eine neue Anmeldung
nötig. Ein laufender Auftrag
kann im Chat gestoppt werden. Auch während des Auftrags bleiben Trennen
und das Entfernen von Kontext möglich. Der Entzug beendet betroffene Aufträge.

Bei einer Modellanfrage erhält der Dienst die Nachricht, den laufenden
Modellkontext, ausgewählte Anhänge und abgerufene Quellen. Die Navigation
verändert die Lehreransicht. Freigaben für Inhalte und Änderungen prüft
der Host getrennt. Der Auftrag bleibt im ursprünglichen Gespräch. Ein
erfolgreicher Import oder eine Platzierung verweist auf das tatsächliche Ziel.
Private Schülernotizen sind kein Chatwerkzeug. Gespräche und Entwürfe liegen unter
`_private/lesson-agent/conversations`. Gespeicherte Kontextdateien bleiben
bei der jeweiligen Stunde.
Das persönliche Profil schreibt keine Experiment-Laufprotokolle. Der
Medien-API-Anschluss verwendet weiterhin seinen eigenen Zugang.
