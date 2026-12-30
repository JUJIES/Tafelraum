# Lokaler Canvas-Agent – D-301

Stand: 26.12.2026. Der Agent steuert
**eine geöffnete Lehreransicht**. Servertransport hält nur flüchtige Aufträge;
Canvas-Port, Engine und bestehende Archivschreibqueue bleiben kanonisch.
Kein zweites Canvas-/Material-/Planungsmodell, kein Remote- oder Room-Agent.

## Rückmeldung im Unterrichtsassistenten

Im Chat braucht `inspect_canvas` die explizite Stunden-ID in `lesson`. Die Antwort
enthält auch die freigegebenen Materialpfade der Stunde. Den bestätigten Stand
von `edit_canvas` für Folgeänderungen verwenden. Bei Konflikten neu lesen.
`setText` akzeptiert auch `target: {elementId}` als eindeutiges Ziel.

Der laufende Lehrerchat zeigt Tafelzugriffe als Arbeitsschritte. Nach einem
erfolgreichen kurzen Lesezugriff bleibt der Hinweis bis zum nächsten Schritt
oder Plan sichtbar. Nach Anwendung einer Änderung umrandet die Lehreransicht
neue und geänderte Objekte kurz gemeinsam, soweit der Bereich sichtbar ist.
Bei reduzierter Bewegung entfällt der Rahmen. Er gehört weder zur Szene noch
zum Raum oder Export. Er bestätigt keine Speicherung. Die Anwendung wartet
nicht auf den abschließenden Chattext. Es gibt keine Teilvorschau innerhalb
eines einzelnen Änderungsauftrags.

Die geschlossene Chatkante zeigt den laufenden Auftrag, das bestehende
Aktivitätsfeld den tatsächlichen Ausführungs- oder Speicherstatus. Bei
nativen Zeichenaufträgen markiert nach 350 ms eine gestrichelte Ecke
den ersten bestimmbaren Anker, sofern sichtbar. Materialaufträge behalten
ihre eigene Vorschau. Eingabe, Scrollen, Abschluss oder Fehler entfernen
die Ecke. Sie ist kein Vorschaubild und kein Speicherbeleg.

Interaktive Materialien melden im Katalog ihre Standardgröße
(`defaultViewport`). Reine Platzierung erfordert keine Inhaltsvorschau.
Frühe Teiländerungen sind optional. Jede erfolgreiche Szenenänderung hat
eine eigene Revision und einen eigenen Rücknahmeschritt. Die automatische
Rücknahme des Agenten betrifft nur den letzten gültigen Beleg.

Bei bekanntem Bildpfad kann `inspect_canvas({lesson, imagePath})` die
Tafel und ein einzelnes Bild der Stunde gemeinsam liefern. Der Pfad muss
als Bild im aktuellen Materialkatalog stehen. Es gelten die Materialrechte
und der Versionsnachweis von `read_material`, auch bei eigener Zieltafel.
Alternativ lädt `soleImage:true` nur bei genau einem gelisteten Bild dessen Inhalt. Bei null oder mehreren Bildern bleibt es beim Katalog. Ohne Bildoption werden keine Bilddaten geladen. Für die reine Platzierung
genügt der Pfad. Die Revision gilt für den gelesenen Tafelstand.

## Anschluss und Zuständigkeit

`canvas-agent-server.mjs` ist derselbe RAM-Broker im Desktopserver und Vite.
Nur Loopback-Host, exakte gleichursprüngliche Origin (oder CLI ohne Origin) und
`X-Tafelraum-Agent: 1`; fremde/opaque Origins, Cross-/Same-Site und Formrequests
werden abgewiesen. Kein CORS. Keine beliebigen Dateipfade, Skripte oder Engine-
Payloads. Token für Hostpoll/Bestätigung bleibt flüchtig in dessen Closure und
erscheint nicht in der Sitzungsliste. Es gibt keinen Cloudzugang oder KI-Key.

