---
name: tafelraum-unterrichtsmaterial
description: Plan or continue lessons. Design or revise Tafelraum worksheets, activities and explanations, including from photos, scans or PDFs.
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

Wähle Darstellung, Medium und Interaktion eigenständig. Der
[Kit-Index](../../../docs/agent-references/README.md) und gezielt freigegebenes
Archivmaterial sind mögliche Quellen. Entscheide aus der Aufgabe, ob ein
Beispiel, seine gerenderte Ansicht oder ein Quelltextausschnitt weiterhilft.
Suche auch fachübergreifend nach Lernhandlung oder Gestaltung. Im Stundenchat
zeigt `search_kit` mit `overview=true` die Auswahl. Für den Anschluss an
eine Reihe helfen `archive_request` mit `find` und `materials` (optional
`compact:true` im Objekt `options`) oder `search_lesson_chats` für freigegebene
Gespräche. Unterscheide frühere Wünsche vom aktuellen Auftrag.

## Nur den passenden Weg hinzunehmen

- **Foto, Scan, Screenshot oder PDF übertragen** — [Vorlagen und Illustrationen](references/vorlagen.md) für Originaltreue, Bildqualität und gezielte Änderungen.
- **Arbeitsblatt oder Lösung** — [Ausgabe und Hybridstandard](../../../docs/unterricht/00_ARBEITSWEISE_UNTERRICHT.md#verbindliche-druckbarkeit-von-arbeitsblättern)
  beschreibt den Produktstandard. Bei Gestaltungsfragen hilft die [Layoutorientierung](../../../docs/agent-references/LAYOUT.md).
- **Erklärung oder Tutorial** — [lokaler Leitfaden](../../../docs/agent-video/README.md).
- **Simulation, Lernspiel oder eigene Aktivität** — bei Bedarf
  [Interaktionsideen](../../../docs/agent-examples/README.md).
- **Bild, Ton oder Video** — den passenden [Medienabschnitt](../../../docs/agent-examples/MEDIEN.md)
  für verfügbare Werkzeuge und Freigaben nutzen. Für neu erzeugte Einzelmotive
  direkt auf dem Seitenpapier bei `generate_image` den Parameter
  `background: "transparent"` setzen. Nur bei `hasTransparentPixels: true`
  und nach Sichtprüfung als Freisteller verwenden. Bei fehlender Transparenz
  keine automatische kostenpflichtige Wiederholung. Für Bild und Lösung lokale
  Paketordner mit `assets/` über `stage_worksheet_pair` prüfen, sofern verfügbar.
- **QR-Codes** — Wenn verfügbar, erzeugt `generate_qr_code` eine lokale PNG.
  Mit `read_qr_code` lässt sich auch die fertige Druckseite prüfen. Hinweise zu
  Links, Prüfbildern und MP3 stehen im [Medienabschnitt](../../../docs/agent-examples/MEDIEN.md).
- **Gesprochene Dialoge** — [Dialogregie](../../../docs/agent-examples/dialogue/GUIDE.md)
  enthält unter `# Spoken dialogue` und `## Listen and edit in context`
  Werkzeuge, Messbeispiele und die [Hörfassungen A–E](../../../docs/agent-examples/dialogue/README.md).
  Für neue Aufnahmen Live-Stimmen aus dem Medienleitfaden bevorzugen.
  Bei `synthesize_speech` mit `dialogue: true` bekommt Live die vorherige
  Zeile als Text. Ältere Stimmen nutzen weiterhin Partneraudio.
  Wähle frei nach Szene und Zielgruppe. Szenenregie, Rollenprofile
  (`profiles`) und `direction` einzelner Beiträge können Sprechtempo,
  Ausdruck und Reaktion steuern. Andere Sprachaufträge bleiben frei.
- **Hörverstehen** — Aus der Aufnahme lösbare Fragen und passende Lösungen
  entwickeln. Bei gegebenem Arbeitsbogen die Lösungshinweise zuerst klären,
  dann das Skript darauf abstimmen. In beiden Richtungen die fertige Aufnahme
  ohne Lösungsschlüssel gegen die Aufgaben prüfen und mit dem Schlüssel
  vergleichen. Eine unabhängige [Hörprobe](../../../docs/agent-examples/dialogue/GUIDE.md#independent-listening-with-native-agents)
  kann mehrdeutige Fragen aufdecken. Nur die beauftragten Ergebnisse anbieten.
- **Änderungen** — Vor der Aufnahme Original und Folgeauftrag abgleichen.
  Nur die beauftragten Fakten und ihre notwendigen Folgen ändern. Rechne
  abhängige Angaben nach. Behalte sonstige Vorgaben, Fragen und Reihenfolge
  bei. Bei einem echten Zielkonflikt vor der Aufnahme gezielt nachfragen.
  Fehlende Vorlagen benennen. Prüfe anschließend spätere Aussagen, Aufgaben,
  Lösungen, Transkript und Zeitmarken am fertigen Ton.
  Bei einer Neufassung Stimme, Akzent und Rollenprofil beibehalten, nur die
  gewünschte Darbietung ändern. Vergleiche die Rolle im Original und beide
  Schnittstellen im Kontext, soweit vorhanden. Nach abgelehnter Aufnahme
  keinen Ersatz aus Wortschnipseln bauen.
- **Hörprobe und Messung** — Nur tatsächlich gehörte Stellen als geprüft
  bezeichnen. `listen_to_audio` macht auf Wunsch auch
  einzelne Stellen hörbar. `measure_speech` misst Dauer und Ruhephasen,
  mit Wortzahl auch das Tempo. Beispiel E dient als Orientierung für
  Englisch in Klasse 9/10 (ca. 2,1–2,5 Wörter/s im gesamten Dialog,
  oft 0,5–0,8 s zwischen Stimmen). Maßgeblich sind die konkrete Gruppe
  und der Tempowunsch. Bei „langsam“ oder hohem Unterstützungsbedarf
  helfen weniger Informationen pro Satz, ruhige Artikulation und mehr
  Verarbeitungszeit. Schnelle spontane Reaktionen bleiben möglich.
  Achte auf gedehnte Vokale, Flattern und einen Zeitlupeneindruck.
  Vergleiche bei Bedarf dieselben Worte in mehreren Fassungen. Achte auf
  hastige Wortgruppen, Satzenden, Reaktionszeit und Stimmwechsel. Je nach
  Höreindruck passen lokale Pausen, Tempo oder Schnitt mit `edit_speech`, eine bezahlte
  Neuaufnahme mit `retake_dialogue_line` bei aktiver Medienautomatik
  oder die unveränderte Aufnahme. Weder Reihenfolge noch Anzahl der
  Vergleiche sind vorgegeben.
- **HTML** — der [HTML-Skill](../tafelraum-interactive-html/SKILL.md) erläutert Paket, Fähigkeiten und Prüfung.

## Qualität und Übergabe

Beurteile fachliche Aussagen, Quellen, Lösungen und die beabsichtigte
Lernhandlung. Hilfen, Arbeitsfläche und Rückmeldung sollen zur Nutzung passen. Werte bei neuen oder
druckrelevant geänderten Arbeitsblättern die betroffenen gerenderten
Druckseiten von Schülerblatt und Lösung aus. Berichte offene Ansichten und
den [Status im Zieldruckweg](../../../docs/unterricht/00_ARBEITSWEISE_UNTERRICHT.md#verbindliche-druckfreigabe-für-unterrichtsmaterial).

Nach beauftragtem Import ohne Platzierung stoppen. Für die
[Canvasvorbereitung](../tafelraum-canvas-vorbereiten/SKILL.md) aktuelle Sitzung und
Revision verwenden. Melde nur belegte Ergebnisse und offene Prüfungen.
