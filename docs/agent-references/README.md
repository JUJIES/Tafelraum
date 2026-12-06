# Layoutreferenzen für Arbeitsblätter

18 vollständige HTML-Pakete aus zwölf ausgewählten Unterrichtsfällen. Diese
Referenzen gehören zur gemeinsamen lokalen Tafelraum-Pipeline und werden im
Agentenpaket mitgeliefert. Die zwei technischen Beispiele unter
`docs/agent-examples/` erklären ergänzend die minimale Integration.

![Historische Auswahl von 19 Referenzseiten ohne die späteren Ergänzungen](overview.png)

Die Sammlung gibt dem Modell Beispiele zur Orientierung. Welche Idee sich übertragen lässt, entscheidet der konkrete Unterrichtsauftrag. Beim Kreuzworträtsel kann etwa die Pfeilnavigation passen, während Thema, Rätselaufbau und Seitengestaltung neu entstehen.

Bei Bedarf hilft die [Layoutorientierung](LAYOUT.md). Für Inspiration oder
Endkontrolle gezielt nach Lernhandlung oder Gestaltungsproblem auswählen.
Auch ohne Referenz frei entwerfen. Eigene Pakete außerhalb dieses Ordners
mit neuer ID und nur benötigten lokalen Assets erstellen.
[Eine Referenz vorschlagen](../agent-examples/README.md#adding-a-reference).

| Referenz | Orientierung und Grenze |
| --- | --- |
| Englisch-Leistungskontrolle: [Listening](english-assessment-listening/pages.html) und [schriftlicher Teil](english-assessment-written/pages.html) | Ein dreiseitiger Test mit Vokabeln, Wortfamilien und Übersetzung. Durchgehende Seitenzahlen, Name auf jedem Blatt und Datum nur auf Seite 1. Das Hörvideo gehört separat zum Unterrichtsmaterial. |
| [Transport Announcements](transport-announcements-listening/pages.html) | Nummerierte Hauptaufträge, Vorbereitung und zwei Hörtasks; Hörgrundlage separat, kein Audio enthalten. |
| [A seaside bike tour](hamburg-city-bikes-listening/pages.html) | Ein hervorgehobener Gesamtauftrag und kurze Antwortfelder; für längere Erklärungen mehr Platz einplanen. |
| [Opioide](bio-opioide-einstieg/pages.html) | Eigenständig ausgebbare Lese-/Aufgabenteile, eigene Seitenzählung; historische Statistik, fachliche Aktualität neu prüfen. |
| [Immer Richtung Süden](immer-richtung-sueden-lesebegleitung/pages.html) | Gemeinsames Lesen und selbstständiges Weiterlesen; Buch separat erforderlich, keine Buchauszüge enthalten. |
| [Ottomotor: Bauteile](ottomotor-bauteile-funktionen/pages.html) und [vier Takte](ottomotor-vier-takte/pages.html) | Bild und Eingabe verbinden; Begriffe und Prozess aufeinander aufbauen. Bildlizenzen erhalten. |
| [Drug Harm: Lesetext](english-drug-harm-reading/pages.html), [Aufgaben](english-drug-harm-comprehension/pages.html), [Lösungen](english-drug-harm-comprehension-solutions/pages.html) | Lesetext, Aufgaben und Lösungen getrennt; vorausgesetztes Diagramm nicht enthalten. |
| [Madeira: Reading to Speaking](unusual-transport-madeira-reading-to-speaking/pages.html) | Text/Bild, Auswahl von Informationen und vier Planungsfelder für einen Vortrag. |
| [Translation Bridge 1](transport-language-bridge-1/pages.html) und [2](transport-language-bridge-2/pages.html) | Satzbreite, klare Sozialformen, Entwurfs-/Endfassungsflächen. |
| [Kreuzworträtsel zur Synapse](bio-synapse-kreuzwortraetsel-zellmembran/index.html) | Für Kreuzworträtsel und räumliche Eingaberaster. Ein Feld je Kreuzung, Pfeiltasten in vier Richtungen, eigenes Lösungswort und gemeinsame A4-Seite. [Tastatursteuerung und Prüfschritte](LAYOUT.md#tastatursteuerung-für-ein-kreuzworträtsel). |
| [Physik · Einheiten umrechnen](physik-einheiten/index.html) | Vom einzelnen Umrechnen über die Wahl des Rechenzeichens zum Vergleich in derselben Einheit. |
| [Physik · Vorhang und Tauchroboter](physik-fahrzeit/index.html) | Zwei illustrierte Sachaufgaben mit kariertem Rechenfeld. Die Strecke aus der Skizze erschließen, dann Einheiten angleichen. [Hinweise zu Rechenwegen](LAYOUT.md#rechnen-mit-größen). |
| [Filmbeobachtung](on-her-own-nordkap-vorbereitung/pages.html) | Wenige offene Beobachtungsfragen und großzügige Notizflächen; Film separat. |

Jeder Paketordner enthält `manifest.json`; der dort angegebene Einstieg gilt für Bildschirm und Druck mit `shared-pages`. Die Pakete dienen als Gestaltungsreferenzen,
nicht als vollständiger Lehrgang oder automatisch fachlich passende Aufgaben.
Eine übernommene Gestaltung muss mit neuem Inhalt erneut geprüft werden.
Technische Prüfung: `node scripts/check-interactive-material.mjs --source-dir
docs/agent-references/PAKET --require-print` vom Checkout-/Agentenpaket-Root.
Tatsächliche Druckfreigabe bleibt eine gesonderte Prüfung im Ziel-Druckdialog.

[Herkunft, Rechte und Pflege](PROVENANCE.md). Die Auswahl wird über `files.json`
begrenzt; neue Dateien müssen bewusst dort aufgenommen und geprüft werden.
