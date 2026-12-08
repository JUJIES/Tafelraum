---
name: tafelraum-canvas-vorbereiten
description: "Prepare or revise a concrete Tafelraum lesson canvas: arrange archived materials, add native text and shapes, and configure presentation clips through the local running teacher app. Use for canvas preparation, not worksheet authoring or app development."
---

# Tafelraum-Canvas vorbereiten

Bereite die beauftragte Unterrichtsfläche über die **laufende Lehreransicht** vor.
Der Skill wählt Inhalt und Anordnung; Tafelraum besitzt Objekte, Materialbindungen,
Verlauf und Speicherung. Verwende den gemeinsamen Helfer
`scripts/tafelraum-canvas-agent.mjs` aus dem Checkout oder dem mitgelieferten
Agentenpaket. Appadresse und Node-Laufzeit aus dem Startauftrag verwenden; die
Adresse bei jedem Appzugriff als `--url` angeben.

## Im integrierten Unterrichtsassistenten

Nutze die angebotenen Tafelwerkzeuge der App. Die folgenden CLI-Beispiele
beschreiben den externen Zugang. Der Arbeitsmodus begrenzt die Ausführung,
der aktuelle Auftrag bestimmt den Umfang. Bei einer offenen Zielzuordnung
kannst du Materialien privat fertigstellen und die Zuordnung offenlassen.
Eine bekannte Quelle ist kein Schreibziel. Prüfe vor einem Folgeschritt
die bestätigte Revision und verwende bei unklarem Ausgang den aktuellen Stand.

Für die eigene letzte bestätigte Tafeländerung im selben Gespräch steht,
wenn angeboten, `undo_canvas` bereit. Verwende es zur Selbstkorrektur oder
auf Wunsch der Lehrkraft. Ein Konflikt erfordert eine neue Beurteilung.
Versuche niemals, die Rücknahme durch allgemeines Tastatur-Undo zu erzwingen.
Eine zurückgenommene Platzierung lässt das archivierte Material bestehen.

## Ziel und Zustand zuerst bestimmen

- Auftrag und Chat bestimmen Lerngruppe, Stunde und Änderungsumfang. Löse eine
  mehrdeutige Zuordnung anhand von Katalog/Hierarchie und dem genannten Kontext
  auf. Private Schülernotizen sind keine Quelle des Agenten-Inspect. Bei
  inhaltlichen Entscheidungen zusätzlich `tafelraum-unterrichtsmaterial` nutzen.
- `node scripts/tafelraum-canvas-agent.mjs sessions --url "$APP_URL"` zeigt
  die Lehreransichten an der Adresse aus dem Startauftrag. Bei mehreren
  Lehreransichten die passende `--session` wählen. Titel und `lessonId`
  gegen die gewünschte Stunde prüfen.
- Im integrierten Assistenten kann die Lehreransicht zu Beginn leer sein.
  Bei „Selbstständig vorbereiten“ mit Archivzugriff für jede andere eindeutig
  beauftragte bestehende Stunde `archive_request` mit `select_target` und der
  ermittelten Stunden-ID verwenden. Einfaches Öffnen dient der Navigation.
  Erst nach bestätigter Bereitschaft die Tafel neu lesen und bearbeiten.
- Mit `inspect` die lebenden Objekte, Auswahl, Kamera, Clips, Materialpfade,
  Revision und Speicherstatus lesen. IDs aus dieser Antwort verwenden.
  `erasable` kennzeichnet radierbare Tinte, `removable` frei entfernbare
  Objekte und `annotationTargetIds` die tatsächlich gebundenen Träger.
  Eine Datei auf der Festplatte beschreibt nicht zuverlässig die offene Szene.
- Die Zielstunde kann aus jedem Chat genannt werden. Aktueller ausdrücklicher
  Auftrag vor eindeutigem Gesprächsziel; die offene App-Stunde ersetzt beides
  nicht. Für Suche, Anlage und sicheres Öffnen den lokalen Skill
  `tafelraum-unterricht-organisieren` verwenden. Nach einem Wechsel `sessions`
  und `inspect` neu lesen. „Clippe die Materialien“ beauftragt die passende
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

Bei beauftragter Canvasänderung die
[sichtbare Arbeitsphase](../tafelraum-unterricht-organisieren/SKILL.md#sichtbare-arbeitsphase-in-tafelraum)
vor der eigentlichen Vorbereitung starten und bis zur bestätigten Speicherung
führen. Eine bereits gestartete Phase aus der Materialvorbereitung weiterführen.
Eine reine Auswahl bleibt flüchtig und braucht keine Archivarbeitsphase.

1. JSON-Auftrag im Arbeitsordner erstellen. Die zuletzt gelesene
   `expectedRevision` mitsenden. Befehle/Beispiele:
   [Canvas-Agent-Vertrag](../../../docs/implementation/45_CANVAS_AGENT.md).
2. `validate --file <auftrag.json>` prüft das Format lokal.
3. Für das zusammengehörige Paket eine stabile `--request-id` wählen und
   `apply --file <auftrag.json> --session <id> --request-id <id>` ausführen.
   Ein `apply` bündelt native Objektänderungen in einem Undo-Schritt. Clips
   sind eigene Befehle mit der vorhandenen separaten Clip-Rücknahme.
4. `ok: true` und `persisted: true` bestätigen die gespeicherte Änderung.
   Für eine reine Auswahl bestätigen `ok: true, applied: true, selectionOnly: true`
   und `persisted: false` den erfolgreichen Wechsel in der Lehreransicht.
   `created` ordnet eigene Schlüsselnamen echten Objekt-IDs zu. Wiederholungen
   mit derselben requestId und identischem Auftrag erzeugen keine Duplikate.

`select` setzt einmal am Ende des Auftrags genau die angegebenen
`elementIds`. `[]` hebt die Auswahl auf. Für eine reine Auswahl die Kameraoption
weglassen. Für beauftragtes Entfernen `remove` mit `mode: "erase"` für
radierbare Tinte oder `mode: "object"` für freie Objekte verwenden. Nur die
genannten IDs werden entfernt. Materialplatzierungen, gebundene Objekte und
Clipziele bleiben beim Objektlöschen geschützt.

Bei `busy` die laufende Eingabe abwarten, erneut lesen und weiterarbeiten. Bei
veralteter Revision erneut lesen und die beabsichtigte Änderung auf den aktuellen
Stand beziehen. Bei einem speichernden Auftrag mit `applied: true, persisted: false`
das Speicherproblem klären und **nicht erneut hinzufügen**. Bei Zeitüberschreitung
zuerst `job --session <id> --request-id <id>` prüfen; eine verlorene Bestätigung ist
kein Beweis, dass nichts ausgeführt wurde. Keine neue ID als blinden Retry verwenden.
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
