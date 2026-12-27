# Werkzeugpaket für Stundenchat und HTML-Pipeline

## Produkt und Grenze

Der integrierte Stundenchat nutzt ChatGPT über Codex. Die App prüft ihr
Werkzeugpaket und liefert der Laufzeit über `/api/agent-kit` Protokoll,
Version, Revision, Appadresse, Paketordner und Node-Laufzeit. Der Dialog
für externe Agenten und seine Promptfelder sind entfallen. Die lokalen
Befehle für Archiv, Lehreransicht und Materialprüfung werden weiterhin
vom Stundenchat sowie in Entwicklung und Tests verwendet.

Nur die vier Unterrichtsskills gehören ins Kit. Entwicklung und UI-Review bleiben im Checkout. Die parallelen persönlichen
Arbeitsblatt-/OpenAI-/MCP-Plugins und globalen Skills werden nicht eingelesen,
zusammengeführt, ersetzt oder geändert. Agentenspezifische Erkennung bleibt ein
Adapter; Markdown lesen und normale lokale CLIs ausführen genügt technisch.

## Ein Paket aus bestehenden Quellen

`scripts/prepare-agent-kit.mjs` verwendet eine feste kleine Dateiauswahl:
vier Skills, zugehörige Referenzen, bestehende Organisations-/Canvas-CLIs,
HTML-Prüfer/Installer samt ihren Laufzeitimports, Backuphelfer, gemeinsame
Produkt-/Materialverträge und zwei neutrale eigene technische Beispiele sowie den ausgewählten
Korpus aus [Arbeitsblattreferenzen](../agent-references/README.md) und [HTML-Erklärungen](../agent-video/README.md).
Root-README und AGENTS werden aus `docs/agent-kit/` übernommen; dadurch enthält
das Benutzerpaket keine privaten Entwicklerregeln. Es enthält keine Archive,
Namenslisten, Notizen, Schlüssel, globalen Plugins oder privaten Unterrichtsverläufe.
Nicht mitgelieferte optionale Vertiefungslinks werden im Paket als solche markiert.
Die kanonischen Quelldokumente bleiben dabei unverändert.

`agent-kit.json` hält Format `tafelraum-agent-kit-v1`, Appversion, Inhaltsrevision
und Datei-SHA256. Die Helfer bleiben bytegleich mit den Quellhelfern. Keine zweite
Validierungs-/Archivlogik und keine zusätzliche npm-Abhängigkeit im Paket.
Beim Ersetzen prüft der Build den bisherigen Bestand gegen sein eigenes Manifest.
Verlinkte oder unvollständige Marker, fremde Dateien und lokale Inhaltsänderungen
stoppen den Austausch. Intakte frühere v1-Kits bleiben aktualisierbar.
Bei Video-Kits dürfen nur ganze spätere Ergänzungen in ihrer damaligen Reihenfolge
fehlen (Archivpfadhelfer, Animationstechniken, Sprach-CLI samt Medienanleitung,
Realtime-Adapter).
Die App verlangt weiterhin die vollständige aktuelle Auswahl.

## App-Laufzeiten

- Vite-Dev, Preview und Build erzeugen `agent-kit/` neben `dist/` aus den aktuellen
  Quellen; ignorierte Ausgabe, niemals eigene Materialablage.
- `prepare-desktop-resources.sh` erzeugt denselben Paketsatz unter
  `desktop-resources/agent-kit/` und übernimmt `agent-kit-server.mjs` in den Server.
  Der native Host liefert Ressourcen wie bisher über seinen gebündelten Node-Dienst.
- Der Desktop-/Quellserver erwartet `agent-kit/` neben seinem `webRoot`.
  Ohne Paket bleibt die App verwendbar, der Einstieg liefert einen klaren Fehler.
- `/api/agent-kit` ist ausschließlich lesend und nutzt Loopback-Host, exakten
  Origin oder CLI ohne Origin, `X-Tafelraum-Agent: 1`, keine Cross-/Same-Site-
  Freigabe und kein CORS. Es liefert keine Unterrichtsinhalte oder Credentials
  und bietet weder beliebige Dateizugriffe noch Schreib-/Uploadoperationen.