`useCanvasAgent` ist ausschließlich in App.tsx montiert. Beim Stunden-/Portwechsel
wird die Verbindung verworfen. Mehrere Lehreransichten sind getrennte Sitzungen;
der CLI wählt nur bei genau einer automatisch. Ein Neustart erzeugt neue IDs.

Die Schnittstelle erweitert den vorhandenen Canvas-Port um `inspectAgentCanvas`
und `executeAgentCommand`. Objektfabriken und Materialtransformationen werden mit
der normalen Bedienung geteilt. Materialpfade werden gegen den aktuellen
Stundenbestand aufgelöst; Bilder/PDFs nutzen den vorhandenen Rasterimport,
Originale/Assets und HTML-Zustände bleiben in ihren bestehenden Speichern.

## Agent bedienen

Vom Repository-Root mit `APP_URL` der laufenden App:

```sh
node scripts/tafelraum-canvas-agent.mjs sessions --url "$APP_URL"
node scripts/tafelraum-canvas-agent.mjs inspect --url "$APP_URL" --session SESSION
node scripts/tafelraum-canvas-agent.mjs validate --file work/auftrag.json
node scripts/tafelraum-canvas-agent.mjs apply --url "$APP_URL" --session SESSION --request-id AUFTRAG --file work/auftrag.json
node scripts/tafelraum-canvas-agent.mjs job --url "$APP_URL" --session SESSION --request-id AUFTRAG
```

`--url` ist für Appzugriffe erforderlich. Hilfe und `validate` funktionieren offline.
`inspect` liefert lebende Revision, Objekte inkl. IDs/Bounds/Text/Materialpfad,
Auswahl, Kamera, Clips, Busy-/Speicherstatus und verfügbare Archivmaterialien.
Objekte zeigen mit `erasable` und `removable`, welche der beiden
Löschoperationen zulässig ist. `annotationTargetIds` beschreibt tatsächliche
Annotationsbindungen aus der Szene. Geometrische Überlappung allein bindet kein
Objekt.
HTML-Antworten gehören nicht in diese lesende Agentprojektion, fließen aber in
die Konflikterkennung ein. `persistence.pending` berücksichtigt beide Saveebenen;
`archiveRevision` stammt aus der normalen ETag-Verwaltung.

Beispiel nach einem frischen Inspect; Szeneinheiten, x/y links oben, Winkel Radiant:

```json
{
  "type": "apply",
  "expectedRevision": "REVISION-AUS-INSPECT",
  "operations": [
    {"type":"text","key":"question","x":100,"y":150,"fontSize":32,"text":"How did it start?"},
    {"type":"shape","key":"answer","x":650,"y":130,"width":550,"height":150,"shape":"rectangle","color":"#758e95"},
    {"type":"material","key":"video","path":"Videos/beispiel.mp4","x":100,"y":400}
  ],
  "viewport":{"scrollX":40,"scrollY":50,"zoom":0.7}
}
```

### Native Zeichnungen

Ein `apply` enthält bis zu 100 Operationen. Dieses Beispiel zeigt eine
Kombination für `operations`. Alle Koordinaten und Endpunkte sind absolut.

```json
[
  {"type":"shape","key":"a","x":80,"y":80,"width":200,"height":90,"label":{"text":"Ursache","fontSize":24}},
  {"type":"shape","key":"b","shape":"ellipse","x":480,"y":80,"width":220,"height":90,"label":{"text":"Wirkung"}},
  {"type":"arrow","key":"ab","start":{"key":"a"},"end":{"key":"b"}},
  {"type":"style","target":{"key":"ab"},"color":"#20578b","strokeWidth":3},
  {"type":"line","key":"rule","start":{"x":80,"y":200},"end":{"x":700,"y":200},"strokeStyle":"dashed"}
]
```

