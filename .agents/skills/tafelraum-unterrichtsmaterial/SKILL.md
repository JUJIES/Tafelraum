---
name: tafelraum-unterrichtsmaterial
description: Develop a lesson, continue a unit or create and revise teaching materials for Tafelraum across formats. Use for learning design and content, including worksheets, explanations and activities. Skip for archive operations or purely technical fixes.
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
Beispiel, seine gerenderte Ansicht oder sein Quelltext weiterhilft.

## Nur den passenden Weg hinzunehmen

- **Arbeitsblatt oder Lösung** — [Ausgabe und Hybridstandard](../../../docs/unterricht/00_ARBEITSWEISE_UNTERRICHT.md#verbindliche-druckbarkeit-von-arbeitsblättern)
  beschreibt den Produktstandard. Bei Gestaltungsfragen hilft die [Layoutorientierung](../../../docs/agent-references/LAYOUT.md).
- **Erklärung oder Tutorial** — [lokaler Leitfaden](../../../docs/agent-video/README.md).
- **Simulation, Lernspiel oder eigene Aktivität** — bei Bedarf
  [Interaktionsideen](../../../docs/agent-examples/README.md).
- **Bild oder Ton** — den passenden [Medienabschnitt](../../../docs/agent-examples/MEDIEN.md)
  für verfügbare Werkzeuge und Freigaben nutzen. Für neu erzeugte Einzelmotive
  direkt auf dem Seitenpapier bei `generate_image` den Parameter
  `background: "transparent"` setzen. Nur bei `hasTransparentPixels: true`
  und nach Sichtprüfung als Freisteller verwenden. Bei fehlender Transparenz
  keine automatische kostenpflichtige Wiederholung. Für Bild und Lösung lokale
  Paketordner mit `assets/` über `stage_worksheet_pair` prüfen, sofern verfügbar.
- **QR-Codes** — Wenn verfügbar, erzeugt `generate_qr_code` eine lokale PNG.
  Mit `read_qr_code` lässt sich auch die fertige Druckseite prüfen. Hinweise zu
  Links, Prüfbildern und MP3 stehen im [Medienabschnitt](../../../docs/agent-examples/MEDIEN.md).
- **Gesprochene Dialoge** — Lies vor dem Schreiben eines mehrteiligen Gesprächs
  in [MEDIEN.md](../../../docs/agent-examples/MEDIEN.md) den gesamten Abschnitt
  `## Spoken dialogue` bis zur nächsten Überschrift derselben Ebene,
  einschließlich `### Listen and edit in context`.
  Wähle Einzelaufnahmen oder gegenseitiges Zuhören mit `dialogue: true`.
  Beschreibe in der gemeinsamen Regie das Sprechtempo innerhalb der Sätze.
  Für Lernende kurze, gut sprechbare Sinneinheiten schreiben. Auch kleine
  Wörter und Satzenden sollen bei lebhaften Reaktionen verständlich bleiben.
  Ergänze bei Wendepunkten die gemeinsame Regie und die Rollenprofile
  (`profiles`) durch eine eigene `direction` im jeweiligen Beitrag. Was
  hört die Figur gerade und wie verändert das ihre Stimme? Für andere
  Sprachaufträge gelten keine Dialogvorgaben.
- **Hörprobe** — Bei TTS, Dialogen oder Erklärvideos kannst du mit
  `listen_to_audio` eine freigegebene Sprachspur oder den fertigen Mix anhören,
  wenn das für die Aufgabe hilfreich ist. Prüfe bei Dialogen die
  Verständlichkeit und die Sprecherwechsel getrennt. Höre auf hastige
  Wortgruppen zwischen langen Pausen, besonders bei Fragen und Details.
  Ab welchem Wort versteht die Figur, was sich ändert? Gib ihr Zeit, das Gehörte zu
  verarbeiten und eine Antwort zu finden. Ein spontanes „Oh“ kann sofort
  kommen, der neue Plan erst nach kurzem Überlegen. Höre mehrere Wechsel
  am Stück. Folgen eine vertraute Zusage und eine unerwartete Entscheidung
  im selben Takt, prüfe, ob beide so glaubwürdig sind. Vergleiche an einer
  Schlüsselstelle zwei lokale Schnitte, darunter bei überraschenden
  Nachrichten oder Entscheidungen eine Fassung mit mehr Denkzeit.
  Behalte die glaubwürdigere Fassung und höre den Übergang im fertigen Mix.
  Bei lokalem Tempoproblem nur die betroffene Wortgruppe mit `atempo`
  vergleichen. Bei undeutlichen Wörtern oder unpassender Betonung kann
  `retake_dialogue_line` mit aktiver Medienautomatik eine kostenpflichtige
  Alternative aufnehmen. Stimme, Rolle und Übergänge im Dialog gegenhören.
  Eine Text- oder Pegelprüfung ist keine Hörprobe.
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
