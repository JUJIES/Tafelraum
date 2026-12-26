---
name: tafelraum-canvas-vorbereiten
description: Prepare or edit a Tafelraum lesson canvas (Tafelbild) with archived materials, native text, shapes and presentation clips.
---

# Tafelraum-Canvas vorbereiten

Bereite die beauftragte Unterrichtsfläche über die **laufende Lehreransicht** vor.
Der Skill wählt Inhalt und Anordnung; Tafelraum besitzt Objekte, Materialbindungen,
Verlauf und Speicherung. Für den externen Zugang gelten
die [CLI-Befehle im Canvas-Agent-Vertrag](../../../docs/implementation/45_CANVAS_AGENT.md).

## Im integrierten Unterrichtsassistenten

Auftrag und Arbeitsmodus bestimmen den Umfang. Kläre mehrdeutige Ziele aus
Chat und Archiv. Eine Quelle oder die offene Stunde ist nicht automatisch
das Schreibziel. Ohne klares Ziel können Materialien privat bleiben.

Im Code Mode lassen sich zusammengehörige Schritte in einem Skript ausführen.
Wähle die Aufteilung nach den Entscheidungen, die noch offen sind.

- `tools.sources__archive_request` findet und öffnet Stunden. Bei „Selbstständig
  vorbereiten“ mit Archivzugriff für eine ausdrücklich beauftragte andere
  Bestandsstunde `select_target` mit der ermittelten ID verwenden.
- Nach dem Öffnen kannst du unabhängige Materiallektüre und
  `tools.materials__inspect_canvas({lesson})` zusammen abrufen. Verwende
  die Live-Objekte, IDs, Auswahl, Kamera, Clips und Revision der Zielstunde.
  Private Schülernotizen sind keine Quelle.
- `tools.materials__edit_canvas({lesson, command})` liefert den neuen Stand.
  Bei `!result.isError` und `persisted === true` mit vorhandener
  `commitRevision === state.revision` in `result.structuredContent` dient
  dieser Stand zur Kontrolle und für Folgeschritte im selben Skript.
  Bei Fehler oder unklarem Stand anhalten. Nach einem Sitzungswechsel neu lesen.

Extern gelten `inspect`, Sitzungsauswahl und Statusprüfung im Canvas-Agent-Vertrag.

## Darstellung und Eingriff wählen

Kurze Aufträge, Überschriften, Fragen und gemeinsame Sicherung passen zu nativen
Texten/Formen. Antwortkästen sind beschreibbare Flächen, keine Formularfelder.
Für ein Arbeitsblatt oder eine komplexe Interaktion die vorhandenen Materialskills
verwenden; Materialinstallation und Canvasplatzierung bleiben getrennte Schritte.

