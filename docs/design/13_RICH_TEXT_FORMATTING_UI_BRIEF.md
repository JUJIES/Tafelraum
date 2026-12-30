# UI Brief – Textformatierung und verschiebbare Palette

**Stand:** 28. Dezember 2026
**Status:** Einzeilige Formatleiste bei Textauswahl und Eingabe, Touchwirkung auf Zielhardware offen

## Kontext

- **Oberfläche/Zustand:** freier oder an eine Form gebundener Canvastext in der Surface-Lab-Shell
- **Zielnutzer:** Lehrkraft bei der schnellen Unterrichtsdurchführung und bei der Unterrichtsvorbereitung
- **Primäre Handlung:** Text schnell bearbeiten oder bei Bedarf ein Objekt beziehungsweise eine Textstelle gezielt formatieren
- **Designfrage:** Bleiben die häufigen Textaktionen erreichbar, ohne Unterrichtsinhalt mit der gesamten Palette zu verdecken?

## Scope

- Die Auswahl des gesamten Textobjekts formatiert den gesamten Text. Eine Auswahl im Texteditor formatiert nur die markierten Zeichen; Ausrichtung betrifft die berührten Absätze.
- Bei formgebundenem Text richtet `Textblock oben/mittig/unten` den gesamten Block innerhalb der Form aus, unabhängig von einer Zeichenmarkierung. Die Ausrichtung bleibt beim Wechsel zwischen Ansicht und Editor stabil.
- Farbe, Schriftart, Kursiv, Unterstreichen und Durchstreichen sind für eine Zeichenauswahl erreichbar.
- Bei Auswahl und Eingabe erscheint die einzeilige Palette automatisch. Der Doppelklick öffnet den Editor. Es gibt keine zusätzlichen Buttons für Bearbeiten oder Anzeigen der Palette. Abdecken bleibt in der zentralen Werkzeugleiste.
- Die Palette lässt Platz für die Griffe der freien Textbox. Eckgriffe skalieren Text und enthaltene Schriftgrößen gemeinsam, seitliche Griffe verändern nur die Umbruchbreite. Größenstufen entfallen. Das native Eingabefeld behält seine echte Textbreite. Bei Formtext ist die Form der Anker.
- Die Palette verwendet einen eigenen, mindestens 48 Pixel großen Drag-Griff. Ihr verschobener Platz bleibt während der Bearbeitung erhalten; ein neues Textziel erhält wieder eine passende Ausgangsposition.
- Absatzaktionen und Zeichenaktionen sind getrennt gruppiert. Bei Platzmangel scrollt der mittlere Bereich horizontal. Griff und Farbe bleiben sichtbar.
- Kein permanenter Eigenschafteninspektor, keine zusätzliche Werkzeugleiste und kein frei editierbarer HTML-/Websiteimport.
- Im Bearbeitungsmodus liegen Markierung und Cursor über den sichtbaren Zeichen. Sie nutzen dieselbe Zeilenberechnung wie die abgeleitete Rasterfassung; das native Eingabefeld hält weiter Tastatur, Zwischenablage und Undo. Auswählen erfolgt direkt auf dem sichtbaren freien oder formgebundenen Text.
- Ein Doppelklick in freien oder formgebundenen Text markiert den vollständigen geschriebenen Absatz. Bei Aufzählungen gehört das Aufzählungszeichen dazu; ein automatischer Zeilenumbruch teilt den Punkt nicht. Das gilt bereits beim Doppelklick zum Öffnen des Editors und bei weiterem Doppelklick im Editor. Mit Alt/Option plus Doppelklick bleibt die gezielte Wortauswahl erreichbar; einfacher Klick und Ziehen behalten ihre Cursor- und Bereichsauswahl.
- Ein automatisch umbrochener Aufzählungspunkt verwendet einen hängenden Einzug: Folgezeilen beginnen unter dem Text nach `• `, nicht unter dem Aufzählungszeichen. Das gilt für freie und formgebundene Texte sowie für bereits gespeicherte einfache Aufzählungen. Der Text bleibt als Klartext im nativen Eingabefeld editierbar; die gemeinsame Zeilenberechnung steuert Anzeige und Auswahl.
- Beim Tippen und Löschen zeichnet dieselbe flüchtige Ebene den Text direkt. Nach Abschluss bleibt sie bis zur fertigen technischen Bildfassung sichtbar; die lokale Bildübergabe darf kein Platzhaltersymbol zeigen. Die Live-Projektion zeigt die aktuelle Textfassung unabhängig von der lokalen Bearbeitungs-Transparenz.
- Beim ersten Formatieren und beim Zurückschalten bleibt die Grundlinie erhalten. Die Textvorschau und die fertige Darstellung verwenden dieselben Schriftmetriken wie der native Canvastext. Nur bewusst unterstrichener Text erhält eine Linie.
- Beim Wechsel von der Objektauswahl in die Bearbeitung bleiben Zeichenpositionen und automatische Zeilenumbrüche unverändert. Die abgeleitete Textgrafik wird erst nach Registrierung und Laden der benutzten Schriften erstellt; bei später eintreffender Schrift wird sie erneuert.
- Beim Öffnen bleibt die ruhende Textgrafik bis zum ersten fertig gezeichneten Vorschau-Frame sichtbar. Die Vorschau wird erst mit geladenen Schriften gezeigt, damit weder ein leeres Zwischenbild noch eine kurz andere Schrift auftritt.

