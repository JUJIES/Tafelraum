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
existing starter prompt. The second has a single status and connection action.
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
- The browser stores unsent drafts for the current page. The host owns running
  turns. Browser navigation and collapse leave an accepted turn running. A
  server restart restores the file-backed conversation and context, with a new
  plan sign-in. In-progress turns do not survive a stopped host. Completed
  Codex threads remain scoped to their lesson while connected; after reconnect
  a fresh thread receives the recent exchanges and can retrieve older ones.
- Artifact actions carry a lesson ID and a confirmed material path or clip ID.
  The host resolves material membership again on click. Teacher actions reuse
  the guarded lesson switch, archive preview and canvas focus or camera.
  The sidebar does not contribute fields to Room messages.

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
den Zugang und beendet eine bestehende Verbindung. Während eines Auftrags muss
die Lehrkraft den Auftrag zuerst beenden oder im Chat stoppen.

Mit ChatGPT verarbeitet der Dienst die Nachricht, den bisherigen Chat der
geöffneten Stunde, Anhänge und abgerufene Unterrichtsinhalte. Inhalte aus
anderen Stunden und Werkzeugänderungen an Archiv oder Canvas erfordern eine
Bestätigung. Private Schülernotizen sind kein Chatwerkzeug. Bestätigte Chats
und Kontextdateien liegen unter `_private/lesson-agent` im aktiven Archiv.
Das persönliche Profil schreibt keine Experiment-Laufprotokolle. Der
Medien-API-Anschluss verwendet weiterhin seinen eigenen Zugang.
