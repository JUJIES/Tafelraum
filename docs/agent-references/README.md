# Kuratierte Unterrichtsreferenzen

Die Sammlung enthält vollständige HTML-Pakete aus verschiedenen Fächern.
Zusammengehörige Teile stehen in einer Zeile. Die zwei
[technischen Starter](../agent-examples/README.md) zeigen die minimale
Integration. [Erklärbeispiele](../agent-video/FALLKARTEN.md) zeigen Entscheidungen
für Animation und Sprache.

![Historische Auswahl von 19 Referenzseiten ohne die späteren Ergänzungen](overview.png)

Suche nach Lernhandlung oder Gestaltungsfrage, auch in anderen Fächern.
Die Beispiele zeigen mögliche Qualitätsmerkmale. Wähle frei, was zur
Lerngruppe passt. Bei Bedarf hilft die [Layoutorientierung](LAYOUT.md).

Die Tabelle lässt sich direkt durchsuchen. Im Stundenchat bietet
`search_kit` zusätzlich folgende Zugriffe.

- `{"overview":true}` zeigt die Fälle mit Kurzbeschreibung und Pfaden.
  Mit `query` stehen zusammenhängende Treffer vor Zeilen, die alle Wörter
  in anderer Anordnung enthalten. Verwandte Treffer folgen mit Hinweisen in
  `relatedBy`. Ohne `overview` durchsucht das Werkzeug
  auch Kit-Pfade. `line` zählt Ergebnisse ab 1, bis zu 30 pro Seite.
- `paths` mit einem oder mehreren gefundenen Dateipfaden und etwa
  `"query":"<body"` liefert je einen Ausschnitt ab der Zeichenfolge.
  Zum Weiterlesen den einzelnen Pfad in `paths` und `nextOffset` als
  `offset` ohne Suchbegriff verwenden. Für ganze Textdateien gibt es `read_kit`.
- Für den visuellen Vergleich ein bis vier zurückgegebene Pfade als `previewPaths`
  allein an `search_kit` übergeben. Die Vorschauen erscheinen in der gewählten Reihenfolge.
  Arbeitsblätter zeigen die erste Seite, digitale Aktivitäten den Einstieg
  und Erklärfilme ein ausgewähltes Standbild.
- Für die gerenderte Ansicht einen Ordner aus `previewPaths` als `path`
  an `browser` mit `target` gleich `kit` übergeben. Ein ausgegebener Pfad
  allein belegt keine Betrachtung.

## Beispiele nach Lernhandlung