- `line` verbindet freie Punkte. Bei `arrow` darf jeder Endpunkt auch eine
  Grundform über `{elementId}` oder einen früheren `{key}` im selben Auftrag
  benennen. Material, gesperrte Ziele und sich überlappende Endpunkte scheiden aus.
  Gerade gebundene Pfeile über ihre Träger bewegen. Komplexe Pfeile in der
  Lehreransicht bearbeiten.
- `shape.label` bindet nativen Text an Rechteck, Ellipse oder Raute.
  `created[key]` enthält zuerst die Form-ID, danach die Text-ID. Die Engine
  misst den Text und kann die Form beim Anlegen vergrößern. `setText` auf der
  Form-ID ändert die einfache Beschriftung innerhalb der vorhandenen Fläche.
- `style.target` akzeptiert `{elementId}` oder einen früheren Zeichnungsschlüssel
  `{key}`. Farbe und Füllung als `#rrggbb`, Füllung auch `transparent`.
  Formen, Linien und Pfeile unterstützen `color`, `strokeWidth` (0,5–12) und
  `strokeStyle` (solid, dashed, dotted) auch beim Anlegen. Nur Formen erhalten
  `fill`. Freier einfacher Text unterstützt `color` und bei automatischer Breite
  ohne Bindungen `fontSize` (12–200). Eine Beschriftung erhält optional eigene
  `color` und `fontSize` beim Anlegen.
- Neue Einzelbilder und HTML-Embeds mit `material` optional direkt proportional
  einpassen. `width` und/oder `height` (1–20000) begrenzen den Rahmen ab `x,y`
  links oben. Ohne Maße gilt die Standardgröße. Bei mehrseitigen Importen,
  anderen Medien oder Quellentausch keine Maße angeben. Annotationsgruppen
  entstehen vor dem Commit, damit die bestätigte Revision für Undo gültig bleibt.
- `group`, `ungroup` und `move` mit `targets: [{key}, {elementId}, …]` arbeiten
  auf einfachen nativen Zeichnungen, maximal 100 Ziele. Bei `move` zusätzlich
  `dx,dy` in Szeneneinheiten. Alle Träger und verbundenen Pfeile angeben.
  Beschriftungen folgen automatisch. Gruppen sind flach, vorhandene Gruppen
  vollständig angeben. Keine Materialien, gesperrten Elemente oder Stiftspuren.
  Eine Gruppe bleibt über die normalen `groupIds` bearbeitbar.
- `state.layout` nennt den sichtbaren Bereich `visible`, einen möglichen freien
  Bereich `free` (32 × 24 Raster), teilweise sichtbare IDs `clipped`, die Anzahl
  außerhalb (`outside`) und mögliche Textüberschneidungen `textOverlaps`.
  Die Prüfung nutzt Engine-Maße und umschließende Rechtecke. Sie ist begrenzt
  (`limited`), prüft keine Embed-Inhalte und erzwingt keine Korrektur.
- `view_canvas` kann im persönlichen Mac-Host auch ein sichtbares Zeichenobjekt
  mit Rand aufnehmen. `expectedRevision` verwirft veraltete Aufnahmen. Kamera
  und Raum bleiben unverändert.
 einen gemeinsamen Verlaufsschritt. Clips bleiben separat.
  Bei einer ungültigen Referenz wird kein Teil des Entwurfs übernommen.

`setText {elementId,text}` ersetzt auch freien unformatierten Text.
`transform {elementId,x,y,width,height,angle?}` nutzt den bestehenden Verbundpfad.
Material-/Papierproportionen und Sperren gelten weiter. Freier Text wird hier nur
proportional skaliert; formatierter/gebundener Text und Verbünde mit Rich Text
werden vorerst abgewiesen statt ihre Formatierung zu beschädigen. Für Umbruch
bestehende Textgriffe verwenden. Neue Texte verwenden Nunito und warten vor der
Messung auf die geladene Schrift. Keine Antwortfeld-/Arbeitsblattgenerierung.

