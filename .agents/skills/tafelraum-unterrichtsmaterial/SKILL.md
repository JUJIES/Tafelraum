---
name: tafelraum-unterrichtsmaterial
description: Develop or revise teaching materials for a Tafelraum class, lesson, or series across formats such as images, PDFs, audio, local HTML explanations and tutorials, interactive activities, and printable worksheets. Use for concrete classroom-material work; not for Tafelraum app UI or archive inventory alone.
---

# Unterrichtsmaterial entwickeln

Arbeite im geöffneten Checkout oder im Agentenpaket der laufenden App.
Lies die dortige [AGENTS.md](../../../AGENTS.md) einmal. Verwende die lokalen
Skills und Prüfer. Entwürfe gehören in einen eigenen beschreibbaren Ordner
(im Checkout unter `output/`). Paket und Archiv bleiben beim Entwurf unverändert.

## Auftrag und Kontext

1. Bestimme Lerngruppe, Lernhandlung, Materialgrundlage und Ausgabe aus Auftrag
   und Gespräch. Kläre nur fachlich nötige Lücken. Das aktuelle Ziel geht vor.
   Quelle und Zielstunde dürfen verschieden sein. Eine offene Stunde oder ein
   Reihenchat allein autorisiert keine Übernahme.
2. Bei Stundenanlage, Übernahme oder Canvasauftrag zuerst mit
   [Unterricht organisieren](../tafelraum-unterricht-organisieren/SKILL.md)
   das Ziel auflösen. Ein eindeutiges „füg hinzu“ gilt. Bei Erstellung mit
   Übernahme oder Canvasänderungen die [sichtbare Arbeitsphase](../tafelraum-unterricht-organisieren/SKILL.md#sichtbare-arbeitsphase-in-tafelraum)
   vor der Vorbereitung starten und bis zur bestätigten Speicherung führen.
3. Für einen freien Entwurf ohne Archivbezug ist keine Appverbindung nötig.
   Bei konkretem Unterrichtsbezug lies im [Unterrichtsworkflow](../../../docs/unterricht/00_ARBEITSWEISE_UNTERRICHT.md#gemeinsamer-einstieg-und-eigene-unterrichtsregeln)
   den Einstieg bis einschließlich Autorisierungsstufen und den „Verbindlichen
   Agentenablauf“. Archivbasis über `status` der App bestimmen. Einschlägige
   eigene Regeln einschließlich vorhandener `_rules/source`-Vorgaben vollständig
   lesen, Reihenunterlagen und Feedback gezielt einbeziehen. Fehlende verlangte
   Quellen oder Lesefehler klären. Ohne optionale private Beispiele oder Spiegel
   weiterarbeiten. Keine privaten Dateien aus anderen Archiven beschaffen.
4. Falls im Checkout vorhanden, bei passender Lernhandlung gezielt Feedback
   aus `docs/unterricht/beispiele/README.md` nutzen. Im Agentenpaket genügen
   die mitgelieferten Hinweise. Eigene Lösungen sind ausdrücklich erwünscht.

## Ausgabe wählen

- **Arbeitsblatt, AB oder hybrid.** Lies im Unterrichtsworkflow
  [Druckbarkeit](../../../docs/unterricht/00_ARBEITSWEISE_UNTERRICHT.md#verbindliche-druckbarkeit-von-arbeitsblättern)
  bis einschließlich Best Practices. Vor dem Entwurf Druckweg und Sollseitenzahl
  festhalten. Nur eine ausdrücklich digitale oder andere Ausgabe ersetzt den
  Hybridstandard. Ausnahme samt Nutzerquelle im Brief vermerken. Canvasnutzung,
  ein früherer Digitalbogen oder „heute nicht drucken“ ändern ihn nicht.
  Lösungen und Musterantworten übernehmen Ausgabemodus, Orientierung,
  Grundlayout und Aufgabenbezüge. Digitale Tools bleiben digital.
- **Gestaltung.** Bei neuen oder wesentlich geänderten Bögen einmal die
  [Layoutanleitung](../../../docs/agent-references/LAYOUT.md) nutzen. Beispiele
  sind optional. Lernhandlung, Umfang, Darstellung und Aufgabenfolge frei wählen.
- **Neue Formate.** Benenne die Handlung der Lernenden und was nach einem
  Ansichtswechsel erhalten bleiben soll. Eine Sortierwerkstatt braucht z. B.
  Zustand und Rückmeldung, aber weder Zeitachse noch Drucklayout. Nur benötigte
  Fähigkeiten verwenden. Ein fehlendes Vorbild ist kein Hindernis.
- **Tafelraum-Erklärungen und Tutorials.** Verbindlich mit dem
  [lokalen Leitfaden](../../../docs/agent-video/README.md) und dem HTML-Skill
  arbeiten. Keine externe Video-Lab-Pipeline, kein automatischer MP4-Export.
  Sprachsynthese nur bei tatsächlich verfügbarem und beauftragtem Werkzeug.
- **Bild oder Ton.** Für Illustrationen, ImageGen, Hörtexte oder synthetische Stimmen den passenden Abschnitt in [Bilder und Sprache](../../../docs/agent-examples/MEDIEN.md) lesen. Vorhandene lokale Medien haben keinen Anbieterzwang.
- **HTML.** Für Erstellung, Revision und Prüfung den
  [HTML-Skill](../tafelraum-interactive-html/SKILL.md) verwenden. Hybride Bögen
  nutzen gemeinsame A4-Seiten und `--require-print` bei Prüfung und freigegebener
  Installation. Für andere Formate passende verfügbare Werkzeuge einsetzen.
  Fehlende Werkzeuge und Prüfgrenzen benennen.

## Abnahme und Übergabe

- Gehe vor der visuellen Freigabe den gesamten Schülerweg durch. Stimmen
  Auftrag, Material, Zwischenergebnisse, erwartete Eingabe und Kriterien zur
  Lernhandlung? Benenne Sozialformen und Wechsel. Entferne Hilfen, die das
  gesuchte Ergebnis vorwegnehmen. Nutze Platz für lesbare Schrift, Gliederung
  und realistischen Schreibraum. Prüfe im vorgesehenen Nutzungskontext.
- Für jede druckbare Ausgabe die [Druckfreigabe](../../../docs/unterricht/00_ARBEITSWEISE_UNTERRICHT.md#verbindliche-druckfreigabe-für-unterrichtsmaterial)
  vollständig ausführen. Aus dem Ziel-Druckdialog die aktuelle Prüf-PDF erzeugen
  und alle Seiten visuell prüfen. Bildschirm und alternative Render sind
  Vorprüfungen. Fehlende Abnahme offenlassen. Für die Prüfung keine Stunde anlegen
  oder ungefragt Material importieren oder platzieren.
- Bei reiner Archivübernahme nach bestätigtem Import enden. Für beauftragte
  Platzierung [Canvas vorbereiten](../tafelraum-canvas-vorbereiten/SKILL.md)
  mit laufender Lehreransicht und aktueller Revision verwenden. Vorhandenes
  ausfüllbares HTML einfügen und die [Canvas-Abnahme](../../../docs/unterricht/00_ARBEITSWEISE_UNTERRICHT.md#verbindliche-canvas-abnahme-für-ausfüllbare-arbeitsblätter)
  einschließlich Eingabeprobe und bestätigter Speicherung durchführen.
- Vorbereitet, eingesetzt und bestätigt unterscheiden. Nur vereinbarte Änderungen
  an Planung oder Durchführung im vorhandenen Reihenspiegel festhalten. Keine
  Doppelablage oder neue Planungsdatei. Fallaufnahme nur auf Auftrag nach
  `docs/unterricht/beispiele/AUFNAHME.md`. Fehlt der vereinbarte Weg, klären.
  Die Aufnahme allein verändert kein Unterrichtsarchiv.