Das Paket im Appbundle bleibt unverändert. Agenten schreiben Entwürfe in einen
eigenen beschreibbaren Arbeitsordner. Der vorhandene HTML-Installer erhält seine
Archivwurzel ausschließlich aus dem bestätigten Live-Status; Materialauftrag,
Archivübernahme und Canvasvorbereitung behalten ihre getrennte Beauftragung.
Arbeitsblätter behalten `--require-print` und die tatsächliche Druckabnahme.

## Beispiele und Prüfgrenzen

`docs/agent-examples/` enthält ein Formular-Arbeitsblatt mit gemeinsamer A4-
Druckfähigkeit und ein digitales Auswahlelement mit explizitem Room-Zustandsadapter.
Es sind technische Beispiele ohne private Daten oder externe Assets; keine
universellen Unterrichtstemplates und keine tatsächliche Druckfreigabe.

`agent-kit.test.mjs` prüft Selbstständigkeit, bytegleiche Prüfer, Druckgate,
additive Installation in eine normal erzeugte Teststunde und lokale Zugriffsgrenze.
`test:agent-onboarding` liest das Paket aus der realen App, verwendet dessen
CLIs und prüft weiterhin Archiv-/Canvas-/Clip-/Reloadablauf in Chromium/WebKit;
zusätzlich die technische AB-Prüfung und HTML-Archivübernahme.

Modell-/Agentenprogramme werden dadurch nicht automatisch eingerichtet. Der
Referenzlauf prüft Fähigkeiten ohne Modellaufruf; insbesondere keine separate
Claude-/lokale-Modell-Abnahme, keine didaktische Qualitätsgarantie und keine
native Installation. Eine bereits installierte ältere App erhält dieses Paket
erst durch einen ausdrücklich beauftragten neuen Build und Appaustausch.


## Erstlaufbefunde

Der neue reale HTML-Durchlauf fand einen StrictMode-Lebenszyklusfehler:
verzögertes Cleanup einer älteren Frame-Registrierung konnte bei demselben Iframe
die neuere Registrierung entfernen. Registrierung und asynchroner Deskriptor-
Callback sind nun an die konkrete Entry-Instanz gebunden. Kein Abschalten von
StrictMode und kein Lockern der Zustands-/Persistenzprüfung.

Der Referenzlauf platziert das Beispiel über die Kit-CLI, legt einen Materialclip
an und prüft echte Lehrer→Room-/Room→Lehrer-Eingaben sowie den bestätigten
Archivzustand und Reload. Er wartet auf die tatsächliche asynchrone API-Antwort,
nicht auf die Existenz eines Browser-Promise. Technisches Druckgate bleibt von
der weiterhin offenen realen Druckabnahme getrennt. Der Discovery-Einstieg prüft
Dateigrößen und SHA256 des Pakets vor Ausgabe der Laufzeitdaten.


## Lokaler Prüfstand

- Persönlicher Stand: Typprüfung, 477 App-Tests plus 15 Playbacktests und 117
  Room-/Projektionsprüfungen bestanden; tatsächlicher Kit-/HTML-/Room-/Reloadlauf
  in Chromium und WebKit bestanden.
- Öffentlicher Stand: normales `npm ci` ohne besondere Modulpfade, 459 App-Tests
  plus 15 Playbacktests, 85 Room-/Projektionsprüfungen, Typprüfung und vollständige
  Browser-Kernsuite bestanden. Technische AB-Prüfung ist keine Druckfreigabe.
- Öffentlicher Ressourcenbau einschließlich Webbuild, Lizenz-/Schriftnachweisen,
  Node und Office erfolgreich. Der tatsächlich gebündelte Server und seine
  Node-Laufzeit liefern das Paket und führen dessen CLI gegen ein getrenntes
  Probe-Archiv aus; kein Entwickler-Checkout oder globaler Skill nötig.