`select {elementIds}` setzt die Auswahl in der Lehreransicht und aktiviert das
Auswahlinstrument. Es ist einmal am Ende eines `apply`-Auftrags möglich und
akzeptiert bis zu 500 eindeutige IDs. Eine leere Liste hebt die Auswahl auf.
`remove {mode,elementIds}` entfernt ausschließlich die angegebenen Elemente.
`erase` verwendet die Tafelraum-Radierregel für radierbare Tinte, einschließlich
gebundener Striche. `object` entfernt freie ungebundene Objekte. Für Materialplatzierungen ist
`placement` mit `placementRemovable` erforderlich. Die Archivdateien bleiben
erhalten. Clipziele, Markierungsverbünde und Sperren schützen vor Entfernung. Die Löschmenge umfasst höchstens 500 eindeutige IDs im ganzen
Auftrag. Entfernte IDs können im selben Auftrag weder bearbeitet noch ausgewählt
werden. Ein ungültiges Ziel weist den gesamten Auftrag ab.

Bei `placementReplaceable` kann eine Operation `material` mit `key`, `path`
und `replaceElementId` die Quelle wechseln. Die bisherige Geometrie gilt.
`replaced` ordnet den Schlüssel der erhaltenen ID zu. Ohne Ersatzziel
entsteht wie bisher eine zusätzliche Platzierung. Nur gleichartige Einzelobjekte
mit passendem Seitenformat kommen infrage. Die Lehreransicht prüft den
Eingabeverlust für externes Agent Kit und Stundenchat gemeinsam. Sie vergleicht
den Formularstand mit den Ausgangswerten und prüft Änderungen über die
Formularbrücke im inaktiven Zieldokument. Eindeutig übertragbare Antworten
bleiben erhalten. Bei möglichem Verlust, etwa durch entfernte beantwortete
Felder oder nicht zuordenbare Spielstände, bestätigt die Lehrkraft einmal
für den Auftrag. Abbruch, Fristablauf oder eine geänderte Revision verhindern
die Übernahme. „Merken“ aus lässt Antworten im Arbeitsspeicher. Ein Agenten-Undo
stellt auch den vorherigen Antwortstand der betroffenen Platzierung wieder her.

Eine Arbeitsblattrevision kann über `place_worksheet` mit Ziel-ID und aktueller
Revision beide Pakete archivieren und nur das Schülerblatt austauschen.
Undo betrifft den Canvas, die Archivhistorie bleibt erhalten.

Clips sind ein eigenständiger Befehl über den bestehenden ClipLayer-Verlauf:

```json
{"type":"clip","expectedRevision":"REVISION","number":1,"rect":{"x":0,"y":0,"width":1300,"height":800}}
```

Oder `elementId` statt `rect` für einen zulässigen Materialclip. Belegte Nummern
nur mit `replace:true` ersetzen. Erzeugen zeigt keinen Clip und startet keine
Präsentation. Native Objektbatches sind ein Engine-Undo-Schritt; Clips nutzen
weiterhin die separate vorhandene Clip-Rücknahme. Keine neue Verlaufsdatenbank.

## Revision, Persistenz und Fehler

Die flüchtige Live-Revision ist an die konkrete Portinstanz gebunden und umfasst
Elementversionen, Clipfolge und gespeicherte wie temporäre HTML-Zustände. Kamera und Auswahl
allein lösen keinen Inhaltskonflikt aus. Laufende Gesten/Texteingaben werden als
busy abgewiesen. Vor und nach asynchronem Vorbereiten wird der Stand erneut
geprüft. Alle Operationen werden zuerst in einem Entwurf validiert; anschließend
wird einmal mit `CaptureUpdateAction.IMMEDIATELY` übernommen. Eine reine
Kameraänderung erzeugt keinen Objekt-Verlaufsschritt.

