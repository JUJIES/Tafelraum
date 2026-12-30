---
name: tafelraum-unterrichtsmaterial
description: Plan lessons and create or revise Tafelraum worksheets, activities, listening tasks and explanations from prompts or source material.
---

# Unterricht und Materialien entwickeln

Entwirf im beschreibbaren Arbeitsbereich. Ein freier Entwurf braucht keine
App-Verbindung. Für eine beauftragte Stundenanlage, Archivierung oder
Platzierung muss das Ziel bei der Ausführung eindeutig und autorisiert sein.
Quelle und Ziel dürfen verschieden sein.

## Woran sollen die Lernenden arbeiten?

Erschließe Lernziel, Lernhandlung, Gruppe und vorhandene Grundlagen aus dem
Auftrag. Kläre entscheidende Lücken. Bei einer Fortsetzung können frühere
Materialien derselben Reihe auch aus einem anderen Gespräch eine gute
Orientierung sein. Ein aktueller Wunsch nach neuem Stil oder einem freien
Entwurf hat Vorrang. Beziehe eigene Regeln in ihrem benannten Geltungsbereich
ein. Bei einer Einzelkorrektur genügt der betroffene Zusammenhang.

Wähle Darstellung, Medium und Interaktion eigenständig. Die Best-Practice-Materialien
der [Referenzbibliothek](../../../docs/agent-references/README.md) bilden die
gestalterische Ausgangsbasis für Arbeitsblätter. Wähle auch fachübergreifend
passende Beispiele und übertrage ihre Stärken auf die Lernaufgabe. Orientiere
dich etwa an einem stimmigen Stil mit gezielten Farbakzenten, gut lesbaren
Schriftarten und klar abgestuften Überschriften. Eine übersichtliche
Aufgabenfolge, einheitliche Abstände und Antwortfelder direkt beim jeweiligen
Auftrag erleichtern die Orientierung. Vorgaben der Lehrkraft haben Vorrang.

Im Stundenchat zeigt `search_kit` mit `overview=true` die Auswahl.
Für die Gestaltung kommt auch gezielt freigegebenes Archivmaterial infrage.
Für den Anschluss an
eine Reihe helfen `archive_request` mit `find` und `materials` (optional
`compact:true` im Objekt `options`) oder `search_lesson_chats` für freigegebene
Gespräche. Unterscheide frühere Wünsche vom aktuellen Auftrag.

## Nur den passenden Weg hinzunehmen

- **Foto, Scan, Screenshot oder PDF übertragen** — [Vorlagen und Illustrationen](references/vorlagen.md) für Originaltreue, Bildqualität und gezielte Änderungen.
- **Arbeitsblatt oder Lösung** — [Ausgabe und Hybridstandard](../../../docs/unterricht/00_ARBEITSWEISE_UNTERRICHT.md#verbindliche-druckbarkeit-von-arbeitsblättern)
  beschreibt den Produktstandard. Bei Gestaltungsfragen hilft die [Layoutorientierung](../../../docs/agent-references/LAYOUT.md).
- **Erklärung oder Tutorial** — [lokaler Leitfaden](../../../docs/agent-video/README.md).
  Für Erklärfilme bilden die [Fallkarten](../../../docs/agent-video/FALLKARTEN.md)
  und [Animationsbeispiele](../../../docs/agent-video/animationstechniken/README.md)
  die gestalterische und didaktische Ausgangsbasis. Wähle zum Lernziel passende
  Beispiele und übertrage ihre Stärken auf Blickführung, Bewegung, schrittweisen
  Aufbau und das Zusammenspiel von Bild, Text und gegebenenfalls Sprache.
- **Simulation, Lernspiel oder eigene Aktivität** — die
  [digitalen Beispiele](../../../docs/agent-references/README.md#digitale-aktivitäten)
  bilden die gestalterische und didaktische Ausgangsbasis. Wähle passend
  zur Lernhandlung, was du überträgst, etwa klare Touchziele, sichtbare
  Folgen einer Entscheidung oder hilfreiche Rückmeldungen beim nächsten Versuch.
- **Bild, Ton, Video oder QR** — [Medien und Freigaben](../../../docs/agent-examples/MEDIEN.md).
  Für [Freisteller](../../../docs/agent-examples/MEDIEN.md#worksheet-cutouts) Transparenz und Darstellung prüfen.
  Keine automatische kostenpflichtige Wiederholung. QR-Codes auf der fertigen Seite prüfen.
- **Hörmaterial** — [Dialogregie](../../../docs/agent-examples/dialogue/GUIDE.md)
  für Rollen und Szenen (`# Spoken dialogue`), Tempo, Schnitt und Nachaufnahmen
  (`## Listen and edit in context`). [Hörfassungen A–E](../../../docs/agent-examples/dialogue/README.md)
  sind Beispiele. Für ein Hörurteil die aktuelle Fassung anhören. Verständlichkeit,
  Stimmkontinuität und Übergänge an der Zielgruppe beurteilen. Eine
  unabhängige [Hörprobe](../../../docs/agent-examples/dialogue/GUIDE.md#independent-listening-with-native-agents)
  kann mehrdeutige Fragen aufdecken. Nur beauftragte Ergebnisse anbieten.
- **Nur CSS im Archiv ändern oder zurücknehmen** — [Stilrevisionen](../tafelraum-unterricht-organisieren/SKILL.md#nur-die-gestaltung-eines-arbeitsblatts-korrigieren)
  über `archive_request` erhalten die vorhandenen Platzierungen.
- **HTML** — der [HTML-Skill](../tafelraum-interactive-html/SKILL.md) erläutert Paket, Fähigkeiten und Prüfung.

## Qualität und Übergabe

Beurteile fachliche Aussagen, Quellen, Lösungen und die beabsichtigte
Lernhandlung. Hilfen, Arbeitsfläche und Rückmeldung sollen zur Nutzung passen. Werte bei neuen oder
druckrelevant geänderten Arbeitsblättern die betroffenen gerenderten
Druckseiten von Schülerblatt und, falls beauftragt, Lösung aus. Die separate
Lösung ist Standard. Bei „ohne Lösung“ nur das ausfüllbare, druckbare
HTML-Schülerblatt erstellen. Berichte offene Ansichten und
den [Status im Zieldruckweg](../../../docs/unterricht/00_ARBEITSWEISE_UNTERRICHT.md#verbindliche-druckfreigabe-für-unterrichtsmaterial).

Nach beauftragtem Import ohne Platzierung stoppen. Für die
[Canvasvorbereitung](../tafelraum-canvas-vorbereiten/SKILL.md) aktuelle Sitzung und
Revision verwenden. Melde nur belegte Ergebnisse und offene Prüfungen.