- Keine neue native App kompiliert/geöffnet/installiert, kein Updatekanal,
  Git-Remote, Commit oder Upload. Vorschau verwendet eine getrennte Testbasis;
  vorhandene Browserentwürfe bleiben unangetastet. Keine Modellanbieterabnahme.

## Arbeitsblattreferenzen (30.10.2026)

Der gemeinsame Agenteneinstieg enthielt am 30.10.2026 zunächst 13 vollständige HTML-/CSS-Referenzen
mit lokalen Assets und zentraler Layoutorientierung. Herkunft und gesonderte
Bild-/Iconlizenzen stehen im [Referenznachweis](../agent-references/PROVENANCE.md).
Eigene Inhalte folgen der Projektlizenz; CC-BY-SA-/ISC-Fremdanteile behalten
ihre jeweiligen Bedingungen. Technische Beispiele bleiben separat.

Prüfung des Referenznachtrags: alle 13 ausgelieferten Pakete durch denselben
Prüfer mit `--require-print` validiert; reale additive Archivübernahme einer
bebilderten Referenz und idempotente Wiederholung im isolierten Testarchiv.
Alle 19 Bildschirmseiten in Chromium gerendert und in der Übersicht gesichtet;
alle Bilder geladen, keine Ressourcen-/JavaScriptfehler. Referenzdateien bleiben
bytegleich zur ausgewählten Herkunft. Keine neue native Druckfreigabe und keine
Modell-/Agentenabnahme aus dieser Integration.

## Referenzvorschauen · 27.12.2026