Vor einem speichernden Commit wird die bestehende Speicherung vollständig
geflusht. Ein externer Board-PUT mit neuer ETag führt dadurch zum Fehler
**vor** der Agentänderung.
Nach dem synchronen Commit liest die Speicherung den aktuellen Enginezustand
einschließlich Clips und HTML-Zustand direkt aus. Sie wartet auf die bestehende
IndexedDB-Outbox und If-Match-Archivqueue. Ein im Hintergrund ausgesetzter
Bildaufbau darf die Quittung nicht verzögern. Fehlgeschlagene
Archivwrites bleiben pending; ein fehlender Server darf keine Erfolgsmeldung
liefern. `ok:true, applied:true, persisted:true` ist der bestätigte Abschluss.
Ein Fehler nach Commit liefert `applied:true, persisted:false`; niemals blind
nochmals neue Objekte hinzufügen. Kein automatisches Überschreiben/Neuladen.

Ein Auftrag mit ausschließlich `select` führt keine Kameraoption.
`ok:true, applied:true, selectionOnly:true, persisted:false` bestätigt die
flüchtige Auswahl. Sie ändert weder Inhalts- noch Archivrevision und erzeugt
keinen Speicherlauf, Undo-Schritt oder Auswahlzustand in Room. Ein gemischter
Inhaltsauftrag mit abschließender Auswahl übernimmt beides gemeinsam. Undo kann
dabei die Auswahl mitändern.

Im persönlichen Stundenchat gelten Quellenzugriff und Canvas-Schreibfreigabe
getrennt. Eine reine Auswahl benötigt die Autorisierung der Canvasquelle. In der Arbeitsweise
„Nur entwerfen“ bleiben Änderungen gesperrt. „Vor Änderungen fragen“ verlangt
eine Bestätigung. „Selbstständig vorbereiten“ erlaubt beauftragte Änderungen
am eindeutigen Ziel. Studio prüft Zielstunde, Lehreransicht, Revision und Zugriff.

Transport: Hosts pollen mit 20s-Longpoll, 45s-Lease; Aufträge dürfen vor Ausführung
höchstens 30s alt sein. Eine requestId pro Sitzung bezeichnet unveränderlich genau
einen Auftrag. Zustellung wird nie automatisch wiederholt. Die beiden Broker halten je
Sitzung die letzten 256 Endergebnisse sowie offene und unbestätigte Aufträge.
Ältere IDs bleiben bis zum Sitzungsende gesperrt. HTTP 410 `result_expired`
verlangt eine Prüfung des aktuellen Stands. Die jüngste bestätigte
Undo-Referenz bleibt unabhängig vom Ergebnisfenster erhalten. Bei verlorener
Antwort Status derselben ID lesen; ein abgelaufener Host bedeutet unbestätigten
Ausgang, keine Erlaubnis zur Wiederholung mit neuer ID. Maximal acht Hosts und
100 Operationen pro Batch. Hostresultate sind flüchtig; kein Archiv-Commandlog.

## Dateien und Pflege

- Skill: `.agents/skills/tafelraum-canvas-vorbereiten/` (lokal auffindbar im Repo).
- Protokoll: `canvas-agent-protocol.mjs` + `.d.mts`, von Server/Host geteilt.
- Transport: `canvas-agent-server.mjs`, Desktop- und Vite-Anschluss.
- Host: `src/canvas-agent-client.ts`, `src/canvas/canvas-agent.ts`,
  `src/canvas/agent-materials.ts`, vorhandener Canvas-Port/ClipLayer.
- Helfer: `scripts/tafelraum-canvas-agent.mjs`.

Schema/Capabilities und Skillreferenz gemeinsam pflegen. Fachliche Layoutbeispiele
bleiben im Skill, technische Invarianten hier. Keine Kopien dieses Vertrags in
AGENTS.md. Produktive Archivänderungen folgen den dortigen Sicherungsregeln.

## Prüfung

Node-Tests prüfen Eingabegrenzen, Origin-/Hostschutz, falsche Stunde, eindeutige
Aufträge, einmalige Zustellung, Tokenisolation und Ablauf. Browser-/native
Prüfstand und Aktivierung werden nach tatsächlicher Durchführung unten ergänzt.

