# Apphärtung: Speicherung, Projektion und optionale Dienste

Stand29.10.2026, D-325. Auftrag: die Befunde aus dem Performance-/Stabilitätsreview
gezielt umsetzen, ohne neue Architektur, Dependencies oder parallele Datenmodelle.
**Arbeitsbaumstand; keine Installation oder Veröffentlichung.** Lokale0.1.88 und
öffentliche0.1.85 bleiben die zuletzt bestätigten Auslieferungen.

## Speichervertrag

Das Dateiarchiv bleibt kanonisch. `canvas-persistence.ts` verwendet den vorhandenen
IndexedDB-Snapshotstore zusätzlich für eine kleine Hülle: Snapshot, Schreibsequenz,
Bestätigungsstatus und zugrunde liegende Archivrevision. Keine neue Datenbank,
Archivstruktur oder zusätzliche Outbox. Rohe Cachewerte älterer Apps bleiben lesbar.

- Ausstehender Entwurf mit gleicher Archivbasis wird nach Neustart wieder geladen.
  Vor dem nächsten Boardcommit werden seine vorhandenen gecachten Bildbytes über
  die bestehende Assetqueue bestätigt. Große Wiederaufnahmen werden in begrenzte
  Requests aufgeteilt; unbestätigte Batches bleiben für Retry erhalten.
- Bei abweichender Archivrevision verlangt die Lehreransicht eine Wahl. Ein
  Hintergrundkopiervorgang trifft diese Wahl nicht selbst. „Archiv öffnen“ verwirft
  den Entwurf; „Entwurf wiederherstellen“ behält die aktuelle Archivfassung in der
  bestehenden Historie, auch innerhalb des normalen Historienintervalls. `If-Match`
  gilt unverändert: eine weitere konkurrierende Änderung wird erneut abgewiesen.
- Ältere rohe Cachewerte haben keinen Bestätigungsnachweis. Unterscheiden sie sich,
  erfolgt einmalig dieselbe Rückfrage; identische Archivbytes bestätigen auch einen
  verlorenen ACK ohne falschen Konflikt. Zeitstempel allein entscheiden nie.
- Späte ACKs bestätigen nur die gesendete Sequenz und führen die Basisrevision eines
  neueren Entwurfs nach. Sie ersetzen keinen neueren Cachewert. Fehlgeschlagene
  Boards bleiben auch nach erfolgreichen anderen Requests sichtbar ungespeichert.
- Ein nicht verfügbarer Browsercache blockiert intakte Archivlese-/Schreibwege nicht.
  Ohne Cache wartet Speichern auf den tatsächlichen Archivcommit. Fallen beide Wege
  aus, wird der Fehler weitergereicht und angezeigt. Auch der Aufräumpfad nach
  fehlgeschlagener Kopie führt seinen Archivabschluss unabhängig vom Cache aus.

Ein harter Prozessabbruch innerhalb des noch nicht ausgeführten Canvas-Debounces
ist keine garantierte Speicherung. Ein Konflikt wird nicht automatisch gemischt.
Ein neues Browserprofil besitzt die originlokalen Entwürfe des alten Profils nicht.
Vollbackups bleiben unabhängig erforderlich; siehe [Backupvertrag03](03_BACKUP_UND_WIEDERHERSTELLUNG_LOKAL.md).

## Geordnetes Beenden und Aktualisieren

Tauri hält Schließen/Beenden zurück und fordert einen eindeutigen Speicherauftrag
von `main` an. Der vorhandene Canvas-Port liefert den letzten Stand; Notizen warten
auch auf bereits laufende Autosaves und deren neueren Folgeauftrag. Die bestehenden
Archivqueues und ein noch ausstehender Katalogentwurf werden mitgeprüft.
Die Chatprüfung wartet in allen Gesprächen auf ausgewählte Dateianhänge
und nachfolgende Entwurfsspeicherungen. Bleiben Änderungen unbestätigt,
ist zum Beenden eine ausdrückliche Verwerfentscheidung nötig. Abbrechen
erhält den lokalen Entwurf. Ein Konflikt wird dabei nie automatisch überschrieben.

Ein modaler Speicherzustand beendet Textfokus und sperrt neue Lehrereingaben. Room
wird vor dem letzten Snapshot beendet, damit vorne keine neuen Eingaben eintreffen.
Unspeicherbar geschaltete HTML-Eingaben behalten ihre bewusste Verwerfbestätigung.
Nur das passende positive ACK erlaubt Exit; veraltete/zweite ACKs gelten nicht.
Fehler oder 30-Sekunden-Timeout lassen die App offen. Ein bereits beendetes Room-
Fenster startet dabei nicht automatisch erneut. Der lokale Dienst endet erst mit
wirklichem Exit, nicht schon bei `ExitRequested`. Beim Herunterfahren
unterbricht der Server den laufenden Chat-Auftrag und beantwortet offene
Canvas- und Teaching-Abfragen. Erst dann wartet er auf aktive HTTP-Anfragen,
weil die Antwort auf den Chat-Auftrag selbst vom Abbruch abhängen kann.
Laufende Schreibzugriffe können abschließen.

Updates laden zuerst ihre Bytes, schließen dann das Speichern ab und installieren
anschließend. Während eines Downloads bleibt geordnetes Beenden möglich; tatsächlicher
Speicherabschluss und Installation sind gegen paralleles Beenden gesperrt. Fehler
geben die Eingabe wieder frei. Keine Änderung von Signaturprüfung/Updatekanal.
Die Browserwarnung berücksichtigt zusätzlich ausstehende Canvasänderungen.

## Performance ohne abweichende Projektionslogik

Room und Remote verwenden denselben `SceneChangeTracker`: Versions-/Geometrie-
merkmale und exakte numerische Punkt-/Druckkopien ersetzen die wiederholte große
JSON-Signatur. Auch direkt mutierte native Punktarrays werden erkannt; keine Hash-
Kollisionen oder Vertrauen allein auf Versionszähler. Nur veränderte Elemente
ersetzen ihre Vergleichskopie. Das ist flüchtige Änderungsdetektion, kein zweiter
fachlicher Szenenstand. Sichere öffentliche Projektion und Wire-Verträge bleiben.

HTML und registrierte Apps teilen pro Inspektion einen flüchtigen Element-/Gruppen-
index. Z-Reihenfolge, Textabdeckungen, vorläufige Striche und bewegte Annotationen
bleiben erhalten. Rotationen werden pro Annotation zusammengesetzt statt pro Punkt
zweimal berechnet. Der Index wird pro Inspektion neu aufgebaut und kann daher keine
veralteten Engineobjekte über Frames hinweg festhalten.

Synthetischer Vorher-/Nachher-Vergleich im selben Node24-Lauf,20 Materialien,
100 Punkte je Strich,20 Messungen nach Warm-up; Median in Millisekunden:

| Striche | Änderungsprüfung vorher → nachher | HTML-Projektion vorher → nachher |
| --- | --- | --- |
| 250 | 1,88 → 0,64 | 1,29 → 1,09 |
| 1.000 | 7,63 → 2,54 | 4,94 → 3,56 |
| 3.000 | 24,52 → 7,54 | 16,16 → 12,92 |

Bei3.000 Strichen entfallen rund8,6MB temporärer Signaturtext je Prüfung. Die
Zahlen betreffen diese CPU-Teilpfade; keine zugesicherte Browser-FPS, Speicherquote
oder native Touchlatenz. Beleg: `output/app-hardening-2026-10-29/performance.jsonl`.

## Optionale Anschlüsse und öffentliche Vorbereitung

- Lerndeck bleibt die einzige registrierte externe App der persönlichen Fassung.
  Seit dem Nutzerauftrag vom31.10.2026 laden platzierte und wiederhergestellte
  Instanzen direkt; Gerätefreigabe, Verbindungsschalter und Platzhalter entfallen.
  Die frühere originlokale Präferenz wird nicht mehr ausgewertet. Ein leerer
  Canvas lädt den Anbieter weiterhin nicht. Registrierung/Allowlist bleibt die
  Distributionsgrenze; öffentlich ist sie leer. Träger, Annotationen und
  Anbieteranmeldung bleiben unverändert.
- Die gemeinsame Quelle verwendet das lokale Room Canvas. Remote Canvas
  und die frühere Konfigurationsabfrage sind historisch.
