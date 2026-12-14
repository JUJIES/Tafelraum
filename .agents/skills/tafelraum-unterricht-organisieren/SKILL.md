---
name: tafelraum-unterricht-organisieren
description: "Find or create Tafelraum lessons and manage their archived materials from any chat. Use for requests such as add this worksheet to lesson XYZ, füge hinzu, open that lesson, or organize its materials; also resolve the target before requested canvas preparation. Does not author worksheets or replace their existing validation pipeline."
---

# Unterricht organisieren

Verbinde den Auftrag mit der richtigen Tafelraum-Stunde. Ein Chat ist eine
Kontextquelle, keine feste Klassen-, Reihen- oder Stundenbindung. Materialquelle
und Zielstunde dürfen aus unterschiedlichen Zusammenhängen stammen.

## Einstieg und Ziel

Im integrierten Assistenten liefern der sichtbare Katalog und
`archive_request` die verfügbaren Stunden, Materialien und bestätigten
Zustände. Die laufende Lehrer-App bestimmt das aktive Archiv. Für den
externen Zugang gelten die [CLI-Anleitung und Arbeitsphasen](../../../docs/implementation/47_TEACHING_AGENT.md).
Vor direkten produktiven Dateiänderungen gelten die Sicherungsregeln in
[AGENTS.md](../../../AGENTS.md).

1. Eine im aktuellen Auftrag genannte Zielstunde hat Vorrang. Sonst ein im
   Gespräch eindeutig festgelegtes Ziel übernehmen, auch bei „füg hinzu“ oder
   „bereite jetzt den Canvas vor“. Ein Reihenchat allein bezeichnet keine Stunde.
   Die offene App-Stunde ist nur dann Ziel, wenn der Nutzer darauf Bezug nimmt
   oder die Zuordnung im Gespräch eindeutig ist. Sie ersetzt kein genanntes Ziel.
2. Eine bekannte Stunde kann direkt mit `resolve` geprüft werden. Zur Suche
   bietet `find` Titel, Klasse, Fach und Reihe an. Die Antwort enthält
   stabile IDs und den vollständigen Pfad Klasse → Fach → Reihe → Stunde.
   Für Folgebefehle die bestätigte ID benutzen; bei ausdrücklicher Zieländerung
   neu auflösen. Keine dauerhafte Chatzuordnungsdatei anlegen.
3. Bei mehreren Treffern nur die fehlende Unterscheidung erfragen und konkrete
   Kandidaten mit Klasse/Reihe nennen. Eine unbekannte Stunde nicht ohne Auftrag
   neu anlegen. Bei einer klaren Zuordnung keine zusätzliche Bestätigung verlangen.
4. Unabhängig davon das gemeinte Material bestimmen: zuletzt besprochene/geprüfte
   Fassung oder ausdrücklich genannte Datei. Nicht den ganzen Ausgabeordner
   importieren. Bei mehreren plausiblen Fassungen nur diese Auswahl klären.

## Autorisierten Schritt ausführen

Bei einer beauftragten Übernahme die passende geprüfte Materialfassung
verwenden. Organisation und Materialentwicklung können unabhängig beginnen.

- **Erstellen/überarbeiten:** allein ein Materialauftrag; weiterhin im
  Ausgabebereich arbeiten. Keine automatische Stunde, Archivierung oder Platzierung.
- **„Füg hinzu“ / „ins Materialarchiv“:** bei eindeutigem Gesprächsbezug gültiger
  Archivauftrag. Die Lehrkraft muss Klasse/Stunde und Freigabe nicht wiederholen.
  Bereits erteilte Aufträge bleiben gültig; mehrere Schritte dürfen gemeinsam
  beauftragt sein. Keine künstlichen Bestätigungspausen dazwischen.
- **Stunde anlegen:** `create` mit eindeutig aufgelöster vorhandener Reihe und
  Titel. Datum nur bei bekanntem Termin. Der bestehende Anlagepfad erkennt
  gleichen Titel/Termin; kein ungefragtes Duplikat.
- **Datei/Link hinzufügen:** `import` bzw. `link` mit Ziel-ID. Upload ist additiv
  und nutzt den normalen Materialimport. Er verändert keinen Canvas.
