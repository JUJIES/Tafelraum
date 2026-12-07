# Teacher conversations

The teacher can plan across lessons or start without a teaching target. The right edge
below the top bar stays visible as one 48 px wide button labelled **Unterrichtsassistent**.
The whole edge opens the chat. The same button becomes the header of the open
panel and displays the text action **Einklappen**. Escape returns focus to the edge. The open panel starts
at 364 px and supports resizing. The canvas and its docked toolbar take the
remaining width. While disconnected the panel offers a route to the ChatGPT
setting. While collapsed it shows a compact indication of an active turn.

Use the Tafelraum surfaces, typography and 48 px controls. The sidebar has a
quiet border, the conversation scrolls independently and the composer stays at
the bottom. Enter sends and Shift+Enter adds a line. Attachments and result
references keep their existing behavior. Room keeps its separate entry point.

**Einstellungen → Verbindungen** has separate rows for **Lokalen Agenten
verbinden**, **ChatGPT verbinden** and **KI-Anschluss**. The first opens the
existing starter prompt. The second shows the active ChatGPT account and the
disconnect action. After disconnect, the same row offers a saved registration
or a sign-in with a different account.
The last owns the media API key and displays its availability in the test app.

The synthetic acceptance flow opens the chat, runs an assignment, collapses it,
switches lessons without leaving the conversation, opens another conversation, and follows a confirmed material to
its canvas or archive location. Verify the same behavior on reload, and test the
settings placement, context lifecycle, Markdown, stop and Room isolation.
Desktop browser evidence covers keyboard and layout. Smartboard reach and pen
input need their own hardware check.

## Decisions

- The experimental loopback host marks the existing teacher entry point. The
  React teacher shell owns layout and teacher navigation. The same settings
  component is used for lab connection setup. The external agent kit and media
  API connection keep their existing routes.
- The current ChatGPT plan model and reasoning effort stay on the original
  App Server route. The host forwards `item/agentMessage/delta`, compact plan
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

The visible catalogue is searchable. An explicitly supplied initial view can provide\nmaterial and canvas scope. A general request needs no lesson. Saved context goes to ChatGPT through an explicit
attachment selection or a confirmed tool source for that assignment, including
in the initial view. Other sources require a grant for the requested kind of
content. Reading stored dialogue requires its own grant since earlier answers
may quote unrelated sources. A search can have incomplete coverage.
A native generation owns one ephemeral thread for one conversation and
authorization context. Browsing another conversation does not redirect it.
Sending from another context retires it. A cold thread receives no automatic
transcript. The teacher may select up to four complete exchanges in the current
conversation for a single request. The host checks the revision, recipient and
known dependencies before sending either question or answer. The combined
limit is 16,000 characters. Earlier tool calls and approvals are never executed
from the selection. Native persistent resume is confined to isolated probes.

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
Shell files can expire immediately after an assignment. Include results in
the answer or use the existing confirmed archive operations for durable
materials. A completed reply can report a failed optional tool check.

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
memory. It keeps no ID token for browser hints and performs no automatic
refresh. A stopped host or a disabled preview ends that account list and
requires fresh registration on the next sign-in. Each new connection gets a
fresh native thread and private working directories. Local exchanges and
saved files remain in the archive for the teacher. A chat search, including
for older exchanges, needs a grant for the concrete source during the current
assignment. Series and subject searches only include sources already approved
for that assignment. Sources and grants expire with the assignment. V1 records have no verified account attribution.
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

In der Lehreransicht unter **Einstellungen → Verbindungen → ChatGPT
verbinden** lässt sich die standardmäßig ausgeschaltete Vorschau einschalten.
Eine Anmeldung erfolgt separat im Systembrowser. Ein Neustart erhält die
Vorschau-Einstellung und verlangt eine neue Anmeldung. Das Ausschalten sperrt
den Zugang und beendet eine bestehende Verbindung. Ein laufender Auftrag
kann im Chat gestoppt werden. Auch während des Auftrags bleiben Trennen
und das Entfernen von Kontext möglich. Der Entzug beendet betroffene Aufträge.

Bei einer Modellanfrage erhält der Dienst die Nachricht, den laufenden
Modellkontext, ausgewählte Anhänge und abgerufene Quellen. Die Navigation
verändert die Lehreransicht. Freigaben für Inhalte und Änderungen prüft
der Host getrennt. Der Auftrag bleibt im ursprünglichen Gespräch. Ein
erfolgreicher Import oder eine Platzierung verweist auf das tatsächliche Ziel.
Private Schülernotizen sind kein Chatwerkzeug. Gespräche und Entwürfe liegen unter\n`_private/lesson-agent/conversations`. Gespeicherte Kontextdateien bleiben\nbei der jeweiligen Stunde.
Das persönliche Profil schreibt keine Experiment-Laufprotokolle. Der
Medien-API-Anschluss verwendet weiterhin seinen eigenen Zugang.
