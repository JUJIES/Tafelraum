---
name: tafelraum-canvas-vorbereiten
description: "Prepare or revise a concrete Tafelraum lesson canvas: arrange archived materials, add native text and shapes, and configure presentation clips through the local running teacher app. Use for canvas preparation, not worksheet authoring or app development."
---

# Tafelraum-Canvas vorbereiten

Bereite die beauftragte Unterrichtsfläche über die **laufende Lehreransicht** vor.
Der Skill wählt Inhalt und Anordnung; Tafelraum besitzt Objekte, Materialbindungen,
Verlauf und Speicherung. Für den externen Zugang gelten
die [CLI-Befehle im Canvas-Agent-Vertrag](../../../docs/implementation/45_CANVAS_AGENT.md).

## Im integrierten Unterrichtsassistenten

Nutze die angebotenen Tafelwerkzeuge der App. Der Arbeitsmodus begrenzt die Ausführung,
der aktuelle Auftrag bestimmt den Umfang. Bei einer offenen Zielzuordnung
kannst du Materialien privat fertigstellen und die Zuordnung offenlassen.
Eine bekannte Quelle ist kein Schreibziel. Prüfe vor einem Folgeschritt
die bestätigte Revision und verwende bei unklarem Ausgang den aktuellen Stand.

Für die eigene letzte bestätigte Tafeländerung im selben Gespräch steht,
wenn angeboten, `undo_canvas` bereit. Verwende es zur Selbstkorrektur oder
auf Wunsch der Lehrkraft. Ein Konflikt erfordert eine neue Beurteilung.
Versuche niemals, die Rücknahme durch allgemeines Tastatur-Undo zu erzwingen.
Eine zurückgenommene Platzierung lässt das archivierte Material bestehen.

## Ziel und bestätigter Zustand

- Auftrag und Chat bestimmen Lerngruppe, Stunde und Änderungsumfang. Löse eine
  mehrdeutige Zuordnung anhand von Katalog/Hierarchie und dem genannten Kontext
  auf. Private Schülernotizen sind keine Quelle des Agenten-Inspect.
- Im integrierten Assistenten kann die Lehreransicht zu Beginn leer sein.
  Bei „Selbstständig vorbereiten“ mit Archivzugriff für jede andere eindeutig
  beauftragte bestehende Stunde `archive_request` mit `select_target` und der
  ermittelten Stunden-ID verwenden. Einfaches Öffnen dient der Navigation.
  Für Änderungen braucht die gewählte Ansicht eine aktuelle bestätigte Revision.
- Mit `inspect_canvas` (extern `inspect`) die lebenden Objekte, Auswahl, Kamera, Clips, Materialpfade,
  Revision und Speicherstatus lesen. IDs aus dieser Antwort verwenden.
  `erasable` kennzeichnet radierbare Tinte, `removable` frei entfernbare
  Objekte und `annotationTargetIds` die tatsächlich gebundenen Träger.
  Eine Datei auf der Festplatte beschreibt nicht zuverlässig die offene Szene.
- Die Zielstunde kann aus jedem Chat genannt werden. Aktueller ausdrücklicher
  Auftrag vor eindeutigem Gesprächsziel; die offene App-Stunde ersetzt beides
  nicht. Nach einem Wechsel den aktuellen Stand der gewählten Tafel verwenden. „Clippe die Materialien“ beauftragt die passende
  Clipzuordnung, nicht automatisch erneute Platzierung oder Präsentationsstart.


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

Für einen zusammengehörigen Eingriff `edit_canvas` mit der zuletzt gelesenen
`expectedRevision` verwenden. Der Host führt die Arbeitsphase für die Änderung bis zur bestätigten
Speicherung. Eine reine Auswahl ist flüchtig. `persisted: true` bestätigt eine
gespeicherte Änderung. Eine reine Auswahl kann angewendet sein, ohne gespeichert
zu werden. `created` ordnet eigene Schlüsselnamen echten Objekt-IDs zu.
Clips haben eigene Befehle und eine eigene Rücknahme.

Für externe Aufträge beschreibt der
[Canvas-Agent-Vertrag](../../../docs/implementation/45_CANVAS_AGENT.md)
Sitzungsauswahl, Validierung, stabile Request-ID und Statusprüfung.

`select` setzt einmal am Ende des Auftrags genau die angegebenen
`elementIds`. `[]` hebt die Auswahl auf. Für eine reine Auswahl die Kameraoption
weglassen. Für beauftragtes Entfernen `remove` mit `mode: "erase"` für
radierbare Tinte oder `mode: "object"` für freie Objekte verwenden. Nur die
genannten IDs werden entfernt. Für eine entfernbare Materialplatzierung
(`placementRemovable`) gilt `mode: "placement"`. Das Archiv bleibt erhalten.
Für einen Quellwechsel am selben Objekt (`placementReplaceable`) kann
`material` mit `key`, neuem Archivpfad `path` und `replaceElementId` statt
Koordinaten verwendet werden. ID, Geometrie und Ebenenposition bleiben erhalten.
`place_worksheet` unterstützt dafür `replaceElementId` und `expectedRevision`.
Eine zusätzliche Fassung lässt sich ohne Ersatzziel platzieren.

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
Mit erneutem `inspect` die beauftragten Änderungen und den Speicherstatus
prüfen. Bei reiner Auswahl die zurückgegebenen `selectedIds` prüfen.
Tests/Replays nur in einer isolierten Teststunde.
Vorhandene vereinbarte Unterrichtsdokumentation bei einer Ablaufänderung knapp aktualisieren; keine zusätzlichen
Planungsmodelle oder Kopien der Canvasgeometrie in Dokumentation anlegen.

In der persönlichen Mac-App kann `view_canvas` die sichtbare Tafel aufnehmen. Gib für eine Detailprüfung die Objekt-ID aus `inspect_canvas` an. Das Bild belegt die sichtbare Darstellung zum Aufnahmezeitpunkt. Für Änderungen gilt die Live-Revision.