| Referenz | Materialart und Lernhandlung | Übertragbare Gestaltung, relevante Teile und Grenzen |
| --- | --- | --- |
| Englisch-Leistungskontrolle: [Listening](english-assessment-listening/pages.html) und [schriftlicher Teil](english-assessment-written/pages.html) | Test · zuhören, Informationen entnehmen, Wortschatz anwenden und übersetzen | Durchgehende Seitenzahlen und Name auf jedem Blatt, Datum nur auf Seite 1. Hörvideo separat. |
| [Transport Announcements](transport-announcements-listening/pages.html) | Hörverstehen · Informationen aus Durchsagen heraushören und zuordnen | Nummerierte Hauptaufträge, Vorbereitung und zwei klar getrennte Höraufgaben. Audio separat. |
| [A seaside bike tour](hamburg-city-bikes-listening/pages.html) | Hörverstehen · kurze Antworten aus einer Radtour ableiten | Hervorgehobener Gesamtauftrag und kompakte Antwortfelder. Für Erklärungen mehr Platz einplanen, Hörquelle separat. |
| [Opioide](bio-opioide-einstieg/pages.html) | Fachtext · Lesetext auswerten und Aufgaben bearbeiten | Lese- und Aufgabenteile getrennt ausgebbar, jeweils mit eigener Seitenzählung. Aktualität der historischen Statistik prüfen. |
| [Immer Richtung Süden](immer-richtung-sueden-lesebegleitung/pages.html) | Lesebegleitung · gemeinsam lesen und selbstständig weiterlesen | Arbeitsaufträge für die beiden Lesephasen. Buch erforderlich, Auszüge nicht enthalten. |
| [Ottomotor: Bauteile](ottomotor-bauteile-funktionen/pages.html) und [vier Takte](ottomotor-vier-takte/pages.html) | Bildgestütztes Arbeitsblatt · Teile benennen und den Ablauf erklären | Beschriftung am Bild und darauf aufbauende Prozessaufgaben. Bildlizenzen bei Übernahme erhalten. |
| [Drug Harm: Lesetext](english-drug-harm-reading/pages.html), [Aufgaben](english-drug-harm-comprehension/pages.html), [Lösungen](english-drug-harm-comprehension-solutions/pages.html) | Leseverstehen · Lesetext und Diagramm auswerten | Getrennte Ausgabe für Lesetext, Aufgaben und korrespondierenden Lösungsschlüssel. Diagramm separat, Quellen und Sachstand prüfen. |
| [Madeira: Reading to Speaking](unusual-transport-madeira-reading-to-speaking/pages.html) | Leseverstehen · Informationen auswählen und einen Kurzvortrag vorbereiten | Lesetext und Bild führen zu vier Stichwortfeldern für den Vortrag. Das Bild erklärt das Fahrzeug. Längere Texte und Aufträge brauchen ggf. eine weitere Seite. |
| [Translation Bridge 1](transport-language-bridge-1/pages.html) und [2](transport-language-bridge-2/pages.html) | Sprachmittlung · Sätze entwerfen, besprechen und überarbeiten | Erkennbare Sozialformen und ausreichend breite Flächen für Entwurf und Endfassung. |
| [Kreuzworträtsel zur Synapse](bio-synapse-kreuzwortraetsel-zellmembran/index.html) | Interaktives Arbeitsblatt · Fachbegriffe abrufen und Buchstaben prüfen | Ein Eingabefeld je Kreuzung, Pfeilnavigation und eigenes Lösungswort. Für räumliche Raster geeignet. [Tastaturprüfung](LAYOUT.md#tastatursteuerung-für-ein-kreuzworträtsel). |
| [Physik · Einheiten umrechnen](physik-einheiten/index.html) | Rechnen · Einheiten umrechnen und Werte vergleichen | Gestufte Hilfen vom einzelnen Umrechnen über die Wahl des Rechenzeichens bis zum Vergleich in derselben Einheit. |
| [Physik · Vorhang und Tauchroboter](physik-fahrzeit/index.html) | Rechnen · Strecke aus einer Skizze erschließen, Einheiten angleichen und den Rechenweg zeigen | Illustrierte Sachaufgaben mit nahem kariertem Rechenfeld. Hilfsfelder an den Fall anpassen. [Rechnen mit Größen](LAYOUT.md#rechnen-mit-größen). |
| [Filmbeobachtung](on-her-own-nordkap-vorbereitung/pages.html) | Beobachtungsbogen · Film gezielt beobachten und Notizen formulieren | Wenige offene Beobachtungsfragen mit großzügiger Notizfläche. Film separat. |

## Digitale Aktivitäten

Diese Beispiele sind für die Tafel ohne Druckausgabe gedacht. Der erste
Bildschirm zeigt den Einstieg. Probiere auch Fehler, Korrektur und Neustart.

| Referenz | Lernhandlung | Übertragbare Gestaltung und Grenzen |
| --- | --- | --- |
| [Wörter verbinden](digital-pairs/index.html) | Zuordnung · Wort und Bedeutung als Paare verbinden | Zwei Spalten, Auswahl durch Antippen, gleiche Nummern für gelöste Paare. Nach einem Fehler bleibt das Wort ausgewählt. |
| [Keimung](digital-order/index.html) | Reihenfolge · Schritte sortieren und überprüfen | Große nummerierte Bildkarten. Zwei Karten zum Tauschen antippen, keine Ziehpflicht. Hinweis zum ersten unpassenden Schritt. Für eine eindeutige Abfolge. |
| [Fakt oder Meinung](digital-coach/index.html) | Quiz · entscheiden, Hinweis nutzen und korrigieren | Neutrale Zitatkarte ohne Hinweis auf eine Antwort, Tipp nach Fehlversuch, Begründung vor dem Weitergehen. Für geschlossene Entscheidungen. |

## Erklärfilme

Für ein Standbild dient der zurückgegebene Skriptpfad als `previewPaths`-Eintrag.
Der Live-Aufruf mit `browser` braucht ein gebautes HTML-Paket.

| Beispiel | Lernhandlung | Bildidee |
| --- | --- | --- |
| [Tauchgang](../agent-video/examples/tauchgang.js) | Physik · Rechenweg entwickeln | Anfangs- und Endtiefe auf einer Skala verbinden. |
| [Schulgarten](../agent-video/examples/diagramm.js) | Diagramm lesen | Zwei Messwerte an der Achse ablesen und den Zuwachs hervorheben. |
| [Wetter](../agent-video/animationstechniken/wetter.js) | Steigungsregen erklären | Ein Luftpaket über den Berg verfolgen. |
| [Lauf](../agent-video/animationstechniken/lauf.js) | Bewegung beobachten | Abstand der Füße zum Boden in der Flugphase zeigen. |
| [Fläche](../agent-video/animationstechniken/flaeche.js) | Geometrie · Flächen vergleichen | Ein Dreieck parallel verschieben. |
| [Satz](../agent-video/animationstechniken/satz.js) | Deutsch · Satzglieder umstellen | Bewegte Satzteile und die feste Verbposition unterscheiden. |
| [Fähre](../agent-video/animationstechniken/faehre.js) | Physik · Strecke und Bewegung | Die Skala bleibt bei der Überfahrt sichtbar. |

## Auswahl pflegen

Ergänze bei einer bewusst ausgewählten Referenz die Tabellenzeile um
Materialart, Lernhandlung und einen kurzen Hinweis, was im Einsatz
funktioniert. Nenne übertragbare Entscheidungen, relevante Seiten oder
Bestandteile und Grenzen. Persönliche Unterrichtsnotizen bleiben im
eigenen Bestand. Öffentliche Kommentare und Beispiele brauchen eine
eigene Freigabe und geklärte Rechte. Die Felder passen auch zu Audio,
Erklärvideos, interaktiven Aktivitäten, Simulationen, Lernspielen,
Tafelbildern, Diagrammen und Illustrationen. Verlinke die jeweils
relevante Quelle oder ihre Begleitdokumentation im Kit.

Eine Zeile lässt sich bei Bedarf ändern, ersetzen oder entfernen. Die
entsprechende Änderung an der Auslieferung wird separat in
[`files.json`](files.json) nachvollzogen. Das Archiv ist unabhängig von
dieser Auswahl. Neu erstellte Materialien werden nur durch eine
bewusste Ergänzung zu Referenzen. [Herkunft, Rechte und Pflege](PROVENANCE.md).

Für eigene Ableitungen einen separaten Arbeitsordner, eine neue Paket-ID
und nur benötigte lokale Assets verwenden. Bei HTML gibt das Manifest
den Einstieg an. Die aktuell gelisteten Arbeitsblätter verwenden für
Bildschirm und Druck `shared-pages`. Prüfe neue Fassungen mit ihrem Inhalt
erneut, etwa mit `node scripts/check-interactive-material.mjs --source-dir PAKET --require-print`.
Die formale Druckfreigabe folgt dem tatsächlichen Ziel-Druckdialog.