Der Kit-Bau aktualisiert geänderte erste Seiten, Einstiegsbilder und ausgewählte
Filmstandbilder vor der Materialprüfung. Zwei Prüfdateien unter `docs/agent-kit/`
verknüpfen die Quellen und Rendererskripte mit den PNGs. Sie bleiben im Checkout.
Die Verifikation prüft ohne Schreibzugriff. Die Freigabe des Materialstands bleibt
getrennt. `search_kit` liefert die fertigen Bilder auf Abruf über `previewPaths`.
Die Referenzbibliothek bleibt die Gestaltungsgrundlage. Ob ein Referenzbild
hilft, entscheidet der Assistent auch bei interaktiven HTML-Aufgaben selbst.
Die Prüfung des eigenen Materials und die Druckfreigabe bleiben unverändert.
Beim Ersetzen eines älteren Kits darf die vollständige Filmvorschaugruppe fehlen.
[Pflege und Prüfung](../AGENT_WORKFLOW.md#contribute-a-teaching-example).

## Gemeinsamer Materialstand · 05.12.2026

Die optionalen [Animationstechniken](../agent-video/animationstechniken/README.md) ergänzen die didaktischen Fallkarten um fünf einzeln nutzbare SVG-Szenen mit Reviewhinweisen. Sie verwenden denselben Generator und Player. Der Kit-Test erzeugt und validiert alle fünf Pakete außerhalb des Checkouts.

Vier Skills bleiben die Einstiege. Unterrichtsmaterial bestimmt die Lernhandlung, Interactive HTML den technischen Weg. Die [Erklärung](../agent-video/README.md) verwendet den bestehenden Pakettyp und `room-v1`. Das eigenständige Paket enthält die bearbeitbare Szenendatei und optional die fertige Sprachspur. Rohaufnahmen und Regie bleiben im Arbeitsprojekt. Keine zusätzliche Speicherung im Canvas, keine automatische Remote-Freigabe, keine MP4-Erstellung. Der optionale [Medienweg](../agent-examples/MEDIEN.md) übernimmt explizit ausgewählte Bilder und erzeugt außerhalb des Players auf Auftrag WAVs für Hörtexte oder Szenen. Die separate Sprach-CLI verwendet standardmäßig die lokale Vorschau.

- `docs/agent-kit/material.sha256` ersetzt den bisherigen reinen Arbeitsblatt-Pin. Der Build vergleicht die freigegebenen Quellen für Referenzen, Materialskills, gemeinsame Prüfer samt Laufzeitimporten, Installer und Erklärwerkzeuge. `worksheetRevision` bleibt als Teilinformation im Manifest. `materialRevision` gilt profilübergreifend, die komplette `revision` enthält auch Profildifferenzen.
- Public und Kollegen verwenden dieselbe Quelle. Änderungen an den Materialdateien einzeln prüfen, dann den Pin bewusst aktualisieren. Kein automatisches Umschreiben beim Build. Bei zwei getrennten Quellkopien zusätzlich `node scripts/prepare-agent-kit.mjs --compare PFAD_ZUR_ANDEREN_QUELLE` in beiden Richtungen ausführen.
- Nach dem Quellvergleich beide Kits bauen und jeweils mit der eigenen Quelle über `--verify` prüfen. Danach `node scripts/prepare-agent-kit.mjs --compare-built KIT_A KIT_B` ausführen. Der Befehl prüft beide Verzeichnisinhalte gegen ihre Manifeste und vergleicht die gemeinsamen Materialpfade und SHA-256-Werte nach der Markdown-Aufbereitung. Profilspezifische Dateien dürfen abweichen. Kein Code aus den Kits wird ausgeführt.
- `agent-kit-contract.mjs` prüft dieselbe geschlossene Auswahl beim Erstellen und Öffnen. Grenzen sind 256 Dateien und 2 MiB pro Datei im Agentenpaket. Die separat erstellten Unterrichtsmaterialien behalten ihre eigenen Grenzen. Vite hält den Sollwert des Manifests im Speicher, der Desktop getrennt unter `server/agent-kit.sha256`. Bei Abweichung ist der Agenteneinstieg gesperrt. Die App bleibt nutzbar. Die Prüfung ersetzt keine Signatur.
- `node scripts/prepare-agent-kit.mjs --verify PFAD_ZUM_AGENT_KIT` vergleicht mit der konkreten Buildquelle. Für Desktop-Ressourcen zusätzlich `--verify-desktop PFAD_ZU_DEN_RESSOURCEN` verwenden. Diese Prüfung umfasst Servermodule und den externen Sollwert. Tests mit `node --test scripts/agent-kit.test.mjs scripts/create-explanation.test.mjs scripts/lesson-audio.test.mjs scripts/lesson-speech.test.mjs`, dazu im App-Ordner `npm run test:browser:explanation`. Die Browserprobe verwendet ein temporäres Archiv und synthetische Töne. Native Ton-, Druck- und Windows-Abnahme getrennt dokumentieren.

## Medienwerkzeuge im integrierten Assistenten · 07.12.2026

Der integrierte Unterrichtsassistent kann registrierte Medienwerkzeuge nach
Freigabe in der Lehreransicht verwenden. Für die separate Sprach-CLI bleibt
`--send` der ausdrücklich autorisierte Aufruf aus einem geschützten
Prozesskontext. Ihr lokaler Laufzeitimport `scripts/lesson-realtime.mjs` gehört
zur gepinnten Materialauswahl. Der Player verarbeitet weiterhin ausschließlich
lokale Dateien. Der [Erklärleitfaden](../agent-video/README.md#add-voice-or-revise-an-existing-film)
beschreibt die additive Revision unter neuer Paket-ID und das Wiederverwenden
geprüfter Sprachsegmente.

## Materialerstellung · Prüfbefund 05.12.2026

Gemeinsamer Materialstand `868995c6b84d` in Vollfassung und öffentlicher Entwicklung. Der vollständige Kit-Hash unterscheidet sich je Profil. Die optionale Medienanleitung wird erst bei Bedarf gelesen. Bildgenerierung bleibt eine Fähigkeit des verbundenen Werkzeugs. Keine App-eigene Schlüsselablage für TTS.

| Bereich | Nachweis im Entwicklungsstand |
| --- | --- |
| Paket und Import | 37 gezielte Tests je Profil. Unter anderem ungenutzte Skripte, Kommentare, inaktive Templates, `nomodule`, verteilte Modul-APIs, verlinkte Archivordner und unvollständige Ziele. Statische Prüfung ersetzt keinen Browserlauf. |
| Arbeitsblätter | `node scripts/worksheet-print-browser-test.mjs` nach Kit-Build mit Chromium und Poppler. 19 Vorlagen, 26 Seiten. Die Gegenproben mit Leerseite, Zusatzseite und Randverletzung wurden abgewiesen. |
| HTML und Unterricht | `npm run test:html-state-browser` und Agenteneinstieg in Chromium und WebKit mit separaten Archiven. Zustandswechsel, gleichnamige Felder auf zwei Seiten, gespeicherter Stand und Lehrer-/Room-Bedienung. |
| Bilder und Video | Bild-Zwischenablage einschließlich fehlgeschlagenem Schreiben und Wiederholung. `npm run test:browser:explanation` mit archiviertem PNG, synthetischem Ton, Sprung ans Ende, Neustart und Wiederherstellung. Sieben stumme Beispiele zusätzlich bei 360 × 540, 800 × 600 und 1920 × 1080 mit Zeitsprüngen geprüft. |
| Optionaler Sprachweg | Lokale Vorschau und simulierte Anbieterantworten, fehlende Schlüssel, HTTP 429, ungültige Audiodaten, Abbruch und Schutz vorhandener WAVs. Für reale Nutzung Kosten, Datenfreigabe, Stimme und Aussprache gesondert prüfen. |

Gesamtprüfung der App-Room-Quellen mit Node 24.22.1. Persönlich 565 Tests bestanden, öffentlich 673 bestanden und drei Windows-spezifische übersprungen. Der öffentliche Stift-Leistungstest überschritt unter paralleler Last zunächst sein Zeitlimit, einzeln und im vollständigen Wiederholungslauf bestand er unverändert. Öffentliche Desktop-Ressourcen lokal bereitgestellt und verifiziert. Keine native Installation, Druckdialogabnahme, Klassenraum-Dauerlast, Claude-Abnahme, externe Bild- oder Sprachgenerierung oder Veröffentlichung.

## Modulreview 05.12.2026

Nach zehn Einzelprüfungen gilt der gemeinsame Materialstand `e794d203d75a`. Beide App-Room-Builds bestanden einschließlich Quell- und Ausgabevergleich, die öffentlichen Desktop-Ressourcen zusätzlich die lokale Stagingprüfung. Persönlich 579 Tests bestanden, öffentlich 687 bestanden und drei Windows-Tests übersprungen.

- Kit-Austausch schützt unbekannte und geänderte Inhalte. Die Aufnahmeprüfung nutzt ein gemeinsames Inventar. Lesende Routen und Installer prüfen Archivverzeichnisse gemeinsam. Die erneute Zielprüfung vor dem Commit ist keine transaktionale Sperre.
- Die Druckprobe erfasst Original und Top-Level-Aufbereitung aller 19 Vorlagen mit je insgesamt 26 Seiten, Umbrüche, Orientierung und Aufräumen nach Abbruch. Der Systemdialog bleibt simuliert.
- Getrennte Feldidentitäten, gleichzeitige neue Objektfelder und Eingabesicherheit unter Abdeckungen sind in Chromium und WebKit geprüft. Die gemeinsame Fokuslogik für Teilmasken gilt für lokale Pakete mit Bridge. Die Prüfung ersetzt keine Touchhardware. Frühere überschriebene Werte lassen sich nicht wiederherstellen.
- Die sieben animierten Beispiele haben gemeinsame Browserproben für Zeitpunkte und Ressourcen. Im Entwicklungscheckout prüft `node scripts/check-explanation-browser.mjs ORDNER chromium` ein einzelnes erzeugtes Paket. Der Room-Test prüft zusätzlich Wiedergabewechsel und Tonfehler. Bilder bleiben bytegleich, die Sprachprüfung nutzt simulierte Antworten. Keine Live-Abnahme externer Anbieter, nativer Installation oder Veröffentlichung.

[Browserprüfungen](../../scripts/BROWSER_TESTS.md) und [Medienweg](../agent-examples/MEDIEN.md).