- **HTML hinzufügen:** `install-html --mode worksheet` für ABs/Hybridmaterial;
  nutzt unverändert den vorhandenen Installer mit `require-print`. `digital`
  nur für digitale Tools oder eine ausdrückliche rein digitale Fassung. Keine
  Umdeklaration, um Prüfungen zu umgehen. Die tatsächliche Druckabnahme bleibt
  separat verbindlich. Geänderte bestehende Pakete werden nicht überschrieben.
- **Benennen/sortieren:** `rename` braucht den aktuellen Namen und `order` die
  aktuelle vollständige Pfadliste. `materials` liefert diese bei Bedarf. Vorhandene
  Konfliktprüfung erhalten. Löschen, Verschieben, Duplizieren und Paketupdates
  gehören noch nicht zum neuen Befehlsumfang; nicht über Dateimanipulation emulieren.

Vor produktiven Änderungen die bestehenden Sicherungsregeln in `AGENTS.md`
beachten. Reine Code-/Prüfarbeit und additive neue Materialdateien benötigen
kein Vollbackup; bestehende produktive Katalog-/Materialänderungen entsprechend
der dortigen Regel sichern. Dieser Skill führt keine neue Bestätigungspflicht ein.

## Sichtbare Arbeitsphase in Tafelraum

Der integrierte Assistent kann ohne Arbeitsphase entwerfen und prüfen.
Die Produktwerkzeuge führen die Arbeitsphase für beauftragte Schreibschritte. Prüfe deren bestätigte Ergebnisse. Eine fehlende
Fortschrittsanzeige ist kein Grund, bestätigte Schritte zu wiederholen.
Beim externen CLI-Zugang gelten [Start, Heartbeat und Abschluss](../../../docs/implementation/47_TEACHING_AGENT.md#continuous-lesson-preparation-local-development).

## Nur die Gestaltung eines Arbeitsblatts korrigieren

Bei gemeinsamen A4-Seiten mit eigener CSS-Datei zuerst Paket und Ziel prüfen.
Mit `style-status` die Revision lesen, das Paket exportieren und die vollständige
geänderte CSS-Datei an der Kopie prüfen. Bei `archive_request` übernimmt
`update-style` mit `lesson`, `path`, `name`, `revision` und `css` nur die Gestaltung.
Für `restore-style` die aktuelle Revision und den gewünschten früheren Hash als
`restore` angeben. Bei Konflikten neu lesen. Keine zweite Platzierung anlegen.

## Canvas und Präsentation

Für eine beauftragte Canvasvorbereitung müssen Zielstunde, Materialbestand und
Tafelzustand ausreichend geklärt sein. Der Canvas-Skill bietet bei Bedarf
Details zu Objekten, Clips und Speicherung. Vorhandene Platzierungen prüfen,
statt Materialien erneut zu platzieren. Die Lernhandlung bestimmt Anordnung und
Clipfolge; Lösungen nicht ungefragt in eine Schüler-Präsentationsfolge aufnehmen.

Der Organisationsanschluss bestätigt den geladenen Zielcanvas. Er beendet keine
laufende Präsentation und verwirft keine ungespeicherten HTML-Eingaben. Wenn die
App deshalb einen Wechsel ablehnt, den konkreten Zustand erklären; Archivarbeit
an der anderen Stunde kann unabhängig fortgesetzt werden. Präsentationsstart
ist kein Bestandteil der Vorbereitung.

## Abschluss und Fehler

`materials` bestätigt Bestand und Zuordnung. Eine Importantwort mit
`persisted:true` und `view.refreshed:false` bedeutet: archiviert, aber die offene
Liste nicht aktualisiert. Nur `refresh` wiederholen, nicht den Import.
Bei unbestätigten Aufträgen zuerst den aktuellen Zustand prüfen. Beim externen
Zugang zusätzlich `job` mit derselben Sitzung und Request-ID abfragen.

Kurz berichten, was erreicht wurde, einschließlich Zielpfad. Archiviert, Canvas
vorbereitet und tatsächlich präsentiert sind unterschiedliche Zustände. Eine
geplante Stunde nicht als gehalten dokumentieren. Nur bei fachlicher Ablaufänderung
einen vorhandenen, für diesen Unterricht vereinbarten Reihenspiegel/Stundenstand
aktualisieren. Ein frisches Archiv braucht keine privaten Regeln, Fallkarten oder
Spiegeldateien; dafür den gemeinsamen Unterrichtsworkflow lesen. Kein zweites Planungsmodell.
