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

Ein modaler Speicherzustand beendet Textfokus und sperrt neue Lehrereingaben. Room
wird vor dem letzten Snapshot beendet, damit vorne keine neuen Eingaben eintreffen.
Unspeicherbar geschaltete HTML-Eingaben behalten ihre bewusste Verwerfbestätigung.
Nur das passende positive ACK erlaubt Exit; veraltete/zweite ACKs gelten nicht.
Fehler oder30-Sekunden-Timeout lassen die App offen. Ein bereits beendetes Room-
Fenster startet dabei nicht automatisch erneut. Der lokale Dienst endet erst mit
wirklichem Exit, nicht schon bei `ExitRequested`.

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
- Remote liest die bestehende `/api/live/config`-Auskunft beim Öffnen der Regie.
  Fehlende Einrichtung deaktiviert Remote; Fehler lassen sich erneut prüfen.
  Ein vorhandener berechtigter Sitzungsstand und Room bleiben unabhängig bedienbar.
- Capture, Remote, lokale Modelle, direkte KI und offizieller Updatekanal sind in
  der [README-Matrix](../../README.md#lokaler-kern-und-optionale-dienste) getrennt.
  Keine Ersatzserver-URLs, private Konfigurationskopien oder neue Credentialablage.
  Der separate Lerndeck-Anbieter und ein externer Codex-/MCP-Pluginserver werden
  durch dieses Repository nicht mitimplementiert.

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

Die Lehreransicht verwendet die bisherigen Schlüssel für Präferenzen, Titel und Katalog. Bei abgewiesenem Cachezugriff bleiben Änderungen im Fenster verfügbar. Der Archivschreibauftrag läuft weiter. Ein nur im RAM verfügbarer Katalog markiert die Sitzung bis zum Archiv-ACK als ausstehend. Ein älterer ACK darf eine neuere Revision nicht bestätigen. Fallen Cache und Archiv aus, zeigt die Lehreransicht den Speicherfehler. Ein hartes Prozessende kann den flüchtigen Entwurf verlieren.

Die Archivtests prüfen die Wiederaufnahme einschließlich Historie und Konflikt. Die Browser-Härtung prüft volle oder gesperrte lokale Ablage, fehlgeschlagenen Archivcommit und erfolgreichen Folgeschreibvorgang mit Reload in Chromium und WebKit.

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

### Kamera der Lehrerfläche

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
des Ausgangselements wieder her. Der Browsertest misst den sichtbaren Weg der
kopierten Notiz bei 50 % und 200 % Canvaszoom.
Beim einzelnen Ziehen ermittelt `findAnnotationBinding` in `annotation-move.ts`
das zugehörige Material über dieselben Gruppen. Darstellung und Bewegung lesen
den gespeicherten Scrollanker mit `annotationScrollAnchor`. Beim Ziehen wird
die sichtbare Startposition auf den aktuellen Scrollstand der Kopie umgerechnet.
Der Browsertest misst die vier sichtbaren Positionen während der Bewegung und
nach dem Loslassen.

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
| 30 | 2465–2615 | JSX: HTML-Schnellaktionen und Bestätigung zum Zurücksetzen | Bleibt | Merken und Reset sind mit zwei Exemplaren desselben Materials in Chromium und WebKit geprüft. Der [Lehreransicht-Test](../../scripts/html-state-browser-test.mjs) prüft Entf im Reset-Dialog, Abbrechen, Escape, den bestätigten Reset und Löschen nach dem Schließen. Drucken, Freigabe und Präsentieren besitzen eigene Fähigkeiten und Ziele. Die konkreten Schaltflächen bleiben zusammen. Physischer Druck gehört zur Geräteabnahme. |
| 31 | 2616–2773 | JSX: Video-, App- und Bildaktionen sowie Abschluss der Komponente | Bleibt | Archivfokus entfernt veraltete Videoaktionen. Video-Abdeckungsgriff, Bildzuschnitt und Bildbearbeitung im Browser geprüft. |

Alle 31 Abschnitte wurden gesichtet. Einträge mit reiner Codeprüfung sind weiterhin offen für gezielte Ablaufprüfungen. Die Tests verwenden isolierte Archive. Reale Stifteingabe, Mehrfingerbedienung am Smartboard und physischer Druck bleiben Geräteprüfungen. Für einen erneuten Umbau sind ein konkreter Befund oder eine neue Produktanforderung der Einstieg.

Die Browserbelege dieser Refactoring-Reihe stehen insbesondere in der [Canvas-Browsersuite](../../scripts/canvas-formatting-browser-test.mjs) und den Fachabschnitten dieses Dokuments. Simulierte Zeiger- und Touchereignisse belegen das Verhalten im Browser. Eine Geräteabnahme am Smartboard ist gesondert zu vermerken.

### Room-Vollprojektion und Lehrerstift · 1. Dezember 2026

Während einer laufenden Lehrerstiftgeste bleibt eine angeforderte Vollprojektion bis zum Abschluss oder Abbruch vorgemerkt. Ein anzeigebereites Room-Fenster erhält die einzelnen Punktänderungen über den Ink-Kanal. Der [Regressionstest](../../prototypes/surface-shell-a-b/src/live/room-media-presentation.test.ts) prüft Retry, bereits vorgemerkte und bereits laufende Projektion. In jedem Fall bleibt während der Geste der erste bestätigte Vollframe stehen. Der zweite enthält den endgültigen Strich oder nach Abbruch nur die übrige Szene. Der bestehende Public-Host bestand alle Fälle bereits vor dem Abgleich. In Chromium und WebKit empfing das Room-Fenster in einer synthetischen Teststunde die Stiftvorschau und anschließend den fertigen Strich. Die physische Stifteingabe bleibt eine Geräteprüfung.

### Empfang der YouTube-Playerbefehle · 1. Dezember 2026

Nach dem Pausenklick kann die Lehrer-Schaltfläche bereits „Video abspielen oder verschieben“ anzeigen, während der simulierte Anbieter erst Play empfangen hat. Der [Canvas-Browsertest](../../scripts/canvas-formatting-browser-test.mjs) wartet bis zu drei Sekunden auf die exakte empfangene Folge `playVideo`, `pauseVideo`. Ziehen ohne Play, direkte Iframe-Bedienung sowie Undo/Redo für Player und Notiz sind weiterhin separat geprüft. Der kontrollierte Chromium-Versuch mit verzögerter Zustellung bestand. Fehlende, doppelte und vertauschte Befehle lösten den erwarteten Fehler aus. Die vollständige Public-Suite bestand dreimal in Chromium und zweimal in WebKit, jeweils mit synthetischer Stunde und lokal simuliertem Anbieter.

### Öffentlicher Quellabgleich

Der Themenbranch baut auf Public-Main `d73bdb962a46` auf. 61 Canvas-Dateien stammen aus dem abgeglichenen öffentlichen Export und Entwicklungscheckout. Die gemeinsame Zoomgrenze in der Lehrerleiste, die Room-Rückkehrkamera und die Browser-Fixtures ergänzen diesen Satz. Der Public-Host enthielt den Schutz der vorgemerkten Vollprojektion bereits. Die Regression prüft ihn bei Abschluss und Abbruch. Physische Stiftlatenz, Palm Rejection und Mehrfingerbedienung am Smartboard sind separat auf Hardware zu prüfen.