## Text und Referenz

- Die Leiste heißt `Textgestaltung`. `Formatleiste verschieben` bewegt nur die Palette. Freien Text zieht man direkt auf der Tafel. Die Namen der Schrift-, Absatz-, Farb- und Zeichenaktionen bleiben erhalten.
- Der bestehende Screenshot mit mehrzeiligem, zentriertem Text auf einer blauen Form ist die Referenz für verdeckte Textstellen.

## Abnahme

- Die Palette lässt sich am Griff aus dem Textbereich ziehen, ohne die Textauswahl zu verlieren.
- Auswahl und Doppelklick zeigen dieselbe einzeilige Palette. Sie verschwindet beim Abwählen und bleibt bei gesperrtem Text ausgeblendet.
- Die Textbox lässt sich mit sichtbarer Palette proportional skalieren. Ein nachfolgender Farbwechsel erhält die Größe.
- Gesamtobjekt und Zeichenauswahl ergeben unterscheidbare, nach Reload und Undo stabile Resultate.
- Browserprüfung umfasst kleinen Viewport, Hell/Dunkel und mehrzeiligen Formtext. Touch und Stift bleiben am Legamaster zu prüfen.
- D-165 prüft zusätzlich per realem Mauszug und Doppelklick Wort, Zeile und mehrere Absätze bei gemischter Ausrichtung und Schriftgröße. Ein ausgewähltes Wort muss nach Formatieren, Ersetzen, Undo/Redo und Reload korrekt bleiben.
- D-167 prüft den Kursivbutton in derselben Gruppe wie Unterstreichen und Durchstreichen: ein markiertes Wort und ein ganzes freies Textobjekt müssen sich unabhängig formatieren und nach Undo/Redo sowie Reload erhalten bleiben.
- D-168 prüft einen kurzen freien Text nahe dem oberen Rand, mehrzeiligen Formtext und Text nahe der unteren Werkzeugleiste: Die Formatleiste bleibt außerhalb der Schrift und erreichbar.
- D-169 prüft einfachen sowie teilweise formatierten Text: Der erste und ein weiterer Doppelklick wählen genau den getroffenen Absatz, ein Aufzählungszeichen gehört zur Auswahl, und ein umbrochener Absatz bleibt zusammen.
- D-170 vergleicht vor und nach dem Editierwechsel dieselben sichtbaren Glyphen und Umbrüche auf einer Form und in einem freien Textobjekt, sowohl nach dem Laden einer Stunde als auch per Doppelklick.
- D-174 prüft den unmittelbaren Eintritt in den Editor bei Formtext und freiem Rich Text: Das ruhende Textbild bleibt bis zur gezeichneten Vorschau sichtbar; spätes Laden einer Schrift berechnet die Vorschaugeometrie neu.
- D-178 prüft lange Aufzählungspunkte während der Eingabe, nach Abschluss und nach Reload: Folgezeilen richten sich am Textanfang aus, normale Absätze bleiben unverändert und ein Doppelklick wählt weiterhin den ganzen Punkt.
- D-182 prüft Formtext mit bisher sichtbarer oberer Lage trotz gespeicherter Mittel-Ausrichtung: Ansicht und Editor zeigen denselben Block an derselben Stelle. Oben, Mitte und Unten gelten für den ganzen Block, erhalten eine Zeichenmarkierung und bleiben über Undo/Redo und Reload stabil.

## Ortsabhängige neutrale Textfarbe (D-275, 18. Oktober 2026)

Neue Textboxen über das Textwerkzeug wählen auf Rastermaterial lokal Schwarz oder
Weiß nach dem Median einer kleinen Pixelumgebung im vorhandenen Renderer. Zoom,
Drehung und Bildzuschnitt sind dadurch bereits enthalten; kein erneutes Laden oder
KI-/Netzwerkaufruf. Weiße lokale HTML-Arbeitsblätter verwenden ihren Papiergrund;
allgemeine eingebettete Apps erhalten keine behauptete Inhaltsanalyse. Akzentfarben
bleiben bewusst gewählt. Freier Canvastext behält die bestehende Themefarbe.

Vorhandene Texte, Objektkopien, Bearbeiten und normales Verschieben färben sich
nicht nachträglich um. Material-/formgebundener Text bleibt über die vorhandene
Bindung beim Themewechsel und Reload farbstabil, da das Blatt selbst ebenfalls
nicht invertiert wird. Freier neutraler Text folgt weiterhin dem Theme. Keine neue
Palette, Einstellung, gespeicherte Hintergrundanalyse oder zweite Materialbindung.
Externer Textpaste bleibt vorerst beim bestehenden Theme-Default.

Abnahme: Weißes/dunkles Rastermaterial, weiße HTML-Seite, freie Fläche, explizite
Akzentfarbe, bestehender Text, Themewechsel und Reload. Benutzerdefiniert dunkles
HTML ist durch die Weißpapier-Annahme nicht lokal pixelanalysiert und bleibt eine
bekannte Grenze; bei fehlendem/sicherheitsbedingt unlesbarem Raster fällt die
Erkennung auf den Canvasgrund zurück und blockiert die Eingabe nicht.
