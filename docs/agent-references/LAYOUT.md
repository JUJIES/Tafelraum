# Bewährte Gestaltung als Orientierung

Bei neuen oder wesentlich neu gestalteten Arbeitsblättern zwei bis drei
unterschiedliche passende Beispiele aus [dem Index](README.md) heranziehen:
etwa für Text/Bild, Auftragshierarchie und Arbeitsmodus. HTML/CSS und lokale
Bilder zusammen lesen, die gewählten vollständigen Seiten im Browser ansehen.
Fehlenden Bild-/Browserzugang offen benennen; bloß gelesenen Code nicht als
visuell geprüft ausgeben. Bei kleinen Revisionen den Änderungsauftrag umsetzen,
Unbetroffenes erhalten und keine neue Referenzrunde erzwingen.

Beim Vergleich fragen: Welche Entscheidung hilft den Lernenden bei der konkreten Aufgabe? Das kann etwa die Gliederung eines Auftrags, die Größe einer Antwortfläche oder die Bedienung eines Eingabefelds sein. Bewährtes CSS darf wiederverwendet
werden. Fachliche Handlung und gewünschter Umfang bestimmen die neue Anordnung;
keine vollständige Seite, feste Aufgabenfolge oder Farbpalette erzwingen.

- **Kopf:** erkennbare Einordnung, dominanter Titel, kleinere Kontextzeile und
  Linie oder Kopffläche. Transport/City Bikes/Opioide zeigen kräftige Serifentitel;
  Lesebegleitung und Motorblätter zeigen alternative serifenlose Köpfe.
- **Hauptaufträge:** deutlich hervorgehobene Einheiten mit genügend Abstand zur
  Bearbeitung. Helle Fläche, Akzentkante und Nummern sind bewährte Möglichkeiten.
  Ein Gesamtauftrag darf unnummeriert bleiben. Unterfragen kompakter gestalten.
- **Antwortflächen:** am erwarteten Inhalt und Handschriftraum ausrichten.
  Kurze Hörantworten, Satzentwürfe und mehrsätzige Begründungen brauchen andere
  Flächen. Die technischen Druck-/Feldregeln besitzt der HTML-Skill.
- **Satzspiegel:** Für reguläre A4-Arbeitsblätter gelten 10 mm oben und unten sowie 13 mm links und rechts. Bei Papierüberlauf den Inhalt innerhalb dieses Rahmens überarbeiten. Für neue Bögen und ihre Lösungen die [Druckfreigabe](../unterricht/00_ARBEITSWEISE_UNTERRICHT.md#verbindliche-druckfreigabe-für-unterrichtsmaterial) anwenden.
- **Seiten:** Umfang, Ausrichtung und Aufteilung aus Auftrag und Material planen.
  Lesetext und Aufgaben können eigenständige Teile bilden. Explizite Wünsche
  wie Querformat oder eine Aufgabe pro Seite berücksichtigen; kein bloßes
  Drehen, Verkleinern oder Fülltext zum Erreichen einer Seitenzahl.
- **Abschluss:** die Referenzen zeigen eine dezente Linie und Seitenangabe unten
  am Satzspiegel. Platz dafür einplanen, keine Überlagerung der Antwortfelder.
  Nutzerwünsche und vorhandene Gestaltung bei Revisionen haben Vorrang.
- **Name, Datum und Bearbeitungszeit:** nur auf Wunsch hinzufügen. Eine genannte
  Unterrichtsdauer dient zunächst der Planung. Sachliche Zeiten im Lernmaterial
  sind davon unabhängig.
- **Mehrseitige Englisch-Leistungskontrollen:** Den Namen oben auf jeder
  Aufgabenseite erfassen, damit lose Blätter zugeordnet werden können. Das Datum
  steht nur auf der ersten Seite des Gesamttests. Beim Prüfen beide Testteile
  in ihrer gemeinsamen Seitenfolge ansehen. Beispiel: [Listening](english-assessment-listening/pages.html)
  und [schriftlicher Teil](english-assessment-written/pages.html).

Vor Abschluss Entwurf und ausgewählte Referenzen auf vergleichbar klare
Hierarchie, Lesefluss, Bildbezug und Antwortflächen prüfen. Betrachtete Referenzen
und übertragene Entscheidungen knapp in der Materialnotiz festhalten. Bewusste
Nutzerabweichungen sind kein Layoutfehler. Inhalt, technische Prüfung, tatsächliche
Druckabnahme und Unterrichtserprobung bleiben getrennte Nachweise.

Diese Orientierung gilt für Arbeitsblätter. Digitale Spiele, Quizze und andere
HTML-Embeds erhalten ihre passende Interaktion und brauchen keine Papieroptik.

## Tastatursteuerung für ein Kreuzworträtsel

Diese Referenz passt zu einem Arbeitsblatt mit einem Buchstaben pro Kästchen, waagerechten und senkrechten Wörtern und gemeinsamen Kreuzungsfeldern. Bei freien Textantworten bleibt die übliche Cursorbewegung innerhalb des Textes sinnvoll.

Im [Arbeitsblatt](bio-synapse-kreuzwortraetsel-zellmembran/index.html) ist jede belegte Position ein beschriftetes Textfeld. Seine ID enthält Zeile und Spalte. Eine Kreuzung hat genau ein Feld, dessen zugängliche Beschriftung beide Wörter nennt. Der Fokus ist im eingebetteten Stylesheet sichtbar.

Der `keydown`-Handler am Ende der HTML-Datei berechnet für einen einfachen Pfeiltastendruck die benachbarte Koordinate. Gibt es dort ein Feld, fokussiert er es und markiert den vorhandenen Buchstaben zum Überschreiben. Bei einer Lücke oder am Rand bleibt der Fokus stehen. Im Lösungswort folgt Links/Rechts der Reihenfolge der ausfüllbaren Felder und überspringt das gedruckte G. Tab bleibt für die gewöhnliche Formularnavigation verfügbar.

Beim Ableiten eines neuen Rätsels Gitter, Hinweise, Beschriftungen und Lösungswort gemeinsam anpassen. Stabile Feld-IDs erlauben der vorhandenen Tafelraum-Zustandsbrücke, Buchstaben beim erneuten Öffnen und zwischen Lehrer- und Room-Canvas zuzuordnen. Das Beispiel verwendet dafür in `window.tafelraumLive` die bisherigen Formularschlüssel. Der aktive Fokus bleibt jeweils im bedienten Fenster.

**Kurzer Funktionstest:** Bei Wort 1 mit ↓ und ↑ wechseln. An der Kreuzung mit Wort 7 nach rechts und wieder nach links gehen. An einer Lücke den Pfeil noch einmal drücken. Im Lösungswort von Feld 6 über das vorgegebene G zu Feld 8 und zurück wechseln. In Lehrer- und Room-Canvas jeweils einen Buchstaben eingeben und seine Übernahme im anderen Fenster prüfen.