Beim Einfügen oder Austauschen eines Arbeitsblatts die vorhandene ausfüllbare
HTML-Fassung als Embed platzieren. Die [verbindliche Canvas-Abnahme](../../../docs/unterricht/00_ARBEITSWEISE_UNTERRICHT.md#verbindliche-canvas-abnahme-für-ausfüllbare-arbeitsblätter)
umfasst die Eingabeprobe im platzierten Embed und die bestätigte Speicherung.

Eine Ergänzung im betroffenen Bereich einpassen; vorhandene Antworten, Ink und
Materialpositionen berücksichtigen. Eine beauftragte Neuordnung darf mehr Fläche
umfassen. Material über seinen gelieferten Archivpfad platzieren, vorhandene
Instanzen über ihre Objekt-ID transformieren. Materialträger bewegen ihre
Annotationen/Abdeckungen gemeinsam. Gesperrte oder noch nicht unterstützte Inhalte
nicht durch rohe Engineobjekte oder neue Kopien ersetzen.

Entscheide Anordnung aus der Lernhandlung: Was wird gemeinsam angesehen, wo wird
gearbeitet und wo gesichert? Entscheidend sind Lesbarkeit und Schreibraum im
**späteren sichtbaren Ausschnitt**, nicht abstrakte Canvas-Schriftgrößen. Nutze
ruhige Abstände, klare Zuordnung von Frage und Antwort sowie passende Clipgrenzen.
Beispiele und Prüffragen bei Bedarf: [references/layout.md](references/layout.md).

## Gezielten Auftrag ausführen

Bündle zusammengehörige Objektänderungen in einem `apply` mit aktueller
`expectedRevision`. `created` ordnet eigene Schlüssel den erzeugten Objekt-IDs
zu. Für einen beauftragten Clip die tatsächlichen Objektgrenzen prüfen.
Ein Clip ist ein eigener Befehl mit eigener Rücknahme. Ein Clipauftrag
beinhaltet weder erneutes Platzieren noch Präsentationsstart.

Für eigene bestätigte Änderungen im selben Gespräch gibt es, wenn angeboten,
`undo_canvas`. Kein allgemeines Tastatur-Undo. Eine entfernte Platzierung
lässt das Archivmaterial bestehen. Für einen Quellwechsel am selben Objekt
erhalten `material` und `place_worksheet` mit `replaceElementId` ID, Geometrie
und Ebenenposition. `annotationTargetIds` benennt gebundene Träger.

Bei `busy` die laufende Eingabe abwarten, erneut lesen und weiterarbeiten. Bei
veralteter Revision erneut lesen und die beabsichtigte Änderung auf den aktuellen
Stand beziehen. Bei einem speichernden Auftrag mit `applied: true, persisted: false`
das Speicherproblem klären und **nicht erneut hinzufügen**. Bei Zeitüberschreitung den aktuellen Zustand prüfen. Beim externen Zugang
zusätzlich den Auftragsstatus für dieselbe Request-ID lesen. Keine neue ID als blinden Retry verwenden.
Bei Sitzungswechsel ist die alte Revision ungültig.

Keine direkten `board/scene.json`- oder Board-PUT-Änderungen als automatischer
Fallback, kein Cache-/Outbox-Reset und kein Appneustart zur Konfliktkaschierung.
Bei notwendigem technischen Recovery den konkreten Zustand separat klären.
Die produktiven Sicherungsregeln in `AGENTS.md` gelten auch für Agentaufträge;
Code-/Testarbeit in getrennten Archiven benötigt kein Produktivvollbackup.

## Ergebnis prüfen

Prüfe den beauftragten Ausschnitt in der App auf vollständige Texte, Kontrast,
freie Antwortflächen und Materialproportionen. Bei Projektion die geplanten
Übergänge in der Schüleransicht durchgehen. Stimmen Clipziele nach Änderungen?
Bleiben Lehrerhinweise und noch verdeckte Lösungen auch an den Rändern privat?
Sind Eingaben und geöffnete Menüs aus der vorgesehenen Entfernung lesbar?
Betroffene Interaktionen im echten UI ausprobieren. Geräte- und Raumtests
als offen kennzeichnen, wenn nur ein Bildschirm zur Verfügung stand.
Vergleiche den bestätigten Stand mit dem Auftrag. Bei fehlendem oder
widersprüchlichem Nachweis erneut inspizieren. Bei reiner Auswahl die
zurückgegebenen `selectedIds` prüfen. Sie ist flüchtig.
Tests/Replays nur in einer isolierten Teststunde.
Vorhandene vereinbarte Unterrichtsdokumentation bei einer Ablaufänderung knapp aktualisieren; keine zusätzlichen
Planungsmodelle oder Kopien der Canvasgeometrie in Dokumentation anlegen.

In der persönlichen Mac-App kann `view_canvas` die sichtbare Tafel aufnehmen. Gib für eine Detailprüfung die Objekt-ID aus `inspect_canvas` an. Das Bild belegt die sichtbare Darstellung zum Aufnahmezeitpunkt. Für Änderungen gilt die Live-Revision.