### Abnahme und lokale Aktivierung – 29.10.2026

398 App-Tests einschließlich Protokoll/Broker und echter Archivschreibqueue,
15 HTML-Playback-,115 Live-/Room- und2 Rusttests bestanden; beide Typprüfungen,
Frontend-/ARM64-Build, Codesign und Updatersignatur erfolgreich. Skillvalidator
bestanden. Neue Tests hängen am regulären npm-test-Lauf.

Isoliertes Archiv und echte gebaute Lehreroberfläche unter127.0.0.1:49327:
17 native Objekte/Archivmaterial in einem Auftrag angelegt; vollständige Texte
nach Schriftladeprüfung sichtbar; ein echter Undo-Klick entfernt den ganzen
Batch. Unveränderliche requestId liefert dieselbe Bestätigung ohne Duplikat;
veraltete Live-Revision und ungültige letzte Operation erzeugen keine Änderung.
Papierproportionen geschützt; Ausschnitt-/Materialclip gespeichert; belegte
Nummer ohne replace abgewiesen. Echte HTML-Antwort eingetragen und Material
verschoben: Antwort/Objekt-ID erhalten. Nach bestätigter Speicherung neu geladen:
17 Objekte,zwei Clips und HTML-Antwort erhalten. Absichtlicher externer Board-PUT
im Testarchiv führt zur Ablehnung vor Agentmutation; externen Stand bytegleich
geprüft. Fehler-/Offline-Queue behält pending Snapshot für sicheren Retry.
Ein unmittelbar nach UI-Redo ausgeführter Browserreload kann dagegen den noch
unbestätigten UI-Debounce überholen; die Agentfreigabe wartet ausdrücklich auf
persisted=true. Kein Cache-/Outbox-Reset verwendet.

Normale Desktop-App am bisherigen Ort aktualisiert, native Version0.1.82 und
lesender Agentanschluss an die vom Nutzer zuletzt geöffnete Präsentationsstunde
bestätigt, gespeicherter Zustand ohne pending Writes. Produktive Stunde nicht
für Schreibtests verändert. Ausführende Befehle im isolierten gebauten Browserhost
geprüft; keine zusätzliche native Schreib-/Room-/Touchhardwareabnahme behauptet.
15.479 bestehende Archiv-/Notiz-/Konfigurationsdateien nach Neustart bytegleich;
synthetischer Serverwechsel0.1.81→0.1.82 erhält6/6 Dateien. Installiertes Bundle
bytegleich zum signierten Build. Rückfallkopie0.1.81 unter
`~/Library/Application Support/Tafelraum Release/app-backups/` erhalten.

Belege:`output/local-install-0.1.82/`, Task-Arbeitsordner `work/canvas-agent-qa/`
und sichtbare Probe im Task-Ausgabebereich `Canvas-Agent/Canvas-Test.png`.
Keine öffentliche Updatekanal-/Remote-Veröffentlichung aus diesem Auftrag.


### Anschluss an die Unterrichtsorganisation (D-304)

Zielauflösung, Archivimport, Aktualisierung der Lehreransicht und Stundenwechsel
liegen im Organisationsskill und Vertrag47. Nach einem Wechsel eine neue
Canvas-Agent-Sitzung/Revision lesen. Die Canvasbefehle, Materialfactorys und
Arbeitsblattzustände bleiben unverändert.


D-331 ergänzt den öffentlichen Erstlauf: Canvas-CLI-Hilfe ohne Appverbindung,
unter StrictMode erst beim Commit aktivierte Portidentität und vorhandene lokale
Laufzeitschriften. Agentenbefehle behalten Revision, Frist, Busy- und If-Match-
Schutz. [Erstlauf62](62_AGENT_FIRST_RUN.md) prüft die echte Befehls-/Browserkette
mit leerem Archiv; keine zusätzliche Desktopinstallation aus diesem Auftrag.
