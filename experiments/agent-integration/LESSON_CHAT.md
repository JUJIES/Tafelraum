# Teacher lesson chat

The teacher plans the open lesson while keeping its canvas visible. The right edge
below the top bar stays visible as one 48 px wide button labelled **Stundenchat**.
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
switches lessons, reopens the original chat, and follows a confirmed material to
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
- A preview profile owns its synthetic archive. Under
  `_private/lesson-agent/<sha256(lesson ID)>`, `chat.json` identifies the
  lesson and records completed or interrupted exchanges. `context-<sha256(file
  bytes)>.json` stores name, MIME type, size and Base64 data once per lesson.
  This is archive metadata and travels with complete archive backups. An
  authorised local agent can read this directory with filesystem access; the
  integrated agent uses `lesson_context` and the normal visible-lesson lookup.
  The material index does not enumerate those records. The existing material
  operation only sees a context file when the teacher approves its import.
- The browser stores unsent drafts for the current chat connection. The host owns running
  turns. Browser navigation and collapse leave an accepted turn running. A
  server restart restores the file-backed conversation and context, with a new
  plan sign-in. In-progress turns do not survive a stopped host. Completed
  exchanges stay in the sending lesson. A result reference identifies the
  confirmed destination independently. Fresh threads start without automatic
  history replay.
- Artifact actions carry a lesson ID and a confirmed material path or clip ID.
  The host resolves material membership again on click. Teacher actions reuse
  the guarded lesson switch, archive preview and canvas focus or camera.
  The sidebar does not contribute fields to Room messages.

## Personal host boundaries

The visible catalogue is searchable. The sending lesson supplies the initial
material and canvas scope. Saved context goes to ChatGPT through an explicit
attachment selection or a confirmed tool source for that assignment, including
in the sending lesson. Other sources require a grant for the requested kind of
content. Reading stored dialogue requires its own grant since earlier answers
may quote unrelated sources. A search can have incomplete coverage.
After navigation, **Freigabe prüfen** retrieves only the pending approval
by its current ID. This keeps the selected destination open during review.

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
for that assignment. Sources and grants expire with the assignment. The archive
format requires no migration or account attribution of earlier exchanges.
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
der Host getrennt. Der Auftrag bleibt im Chat der Ausgangsstunde. Ein
erfolgreicher Import oder eine Platzierung verweist auf das tatsächliche Ziel.
Private Schülernotizen sind kein Chatwerkzeug. Bestätigte Chats
und Kontextdateien liegen unter `_private/lesson-agent` im aktiven Archiv.
Das persönliche Profil schreibt keine Experiment-Laufprotokolle. Der
Medien-API-Anschluss verwendet weiterhin seinen eigenen Zugang.