- Für die optionale native Medien-API gelten [Vertrag 61](61_DISTRIBUTION_BOUNDARY.md)
  und die [Datenschutzgrenzen (Englisch)](../DATA_AND_PRIVACY.md#can-an-ai-assistant-read-my-data).
  Private Konfigurationen und Schlüssel bleiben außerhalb des Repositorys.

Die bestehenden Export-/Prune-Werkzeuge bleiben maßgeblich. Kein pauschales Löschen
von Builds, Daten, Historie oder parallel bearbeiteten Dateien. Öffentlicher
Dokuumfang und konkrete Verteilungsbedingungen bleiben vor Upload abzugrenzen.

## Prüfung und verbleibende Freigabe

- App-Tests460 plus15 Playback-Tests; Live-/Room-Tests116; vier Rusttests.
- Typprüfung und Webbuild inklusive Lizenz-/Assetguards.
- Browser-Kernsuite: echter IndexedDB-Ausfall, fehlgeschlagene Board-/Assetwrites,
  Reload, beide Konfliktentscheidungen, Altcache, verlorener/später ACK, Kopieren und
  ursprüngliche Material-/Stundenwechselregressionen. Synthetische Datenbasis.
- Chromium/WebKit: leeres Profil ohne externe Requests; direktes Lerndeckladen bei Platzierung und Reload,
  Abschalten und Reload; tatsächliche StrictMode-Canvaswiederherstellung;
  Remote-Einrichtung, Fehler/Retry; Desktop-IPC mit laufendem
  Write, negativem ACK, Freigabe und verspätetem Abschluss eines abgelaufenen Auftrags.
  Fremdanbieter ist eine lokale Testantwort; kein Login/produktiver Dienstkontakt.
- Entwicklerstart aus eigenständiger Quellkopie: Build, Dev/Preview, Navigation,
  Materialpersistenz und vorhandene Dependencyregressionen.

Automatisch wiederholbar über `npm test`, `npm run test:live`, `npm run test:browser`
und `cargo test --manifest-path src-tauri/Cargo.toml --lib` im Appverzeichnis.
Die Kernsuite installiert/prüft jetzt Chromium **und** WebKit. Belege in
`output/app-hardening-2026-10-29/`, `output/app-hardening-regression/`,
`output/storage-material-regression/` und `output/developer-onboarding/`.

**Freigabegrenze:** Ein signierter neuer Desktopbuild samt echtem Quit-/Update-
Neustart, erweitertem Room-Bildschirm und realer Touch-/Stiftprüfung steht noch aus.
Cargo und simulierte IPC bestätigen diesen nativen Betriebsablauf nicht allein.
Keine Änderungen an produktivem Archiv, installierter App oder Dienstbereitstellung.

## Stundenkopien und Canvasbilder (30.11.2026)

Eine Kopie bestätigt zuerst alle referenzierten Bilddateien und den Tafelstand. Der Archivdienst
ordnet vorbereitete Daten unter `_unassigned/stunden/<id>` der endgültigen Stunden-ID zu,
bevor er die neue Katalogfassung schreibt. Ein unterbrochener Katalogschritt ist wiederholbar.
Bei älteren geteilten Kopien ergänzt der Dienst fehlende Bild-IDs aus dem zugehörigen
Zwischenordner. Bereits bearbeitete Tafeln, vorhandene Bild-IDs und protokollierte
Bildresets haben Vorrang. Verbleibende konkurrierende Daten landen in der Stundenhistorie.

Lesen, Schreiben und Zurücksetzen von Tafel und Bildbestand laufen serverseitig je Stunde
in derselben Reihenfolge. Andere Stunden haben eigene Warteschlangen. Verschiedene Bytes
für eine Bild-ID ergeben `409 asset_content_conflict` mit den betroffenen IDs. Die Alternativen
bleiben in `.history/asset-conflicts`. Der übrige Teil desselben Bildpakets ist bestätigt.
Netz- und Schreibfehler bleiben wiederholbar. Der Browser hält neue Bilddaten als Entwurf
im Cache und gleicht unbestätigte sowie ältere Cacheeinträge beim Laden mit dem Archiv ab.

Der Browsertest öffnet das Kontextmenü der Lehreransicht, dupliziert eine Stunde mit zwei PNGs
und prüft in einem frischen Browserkontext Bildbytes und tatsächlich gezeichnete Farben.
Im Appverzeichnis läuft er mit `npm run test:archive-copy-browser` bzw.
`npm run test:archive-copy-browser -- webkit`.

## Beenden beim Desktopstart (30.11.2026)

Beim nativen Release startet das Hauptfenster mit einer statischen Startseite.
Bis zur erfolgreichen Navigation in die Lehreransicht können Fensterkreuz und
App-Menü sofort beenden. Nach der ersten Navigation bleibt der Speicherabschluss
für die Sitzung aktiv, auch bei einem späteren Dienstneustart. Im Entwicklungsmodus
öffnet Tauri die Lehreransicht direkt und aktiviert den Schutz schon beim Start.

Der Menüpunkt `Tafelraum beenden` und sein macOS-Kürzel `⌘Q` senden dieselbe
Tauri-Beendenanforderung. In einer aktiven Lehrersitzung gibt erst die Bestätigung
des aktuellen Speicherauftrags das Beenden frei. Ein Speicherfehler hält das Fenster offen.

Nativ auf macOS mit getrennten Testarchiven in beiden Varianten geprüft. Nach
einem absichtlich fehlgeschlagenen Dienststart beendeten Fensterkreuz und Menü
die App. Mit geöffneter Test-Lehreransicht blieb sie auf beiden Wegen nach einem
abgelehnten Speicherauftrag offen und beendete sich beim bestätigten zweiten Versuch.
Externe reguläre macOS-Beendenanforderungen laufen über
`applicationShouldTerminate:`. Bei geöffneter Lehreransicht lehnt die App die
ursprüngliche Systemanforderung ab und startet denselben Speicherabschluss wie
das Fensterkreuz. Nach Erfolg beendet Tauri die App selbst. Mehrere Anforderungen
teilen den laufenden Abschluss. Ein anfragendes Programm kann daher zunächst
eine Absage erhalten. Erzwungenes Prozessende bietet keine Speicherfrist.

Native Mac-Prüfung in beiden Varianten mit getrennten Archivdiensten und einer
Test-Lehreransicht: externes Beenden über `NSRunningApplication.terminate()`,
⌘Q als AppKit-Tastenereignis und Fensterkreuz. Ein blockierter Archivpfad
erzwang einen Schreibfehler. Nach dessen Behebung speicherte der nächste Versuch
die Entwurfsbytes. Eine externe Anforderung während eines laufenden ⌘Q-Abschlusses
löste keinen zweiten Schreibauftrag aus.

## 01.12.2026 · Bildbytes und Browsercache

Neue Canvasbilder werden in der Stundenqueue vollständig in eine temporäre Datei geschrieben und anschließend exklusiv am Ziel verlinkt. Ein bytegleiches Ziel kann erneut angemeldet werden. Ein unregistriertes, kürzeres Präfix aus älteren Schreibvorgängen wird vor der Reparatur in der Stundenhistorie gesichert. Für registrierte Bilder bleibt die Konfliktprüfung verbindlich.

Die Lehreransicht speichert Umbenennungen im Katalog. Alte Titelschlüssel liest sie nur beim Start. Bei abgewiesenem Cachezugriff bleiben Änderungen im Fenster verfügbar. Der Archivschreibauftrag läuft weiter. Ein nur im RAM verfügbarer Katalog markiert die Sitzung bis zum Archiv-ACK als ausstehend. Ein älterer ACK darf eine neuere Revision nicht bestätigen. Fallen Cache und Archiv aus, zeigt die Lehreransicht den Speicherfehler. Ein hartes Prozessende kann den flüchtigen Entwurf verlieren.

Die Archivtests prüfen die Wiederaufnahme einschließlich Historie und Konflikt. Die Browser-Härtung prüft volle oder gesperrte lokale Ablage, fehlgeschlagenen Archivcommit und erfolgreichen Folgeschreibvorgang mit Reload in Chromium und WebKit.

## Abschluss der sechs App.tsx-Arbeitspakete (2. Dezember 2026)

Die sechs Pakete wurden in beiden Profilen geprüft. Die öffentliche Prüfquelle baute auf dem Room-Clip-Commit `5174cc3` auf. Die [App.tsx](../../prototypes/surface-shell-a-b/src/App.tsx) umfasst in beiden Quellen 2.549 Zeilen und 112.911 Bytes.

| Paket | Gesicherter Unterrichtsablauf | Dauerhafte Browserprüfung |
| --- | --- | --- |
| 1 · Katalog | Bei gesperrtem Browsercache bestätigt nur die jüngste Schreibantwort den lokalen Stand. Zwei anschließende Agentenabrufe übernehmen ihn ohne erneuten Schreibauftrag. Er bleibt nach Reload erhalten. | `test:hardening-browser` |
| 2 · Geräteimport | Ein Klick auf B während des Imports in A wartet auf Platzierung und Speicherabschluss. Das Bild bleibt genau einmal in A. Importfehler und Fristablauf geben die Navigation wieder frei. | `test:device-import-browser` |
| 3 · Agentenwechsel | Während der Speicherbestätigung für A kann die Lehrkraft B wählen. Der ältere Agentenauftrag für C wird abgelehnt, bevor C geladen wird. B bleibt nach Reload aktiv. | `test:agent-switch-browser` |
| 4 · Geöffnete Stunde | Die letzte sichtbare Stunde ist vor dem Papierkorb geschützt. Mit Ersatzstunde B gelingt die Aktion erst nach bestätigtem Wechsel. Nach Wiederherstellung besitzt A weiter ihr ursprüngliches Board. | `test:archive-trash-browser` |
| 5 · Werkzeugkürzel | Im Reset-Dialog lässt S das Auswahlwerkzeug aktiv. Abbrechen erhält die Blattwerte. Nach dem Schließen aktiviert S wieder den Stift, und erst der nächste Stiftzug wird gespeichert. | `test:html-state-browser` |
| 6 · Reihe der aktiven Stunde | Menü und Handler verwenden `archiveTrashDecision` für Stunde, Reihe, Fach und Klasse. Bei A und B in derselben Reihe muss die Ersatzstunde C außerhalb bleiben und nach dem Speichern noch erreichbar sein. Nach Reload trägt nur C den neuen Strich. A und B lassen sich mit ihren Boards wiederherstellen. | `test:archive-trash-browser` und Katalogtests |

**Stopp-Punkt.** Die drei Abschlusswege in der App haben unterschiedliche Erfolgskriterien. In `openLesson` und `switchLesson` bleibt die Quellstunde bis zur Freigabe und Speicherung aktiv. Vor dem Umschalten prüft die App nochmals Agentenauftrag oder Ersatzstunde, wenn der Aufrufer dies verlangt. Beim regulären Beenden verhindert der Callback von `DesktopPersistenceGuard` neue Room-Eingaben, speichert Notizen und Board, wartet auf die Archivwarteschlangen und verlangt die aktuelle Katalogbestätigung. Bei „Konflikt lösen“ sichert `cacheRecoveryDraft` dagegen einen wiederherstellbaren lokalen Entwurf vor dem Reload. Ein regulärer Board-Schreibversuch wäre hier fachlich falsch. Die gemeinsamen Speicheroperationen und die Auskunft über ausstehende Bestätigung haben bereits eigene Einstiegspunkte. Aus den sechs geprüften Abläufen ergibt sich kein weiterer belegter Korrektur- oder Auslagerungsbedarf.

**Quellvergleich.** App, Archivnavigation, Katalog-Hook und -Regeln, Materialimport, Canvas-Port und Materialplatzierung sind zwischen beiden Arbeitsbäumen bytegleich. Das gilt auch für die Katalogtests und die Browserdateien für Geräteimport, Agentenwechsel, Papierkorb und HTML-Zustand. Im Hardening-Test ist die Änderung für Paket 1 identisch. Das öffentliche Ausgangsskript besitzt zusätzliche Wartebedingungen bei der Konfliktwiederherstellung. Die englischen Wörterbücher sind inhaltlich gleich, mit bereits zuvor abweichender Schlüsselreihenfolge. Die Testketten und Distributionsprofile unterscheiden sich. `CanvasSurface.tsx` entspricht in beiden Arbeitsbäumen dem jeweiligen HEAD.

**Abschlussläufe mit isolierten synthetischen Archiven.** Node 24.22.1, npm 10.8.2. Jede Prüfung lief aus dem jeweiligen Entwicklungsarbeitsbaum. Die folgende Tabelle enthält die bestandenen Prüfungen. Die beiden Erstläufe nach Aufnahme des Papierkorbtests in die Kernkette sind unten gesondert ausgewiesen.

| Prüfung | Persönlich | Öffentlich |
| --- | --- | --- |
| Distribution, `typecheck` und `typecheck:live` | bestanden | bestanden |
| `npm test` | 524 bestanden, zusätzlich 15 Playback-Prüfungen im Vorlauf | 646 bestanden, 3 Windows-spezifische Prüfungen auf dem Mac übersprungen |
| `test:live` einschließlich Room | 128 bestanden | 104 bestanden |
| `test:browser` | vollständige Kette bestanden, einschließlich Room-Text | vollständige Kette bestanden, einschließlich Room-Ink und Room-Text |
| `test:archive-trash-browser` im ersten Abschlusslauf separat, im wiederholten Kernlauf integriert | Chromium und WebKit bestanden | Chromium und WebKit bestanden |

Die erste Abschlussprüfung führte den Papierkorbtest für Paket 4 und 6 separat aus. Inzwischen ruft die Standard-CI über `npm run test:browser` denselben Test direkt nach der Archivkopie und vor dem Geräteimport auf. Der separate Einstieg bleibt verfügbar. Bei der lokalen Wiederholung liefen je Variante alle 16 Schritte der erweiterten Kernkette durch. Die Protokolle enthalten für den Papierkorbtest je eine Erfolgsmeldung aus Chromium und WebKit. Damit deckt der Standardlauf alle sechs Paketabläufe in beiden Engines je Variante ab. Arbeitsbaum und Index bestanden `git diff --check`.

**Wiederholung des Standardlaufs.** Beide Erstläufe der erweiterten Kette bestanden den Papierkorbtest in beiden Engines und brachen später ab. Persönlich meldete WebKit im Einstellungstest einen Seitenfehler beim Agentenabruf unter `sessions/undefined/poll`. Die simulierte API liefert dort keine Sitzungs-ID. Öffentlich war im Entwicklertest nach Wiederherstellung und Reload die Stundenzeile vorhanden, ihre Überschrift erschien nach dem Klick innerhalb von 30 Sekunden nicht. Die genauere Ursache des Timeouts ist offen. Die öffentliche Kernkette bestand im zweiten Lauf. Im zweiten persönlichen Lauf bestand der Einstellungstest. Im HTML-Test blieb in Chromium der Schalter „Merken“ vor den Tastaturprüfungen deaktiviert („Inhalte werden vorbereitet“). Der dritte persönliche Lauf bestand vollständig. In allen fünf Läufen bestand der Papierkorbtest in beiden Engines.

**Prüfgrenze.** Die Browserläufe bedienten eigene temporäre Instanzen der geprüften Arbeitsbäume mit synthetischen Archiven. Physischer Stift und Touch am Board, realer Zweitbildschirm sowie natives Beenden und Wiederherstellen mit diesem integrierten Stand bleiben offen. Frühere native Prüfungen stehen weiter oben. Die öffentliche Projektsuite lässt auf dem Mac die zwei Windows-CLI-Pfadprüfungen und den Windows-Dateisperrfall aus.

## App-Audit 68 · Gemeinsame Abschlussprüfung (2. Dezember 2026)

Geprüft wurden die integrierten Änderungen in beiden Profilen. Die öffentliche Prüfquelle basierte auf `5174cc37be6d`. Beide vollständigen CI-Browserketten liefen im ersten lokalen Durchlauf mit Exitcode 0 durch. Es gab keinen abgebrochenen Gesamtlauf und keine separaten Nachläufe. Laufumgebung: macOS, Node 24.22.1, npm 10.9.3, Chromium 156.0.8078.4 und WebKit 27.2. Die Browser verwendeten Testserver mit synthetischen Archiven. Der Entwicklereinstieg testete außerdem einen frischen Build aus einer Quellkopie des jeweiligen Arbeitsbaums.

| Entscheidung im Unterrichtsablauf | Nachweis in der Standardkette, persönlich / öffentlich |
|---|---|
| 1 · Verschwindet die gewählte Zielstunde beim Speichern, bleibt die Ausgangsstunde aktiv und speicherbar. | `test:archive-trash-browser`, Schritt 4 / 5. Beide Engines prüfen den ausbleibenden Boardabruf für B, den nächsten Strich in A und den Reload. |
| 2 · Eine in A angenommene Bildplatzierung muss vor Freigabe der Tafel in As Board bestätigt sein. | `test:device-import-browser`, Schritt 5 / 6. Beide Engines prüfen den Drop vor und die Geräteauswahl während des Wechsels, Bild-IDs und gerenderte Bilder nach Rückkehr und Reload. |
| 3 · Der erste Klick auf die wiederhergestellte Zielstunde wartet auf die konkrete Ausgangstafel. | `test:developer-start`, Schritt 8 / 12. Je Variante bestanden in beiden Engines acht Dev-Fälle (Bereitschaft, Frist, Lesefehler, Ziel im Papierkorb) und zwei Fälle im gebauten Preview. Die Papierkorbprüfung sichert die getrennte Schreibablehnung ab. |
| 4 · Mehrere Initialisierungsaufrufe derselben gemounteten Tafel teilen einen Ladevorgang. Ein erneutes Öffnen liest frisch. | `test:html-state-browser`, Schritt 14 / 9. Chromium und WebKit prüfen eine mögliche späte Doppelantwort, genau einen Boardabruf, beide Erstklicks, Merken je Blatt und die Werte nach Stundenwechsel und Reload. |

| Gesamtlauf | Persönliche Vollfassung | Öffentliche Variante |
|---|---:|---:|
| Distributionsprüfung, App- und Live-Typprüfung | jeweils Exit 0 | jeweils Exit 0 |
| Projektsuite einschließlich Vorprüfung | 524 Projekt- und 15 Playback-Tests bestanden, Exit 0 | 646 bestanden, 3 auf macOS übersprungen, Exit 0 |
| Live-/Room-Suite | 128 bestanden, Exit 0 | 104 bestanden, Exit 0 |
| `npm run test:browser` | 16/16 Schritte, Exit 0 | 16/16 Schritte, Exit 0 |

**Quellgrenze.** Der Bytevergleich ergab Übereinstimmung für 14 gemeinsame Produkt- und Testdateien, darunter App, Canvas-Port, CanvasSurface und die vier Paketprüfer. Der gemeinsame Zusatz im Entwicklerstart ist gegenüber dem jeweiligen HEAD identisch. Seine Start-/Buildadapter bleiben profilspezifisch. Beide englischen Wörterbücher haben dieselben Schlüssel und Werte. Der PDF-Worker-Einstieg entspricht in jedem Baum seinem HEAD: persönlich mit besonderer Dev-URL, öffentlich mit versionierter Bundle-URL. Der Distributionscheck meldet persönlich `remoteCanvas=true` und `officialUpdates=true`, öffentlich für beide Profilflags `false`. Arbeitsbaum und Index bestanden `git diff --check`.

**Prüfgrenzen.** Native Beenden-/Updateabläufe wurden mit simulierter Brücke geprüft, Geräteauswahl und Dateiablage im Browser. Physischer Stift und Touch, echter Zweitbildschirm, Finder-/Explorer-Drop und ein nativer Lauf dieses integrierten Stands bleiben Geräteprüfungen. Die drei öffentlichen Windows-Auslassungen betreffen zwei CLI-Pfadprüfungen und atomaren Dateiersatz unter Windows-Dateisperren.

Die [Browser-Testübersicht](../../scripts/BROWSER_TESTS.md) nennt die Aufrufe für die Standardkette und die einzelnen Regressionstests.

## App-Audit 68 · Paket 1 · Sichtbares Wechselziel nach dem Speichern (2. Dezember 2026)

Wird die gewählte Zielstunde B während der Speicherbestätigung für die offene Stunde A in den Papierkorb verschoben, bleibt A aktiv. Direkt vor der Aktivierung prüft `switchLesson` das Ziel im aktuell sichtbaren Archivbaum. Die Prüfung verwendet `getCurrentCatalog`, die aktuellen Klassendefinitionen und `findVisibleLesson`. Beim Entfernen der aktiven Stunde berücksichtigt derselbe Weg auch die bevorstehende Papierkorbmarkierung. Der Organisationsagent behält seine Prüfung des frisch gelesenen Archivprofils und der zwischenzeitlichen Bedienung.

Der [Papierkorb-Browsertest](../../scripts/archive-trash-browser-test.mjs) beginnt mit einem im Board von A bestätigten Kontrollstrich. Nach dem Klick auf B leitet er die Speicheranfrage von A an den echten Testarchivdienst weiter, hält dessen Antwort an die Lehreransicht zurück und wartet auf den bestätigten Papierkorbeintrag für B. Erst dann gibt er die Boardantwort frei.

| Zustand | Chromium und WebKit, jeweils persönlich und öffentlich |
|---|---|
| Vorher | In allen vier Läufen ging der nächste gespeicherte Stiftstrich an das Board der ausgeblendeten Stunde B. |
| Nachher | Kopfzeile und aktive Archivzeile bleiben bei A. Der zusätzliche Strich liegt in A, B erhält weder Boardabruf noch Schreibzugriff aus der Lehreransicht. Reload erhält Papierkorb und Boards. Auch danach lässt sich in A weiterschreiben. Nach Wiederherstellung öffnet ein Klick B mit den ursprünglichen Strichen. |

Ein Zwischenlauf der öffentlichen WebKit-Fixture erreichte den erwarteten Board-Commit von A nicht. Die endgültige Probe stellt die Bereitschaft von A vor der Zielwahl über einen bestätigten Strich fest und hält ausschließlich PUT-Antworten zurück. Sie wurde mit demselben Test sowohl gegen den alten als auch den korrigierten Stand geprüft.

Beide Entwicklungsquellen bestanden `typecheck`, `typecheck:live`, `npm test` und `test:live`. Persönlich bestanden 15 Playback-, 524 Projekt- und 128 Live-/Room-Tests, öffentlich 646 Projekt- und 104 Live-/Room-Tests. Drei Windows-Prüfungen waren auf macOS plattformbedingt übersprungen. In beiden Profilen bestanden `test:archive-trash-browser`, `test:agent-switch-browser` und `test:device-import-browser` in Chromium und WebKit. Die Papierkorb-Gegenproben umfassen einen fehlgeschlagenen Schreibzugriff und den Verlust einer Ersatzstunde. Die Quellen von App, Katalogsuche und Regressionstest sind paarweise bytegleich. Prüfstufe sind getrennte Browserinstanzen mit synthetischen Archiven.

## Geöffnete Stunde im Archiv-Kontextmenü (2. Dezember 2026)

Die letzte sichtbare Stunde ließ sich bisher ausblenden, während weitere Stiftstriche in ihrem Board gespeichert wurden. Menü und Aktionshandler verwenden die gemeinsame Entscheidung `archiveTrashDecision` aus dem Unterrichtskatalog. Der Handler liest den aktuellen Katalog. Beim Wechsel zur Ersatzstunde prüft `switchLesson` nach dem Speicherabschluss nochmals, ob dieses Ziel sichtbar ist. Erst auf den erfolgreichen Wechsel folgt der Papierkorbeintrag.

Der [Browsertest](../../scripts/archive-trash-browser-test.mjs) prüft die gesperrte Aktion samt Grund, Abbrechen, einen fehlgeschlagenen Board-Schreibzugriff und das Entfernen der Ersatzstunde während des Speicherns. Beim erfolgreichen Wechsel werden der neue Strich in B, der Katalog nach Reload und das ursprüngliche Board der wiederhergestellten Stunde A geprüft. Vor der Korrektur war die Menüaktion in Chromium und WebKit in beiden Entwicklungsquellen aktiv. Danach bestanden alle vier Läufe mit synthetischen Archiven.

Beim Löschen einer Reihe konnten bisher alle sichtbaren Stunden verschwinden, während die Tafel weiterhin in die ausgeblendete Stunde schrieb. `archiveTrashDecision` ermittelt die verbleibenden sichtbaren Stunden außerhalb des gewählten Ziels für Stunde, Reihe, Fach und Klasse. Ist die aktive Stunde betroffen, hat eine Ersatzstunde derselben Reihe Vorrang. Beim Speichern prüft `App.tsx` am aktuellen Katalog, ob genau das gewählte Ziel auch nach dem Ausblenden erreichbar wäre. Die letzte Klasse bleibt gesondert geschützt.

Der Papierkorb-Browsertest legt A und B in derselben Reihe und C in einer anderen Reihe an. Er prüft die gesperrte Aktion ohne C, einen abgewiesenen Board-Schreibzugriff und das Entfernen von C während des Speicherabschlusses. Mit C gelingt der Wechsel. Nach Reload ist ausschließlich C um den neuen Strich ergänzt, und die Wiederherstellung bringt A und B mit ihren ursprünglichen Strichen zurück. Der ergänzte Fall scheiterte vor der Änderung in beiden Quellprofilen in Chromium und WebKit. Alle vier Nachher-Läufe bestanden mit temporären Archiven.

## Stundenwechsel und ausstehende Materialaktionen (16. Dezember 2026)

- Geräteimport, abgelegte Dateien, externe Bilder aus der Zwischenablage
  sowie bestätigte Links und erneut eingefügtes Archivmaterial gehören
  zur Ausgangsstunde. Beim Wechsel wartet
  die App auf die Platzierung und das Speichern der Tafel. Scheitert
  die Platzierung, bleibt die Ausgangsstunde offen.
- Ein noch unbestätigter Linktext bleibt in seiner Stunde sichtbar und
  wird erst beim Absenden archiviert. Die App hält einen Entwurf im
  Arbeitsspeicher. Ein neuer Link ersetzt ihn.
- Startet die Raumansicht während des Speicherns, muss die Lehrkraft
  den Wechsel vor der Übernahme bestätigen. Ein Agent darf diese
  Entscheidung nicht treffen.
- Einfügen und Duplizieren verändern nach der Speicherbestätigung
  keine zwischenzeitlich geänderte Klassenauswahl. Das gilt auch beim
  Öffnen einer Stunde und beim Wechsel zur Ersatzstunde, wenn die aktive
  Klasse in den Papierkorb wandert.
- Bei ausgeschaltetem „Merken“ gilt die Verwerfentscheidung je Blatt
  für den bestätigten Antwortstand. Kommen während des Speicherns neue
  oder geänderte Antworten hinzu, fragt die App vor dem Wechsel erneut.
- Ein Chatverweis auf Material außerhalb der Tafel öffnet die Vorschau
  nur für die aktuelle Archivansicht. Schließen oder Stundenwechsel
  beendet den Auftrag. Beim manuellen Öffnen bleibt die Auswahl frei.

## Organisationsagent und manueller Stundenwechsel (2. Dezember 2026)

In `App.tsx` prüft `switchLesson` vor dem Speicherabschluss die Präsentationsfreigabe und ungesicherte HTML-Eingaben. Bis zur Archivbestätigung bleibt die Quellstunde sichtbar. In diesem Zeitfenster konnte ein früherer Agentenauftrag für C noch erfolgreich enden, obwohl die Lehrkraft inzwischen B gewählt hatte. Die aktive Archivzeile sprang von A über C nach B. Der Host bestätigte C, die CLI wartete vergeblich auf dessen bereite Fläche.

Die Lehreransicht erfasst jetzt den angenommenen Wechselwunsch vor dem Speichern. Der bestehende Agenten-Guard prüft seine Aktualität auch nach dem Speicherabschluss. Der [Browsertest](../../scripts/agent-lesson-switch-browser-test.mjs) hält die echte Schreibbestätigung für A zurück, klickt B und prüft die aktive Archivzeile, Boardabrufe, Host- und CLI-Antwort, archivierte Tafelobjekte sowie B nach Reload. Ein Klick auf die bereits aktive Zeile lässt einen gültigen Agentenwechsel zu. Eine laufende Room-Präsentation erfordert weiter die Entscheidung der Lehrkraft. [Organisationsvertrag](47_TEACHING_AGENT.md#verbindung-zur-lehreransicht)

In der persönlichen und öffentlichen Entwicklungsquelle sind `App.tsx` und der Wechseltest bytegleich. Vor dem Umbau meldete der Host in allen vier Läufen C als geöffnet. Danach wechselte die Lehreransicht in Chromium und WebKit direkt von A nach B, ohne Boardabruf für C. Host und CLI meldeten dieselbe Ablehnung. Die gespeicherten Tafelobjekte und der Katalog entsprachen dem Ausgangsstand.

## App-Audit 68 · Paket 2 · Dateiplatzierung beim manuellen Stundenwechsel (2. Dezember 2026)

Eine auf der Lehrerfläche angenommene Datei gehört zur geöffneten Quellstunde. Für externe Datei-Drops und die Auswahl über `Vom Gerät` hält `startFilePlacement` den Abschluss der Platzierung am ursprünglichen Canvas-Port fest. Beginnt der Wechsel während des Imports, wartet `openLesson` auf die Platzierung. Anschließend prüft die App Präsentation und ungesicherte HTML-Eingaben und speichert die Quellstunde. Beginnt die Platzierung während eines bereits laufenden manuellen Wechsels, behält dieser den angenommenen Auftrag auch dann, wenn dessen Import bereits fertig ist. Nach der ersten Boardbestätigung wartet `switchLesson` auf den Auftrag und speichert die aktuelle Quellfläche nochmals. Erst danach prüft die App das Wechselziel und öffnet die Zielstunde.

Der erste manuelle Wechsel bleibt bis zum Abschluss zuständig. Weitere Zeilenklicks starten in diesem Zeitraum keinen zweiten Wechsel. Wartet die Navigation auf einen Dateiimport, gilt die vorhandene Frist von 120 Sekunden. Bei Fehler oder Ablauf bleibt die Quellstunde bedienbar, ein neuer Wechsel ist möglich und bereits bestätigte Archivdateien bleiben erhalten. Späte Ergebnisse dürfen nach Abbruch kein Bild platzieren.

| Prüfablauf in Chromium und WebKit, je persönliche und öffentliche Entwicklungsquelle | Vorher | Nachher |
|---|---|---|
| PNG auf A ablegen, Uploadantwort nach Archivcommit anhalten, B wählen, Antwort freigeben | Nur das Kontrollbild im Board von A | Kontrollbild und Drop jeweils einmal in A |
| B wählen, erste Boardantwort anhalten, PNG über `Vom Gerät` in A annehmen, Boardantwort vor der Uploadantwort freigeben | Nur das Kontrollbild im Board von A | Kontrollbild und Gerätebild jeweils einmal in A |
| Gegenprobe für denselben Geräteweg, Bild bereits sichtbar bevor die erste Boardantwort freigegeben wird | Nur als Nachher-Gegenprobe ausgeführt | Auch dieser Wechsel bestätigt die neuen Bildbytes und den vollständigen Boardstand vor dem ersten Boardabruf für B |

Der [Browserprüfer](../../scripts/device-import-navigation-browser-test.mjs) verwendet den echten temporären Archivdienst, eine simulierte Browser-Dateiablage und die reguläre Geräteauswahl. Er prüft Dateiherkunft, exakte Bildanzahl, stabile IDs, neue Bildfarbe nach Rückkehr und Kontroll- sowie Bildfarbe nach Reload. B bleibt ohne Bild, übernommene Materialmarkierung oder Importmeldung. Gegenproben umfassen Geräteimport vor dem Wechsel, Import ohne Wechsel, Fehler, Fristablauf, erneute Navigation und eine zweite Zielwahl ohne Boardabruf für C.

In beiden Arbeitsbäumen bestanden `typecheck`, `typecheck:live`, `npm test` und `test:live`. Persönlich bestanden 15 Playback-, 524 Projekt- und 128 Live-/Room-Tests, öffentlich 646 Projekt- und 104 Live-/Room-Tests mit drei Windows-spezifischen Auslassungen auf macOS. Dateiimport, Papierkorbschutz einschließlich Zielverlust aus Paket 1 und konkurrierender Agentenwechsel bestanden jeweils in Chromium und WebKit. `App.tsx` und der Importtest sind paarweise bytegleich. Die profilspezifischen PDF-Worker-Einstiege entsprechen jeweils ihrem HEAD. Die Browserprobe bestätigt keinen nativen Finder-/Explorer-Drop oder physischen Boardeinsatz.

## App-Audit 68 · Paket 3 · Stundenwahl während der Tafelwiederherstellung (2. Dezember 2026)

Nach dem Wiederherstellen einer Klasse und einem Reload kann ihre Stundenzeile bereits anklickbar sein, während die bisherige Tafel noch auf ihre Boardantwort wartet. Vor der Korrektur meldete ein Klick dann „Die aktuelle Stunde konnte nicht gespeichert werden.“ Der kontrollierte Vorher-Lauf hielt ausschließlich den Board-GET der Ausgangsstunde an. Der Fehler trat in Chromium und WebKit auf, jeweils im Entwicklungsserver und im gebauten Preview beider Quellprofile.

`CanvasPort.initialScene` gehört zur konkreten Engine-Instanz. Bereitschaft setzt erfolgreich gelieferte Anfangsdaten und deren Übernahme durch Excalidraw voraus. Bei der manuellen Zielwahl wartet `openLesson` im bestehenden Wechselauftrag auf das Szenenereignis. Vor dem Fortsetzen prüft die App Ausgangsstunde, Szenenidentität und Sichtbarkeit des Ziels. Präsentationsfreigabe, HTML-Entwürfe, Dateiimport und Speicherabschluss laufen über die vorhandenen Wege. Ein Ladefehler oder acht Sekunden ohne Bereitschaft lösen die Vormerkung. Eine abgewiesene Board-Schreibanforderung bleibt ein Speicherfehler.

Der [Regressionstest](../../scripts/restored-lesson-switch.browser.mjs) läuft über `test:developer-start` mit isoliertem Archiv und beiden Browsern. Er prüft die Rückmeldung während des Ladens, die bestätigte Ausgangstafel und die Ziel-ID nach einem Klick. Im Entwicklungsserver prüft er zusätzlich den Fristablauf mit erneutem Klick, einen abgewiesenen Board-GET und eine während des Wartens in den Papierkorb verschobene Zielstunde. Die [Papierkorbprüfung](../../scripts/archive-trash-browser-test.mjs) deckt die Ablehnung eines Board-PUT ab. Der native Beenden-Handshake wird mit einer simulierten Brücke geprüft. Native App und Smartboard sind eigene Prüfstufen.

Je Quellprofil ergaben sich vier reproduzierte Vorher-Fehler und zehn bestandene kontrollierte Nachher-Fälle. Beide Typprüfungen, die App- und Live-/Room-Suiten sowie die Browserprüfungen für Papierkorb, Geräteimport, Organisationsagent, Apphärtung und Sprache bestanden. Persönlich waren es 524 Projekt-, 15 Playback- und 128 Live-/Room-Tests, öffentlich 646 Projekt- und 104 Live-/Room-Tests mit drei Windows-spezifischen Auslassungen auf macOS. App, Canvas-Port, CanvasSurface und der neue Browserfall sind zwischen den Arbeitsbäumen bytegleich. Die registrierten Vorschauen laufen aus anderen Quellen. Der lesende Abgleich bestätigte die Prozesszuordnung und meldete in der öffentlichen Vorschau drei bereits zuvor abweichende Dokumente.

## App-Audit 68 · Paket 4 · Bereitschaft zweier HTML-Blätter beim Wiederöffnen (2. Dezember 2026)

React StrictMode forderte beim Start derselben Tafel zweimal die Anfangsdaten an. Wenn die zweite Boardantwort nach den ersten Zustandsmeldungen eintraf, leerte die erneute Übernahme die bereits gesetzten Bereitschaftsmarkierungen. Die Frame-Brücke hatte den Wert 0 für jede der beiden Instanzen registriert. Eine weitere identische Meldung löste deshalb keine Zustandsänderung aus. Auf dem ausgewählten zweiten Blatt blieb `Merken` deaktiviert.

Der vorhandene `initialData`-Einstieg der [CanvasSurface](../../prototypes/surface-shell-a-b/src/canvas/CanvasSurface.tsx) startet den Ladevorgang beim ersten Aufruf. Weitere Aufrufe derselben gemounteten Tafel erhalten dasselbe Promise einschließlich Ladefehler oder ausstehender Entwurfsentscheidung. Beim erneuten Öffnen einer Stunde oder beim Reload entsteht eine neue Instanz. Die Zustandsbrücke prüft weiterhin das sendende Fenster und ordnet Meldungen der registrierten Blatt-ID zu.

Der [HTML-Browsertest](../../scripts/html-state-browser-test.mjs) hält eine etwaige weitere Boardantwort zurück, bis `Merken` für jedes Blatt einzeln erreichbar war. Vor der Korrektur bestätigten Chromium und WebKit in beiden Profilen zwei Boardabrufe und nach erneuter Auswahl von B den deaktivierten Schalter „Inhalte werden vorbereitet“. Danach verlangte derselbe Test einen Abruf pro Tafelinstanz, zählte den ersten Klick in A und B und prüfte den getrennt gespeicherten Zustand: A behielt 1, B mit ausgeschaltetem Merken begann beim Wiederöffnen mit 0. Stundenwechsel und Reload mussten das Board jeweils neu lesen. Reset, Abbrechen und die normale Entwurfswarnung bleiben Teil desselben Tests. Die reproduzierte Doppelanforderung stammt aus dem Entwicklungsstart mit React StrictMode. Die Browserläufe verwenden synthetische Archive.

In beiden Varianten bestanden der endgültige HTML-Test in Chromium und WebKit, die App-/Live-Typprüfungen, die Projekt- und Live-/Room-Suiten sowie die Browserprüfungen für Entwurfswiederherstellung, Lesefehler, Entwicklerstart und Room-Texteingabe. Persönlich bestanden 524 Projekt-, 15 Playback- und 128 Live-/Room-Tests, öffentlich 646 Projekt- und 104 Live-/Room-Tests mit drei Windows-spezifischen Auslassungen auf macOS. Der neue Test und die betroffene CanvasSurface sind in beiden Arbeitsbäumen bytegleich.

## Katalogzustand der Lehreransicht in App.tsx (16. Dezember 2026)

Die [App](../../prototypes/surface-shell-a-b/src/App.tsx) verbindet Archivnavigation, aktive Stunde und Canvas-Port. `openLesson` koordiniert Präsentationsfreigabe, HTML-Warnung, Notiz- und Canvas-Speicherung vor dem Wechsel. Der Teaching-Agent prüft am aktuellen Zustand, ob er einen Auftrag fortsetzen darf. Geräteimport, Archivmaterial und Zwischenablage führen über die Material-API zum Port. Andocken, Tastenkürzel und Layout der Werkzeugleiste nutzen ihre bestehenden Fachmodule.

Der [Hook für den Unterrichtskatalog](../../prototypes/surface-shell-a-b/src/useLessonCatalog.ts) hält den angezeigten Katalog, den sofort lesbaren Stand für laufende Befehle und die geladenen Klassendefinitionen. Der Einstieg richtet sich nach der Herkunft des Stands.

- Vor dem Archivabruf dürfen alte Titelschlüssel die Browser-Startstunden benennen. Bei `restoreInitialProfile` ergänzen sie einen sauberen Browserkatalog nur beim ersten Abgleich eines noch unmarkierten Profils. Danach übernimmt ein sauberer Start den Dateibestand ohne Rückschreiben. Bei gleicher Stunden-ID gewinnt der Dateititel, außer der lokale Entwurf enthält eine ausstehende Änderung dieser Stunde. Reine Browserstunden behalten eigene alte Titel. Die Schlüssel bleiben für Altbestände erhalten. Anzeige, Kopie und Umbenennung folgen danach dem Katalog.
- Liegt beim Eintreffen der ersten Archivantwort eine offene Änderung vor, liest der Hook den Entwurf erneut aus dem Browsercache. So erfasst er auch eine Umbenennung, die ein anderer Tab während der Anfrage lokal gesichert hat.
- Nach einer lokalen Organisationsänderung stellt `persistLessonCatalog` den neuen Stand sofort bereit, sichert ihn im verfügbaren Cache und übergibt ihn der bestehenden Archiv-Schreibqueue. Nur die Antwort zur aktuellen Änderungskennung darf die ausstehende Bestätigung aufheben.
- Nach einem bestätigten Agentenabruf übernimmt `adoptArchiveProfile` Katalog und Klassen in die Ansicht. Das Archiv ist bereits aktuell. Agentenprüfung, Beenden und Konfliktreload fragen über `hasPendingCatalogWrite` ab, ob eine Bestätigung aussteht.

`catalog-hierarchy.mjs` führt beim Neustart und beim Schreiben dieselben Einträge zusammen.
`catalogChanges` nennt geänderte Fächer, Reihen und Stunden sowie geänderte Sortierungen
je übergeordnetem Eintrag. Neue Einträge bleiben von beiden Seiten erhalten.
`trashChanges` erfasst Löschen und Wiederherstellen separat. Die Warteschlange übernimmt
fehlgeschlagene Änderungen in den nächsten Versuch und lässt bestätigte weg.
Fehlt `catalogChanges` bei Altbeständen, gilt der gesamte Katalogentwurf.
Bei zwei Änderungen desselben Eintrags entscheidet weiterhin die zuletzt gespeicherte Fassung.

`lesson-catalog.ts` koordiniert den Startabgleich. `browser-cache.ts` hält bei gesperrtem Browserspeicher einen flüchtigen Ersatz bereit. `archive-file-persistence.ts` regelt die Schreibreihenfolge. Der [Hardening-Browsertest](../../scripts/app-hardening-browser-test.mjs) legt bei abgewiesenem Cache mehrere Fächer an, erzwingt einen Archivfehler und hält zwei nachfolgende Schreibbestätigungen getrennt zurück. Nach der älteren Antwort lehnt die Lehreransicht einen Agenten-Refresh weiter ab. Nach der jüngeren Antwort gelingen zwei Refreshs ohne Katalog-PUT. Nach Reload sind alle drei Fächer sichtbar. Die Probe läuft mit synthetischem Archiv in Chromium und WebKit.

## Darstellung im Lehrercanvas

`CanvasSurface` koordiniert Szene, Werkzeuge, Gesten und Speicherung.
`canvas-media-frames.ts` leitet die Position und den Darstellungszustand für
Audio, Video, YouTube, HTML-Material und eingebettete Apps aus der Szene ab.
`CanvasMediaLayers.tsx` rendert die vorhandenen Player und Frames und leitet
Eingaben an die Canvassteuerung zurück. `CanvasVisualLayers.tsx` rendert
Bildkonturen, Schatten und die Fokusmaske aus den berechneten Rahmen.

`canvas-quick-actions.ts` bestimmt die kontextbezogenen Aktionen und ihre
Position für Bilder, Videos, eingebettete Apps, HTML-Material und native
Canvasobjekte. `useCanvasMaterialPrint.ts` verwaltet die gemeinsame
Drucksperre, Status und Fehler sowie den Aufruf der bestehenden Druckadapter.

`canvas-initial-data.ts` baut die initiale Excalidraw-Szene aus Archivstand
oder Stundenstart auf. Es nutzt die bestehende Wiederherstellung und lädt die
referenzierten Bilder, Clips und HTML-Zustände. `canvas-scene-theme.ts`
bereitet die Tintenfarben und ältere Medienplatzhalter für den Szenenstart
und den laufenden Designwechsel auf.

### Material auf der Lehrerfläche platzieren

`canvas-material-placement.ts` implementiert die acht Platzierungsbefehle des
`CanvasPort`. Explizite Drop-Koordinaten und die Mitte der Canvasfläche werden
mit der aktuellen Kamera in Szenenkoordinaten umgerechnet. Bei einer Bild-
oder PDF-Serie verankert die erste Seite die Serie. Die Dateien werden vor
dem Einfügen der Bildgruppe gesichert. Player, HTML, zugelassene Apps, Links
und Timer wechseln nach dem Einfügen zur Auswahl. Beim Link bleibt der
beschriftete Container ausgewählt. Die App-Freigabe kommt aus dem jeweiligen Profil.

`material-elements.ts` stellt Elementkonstruktion, Bilddateidaten und
HTML-Platzierungsmaße auch den Agentenbefehlen bereit. Agentenbefehle
erhalten ihre Position bereits in Szenenkoordinaten.

### Material abdecken und einzeln aufdecken

`useCanvasCovers.tsx` führt Hinzufügen, Entfernen, Merken der letzten
Teilabdeckung und die Wischanimation auf der Lehrerfläche zusammen.
Jedes Ziel hat seinen eigenen Animationsabschluss. Beim Abdecken wird die
native Abdeckung nach dem Wisch am aktuellen Ziel angelegt, bei reduzierter
Bewegung sofort. Beim Aufdecken entfernt der Befehl die gewählte Abdeckung
sofort aus der Szene. Weitere Ziele behalten ihre Abdeckungen.

`canvas-cover-scene.ts` verbindet die vorhandene Ziel- und Konturgeometrie
mit Excalidraw-Elementen und Ansichtsrahmen. `CanvasSurface.tsx` bindet die
Aktionen an die Materialauswahl und startet beim Ziehen einer vollständig
abgedeckten Materialgruppe deren gemeinsame Verschiebung. Der Regressionstest in `scripts/canvas-formatting-browser-test.mjs`
prüft zwei schnelle Abdeckbefehle und die Identität der zweiten Abdeckung
nach dem Aufdecken des ersten Bildes in beiden Bewegungseinstellungen.

### Griffe und Bewegung der Teilabdeckung

`ImageCoverControls.tsx` zeichnet die acht Rand- und Eckgriffe und die
Verschiebefläche. Der Hook `useImageCoverGrips` im selben Modul führt
Zeigergesten zum Ändern der Abdeckgeometrie vom ersten Kontakt bis zum
Loslassen oder Abbruch. Eine Teilabdeckung bewegt sich innerhalb ihres
Materials. Ihr Bild bleibt stehen.

`commit-canvas-gesture.ts` schließt Griffgesten und Materialverschiebungen
nach derselben Verlaufsregel ab. Für Undo zählt der Ausgangszustand der
betroffenen Elemente vor der ersten Vorschau. Der Browserfall prüft den
rechten Griff von 100 % auf 90 %, den Abbruch eines Teilabdeckungszugs
sowie die horizontale Verschiebung bei gleichbleibender Breite. Nach Undo
und Redo werden ID, Rechteck und Szenengeometrie der Abdeckung sowie die
Bildgeometrie verglichen.

### Gemeinsames Verschieben von Material und Abdeckung

Bei vollständiger Abdeckung starten der Griff „Inhalt verschieben“ und ein
Treffer auf die Abdeckung dieselbe Geste in `useCoveredMaterialMove.ts`.
Der erste Zeiger bestimmt die Gruppe und ihren Startstand. Weitere Kontakte
können den Zug weder übernehmen noch beenden. Der Browserfall prüft die
Positionen während und nach einem kurzen zweiten Kontakt sowie ein einzelnes Undo.
Für projizierte Materialien ordnet `useProjectedMediaMove.ts` die Zeiger-
und Iframe-Ereignisse zu. Beide Gesten übergeben Vorschau, Abbruch und
Abschluss an `apply-material-bundle-move.ts`.
Beim Loslassen setzt der Adapter die bewegten Elemente synchron auf ihren
Startstand und übernimmt die Zielposition als einen Undo-Schritt. Ein Abbruch
stellt die Startpositionen wieder her.

Der isolierte Browserablauf prüft Bild- und Abdeckungs-ID und beide Positionen
nach Abbruch, Übernahme, einmal Undo und einmal Redo. Beim kopierten
YouTube-Player mit Notiz prüft derselbe Test auch die beiden Originale.

`movesWithMaterialAnnotations` in `material-bundle-drag.ts` bestimmt für
Zeigerzug und Pfeiltaste die drei projizierten Materialtypen HTML, registrierte
App und YouTube. Die Gruppenmitglieder liefert weiterhin `getMaterialMoveSelection`.
Nach einem abgeschlossenen YouTube-Zug erhält die Zeichenfläche den Tastaturfokus.
So bekommt eine anschließende Pfeilbewegung ihren eigenen Undo-Schritt. Ein
einfacher Klick bedient den Player. Der [Browserfall](../../scripts/canvas-formatting-browser-test.mjs)
prüft an Player und Notiz Ziehen, Pfeil rechts, zweimal Undo und zweimal Redo
sowie Play/Pause und ein direktes Bedienelement im lokalen Anbieter-Test-Iframe.

### Ziehen von Playern und eingebetteten Materialien

`useProjectedMediaMove.ts` steuert den Zug an der Playeroberfläche, am
Materialrahmen und aus dem HTML-Iframe. Vom Start bis zum Loslassen oder
Abbruch gehört die Geste einem Zeiger. Weitere Kontakte übernehmen weder
die Auswahl noch den Zug. Verlässt der Zeiger das bewegte Iframe, führt das
Hostfenster dieselbe Geste mit dem Versatz in Bildschirmkoordinaten fort.
`applyMaterialBundleMove` verschiebt die beim Start bestimmten Elemente und
schließt den Zug als einen Undo-Schritt ab. Der Chromium-Browsertest zieht
einen kopierten YouTube-Player mit Notiz und berührt zugleich den Originalplayer.

### Bilddrehung am nativen Auswahlgriff

`CanvasSurface.tsx` erkennt den Treffer am Drehgriff. `useImageRotation.tsx`
führt die Zeigergeste und zeichnet den Vorschaurahmen. Vorschau und Übernahme
verwenden dieselbe Schwelle von zwei Bildschirmpixeln und dasselbe Winkelraster.
Erst beim Loslassen dreht sich das Bild samt zugehörigen Annotationen um den
Bildmittelpunkt. Ein Zeigerabbruch verwirft den Rahmen. Ein Undo nimmt die
gesamte Drehung zurück.

### Bildzuschnitt auf der Lehrerfläche

`useImageCropEditor.tsx` verwaltet Modusmenü, Auswahlrahmen, Bildmessung und
Zeigergesten für „Ausschnitt wählen“ und „Ränder trimmen“. `CanvasSurface.tsx`
öffnet das Menü für das gewählte Bild und gleicht den Rahmen bei Szenen- oder
Kameraänderungen ab. `image-crop.ts` berechnet den Ausschnitt im Quellbild
und die zugehörige Canvasgeometrie.

Escape, Menüschluss oder ein neuer Auftrag machen eine laufende Bildmessung
ungültig. Eine abgebrochene oder zu kurze Geste stellt den vorherigen
Vorschaurahmen wieder her. Erst ein gültiger Zug ändert das Canvasbild.
`scripts/canvas-formatting-browser-test.mjs` prüft die verspätete Messung,
einen linken Klick mit anschließendem rechten Trimmzug sowie Abbruch und
Übernahme einer rechteckigen Auswahl. Der Griff behält beim Ziehen seinen
Abstand zum Zeiger in Bildkoordinaten. Bei 100 % Zoom verkürzt ein rechter
Zug um 25 Pixel das Bild um genau 25 Pixel und erhält die linke Kante.

### Bild verbessern auf der Lehrerfläche

`useDocumentImageEnhancement.tsx` führt einen Auftrag vom gewählten Bild
bis zur Vorschau, Übernahme oder Originalumschaltung. Die Startrevision
wird beim Öffnen separat festgehalten, weil die Canvas-Engine bei einer
Verschiebung das vorhandene Element direkt ändern kann. Ein geändertes Ziel
verwirft den laufenden Auftrag auch bei verspäteter Dienstantwort.
`DocumentImageEditor.tsx` bedient Vorschau und Perspektivkorrektur.
Dateizugriff und Konfliktprüfung verwenden weiterhin `canvas-persistence.ts`
und `document-image-state.ts`.

### Werkzeugwahl auf der Lehrerfläche

Werkzeugleiste und Tastenkürzel erreichen die Engine über `CanvasPort.selectTool`.
`CanvasSurface.tsx` synchronisiert auch das aktive Werkzeug, wenn sich
seine Einstellungen oder das Design ändern. `applyTool` in `canvas-tool-command.ts`
setzt das Engine-Werkzeug sowie Farbe, Strichbreite, Deckkraft und Formfüllung.
Pro Engine-Instanz wendet `selectTool` jede ausdrückliche Auswahl sofort an.
Die anschließende Synchronisierung über `syncTool` erkennt dieselbe Auswahl
an Werkzeug und Einstellungswerten. Beim Stundenstart oder bei abweichenden
Einstellungen übernimmt sie den aktuellen Zustand selbst. Vor der Anwendung eines
anderen Werkzeugs schließt `useInkInput` einen laufenden Lehrerstrich über
denselben Abschluss wie beim Loslassen ab. So übernimmt die Engine den Strich
in den Verlauf, bevor sie die Werkzeugeinstellungen ändert. Eine erneute Wahl
des aktiven Stifts lässt den begonnenen Strich weiterlaufen.

Beim Wechsel zum Radierer aktiviert der Befehl zuerst das Werkzeug und bereitet
dann die Annotationen mit den bestehenden Radierregeln vor. Beim Wechsel zu
einem anderen Werkzeug stellt er zuerst Sperren und Gruppierungen wieder her.
Diese vorbereitenden Szenenänderungen erzeugen keinen Undo-Eintrag.

Der Browsertest `scripts/canvas-formatting-browser-test.mjs` zählt die
Aktivierungen an der Engine beim Wechsel von Stift zu Marker. Auf einer
um 30° gedrehten PDF-Testseite vergleicht er Farbe, Breite und Lage des ersten
Markerstrichs mit der gewählten Einstellung und der Eingabeposition.
In der Lehreransicht vergleicht der Test außerdem die sichtbaren Canvaspixel
nach zwei Undo- und zwei Redo-Schritten, jeweils für M vor und nach dem Loslassen.

### Speichern während eines Stift- oder Markerstrichs

`CanvasSurface.tsx` lässt das von `useInkInput` markierte Vorschauelement
beim Erfassen des Speicherstands aus. Während der Geste bleiben andere
Änderungen speicherbar. Beim Loslassen übernimmt die Engine den Strich als
einen Undo-Schritt. Escape verwirft die Vorschau. Der Formatierungs-Browsertest
prüft für beide Werkzeuge Autosave und Flush am synthetischen Dateiarchiv,
Abbruch, Loslassen, Undo/Redo und das Öffnen mit leerem Browsercache.

Der Stundenwechsel prüft laufende Gesten vor dem Speichern und nach der
Archivbestätigung. Ein nach dem Snapshot übernommener Strich hält die
Quellstunde ebenfalls offen, bis der Wechsel erneut ausgelöst wird. Eine
abgebrochene Geste lässt den Wechsel zu, sobald die Speicherbestätigung
vorliegt. Beim Konflikt-Reload prüft der Canvas nach dem Schreiben des
Recovery-Entwurfs noch einmal, ob eine Aktion läuft oder sich der Stand
geändert hat. Die Browserregression verzögert dafür die Archivantwort
und die IndexedDB-Bestätigung.

### Kamera der Lehrerfläche

Seit 27.12.2026 speichert der Archivserver reine Verschiebungen und Zoom
in der optionalen `board/viewport.json`. Sie gilt ausschließlich für die
zugehörige Inhaltsrevision. Das vollständige Archiv bleibt die Sicherung.
Bei fehlender oder veralteter Ansichtsdatei gilt die in der Szene gespeicherte
Position. Bei einem Abbruch vor der Bestätigung kann die letzte Bewegung
fehlen. Ein unveränderter Stundenwechsel prüft weiterhin die Archivdatei.
Eine Inhaltsänderung verwendet den bisherigen Entwurf mit Versionsprüfung.

`canvas-camera-commands.ts` verbindet die Zoomtasten und „Inhalt finden“ über
`CanvasPort` mit der Engine. Es zentriert auch ein gewähltes Material im freien
Teil der Lehrerfläche. Auswahl, Werkzeugwechsel und Fokusmaske koordiniert
weiterhin `CanvasSurface.tsx`.

`canvas-zoom.ts` berechnet die Verschiebung, die einen Bildschirmpunkt beim
Zoomen festhält. Die Zoomtasten verwenden die Mitte der Arbeitsfläche und
Zehn-Prozent-Stufen zwischen 10 und 300 Prozent. Beim Zoomen über HTML-Material
liefert `interactive-html-embed.ts` den Zeiger als Fixpunkt und bestimmt den
Zoom aus der Radbewegung. Die Kamera im Raumfenster hat eigene Clipgrenzen
in `live/viewer-camera.ts`.

Für die Rückkehr aus einem Clip hält der Room-Host den letzten gemeinsamen
Canvas-Ausschnitt fest. Beim Zurückkehren passt er diesen Ausschnitt mit
`boundedCamera` ohne Rand und mit dem regulären Kamerabereich wieder ein.
`clip-number-zoom-browser-test.mjs` vergleicht unter und über 300 % die
Lehrerkamera und das gerenderte Raumbild vor und nach dem Clipwechsel.
Während die Lehrkraft privat schwenkt, bleibt das Clipbild im Raum stabil.

### Text- und Formformatierung

`canvas-formatting-context.ts` leitet die Palettenanzeige aus Element, Editorselektion
und Ansichtskoordinaten ab. `CanvasSurface.tsx` entscheidet bei jeder Szenenänderung,
welches Objekt die Palette steuert. Die Surface hält die frei gewählte Position,
damit die Textaktionen neben dem Editor der sichtbaren Leiste ausweichen können.
`TextFormattingToolbar.tsx` rendert die Textpalette, ihre Griffe und Untermenüs.
Beim Ziehen und bei Größenänderungen von Canvas oder Leiste begrenzt sie die
Position mit denselben Maßen. Passt die gewählte Position, bleibt sie erhalten.

`useCanvasTextMove.ts` steuert den Griff **Text verschieben** für freien Text.
Die Ziehschwelle wird in Bildschirmpixeln gemessen, der Weg in der Szene mit
dem Zoom beim Anfassen berechnet. Ein Zeigerabbruch verwirft die Vorschau.
Beim Loslassen schließt `commitCanvasGesture` die Bewegung als einen
Undo-Schritt ab. Ein bereits geöffneter Texteditor folgt der Notiz.
Am sichtbaren Griff behält der erste Kontakt den Zug bis zum Loslassen oder
Abbruch. Ein weiterer Kontakt am mitgewanderten Griff kann weder den
Startzustand ersetzen noch den Verlaufsschritt übernehmen.
`checkTwoFingerTextMove` prüft Zwischenposition, Fortsetzung, Endposition
und je ein Undo/Redo am selben Text. Chromium verwendet zwei CDP-Touchkontakte,
WebKit synthetische Pointer-Ereignisse mit getrenntem Loslassen des zweiten
Kontakts. Die Einfingerprüfung deckt Ziehschwelle und Abbruch ab.
Die Prüfung am physischen Smartboard steht aus.

`useCanvasTextFormatting.ts` wendet Formatierungsbefehle auf den nativen Text
oder die markierten Rich-Text-Spannen an. `applyRichTextScene` setzt den bearbeiteten
Text und die Referenz auf seine Rasterdarstellung gemeinsam in die Szene, bevor
die Bildbytes an die Engine gehen. `ShapeFormattingToolbar.tsx` verwaltet die
Formenpalette samt Andocken, Farbe und Füllung. Ihre Position gilt innerhalb
der Stunde auch nach einem Auswahlwechsel.

Der Notizdialog in Lehrer- und Raumansicht verwendet am Host `editedTextNote`
in `text-box-transform.ts`. Die native Textmessung von Excalidraw benötigt
`refreshDimensions` **und** `repairBindings` auf der Messkopie. Der Patch übernimmt
Text und Maße und hält die obere linke Ecke der Textbox auch bei Drehung fest.

Bei der ersten Aufzählung misst `editedTextNote` bereits mit dem Rich-Text-Layout
und dessen hängendem Einzug. Das erhält auch bei zusätzlichem Umbruch den
Schreibanfang auf gedrehtem Papier. `MaterialAnnotationText.tsx` zeichnet
formatierte Notizen in der Annotationsschicht über dem HTML-Material. Lehrer-
und Raumansicht nutzen dafür dieselbe Zeilenberechnung und Zeichenroutine wie
die native Rich-Text-Bildfassung. Die bestehende Textbox bestimmt Trefferfläche,
Drehung und Scrollanker. Der lokale Room-Kanal erhält die Formatierung als
Darstellungsdaten des Textobjekts.

`scripts/room-text-input-browser-test.mjs` vergleicht die sichtbaren Schriftpixel
auf dem deckenden Blatt in beiden Fenstern und prüft das erneute Öffnen,
Weiterschreiben, Scrollen und Zeichnen neben der Notiz.

### Objektauswahl im Kontextmenü der Lehreransicht

`CanvasSurface.tsx` bestimmt den Treffer auf der nativen Zeichenfläche über
die Zeigerposition. Player, dargestellte Textnotizen und bewegliche HTML-Blattränder
liefern ihre Element-ID. `canvas-context-menu-selection.ts` erhält die aktuelle
Szene und Auswahl. Beim Rechtsklick auf eine Notiz gilt dieselbe Materialzuordnung
wie beim einzelnen Ziehen. Der Blattrahmen wählt den Verbund aus Blatt und
gebundenen Notizen. Gehört der Treffer bereits zu einer Mehrfachauswahl,
bleibt diese erhalten. Der Rechtsklick öffnet das Menü. Erst die Wahl von
`Kopieren` schreibt in die Zwischenablage.

`copy-canvas-selection.ts` sammelt die ausgewählten Szenenelemente und ihre
Dateien. Eine Auswahl mit Bild schreibt ausschließlich PNG in die
Systemzwischenablage. `internal-image-clipboard.ts` hält die dazugehörige
bearbeitbare Szene für das interne Einfügen bereit. Andere Auswahlen, darunter
HTML-Blätter mit Notizen, verwenden den serialisierten Szenentext.
Das Öffnen und Schließen, die Menüaktionen und der Tastatur-Kopieranschluss für
Bilder liegen in `useCanvasElementContextMenu.tsx`. Das offene Menü merkt sich
die ausgewählten Objekt-IDs. Eine geänderte Auswahl oder ein verschwundenes
Ziel schließt es. Kopieren und Löschen über das Menü prüfen die Ziele beim
Aufruf erneut. Die native Löschtaste nutzt weiter den Canvas-Verlauf.

Der Canvas-Browsertest kopiert einen zuvor abgewählten YouTube-Player mit
Textnotiz über das Menü und fügt beide aus der simulierten Zwischenablage
wieder ein. Anschließend zieht der Test den eingefügten Player in zwei
Achsen und vergleicht die Positionen beider Player und beider Notizen.

Beim Einfügen eines HTML-Blatts oder YouTube-Players vergibt Excalidraw
für die innere Materialgruppe eine neue ID. Später gebundene Notizen können
die aus der neuen Element-ID abgeleitete Gruppe verwenden.
`getMaterialMoveSelection` in `material-bundle-drag.ts` sammelt die Mitglieder
beider Gruppen. Äußere Benutzergruppen erweitern diese Auswahl nicht.
Rahmenzug und Pfeiltaste verwenden für HTML dieselbe Funktion. Der Browsertest
prüft beide Eingaben an der Kopie und vergleicht jeweils die Positionen beider
Blätter und beider Notizen.

`materialAnnotationGroupIds` in `image-annotation-selection.ts` bestimmt die
Gruppen für Bewegung und HTML-Projektion. Die Projektion führt ihre Mitglieder
in Szenenreihenfolge zusammen. Eine kopierte Notiz darf ihren gespeicherten
Scrollversatz vom Quellblatt übernehmen, wenn sie zur inneren Gruppe der Kopie
gehört. Der aktuelle Scrollstand kommt aus dem jeweiligen Blattfenster.
Der Browsertest vergleicht die Notiz mit einer Textzeile im Iframe vor und nach
dem unabhängigen Scrollen der Kopie.
Für das einzelne Verschieben startet `CanvasSurface.tsx` dieselbe Geste über
die native Zeichenfläche und die dargestellte HTML-Notiz. `useAnnotationMove.ts`
misst die Ziehschwelle in CSS-Pixeln des Zeigers und berechnet die Bewegung in
Szenenkoordinaten. Beim Zeigerabbruch stellt es Position, Gruppe und Scrollanker
des Ausgangselements wieder her. Solange eine Annotation oder der Griff
**Text verschieben** gezogen wird, fängt die Canvas-Oberfläche weitere
Pointerdowns vor Auswahl und Pointer-Capture ab. Der erste Kontakt schließt
die Geste mit einem Undo-Schritt ab oder bricht sie ab. Der Browsertest misst
den sichtbaren Weg der kopierten Notiz bei 50 % und 200 % Canvaszoom und prüft
Auswahl, Abbruch und Undo/Redo mit einem zweiten Kontakt.
Beim einzelnen Ziehen ermittelt `findAnnotationBinding` in `annotation-move.ts`
das zugehörige Material über dieselben Gruppen. Darstellung und Bewegung lesen
den gespeicherten Scrollanker mit `annotationScrollAnchor`. Beim Ziehen wird
die sichtbare Startposition auf den aktuellen Scrollstand der Kopie umgerechnet.
Der Browsertest misst die vier sichtbaren Positionen während der Bewegung und
nach dem Loslassen.

## Lehrertafel bei verzögerten Aktionen (16. Dezember 2026)

- Entscheidet sich die Lehrkraft bei einem Konflikt für den lokalen Entwurf,
  bleibt der Auftrag zur Sicherung der bisherigen Archivfassung bis zur
  ersten bestätigten Speicherung im lokalen Entwurf erhalten. Das gilt auch
  nach einem fehlgeschlagenen Schreibversuch und erneutem Laden.
  `test:hardening-browser` prüft die tatsächliche Kopie in `.history/board`.
- Beim Ablegen einer Datei gilt der Punkt auf der Tafel zum Beginn des
  Imports. Verschieben oder Zoomen während der Übertragung verschiebt das
  Ziel nicht. Ohne vorgegebenen Punkt bleibt die automatische Platzierung erhalten.
- Escape schließt zuerst den geöffneten Rücksetzdialog. Ein weiterer
  Tastendruck beendet den Materialfokus. Materialaktionen berücksichtigen
  die ausgewählten Objekte und aktiven Gruppen gemeinsam.
- Das Loslassen der linken Maustaste beendet den Strich auch bei weiter
  gedrücktem Mausrad. Die weitere Bewegung verlängert den Strich nicht.
- Beim Radieren bleibt die Tafel bis zum Loslassen für Änderungen aus Room
  und durch den Agenten belegt. Room stellt Aktionen in die bestehende
  Warteschlange. Ein ausgewählter Radierer allein blockiert die Tafel nicht.
- Ein Doppelklick öffnet gesperrte Texte und Materialnotizen nicht zur
  Bearbeitung. Bei Beschriftungen gilt die Sperre von Text oder Form.
- Beim Verschieben einer abgedeckten Kopie bleiben übernommene und später
  ergänzte Notizen am Material. Rückgängig und Wiederholen bewegen sie gemeinsam.

## Bestandsaufnahme von CanvasSurface in Dateireihenfolge

Stand 01.12.2026. Persönliche und öffentliche Arbeitsquelle wurden direkt verglichen. Die [Komponente](../../prototypes/surface-shell-a-b/src/canvas/CanvasSurface.tsx) ist in beiden bytegleich (2.773 Zeilen, Git-unabhängige SHA-1-Prüfsumme `a989218288b6091b8fb69000eecabdde5cdbd4ff`). Deshalb gilt dieselbe Reihenfolge für beide Varianten. Die Zeilen beziehen sich auf diesen Stand. Nach Änderungen den benannten Einstieg verwenden und die Bereiche aktualisieren.

**Konsolidiert** kennzeichnet die in den Paketen 2–5 zusammengeführten oder korrigierten Pfade. **Bleibt** ist die Entscheidung nach dem Review. Die letzte Spalte unterscheidet Codeprüfung und belegte Browserabläufe. Die Klassifikation bezieht sich auf diesen Durchgang.

| Nr. | Zeilen | Abschnitt | Stand in beiden Varianten | Beleg oder nächster Prüfschritt |
|---:|---:|---|---|---|
| 01 | 1–251 | Importe, CanvasSurfaceProps, lokale Typen und Konstanten | Bleibt | Einstieg und Schnittstellen kartiert. Abhängigkeiten jeweils mit ihrem Verbraucher prüfen. |
| 02 | 252–284 | Tastaturbefehle an den Editor weiterleiten | Bleibt | Tastatur-Undo/Redo im aktiven Notizeditor sowie CanvasPort-Undo/Redo beim Objektzug in Chromium und WebKit geprüft. |
| 03 | 285–308 | Textposition beim Doppelklick und Medientyp | Bleibt | Paket 1. Die geometrische Trefferprüfung liegt jetzt in `canvas-hit-test.ts`. Der Browserfall prüft den gedrehten Strich über einem Blatt und einen Klick daneben. |
| 04 | 309–400 | Wiederherstellungsdialog, Stunden-Refs, Engine und Anschluss der Gesten | Bleibt | App bindet die Komponente an die Stunden-ID. Port und Gesten-Refs gehören zur jeweiligen Instanz. Stundenwechsel und Wiederherstellung im Speicherprüflauf. |
| 05 | 401–446 | Timer-Laufzeit, Ton und Sperre während einer Bearbeitung | Bleibt | Codeprüfung. Timer liest dieselben aktiven Gesten wie der Port und gibt die Laufzeit beim Abbau frei. Timerlaufzeit bleibt bei der bestehenden Instanz. |
| 06 | 447–527 | Projektions- und Editorzustände, Textauswahl, Hintergrundfarbe und Stiftstart | Bleibt | Die Editorzustände bedienen sowohl die Szene als auch die Darstellung. Stiftfarbe und Wechsel zur Texteingabe sind in den Canvas- und Room-Abläufen abgedeckt. |
| 07 | 528–595 | Stundenstart, Snapshot speichern, Anschluss der HTML-Zustandssteuerung | Konsolidiert | `useInteractiveHtmlSession` übernimmt gespeicherte Zustände und steuert Merken, Reset und die Zahl ungesicherter Blattinstanzen. Der Snapshot bleibt beim bestehenden Speicherpfad. |
| 08 | 596–737 | Rich-Text-Vorschau und Beginn von handleChange | Bleibt | Codeprüfung. Rich-Text-Handoff, Szenenbereinigung und Geometrienormalisierung bleiben wegen ihrer Reihenfolge im Engine-Callback. Textdarstellung und Editorwechsel sind im Browser abgedeckt. |
| 09 | 738–802 | handleChange: neue Elemente, Medienrahmen, Schatten, Abdeckungen, Materialverwendung und Zoom | Konsolidiert | collectCanvasMediaFrames in canvas-media-frames.ts sammelt die vier Projektionen. Den Annotationsindex benötigen ausschließlich HTML und Apps. Reihenfolge und Rendervergleiche bleiben erhalten. |
| 10 | 803–832 | handleChange: Snapshot vergleichen und Autosave planen | Bleibt | Viewport und Szenenversion lösen die Snapshotbildung aus. Clip- und Speicherprüfungen decken Reload und konkurrierende Archivstände ab. |
| 11 | 833–935 | handleChange: Auswahl, Markerbereinigung, Textfarbe und Formatierkontext | Bleibt | `canvas-formatting-context.ts` bestimmt mit `isFormattableText`, ob ein ausgewählter oder bearbeiteter Text Formatierungsaktionen erhält. `useCanvasTextFormatting.ts` prüft dieselbe Regel vor dem Schreiben am aktuellen Szenenelement. Der [Lehreransicht-Test](../../scripts/canvas-formatting-browser-test.mjs) vergleicht gesperrten und entsperrten Freitext im gespeicherten Stundenstand und sperrt den Text bei gedrücktem Farbfeld per Tastenkürzel. |
| 12 | 936–1029 | handleChange: Schnellaktionen, Zuschnitt-, Abdeckungs- und Fokusrahmen | Konsolidiert | Fokuswechsel aus einer ausgewählten Videogruppe auf ein Bild entfernt alte Gruppenaktionen. Fokusrahmen werden für direkte Auswahl und Szenenänderung gleich berechnet. |
| 13 | 1030–1107 | handleChange: Abdeckungen reparieren, Annotationen binden, einmalige Werkzeugwahl abschließen | Bleibt | Reparaturen bleiben hinter der Bearbeitungssperre. Browsersuite prüft Abdeckungs-Undo, kopierte Blattbindung und einfachen Werkzeugwechsel. |
| 14 | 1108–1171 | Radierertreffer, Hover und Materialfokus | Konsolidiert | Archivliste, Fokusrahmen und Gruppenaktionen beim Wechsel geprüft. Escape beendet den Fokus. Bei Hover gilt das überfahrene Bild bis zum Verlassen der Fläche. Dann gelten wieder die Auswahl und ihr Abdeckungsrahmen. checkImageActionsAfterLeaving prüft die tatsächlichen Ziel-IDs. |
| 15 | 1172–1181 | Druckanbindung, Fehlermeldung, temporäres Verschieben mit Leertaste | Konsolidiert | useCanvasPan verwaltet die Leertaste, den Handcursor und den Kamerazug aus einem Iframe. Der Browserfall prüft Leertaste mit anschließendem Fokusverlust. |
| 16 | 1182–1361 | Pointerdown auf der Zeichenfläche und Vorrang der Gesten | Bleibt | Die Priorität zwischen eigenem Griff, Werkzeug und Engine bleibt am gemeinsamen Ereigniseingang. Browserfälle für Drehung, Texteingabe und Abdeckung. |
| 17 | 1362–1388 | Rechtsklick auf Zeichenfläche und projiziertem Material | Bleibt | Kontextmenüziel, bestehende Mehrfachauswahl, Kopieren, Löschen, Undo und Schließen nach Auswahlwechsel. Browserfall checkContextMenuTargets und Abschnitt „Objektauswahl im Kontextmenü“. |
| 18 | 1389–1471 | Projizierte Annotation ziehen, Backspace zuordnen und aktiven Player verlassen | Bleibt | Browserfälle für Backspace-Kontext und Gesten sind getrennt zu lesen. Der Löschhandler schützt Texteingaben per Ziel- und Editorprüfung. Ziehen der einzelnen Notiz im Browser belegt. |
| 19 | 1472–1564 | Zoom-Modifikator, Mausrad, HTML-Scrollversatz und Verschieben aus dem Iframe | Konsolidiert | HTML-Scrollen und Room-Kamera bleiben getrennt. useCanvasPan verarbeitet die Kamerazüge aus HTML. Clipwechsel und unabhängiges Scrollen im Browser geprüft. |
| 20 | 1565–1603 | Pfeiltasten für Materialgruppen und einzelne Annotationen | Bleibt | Der Tastaturpfad teilt Gruppenauflösung und Versatz mit der Geste. Gesperrte Ziele und Texteingabe werden vor der Bewegung geprüft. |
| 21 | 1604–1827 | Doppelklick, Texteintritt, Linkklick und Fokus mit Escape verlassen | Konsolidiert | `resolveCanvasDoubleClick` in `canvas-double-click.ts` entscheidet vor Werkzeugwechsel und Editoreinstieg über Objektwahl, Bearbeitung und leere Fläche. Bei aktivem Laser wählt ein Doppelklick Freitext oder die bestehende Gruppe der Blattnotiz. Die Browserprüfung deckt angehefteten und mit Y gehaltenen Laser ab. Doppelklick auf den Textabsatz, Hand-/Auswahlmodus in Room sowie Escape beim Materialfokus im Browser geprüft. Links benutzen den bestehenden Öffnungsadapter. |
| 22 | 1828–1876 | Editor vermessen, Textaktionen und Werkzeugbefehle anbinden | Bleibt | Größenbeobachter lösen sich beim Editorwechsel. Verkleinern der Palette, Editieren und anschließende Farbwahl im Browser geprüft. |
| 23 | 1877–1980 | CanvasPort erzeugen, Agentenbefehle, Bearbeitungssperren und Auswahldrehung | Bleibt | Codeprüfung. Port-Identität wird erst beim React-Commit veröffentlicht. Busy- und Auswahlrotation benötigen die aktuelle Engine-Szene. Beide bleiben am Port. |
| 24 | 1981–2053 | CanvasPort: Platzieren, Archivbereinigung, Verlauf, Kamera, Fokus, Entwurf und Portübergabe | Konsolidiert | Entwurfssicherung vergleicht nach dem asynchronen Schreiben auch den aktuellen Viewport. Regression simuliert eine Kamerabewegung während der IndexedDB-Transaktion. |
| 25 | 2054–2143 | Schriften laden, Theme und Schatten abgleichen, Werkzeug synchronisieren, Speicher-Timer aufräumen | Bleibt | Die Szenen- und Theme-Effekte haben verschiedene Auslöser. Werkzeugwechsel und Themewechsel im Browser geprüft. Härtungsfixture nutzt den lokalen Schriftadapter. |
| 26 | 2144–2184 | Platz für Textpalette und Schnellaktionen berechnen | Bleibt | Aktive Palette, Editorgrenzen und Haupttoolbar bestimmen die Platzierung. Größenwechsel und erreichbare Farbauswahl im Browser geprüft. |
| 27 | 2185–2294 | JSX: Dialoge, Eingabe, Seitenrahmen, Laser, Clips, Engine, Texteditor und Timer | Bleibt | Eingabepriorität und Reihenfolge der Ebenen bleiben am gemeinsamen Renderpunkt. Clip-/Room-Wechsel und Textübernahme im Browser geprüft. |
| 28 | 2295–2387 | JSX: Medien, Schatten, Fokus, Abdeckungsgriffe und Formatleisten | Bleibt | Medienrahmen entstehen im Projektionsmodul. Fokus, Teilabdeckung, gemeinsamer Zweifingerzug und Palettenbedienung im Browser geprüft. |
| 29 | 2388–2464 | JSX: Statusmeldungen, Textaktionen und Abdeckung für Canvasobjekte | Bleibt | Codeprüfung. Fehler-, Druckstatus und Textaktionen beziehen ihre Werte vom jeweiligen Adapter. Abdeckung und Textpalette in der Canvas-Suite. |
| 30 | 2465–2615 | JSX: HTML-Schnellaktionen und Bestätigung zum Zurücksetzen | Bleibt | Merken und Reset sind mit zwei Exemplaren desselben Materials in Chromium und WebKit geprüft. Der [Lehreransicht-Test](../../scripts/html-state-browser-test.mjs) prüft Entf, Enter auf Abbrechen, Escape, den bestätigten Reset und Löschen nach dem Schließen. `App.tsx` lässt die Werkzeugwahl bei geöffnetem Reset-Dialog aus. Der Test vergleicht die fünf Werkzeugkürzel im Dialog und auf der Fläche sowie die gespeicherten Striche nach Auswahlzug und Stiftzug. Drucken, Freigabe und Präsentieren besitzen eigene Fähigkeiten und Ziele. Die konkreten Schaltflächen bleiben zusammen. Physischer Druck gehört zur Geräteabnahme. |
| 31 | 2616–2773 | JSX: Video-, App- und Bildaktionen sowie Abschluss der Komponente | Bleibt | Archivfokus entfernt veraltete Videoaktionen. Video-Abdeckungsgriff, Bildzuschnitt und Bildbearbeitung im Browser geprüft. |

Alle 31 Abschnitte wurden gesichtet. Einträge mit reiner Codeprüfung sind weiterhin offen für gezielte Ablaufprüfungen. Die Tests verwenden isolierte Archive. Reale Stifteingabe, Mehrfingerbedienung am Smartboard und physischer Druck bleiben Geräteprüfungen. Für einen erneuten Umbau sind ein konkreter Befund oder eine neue Produktanforderung der Einstieg.

Die Browserbelege dieser Refactoring-Reihe stehen insbesondere in der [Canvas-Browsersuite](../../scripts/canvas-formatting-browser-test.mjs) und den Fachabschnitten dieses Dokuments. Simulierte Zeiger- und Touchereignisse belegen das Verhalten im Browser. Eine Geräteabnahme am Smartboard ist gesondert zu vermerken.

### Room-Vollprojektion und Lehrerstift · 1. Dezember 2026

Während einer laufenden Lehrerstiftgeste bleibt eine angeforderte Vollprojektion bis zum Abschluss oder Abbruch vorgemerkt. Ein anzeigebereites Room-Fenster erhält die einzelnen Punktänderungen über den Ink-Kanal. Der [Regressionstest](../../prototypes/surface-shell-a-b/src/live/room-media-presentation.test.ts) prüft Retry, bereits vorgemerkte und bereits laufende Projektion. In jedem Fall bleibt während der Geste der erste bestätigte Vollframe stehen. Der zweite enthält den endgültigen Strich oder nach Abbruch nur die übrige Szene. Der bestehende Public-Host bestand alle Fälle bereits vor dem Abgleich. In Chromium und WebKit empfing das Room-Fenster in einer synthetischen Teststunde die Stiftvorschau und anschließend den fertigen Strich. Die physische Stifteingabe bleibt eine Geräteprüfung.

### Empfang der YouTube-Playerbefehle · 1. Dezember 2026

Nach dem Pausenklick kann die Lehrer-Schaltfläche bereits „Video abspielen oder verschieben“ anzeigen, während der simulierte Anbieter erst Play empfangen hat. Der [Canvas-Browsertest](../../scripts/canvas-formatting-browser-test.mjs) wartet bis zu drei Sekunden auf die exakte empfangene Folge `playVideo`, `pauseVideo`. Ziehen ohne Play, direkte Iframe-Bedienung sowie Undo/Redo für Player und Notiz sind weiterhin separat geprüft. Der kontrollierte Chromium-Versuch mit verzögerter Zustellung bestand. Fehlende, doppelte und vertauschte Befehle lösten den erwarteten Fehler aus. Die vollständige Public-Suite bestand dreimal in Chromium und zweimal in WebKit, jeweils mit synthetischer Stunde und lokal simuliertem Anbieter.

### Öffentlicher Quellabgleich

Der Themenbranch baut auf Public-Main `d73bdb962a46` auf. 61 Canvas-Dateien stammen aus dem abgeglichenen öffentlichen Export und Entwicklungscheckout. Die gemeinsame Zoomgrenze in der Lehrerleiste, die Room-Rückkehrkamera und die Browser-Fixtures ergänzen diesen Satz. Der Public-Host enthielt den Schutz der vorgemerkten Vollprojektion bereits. Die Regression prüft ihn bei Abschluss und Abbruch. Physische Stiftlatenz, Palm Rejection und Mehrfingerbedienung am Smartboard sind separat auf Hardware zu prüfen.
