# Tafelraum mit eingebetteter Agentenlaufzeit

Die Oberfläche des weiterentwickelten Versuchs steht im [Stundenchat-Entwurf](LESSON_CHAT.md).

Stand 6. Dezember 2026. Untersucht wurde die gemeinsame Produktquelle
`0.1.126` am Commit `050ed6368778929c49ae056ab2762501f5116ae2`. Der
Versuch verwendet den Branch `codex/agent-integration-experiment`, ein
eigenes App-Profil, einen synthetischen Archivbaum und Loopback-Ports. Vier
lesende Codex-Chats untersuchten OpenAI und Lizenz, Agent Kit und Material,
Anbieter und Kontext sowie Desktop und Oberfläche. Eine weitere Codex-Sitzung
erstellte das externe Vergleichsmaterial.

## Entscheidung

Der Codex App Server ist die passende Laufzeit für einen schlanken
Unterrichtschat. Er bietet lokale Threads, strukturierte Nachrichten, Ereignisse,
Unterbrechung und die Anbindung lokaler Werkzeuge. Das Experiment nutzt
stdio mit der separat bezogenen Codex-CLI 0.174.0. Die ChatGPT-Desktop-App ist
dafür keine technische Abhängigkeit. Tafelraum bleibt Eigentümer der
Unterrichtsoperationen und der bestätigten Speicherung. Der erste Versuch
verwendet feste, lokal erzeugte Modellantworten und echte App-Server-
Werkzeugaufrufe. Die freie Materialentwicklung mit einem authentifizierten
Modell ist ein eigener Abnahmeschritt.
[Codex App Server](https://learn.chatgpt.com/docs/app-server)

| Ebene | Dokumentierter Weg | Befund für Tafelraum |
| --- | --- | --- |
| Reguläre Codex-Anmeldung | Codex verwaltet seinen Browser- oder Gerätecode-Login im CLI oder über `account/login/start`. | Für den selbst bedienten externen Codex ist die Anmeldung dokumentiert. Die App-Server-Doku spricht bei der eingebetteten Variante von Weiternutzung vorhandener lokaler oder Open-Source-Integrationen. Für eine neue Einbettung bietet diese Stelle keine eindeutige Zusage. |
| Sign in with ChatGPT | OAuth/OIDC für die Anwendungsidentität. Freiwillige Zustimmung zum ChatGPT-Plan ist ein zusätzlicher Scope. | Ein berechtigtes Abo kann freigegebene Responses-Aufrufe ohne API-Key zahlen. Die Benutzerin behält Konto- und Nutzungskontrolle. ChatGPT-Verlauf, Erinnerungen und ein Plattform-Key werden nicht freigegeben. |
| SIWC und App Server | Dokumentiert ist ein separater Responses-Provider mit einem für diese Anwendung autorisierten OAuth-Token, HTTP/SSE zur Inferenz und stdio zum App Server. | Benutzerbezogene lokale Speicherung, eigener Client und Erneuerung durch die Anwendung. Bei neuer Token-Generation App Server mit aktualisiertem Child-Environment starten und den Thread über seine ID fortsetzen. |
| OpenAI-Plattform | App Server mit regulärer API-Authentifizierung und eigener projektbezogener Abrechnung. | Ein Live-Test kann unabhängig vom Abo-Freigabeweg stattfinden, wenn die Lehrkraft bewusst ein dafür vorgesehenes Projektkonto verwendet. Separat aktivierbares API-Guthaben für berechtigte ChatGPT-Konten ändert den Authentifizierungsvertrag nicht. |
| Codex SDK, MCP, ACP | SDK für lokale programmatische Abläufe. MCP für Werkzeuge. ACP für Agentenclients mit eigener Oberfläche. | App Server direkt für den Chat. Ein späterer MCP-Server darf die bestehenden Tafelraum-Operationen aufrufen. Der entfernte Befehl `codex mcp-server` ist dafür keine Basis. ACP ist ein separater möglicher Adapter. |

[Codex-Authentifizierung](https://learn.chatgpt.com/docs/auth) ·
[SIWC Quickstart](https://developers.openai.com/siwc/quickstart) ·
[SIWC App-Server-Konfiguration](https://developers.openai.com/siwc/token-sharing-open-source/codex-app-server) ·
[SIWC-Bedingungen](https://openai.com/policies/sign-in-with-chatgpt-terms/) ·
[API-Guthaben](https://developers.openai.com/api/docs/guides/chatgpt-api-credits) ·
[Codex SDK](https://learn.chatgpt.com/docs/codex-sdk) ·
[MCP](https://learn.chatgpt.com/docs/extend/mcp) ·
[ACP-Adapter](https://github.com/agentclientprotocol/codex-acp)

Für einen Live-Adapter werden Modelle und Reasoning-Optionen über
`model/list` oder die Modellliste des Anbieters ermittelt. Ein Katalogeintrag
ist noch kein Nachweis eines Workspace-Entitlements. Erst ein erfolgreicher
Turn belegt die Freigabe. Die SIWC-Produktvorschau dokumentiert lokale
Shell-Werkzeuge, MCP und Child-Agenten über unterstützte Aufrufe. Gehostete
Bildgenerierung, Code Interpreter, native Computersteuerung, File Search,
hosted MCP und Audio-/Transkriptionsfunktionen gehören nicht zu diesem
Zugang. Regulärer Codex bietet auf unterstützten Clients mehr Funktionen.
Für Tafelraum bleiben lokales Bildmaterial und Erklärpakete mit Text oder
Untertiteln verfügbar. Bild, Sprachsynthese und Transkription können später
über getrennt genehmigte Dienste hinzukommen, mit eigener Kostenkontrolle.
[Codex-Modelle](https://learn.chatgpt.com/docs/models) ·
[SIWC-Preview-Funktionsumfang](https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations) ·
[Codex-Bildgenerierung](https://learn.chatgpt.com/docs/image-generation) ·
[Audio-API](https://developers.openai.com/api/docs/guides/audio) ·
[Lokale Medienwege](../../docs/agent-examples/MEDIEN.md)

### Lizenz und Freigabe

Tafelraum steht unter MIT **mit** Commons Clause. Der Verkaufsvorbehalt
schließt die Einordnung als OSI-anerkannte Open-Source-Lizenz aus.
[Unverändertes MIT](https://opensource.org/license/mit) ist OSI-anerkannt.
Eine lokal laufende, frei verfügbare Tafelraum-Version unter unverändertem
MIT fällt damit in die dokumentierte Open-Source-Spur für ChatGPT-Plan-Nutzung.
Die Registrierung dieser Spur erfolgt beim ersten Zustimmen im Browser
dynamisch pro Benutzer und Workspace. Die Anleitung setzt keine vorgängige
Partnerbewerbung, OpenAI-Platform-Organisation oder Partner-API-Schlüssel für
diese Spur voraus. Der erfolgreiche Turn mit dem konkreten Konto bleibt der
Nachweis für dessen Zugang. OpenAI nennt Plus und Pro im Open-Source-Quickstart.
Eine Identitätsanmeldung allein erteilt keine Erlaubnis zur Abonutzung.
[Projektlizenz](../../LICENSE) ·
[SIWC Quickstart](https://developers.openai.com/siwc/quickstart) ·
[Dynamische Registrierung](https://developers.openai.com/siwc/token-sharing-open-source/sign-in)

Das Cookbook nennt zusätzlich persönliche Projekte, die lokal laufen.
OpenAI-Support hat am 3. Dezember 2026 für diesen persönlichen Weg eine
private Quelle und Selbstregistrierung ausdrücklich bestätigt. Der persönliche
Weg kann für einen ausschließlich selbst genutzten Versuch auf dem eigenen
Rechner in Betracht kommen. Die Bestätigung betraf eine andere App und ist
keine Tafelraum-spezifische Zusage für Public, Kollegen oder Schul-MDM. Für
kostenpflichtige oder gehostete Verteilung verweist OpenAI auf die
[Interessenliste](https://openai.com/form/sign-in-with-chatgpt-interest/).
Die Abonutzung in der verbundenen Anwendung darf keine Zahlung an ihren
Anbieter erfordern. Jede Lehrkraft verwendet den eigenen freigegebenen Plan.
[SIWC Cookbook](https://developers.openai.com/cookbook/articles/sign-in-with-chatgpt) ·
[OpenAI-Support zum persönlichen Weg](https://community.openai.com/t/subject-eligibility-for-sign-in-with-chatgpt-plan-usage-in-a-personal-android-app/1422874/2) ·
[SIWC-Bedingungen, insbesondere § 3.1](https://openai.com/policies/sign-in-with-chatgpt-terms/)

Die Produktlizenz ist eine Entscheidung über die Rechte am eigenen Code.
Vor einer ausdrücklich beauftragten Umstellung sind Rechteketten und
separat lizenzierte Bestandteile zu prüfen. Neben dem Root-Text gehören
README, App-Lizenzkopie, deren Provenienz-Pin und
`scripts/check-project-license.mjs` zu derselben Änderung. Die eingebettete
Codex-CLI steht gesondert unter Apache-2.0. Das SIWC-DevKit hat eine eigene
nichtkommerzielle Lizenz. Für Tafelraum eignet sich ein eigener kleiner
OAuth-Adapter nach der veröffentlichten Protokolldokumentation mit einer
etablierten OIDC-Bibliothek. Dadurch bleibt die Lizenzentscheidung für
Tafelraum unabhängig von der Übernahme von DevKit-Code.
[Lizenzprüfung](../../scripts/check-project-license.mjs) ·
[Drittanbieterhinweise](../../THIRD_PARTY_NOTICES.md) ·
[DevKit-Lizenz](https://github.com/openai/sign-in-with-chatgpt-devkit/blob/main/LICENSE)

## Wiederverwendung und Anbietergrenze

Die Anwendung liefert ihr Kit zusammen mit der Node-Laufzeit. `/api/agent-kit`
bindet URL, Pfad, Version und Revision an die laufende App. Das Paket
bündelt die vier kanonischen Unterrichtsskills, Arbeitsblattvorlagen,
Material- und Medienreferenzen, Validatoren und das Unterrichts- sowie
Canvas-CLI. Der Desktop prüft beim Staging den Sollhash. Der lokale
Entwicklungsversuch prüft gegen die kanonische Quelle. Die vorhandenen
Materialchecks und die App verarbeiten die Befehle in beiden Zugangswegen.
Globale Skills, persönliche Symlinks, Plugins, private API-Konfiguration,
Python und spezielle Codex-Browsertools sind für diesen Arbeitsblattablauf
entbehrlich. Node ist erforderlich. Playwright und Poppler sind Prüfwerkzeuge.
[Agentenworkflow](../../docs/AGENT_WORKFLOW.md) ·
[Kit-Vertrag](../../prototypes/surface-shell-a-b/agent-kit-contract.mjs) ·
[Material-Fingerprint](../../docs/agent-kit/material.sha256)

Der Prototyp bindet seine Werkzeugoperation an eine eindeutige synthetische
Lehreransicht und fragt die Live-Revision vor der Canvasanwendung ab. Der
Checker validiert beim Entwurf und der normale Installer prüft beim Archivieren.
Das Canvas-CLI verwendet den vorhandenen Broker. Der echte Lehrer-Canvas
bestätigt die Revision und das Archiv bestätigt das Schreiben. Die sichtbare
Arbeitsphase läuft über dieselben Start-, Heartbeat- und Abschlussbefehle.
Eine überarbeitete HTML-Fassung erhält eine neue Paket-ID, denn der Installer
schützt die archivierten Bytes einer bestehenden ID. Das Experiment platziert
die neue Fassung additiv und kennzeichnet die vorhandene Erstfassung. Lösungen
liegen separat im Materialarchiv.
[Architektur](../../docs/ARCHITECTURE.md) ·
[Unterrichtsoperationen](../../docs/implementation/47_TEACHING_AGENT.md) ·
[HTML-Vertrag](../../docs/implementation/04_INTERAKTIVE_HTML_MATERIALIEN.md)

Für einen zweiten Anbieter reichen ein lesender Kontextvertrag und ein
geringer Satz validierter Anwendungsoperationen. Zunächst kann der Host die
Zielstunde und freigegebene Quellen an den Agenten geben, Fortschrittsmeldungen
darstellen und bestätigte Operationen ausführen. Für Anbieterereignisse
genügen Beginn, Hinweis, Rückfrage, Werkzeugbedarf, Ergebnis, Fehler und
Abbruch. Abbruch stoppt ausstehende Aktionen, bereits bestätigte Writes
werden als solche gezeigt. Eine Zeitüberschreitung verlangt eine Statusabfrage
mit derselben Auftrags-ID. Kein erneuter Schreibversuch auf Verdacht. Die
Agentenauswahl kann später die angebotenen Fähigkeiten je Runtime abfragen,
während Quellen, Materialvertrag und Speicherbestätigung gleich bleiben.

Claude Code kann im externen, selbst bedienten Ablauf dieselben Werkzeuge
nutzen. Claude Code im headless Betrieb und das Claude Agent SDK sind
Adapterkandidaten, wobei Anthropic für Drittprodukte ohne gesonderte
Erlaubnis API-Zugang statt Claude.ai-Login vorsieht. Ein lokal laufender
Ollama- oder llama.cpp-Adapter kann strukturierte Ergebnisse liefern. Qualität,
Werkzeugtreue und Hardwarebedarf für deutsche Unterrichtsaufträge müssten
praktisch verglichen werden. Diese Laufzeiten wurden hier nur untersucht.
[Claude Code](https://code.claude.com/docs/en/cli-reference) ·
[Claude Agent SDK](https://code.claude.com/docs/en/agent-sdk/overview) ·
[Ollama](https://docs.ollama.com/capabilities/structured-outputs) ·
[llama.cpp](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md)

### Unterrichtskontext und Reflexion

Bereits vorhanden sind aktive Lesson-ID, Bereitschaft, Revision,
Klasse, Fach, Reihe, Termin, Materialbasis und bestätigte Canvasstände.
Navigationsreihenfolge und Plantermin sind Hinweise auf mögliche frühere
Stunden. Sie belegen für sich keine Durchführung. Das Archiv kennt
`sourceReferences`, die heute nicht in der Agentenprojektion auftauchen.
Das Experiment findet eine fest vorgegebene frühere synthetische Stunde,
liest das ausgewählte archivierte Material und gibt dessen Satzmuster
zusammen mit der Zielstunde an den Agenten. Damit ist der Transferweg
geprüft, keine automatische Relevanzsuche. Die Listenoperation kann
wiedergefundene Dateien reaktivieren. Ein später garantierter Lesezugriff
braucht einen entsprechend schreibfreien Pfad über dieselbe Materialbasis.

Persönliche Vorlagen und Reflexionen können zunächst als ausdrücklich
ausgewählte lokale Quellen mit Datum, Lehrkraftbezug und Herkunft dienen.
Bewährte Entscheidungen sollten mit dem ursprünglichen Unterrichtsziel
verknüpft sein. Die Lehrkraft sollte entscheiden, welcher Ausschnitt an
welchen Anbieter geht. Private Schülernotizen sind kein Teil dieses
Vertrags. Ein Lesezugriff auf Rohdateien ist eine separate Berechtigung.
[Unterrichtsarbeitsweise](../../docs/unterricht/00_ARBEITSWEISE_UNTERRICHT.md) ·
[Datengrenzen](../../docs/DATA_AND_PRIVACY.md) ·
[Katalog und Projektion](../../prototypes/surface-shell-a-b/teaching-agent-protocol.mjs)

## Ergebnis der Gegenprobe

| Prüffrage | Externer Codex-Chat | Eingebetteter App Server |
| --- | --- | --- |
| Materialentwurf | Der getrennte Chat entwarf zwei Pakete anhand des ausgelieferten Kits und der synthetischen Vorgaben. Die frühere Entscheidung wurde im Auftrag mitgegeben. | Der App Server erhielt die aktuelle Lesson-ID, das Satzmuster aus dem tatsächlich abgefragten früheren Archivmaterial und die vier kanonischen Skilltexte. Der lokale Testanbieter verlangt diese Texte im Request. Ein echter Werkzeugaufruf löste den fest vorgegebenen Materialentwurf aus. |
| Material und Didaktik | Zwei Aufgaben vergleichen Länge und Querungen und verlangen einen Begründungssatz. Die Lösung spiegelt die Aufgaben und belegt die Entscheidung mit Zahlen. Der externe Entwurf nutzt mehr Raum und erklärt den Vergleich ausführlicher. | Dieselben Daten und dieselbe Abfolge aus Beobachtung und Begründung. Die zweite Fassung ergänzt nur die Hilfe für Aufgabe 2. Die fachliche Qualität des eingebetteten Entwurfs ist die Qualität des Testmaterials, keine Messung der Leistung eines KI-Modells. |
| Prüfpfad und Speicherung | Kit-Vorlage, Checker und normaler HTML-Installer. Erst der Orchestrator ließ den Entwurf über die Vorschau archivieren und das Arbeitsblatt platzieren. Wiederholung ergab dasselbe Canvas-Objekt. | Dieselbe Kit-Revision, Vorlage, Checker, derselbe Installer und Canvas-Broker. Beide Fassungen und Lösungen wurden archiviert. Canvas und Eingabe aus der Erstfassung blieben nach Wiederöffnung erhalten. |
| Eingriffe | Eigener externer Chat und Übergabe der geprüften Dateien. Keine globale Arbeitsblatt-Erweiterung erforderlich. | Der Chat startet im synthetischen Archiv. Die Lehrkraft sendet den Beispielauftrag und die konkrete Revision. Die Vorschau verwendet ein festes Testmodell und keine Anbieteranmeldung. |

Die Quellprüfung für die öffentliche Distribution, der Webbuild, 27 gezielte
Node-Vertragstests sowie die bestehenden Agent-Onboarding- und Stundenwechsel-
Tests in Chromium und WebKit waren erfolgreich. Die Browserabnahme des
Experiments bestand in beiden Engines, jeweils mit eigenem Archiv. Sie
prüfte auch eine fremde Origin und wiederholte externe Canvasplatzierung.
Sechs A4-Hochformatseiten liefen durch den Druckpfad der Anwendung mit
Chromium als PDF-Ausgabe, Poppler und dem Kit-Checker. Alle sechs Seiten
wurden visuell gesichtet. Die native Dialog- und Geräteabnahme bleibt offen.

Der unabhängige Review führte zu engerer Turn-Zuordnung, Abbruchgrenzen
zwischen Produktoperationen, Schutz vor doppelter Platzierung, einem
origin-geprüften Start der Versuchsstunde und gepinnten Testdateien pro
Profil. Bei der Browserprobe wurde außerdem eine unzulässige Schachtelung
über verschiedene Origins sichtbar. Die Vorschau leitet deshalb über
denselben lokalen Origin weiter. Die Material-CSP bleibt unverändert.

Der Produktworkflow, dessen Dokumente und die Projektlizenz liegen weiter
auf der geprüften Basis. Die experimentellen Dateien liegen vollständig
unter `experiments/agent-integration/`. Die einzige Auslieferung war die
lokale Browser-Vorschau. Es gab keinen Push, keine Installation, keine
Archiv-Migration und keine Verwendung produktiver Unterrichtsdaten.

## Desktop, Datenschutz und MDM

Tauri beaufsichtigt bereits den lokalen Node-Server mit eigener Lebensdauer
und speichert vor dem Beenden. Ein zweites plattformspezifisches Binary ist
technisch als Sidecar möglich. Rust sollte Start, privates stdio, Zeitgrenzen
und Prozessbereinigung verwalten. Webview und Materialiframe erhalten weder
Zugangsdaten noch eine allgemeine Prozessschnittstelle. Host- und Origin-
Prüfungen sind die Browsergrenze. Prozessrechte, Dateizugriff und Netzwerk
sind gesondert einzuschränken. Für dieses Experiment wurden macOS ARM64,
das eigenständige CLI-Binary und die Browserroute verwendet. Das Binary
misst 279.061.520 Bytes unkomprimiert. Die Paketdifferenz, RAM-Last, Windows,
native Tauri-Einbettung, Signing und Updater wurden hier nicht gemessen.

Für einen Schulversuch müssen IT und Datenschutzstelle die ausgehenden
Ziele, erlaubte Modelldienste, organisatorische Konten, Vertrag,
Aufbewahrung und autorisierten Datenumfang klären. Die SIWC-Bedingungen
schränken den Umgang mit personenbezogenen Daten von Kindern besonders
ein. Die persönliche Schülerdatenablage darf keine Agentenquelle werden.
Ein späterer Cloudturn zeigt vorab den Kontextumfang. Kostenbegrenzung
gehört ins freigegebene Anbieterprojekt bzw. in Planlimits, zusätzlich
zu lokalen Größen- und Zeitgrenzen. Abgelaufene Authentifizierung oder
Limits sollen sichtbar enden und keine Hintergrundabfragen auslösen.

Auf einem echten schulischen Mac bzw. Windows-Gerät mit Standardkonto
prüfen: Verteilung des signierten Pakets und des mitgeprüften Sidecars,
Gatekeeper/Notarisierung bzw. Windows-App-Control, Start durch die
Tauri-App ohne zweite GUI, Browser-SSO und Loopback-Callback,
Proxy/TLS und erlaubte Endpunkte, Nutzertrennung und Speicherung,
Offline- und Abbruchverhalten, Restprozesse nach Update oder Crash,
Rückfall, Installation ohne Administratorinteraktion sowie Last im
Lehrer- und Room-Betrieb. Erforderliche Richtlinienänderungen sind mit
der IT abzustimmen. Unterrichtsdaten bleiben für diese Geräteprobe
synthetisch.
[Tauri-Sidecars](https://v2.tauri.app/develop/sidecar/) ·
[Tauri-Host](../../prototypes/surface-shell-a-b/src-tauri/src/lib.rs) ·
[Desktop-Kanäle](../../docs/implementation/65_DESKTOP_RELEASE_CHANNELS.md) ·
[Windows-App-Control](https://learn.microsoft.com/en-us/windows/security/application-security/application-control/app-control-for-business/appcontrol-and-applocker-overview)

## Live-Test im isolierten Worktree

Ausgangspunkt ist der geprüfte Prototyp auf
`codex/agent-integration-experiment` bei
`7e98ac2bc55a190b47b72593402ae32eb50ed0c4`.
Für den Open-Source-Weg den öffentlich unter MIT verfügbaren Stand als
Lizenzbeleg festhalten. Der Live-Harness selbst bleibt im Experiment.
Ein eigener Loopback-Port, ein frisches App-Profil, ein isoliertes
`CODEX_HOME` und ein neues synthetisches Archiv trennen den Lauf von
installierter App und Offline-Vorschau. Erster Testrechner ist der
persönliche, unverwaltete Mac. Die Vorgabe für dauerhaft gespeicherte Tokens
in verwalteten Umgebungen ist vor einem MDM-Pilot gesondert zu klären.
[SIWC-Bedingungen § 1](https://openai.com/policies/sign-in-with-chatgpt-terms/)

1. **Browseranmeldung.** Im lokalen Host einen einmaligen Callback auf
   `127.0.0.1` vor dem Öffnen des Systembrowsers starten. Eine stabile
   `ext_agent_host_id` für das Versuchsprofil und eine konsistente
   Tafelraum-App-Identität verwenden. `agent_name_hint` und der
   dazugehörige App-Server-`clientInfo.name` müssen zusammenpassen.
   Vor der Anmeldung über Kontodaten und Planverbrauch informieren.
   Die Erstregistrierung läuft über
   `dynamic_agent_client`. Die Lehrkraft wählt ihr Plus- oder Pro-Konto
   im OpenAI-Dialog und stimmt der Plannutzung ausdrücklich zu. Der Host
   validiert State, PKCE-Codeaustausch, ID-Token mit OpenAIs JWKS und den
   erteilten Scope `chatgpt.tokens.use.direct`. Die ausgestellte Client-ID
   bleibt dem gewählten Konto und Workspace zugeordnet. Für den ersten
   Lauf genügen Tokens im Arbeitsspeicher des lokalen Hosts und ein
   ausdrückliches Trennen am Ende.
   [Registrierung und Sign-in](https://developers.openai.com/siwc/token-sharing-open-source/sign-in)
2. **Abonutzung belegen.** Mit dem erteilten Token den echten
   `GET https://api.openai.com/v1/models` für dieses Konto abfragen und
   einen gelisteten Textmodell-Slug verwenden. Einen kurzen Request mit
   einer zufälligen Prüfkennung an `POST /v1/responses` senden. Mit
   `stream: true`, `store: false`, auf `response.completed` und die
   erwartete Antwort prüfen. In den ChatGPT-Nutzungseinstellungen die
   Verbindung und verfügbare Nutzungsanzeige gegenprüfen. Falls die
   Oberfläche eine separate Credit-Freigabe anbietet, bleibt sie für
   diesen Nachweis deaktiviert. Der Versuch hat keinen Plattform-Key und
   keinen automatischen Fallback auf API-Abrechnung.
   [Modellliste und Inferenz](https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference) ·
   [ChatGPT-Nutzung](https://chatgpt.com/settings/usage)
3. **Live-Turn im bestehenden Chat.** Im experimentellen
   [App-Server-Adapter](app-server.mjs) einen ausdrücklich gewählten
   SIWC-Modus ergänzen. Der lokale Host gibt ausschließlich den kurzlebigen
   Access-Token als `ACCESS_TOKEN` an den Child-Prozess weiter. Den
   dokumentierten Responses-Provider auf `https://api.openai.com/v1` mit
   `env_key`, `wire_api="responses"`, `requires_openai_auth=false` und
   `supports_websockets=false` konfigurieren. Die stdio-Verbindung und das
   eingeschränkte Profil bleiben. Mit demselben ausgewählten Modell eine
   Frage zur aktiven und zur früheren synthetischen Stunde beantworten lassen
   und `turn/completed` mit Status `completed` prüfen. Vor dem Live-Lauf
   die App-Server-Payload am lokalen Prüfserver auf die zulässigen
   Responses-Felder prüfen, insbesondere die Preview-Grenze für
   `tool_search`. Die lokale
   `model/list`-Antwort allein kann aus einem eingebauten Katalog stammen.
   Validierung, Limits und Antworten protokollieren, Credentials aus
   Prozessargumenten, Browserdaten und Logs heraushalten.
   [SIWC mit Codex App Server](https://developers.openai.com/siwc/token-sharing-open-source/codex-app-server) ·
   [Preview-Grenzen](https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations)
4. **Freie Materialerstellung belegen.** Das vorhandene
   `prepare_worksheet({revision})` erzeugt fest vorgegebenen Inhalt.
   Für den zweiten Live-Turn liefert das Modell stattdessen einen
   strukturierten Entwurf mit Aufgaben und Lösung. Der Host setzt ihn in
   die bestehende A4-Vorlage ein, führt den Kit-Checker mit
   `--require-print` aus und zeigt die Vorschau. Auf den
   Archivierungsauftrag folgen bestehender Installer, Canvas-Broker,
   bestätigtes Speichern und Wiederöffnung. Geänderte Wegdaten im Auftrag
   und eine Rückfrage zur früheren Satzhilfe prüfen, ob der Inhalt
   tatsächlich aus dem Live-Turn stammt. Eine gezielte Revision erhält
   eine neue Material-ID. [Bestehender Materialablauf](lesson.mjs) ·
   [Agentenworkflow](../../docs/AGENT_WORKFLOW.md)
5. **Sitzung abschließen.** Abgelehnte Zustimmung, fehlende Modellfreigabe,
   Limit und Unterbrechung als eigene Ergebnisse ausweisen. Beim Trennen
   neue Turns sperren, den Child-Prozess beenden, den erneuerbaren Zugang
   widerrufen und die lokalen Tokens verwerfen. Ein späterer längerer Pilot
   kann bei Erneuerung den App Server mit dem neuen Access-Token neu starten
   und einen nicht-ephemeren Thread fortsetzen. Für diese Folgeprüfung
   braucht das Versuchsprofil ausdrücklich geschützten lokalen Sitzungsstand.
   [Sitzungen und Widerruf](https://developers.openai.com/siwc/token-sharing-open-source/profiles-and-sessions) ·
   [Fehler und Wiederherstellung](https://developers.openai.com/siwc/token-sharing-open-source/errors-and-recovery)

### Ergebnis des persönlichen Live-Tests

Am 6. Dezember 2026 war die offizielle Browseranmeldung im isolierten
Versuchsprofil erfolgreich. Die OAuth-berechtigte Responses-Anfrage
lieferte die erwartete Prüfkennung und das Ereignis `response.completed`.
Danach antwortete der separate App Server mit `gpt-6.1-sol` und nannte
die frühere synthetische Stunde und das dort gespeicherte Satzmuster
korrekt. Der Versuch verwendete den persönlichen ChatGPT-Plan ohne
Plattform-Key oder API-Fallback.

Zwei weitere Live-Turns lieferten das Arbeitsblatt zu 790 und 1010 Metern,
die Musterlösung und eine gezielte Revision von Aufgabe 2. Die bestehende
A4-Vorlage und der Kit-Checker prüften und importierten vier Pakete mit
zwei Arbeitsblättern und den zugehörigen Lösungen. Beide Arbeitsblätter
wurden im Canvas bestätigt. Nach dem Wiederöffnen blieb die eingetragene
synthetische Antwort im ersten Blatt erhalten.

Der noch laufende Prozess war vor der Korrektur des Vorlagenrenderers
gestartet worden. Damit die Anmeldung weiterverwendet werden konnte,
lieferten die Live-Turns strukturierte Entwürfe. Der Orchestrator übergab
sie lokal an dieselben Material- und Canvas-Operationen. Der korrigierte
Renderer wurde mit einem strukturierten synthetischen Entwurf bis zum
Reload in WebKit geprüft. Der automatische Live-Werkzeugaufruf wurde im
neu gestarteten Adapter noch nicht wiederholt. Beim Live-Entwurf war das
Satzmuster zweimal sichtbar. Der Renderer lässt jetzt seinen Zusatz weg,
wenn der Modelltext das vollständige Satzmuster bereits enthält.

Die erfolgreiche Abmeldung widerrief den erneuerbaren Zugang. Der
Ergebnisordner `output/agent-experiment/profile-lWhb0b/` enthält
`plan-proof.json` und `result.json` ohne Zugangsdaten. Die Quell- und
die gebaute App-Lizenz blieben MIT mit Commons Clause.

### Vergleich mit dem externen Archivchat

Der erste Abo-Lauf belegte den Anbieterzugang und die Übergabe an Archiv
und Canvas. Sein Renderer montierte die Modellsätze im technischen Starter.
Der Lauf öffnete keine konkreten Musterpakete und konnte damit keine
vergleichbare Arbeitsblattgestaltung belegen.

Im neuen Versuch startet der Agent an denselben Einstiegs- und
Skilldateien im geprüften Agent Kit. Ein lesendes Werkzeug gibt nur
manifestierte, hashgeprüfte Kit-Textdateien aus und protokolliert die
tatsächlich geöffneten Dateien. Der Agent liest den aktiven Unterricht und
das frühere Material über die bestehenden Kit-Befehle, wählt eine passende
Layoutreferenz selbst und übergibt vollständiges HTML und CSS für Blatt
und passende Lösung. Der Experimenthost legt Paket-ID und Manifest an.
Die Prüfung verwendet den vorhandenen Kit-Checker und den gemeinsamen
Browser-Druckhost der Tafelraum-Referenztests. Beide Bildschirm- und
A4-Druckansichten gehen vor der Freigabe zurück an den Agenten.
Archivierung und Canvas laufen über die gewöhnlichen Kit-Befehle.

Die lokale Protokollprobe mit vorgegebenen Modellantworten bestand:
Einstieg, vier Skills, Unterrichtsworkflow und die konkrete Referenz
*Transport Words in Context – Part 2* wurden geöffnet. Zwei PDFs und
vier Ansichtsbelege entstanden. Das Blatt und seine Lösung wurden
archiviert, und nur das Blatt wurde auf dem Lehrer-Canvas platziert.
Der unveränderte Referenzbestand bestand die Browser-Druckprüfung für
19 Arbeitsblätter mit zusammen 26 Seiten. Die native Dialogabnahme
gehört weiter zur Freigabe auf einem Zielgerät.

Der echte Vergleichslauf am 6. Dezember 2026 war mit `gpt-6.1-sol`
über den freigegebenen ChatGPT-Plan erfolgreich. Das Laufprotokoll
enthält den Kit-Einstieg, alle vier Unterrichtsskills, den
Unterrichtsworkflow, den Layoutindex und die relevanten Paketverträge.
Der Agent wählte selbst zwei konkrete Muster. Aus *Einheiten umrechnen*
übertrug er den grünen Akzent, den kompakten Kopf mit Namensfeld, die
nummerierten Schritte und den Vergleich in derselben Einheit.
Aus *On Her Own* übertrug er die Fakten vor den Arbeitsaufträgen, die
offenen Fragen mit großen Antwortfeldern und die zurückhaltenden
Feldkonturen. Das Satzmuster aus der früheren synthetischen Stunde
erschien auf dem Blatt als eigene Hilfe vor der Begründungsaufgabe.

Der Agent korrigierte Entwürfe mit unbeabsichtigtem Seitenumbruch.
Die akzeptierte Fassung und ihre Musterlösung bestanden jeweils den
einseitigen A4-Druckcheck. Der normale Installer archivierte beide
Pakete. Der Canvas-Broker bestätigte genau eine Platzierung des
ausfüllbaren Arbeitsblatts. Bildschirm- und Druckbilder sowie die
beiden PDFs liegen im lokalen Versuchsbeleg
`output/agent-experiment/profile-i23CDq/` beziehungsweise im dort
protokollierten Prüfverzeichnis. Die native Druckdialogabnahme bleibt offen.

#### Gegenprobe im externen Codex-Archivchat

Der externe Codex-Chat wiederholte den Auftrag mit `gpt-6.2-sol` in
einer eigenen Kopie derselben synthetischen Unterrichtssituation.
Beide Läufe nutzten Agent Kit `78e78a5b1202f796fb433ae403feb0f6846a4d48a291ef121cfd372d853ac59c`
und lasen die vier Unterrichtsskills für Organisation, Materialentwicklung,
interaktives HTML und Canvas-Vorbereitung. Beide lasen das Satzmuster
aus archiviertem Material der jeweiligen Vorgängerstunde. Der externe
Chat öffnete *Read and explain* mit zugehöriger Lösung und *Transport
Words in Context – Part 1*. Im externen Blatt stehen die Satzhilfe vor
beiden Aufgaben und fünf Schreiblinien unter jeder Aufgabe. Die
integrierte Fassung ergänzt Satzanfänge, eine Selbstkontrolle und die
Aufträge, die Unterschiede in Metern und Querungen zu beziffern.

Beide nutzten den vorhandenen Paketchecker, den gemeinsamen Tafelraum-
Browser-Druckhost, den HTML-Installer und den Canvas-Broker. Alle vier
PDFs bestehen den einseitigen A4-Druckcheck. Im Archiv lagen jeweils
beide Pakete mit dem ursprünglichen HTML und CSS. Auf dem Canvas war
jeweils nur das Arbeitsblatt gespeichert. Der externe Chat prüfte die
Bildschirmfassung zusätzlich offline in WebKit. Er erprobte die
Eingabe auch am eingebetteten Blatt und entfernte die Testantworten
wieder. Beim Abschluss erkannte Tafelraum die veraltete Canvas-Revision
der parallel geöffneten Lehreransicht. Eine frisch geladene Ansicht
bestätigte den gespeicherten Stand und schloss die Arbeitsphase ab.
Die externe Gegenprobe steht in
`output/agent-experiment/profile-ZyEcWY/comparison/`. Die native
Druckdialogabnahme auf einem Zielgerät bleibt offen.

Die Übereinstimmung gilt für diesen Arbeitsblattablauf. Der eingebettete
Adapter kann Kit-Textdateien lesen, den freigegebenen Unterrichtskontext
abfragen sowie Arbeitsblatt und Lösung prüfen und übergeben. Im Versuch
liefert der Kontext genau ein vorbereitetes Archivmaterial der
Vorgängerstunde. Der Adapter bietet keine allgemeine Archivsuche,
freie Navigation zwischen Stunden, beliebige Dateizugriffe oder
Canvas-Bearbeitung über dieses neue Blatt hinaus. Die weitergehenden
Befehle des externen Agent Kits sind in [Agent Workflow](../../docs/AGENT_WORKFLOW.md)
beschrieben. Beide Läufe verwendeten ausschließlich synthetische Archive.

### Erweiterter Archivchat im isolierten Worktree

Die Navigationsvorschau startet in der aktiven Stunde. Der Agent sucht im
Katalog, löst die gewählte Stunde auf, liest gelistetes Material und öffnet
das Ziel über das Agent Kit. Der Adapter bindet die Arbeitsphase an das
beim Auftrag bestätigte Ziel. Ein Wechsel durch die Lehrkraft kann so den
Import nicht auf eine andere Stunde umlenken. Canvas-Aufträge durchlaufen
den bestehenden Validator und den Speicherweg der Lehreransicht.

Die Live-Vorschau verlangt `gpt-6.2-sol` im freigegebenen Modellkatalog.
Das letzte bestätigte Blattpaar pro Stunde steht innerhalb der Verbindung
für eindeutige Textänderungen bereit. Der Agent erhält erneut Bildschirm-
und Druckansichten. Der Installer vergibt für die Revision eigene Paket-IDs.
Die synthetische Probe umfasst Archivsuche, Stundenwechsel, Materialkopie,
Text, Clip, Revisionskonflikt und erneute A4-Prüfung. Der Ablauf mit dem
persönlichen Abo wird gesondert über `check-studio.mjs` nachgewiesen.

Der einklappbare Stundenchat hält Entwürfe je Stunde im Browser und
Gespräche je Stunde im Speicher der Verbindung. Für Rückfragen kann der
Agent gezielt Ausschnitte aus anderen Stunden derselben Reihe oder des
Fachs innerhalb der Klasse abrufen. Die Quellenanzeige belegt Abrufe.
Chromium und WebKit prüften den Wechsel und die Rückkehr zum Entwurf.
Das lokale Laufprotokoll trennt Werkzeuglaufzeiten, Datenmengen und
gemeldete Tokenwerte. Die Offlineprobe liefert keine Abo-Verbrauchswerte.

Für den Kollegeneinsatz bleiben pro Nutzer getrennte Anmeldungen, ein
dauerhafter Unterrichtskontext mit expliziter Auswahl früherer Gespräche
und der Betrieb außerhalb des Entwicklungscheckouts zu prüfen. Die
Codex-Chats der Entwicklung gehören nicht zum Kontext des eingebetteten
Modells. Die Vorschau nutzt ausschließlich ein synthetisches Archiv.

## Nächste Pakete

1. **Anmeldung und erste Inferenz** nach dem beschriebenen Live-Test.
2. **Freie Materialgegenprobe** mit Modellantwort, A4-Prüfung, gezielter
   Revision und bestätigter Wiederöffnung.
3. **Native Pilotintegration**, danach erst zweiter Adapter. Binaries und
   Versionen je Zielplattform prüfen, Tauri-Lebensdauer anbinden, Geräteprobe
   mit IT durchführen, Paketdifferenz messen und einen Anbieterwechsel mit
   demselben Kontextvertrag zeigen. Erst dann über Standardoberfläche und
   Auslieferung entscheiden. Reflexionsdaten erst mit nachgewiesenem
   Unterrichtsbedarf als eigene verwaltete Struktur einführen.

## Vergleich am 6. Dezember 2026 mit kurzen Aufträgen

Basis 0.1.126, Commit `01ee825edcbfea37594b42ad4cbef932c896b6f5`,
zwei getrennte synthetische Archive und Sol 6.2. Auftrag in beiden Chats war
„Mach mir für morgen eine Anschlussstunde zur Datenwerkstatt. Nimm die Messungen
vom letzten Mal und bereite die Tafel mit einem passenden Arbeitsblatt vor.“

Beide wählten die vorhandene Auswertungsstunde, das Schulhofprotokoll,
die Auswertungskarte, die vier Unterrichtsskills und das Muster Physik –
Einheiten umrechnen. Der externe Archivchat meldete zusätzlich den
Worksheet-Starter und die Canvas-Referenz zur Sicherung. Er gestaltete
neun Objekte in zwei Clips und ließ das Blatt nach der PDF-Vorprüfung
außerhalb des Archivs. Intern entstand ein Blatt mit vier Aufgaben und
Lösung. Ein Stundenwechsel stoppte den ersten Versuch. Beim zweiten
fehlte nach der Platzierung die Rückmeldung der Lehreransicht. Das Blatt
war gespeichert. Nach einem Speicherkonflikt und Neustart der Ansicht
gelangen der Materialclip, die Karte rechts und die Leitfrage darüber.
In der internen Vorschau standen durch die wiederverwendete Browserumgebung
auch gleichnamige Stunden im Katalog. Die Vergleichsbedingungen waren deshalb
nicht vollständig identisch. Keiner der Wege belegt die Zieldruckfreigabe.

Ein weiterer leerer Chat startete in der Büchereistunde. Sol rief frühere
Stundenchats und das erste Arbeitsblatt ab, erstellte und öffnete die neue
Stunde Messdetektive und platzierte ein neues Blatt. Die Satzhilfe änderte
nur Aufgabe 2. Lösung und CSS blieben bytegleich. Die Revision stand links
und war Ziel von Clip 1. Danach rückte sie im Archiv nach oben. Der erneuerte
Bereichsclip umschloss beide bisherigen Objekte. Die drei Aufträge benötigten
88, 76 und 37 Sekunden. Das sind Einzelmessungen. Die Eingabezähler summieren
die Modellschritte samt Cache und sind keine Kostenabrechnung.

Auswertung und Änderungen im Anschluss: Protokollsuche im verifizierten
Kit, Skillindex, jüngste Gespräche zuerst, Zielprüfung vor Archivänderungen,
erneutes Öffnen archivierter live-kit-Paare und Vermeidung identischer
Prüfbilder pro Auftrag. Die laufende Abo-Verbindung blieb auf dem vorherigen
Prozessstand. Der neue Adapter wurde mit dem gespeicherten Material und
lokalen Tests geprüft. Der separate Sieben-Schritte-Test bleibt eine
wiederholbare Gegenprobe für ein frisches Profil.

## Fähigkeitsprobe mit Sol 6.2 am 6. Dezember 2026

Sechs Hauptaufträge und vier Nachfragen im angemeldeten Experimentstand,
vor Aktivierung der jüngsten Änderungen an Kit-Suche und Wiederaufnahme.
Die Gegenproben nutzten dieselben synthetischen Dateien in getrennten
Archiven. Die integrierte Sichtprobe erkannte drei visuelle Probleme und
das verdeckende Schild K 73. Nach der Korrektur stimmten bei einer
weiteren Revision alle drei Zeilenenden mit Bildschirm und A4-Vorprüfung
überein. In einem späteren Chatbeitrag waren frühere Prüfseiten nicht
mehr abrufbar. Eine selbst ausgelöste zweite Korrekturrunde blieb unbelegt.

Das Zahlenfenster ließ sich platzieren. Nur die externe Browserprobe
bestätigte die echte Klickfolge einschließlich „Wolke 47“. Der intern
generierte Simulationscode bestand unabhängig je sieben Reglerprüfungen
in Chromium und WebKit. Die autonome Paketinstallation gelang nur extern.
Das Kreuz auf der PDF-Seite erkannte der integrierte Agent erst nach
Bereitstellung derselben Seite als PNG. Der gefilterte HTML-Einstieg
führte zur falschen Diagnose „Klickcode fehlt“. Die externe Gegenprobe las
die verknüpfte Datei, reproduzierte 32 € und archivierte eine geprüfte
Korrektur mit 6 €. Keine Anzeichen einer Ablehnung durch den Abo-Zugang.

Prioritäten für weitere Versuche sind vollständige Paketansicht mit
Quellenhinweis, erneuter Zugriff auf bestehende Prüfbilder und PDF-Seiten,
Bedienproben im isolierten Materialrahmen und digitale Pakete über den
vorhandenen Installer. Die Probe änderte keine Agentenfunktionen.
