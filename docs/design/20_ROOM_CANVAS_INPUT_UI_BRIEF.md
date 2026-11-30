# UI Brief – Werkzeuge im Room Canvas

**Stand:** 7. Oktober 2026

**Status:** lokaler Eingabeslice vorhanden; D-247 seit 8. Oktober 2026 in 0.1.43 veröffentlicht. Echter Touch- und Zweitbildschirmtest offen.

## Handlung und Designfrage

Eine Person schreibt oder markiert am vorderen Bildschirm auf dem gerade gezeigten Canvas, Clip oder Material, während die Lehrkraft am Mac unabhängig weiterarbeitet. Beim gemeinsamen Ausfüllen kann die Lehrkraft stattdessen am Mac ein HTML-Feld wählen und die weiterhin mit dem Mac verbundene Tastatur weitergeben. Sind Werkzeugwahl, Schreibposition und öffentlicher Inhalt dabei ohne Anleitung verständlich?

## Oberfläche

- Die lokale Leiste startet am unteren Rand und bietet `Hand`, `Stift`, `Marker`, `Radierer`, `Auswahl`, `Zurück` und `Vor`. Ein eigener Griff verschiebt die ganze Leiste frei innerhalb des Room-Fensters, auch mit Pfeiltasten; sie bleibt nach dem Schließen am gewählten Ort wieder erreichbar. Die Position gehört nur zum laufenden Raumfenster und verändert weder Stunde noch Lehrerleiste. Die Verlaufsschritte gelten für die im aktuellen Room-Durchlauf angelegten Striche und Objektänderungen und sind ohne verfügbaren Schritt deaktiviert. Bei offener Leiste blendet ein neutraler Fluent-Chevron nach unten die Werkzeuge aus; als einzelner Wiederöffner zeigt der Fluent-Werkzeugkoffer die Leiste wieder und stellt die Hand her. Beide Lehrer- und Room-Leisten verwenden dieselbe Zustandslogik. Die zugänglichen Namen benennen die jeweilige Aktion. Keine Lehrerregie, Archivnavigation, Clipanlage oder Materialablage vorne.
- Die Leiste verwendet dieselben offiziellen Fluent-Werkzeugicons und dieselbe ruhige Icon-plus-Label-Hierarchie wie die Lehrerleiste. Antippen von Stift oder Marker wählt das Werkzeug und öffnet direkt dessen gemeinsame Farb- und Strichstärkenpalette (Fein, Normal, Breit, Sehr breit); eine Wahl schließt das Menü. Farbe und Breite bleiben für Stift und Marker getrennt, nur im Raumfenster flüchtig, und werden mit dem fertigen Strich in derselben Stunde gespeichert. Die Werkzeugwahl verändert die Mac-Werkzeugleiste nicht. Die Ziele sind mindestens 48 × 48 CSS-Pixel groß, haben Fokusrahmen und einen klaren aktiven Zustand.
- Leiste und Wiederöffner verwenden die semantischen Hell-/Dunkel-Farbwerte der Lehreransicht, einschließlich der gewählten Farbvariante. Ein- und Ausblenden nutzen denselben kurzen Deckkraft-/Unschärfewechsel; bei reduzierter Systembewegung erfolgt der Wechsel unmittelbar. Die verborgene Leiste ist weder mit Zeiger noch Tastatur bedienbar.
- Ein Strich erscheint unmittelbar unter dem Stift. Über HTML-Material liegt eine flüchtige Vorschau derselben nativen Strichgeometrie oberhalb des Iframes; die endgültige Materialannotation ersetzt sie nach Hostbestätigung. Bei Ablehnung zeigt die Leiste einen knappen Fehler. Die normale Maus bleibt beim Bedienen sichtbar.
- Der Radierer zeigt einen kontrastreichen Kreis mit 48 CSS-Pixel Durchmesser, auch während Touchkontakt. Treffer verschwinden schon beim Wischen; schnelle Gesten prüfen auch den Weg zwischen Eingabepunkten. Marker werden anhand ihrer sichtbaren gefüllten Kontur getroffen, nicht anhand leerer Bereiche ihres Begrenzungsrahmens oder unsichtbarer Brückenkanten. Eine Geste bleibt eine gemeinsame Rückgängig-Aktion. Abbruch, Hostablehnung oder fehlende Bestätigung stellen die lokale Vorschau wieder her.
- Der Radierer entfernt per Tipp oder Wischgeste ausschließlich Stift- und Markerstriche; Texte, Formen, Arbeitsblattträger, Medien und Abdeckungen bleiben geschützt. Dieselbe Regel gilt in der Lehreransicht. `Auswahl` zeigt einen ruhigen Rahmen um genau ein getroffenes Objekt. Ziehen verschiebt es, der untere Griff ändert die Größe und der obere Griff die Drehung. Die Griffe besitzen mindestens 48 × 48 CSS-Pixel Trefferfläche und lassen sich mit Pfeiltasten schrittweise bedienen. Materialträger nehmen ihre gebundenen Annotationen und Abdeckungen bei Geometrieänderungen mit. Werkzeugwahl und Auswahl bleiben privat im Raumfenster; die bestätigte Änderung erscheint in beiden Ansichten.
- In der freien Canvasansicht folgt Room der Lehrerkamera auch mit offener Werkzeugleiste. Die Hand bleibt als neutraler Modus für HTML-Klicks erreichbar, verschiebt oder zoomt dort aber nicht die Raumkamera. Stift und Marker bleiben verwendbar. Nur ein gezeigter Clip oder ein einzelnes Material erlaubt bei offener Leiste weiterhin die eigene begrenzte Raumkamera; nach dem Ausblenden bleibt das gewählte Anzeigeziel erhalten.
- Das gesamte sichtbare HTML-Material ist vorne eine große Scrollfläche: Fingerziehen oder Mausrad scrollt zuerst den getroffenen inneren Bereich und danach die HTML-Seite. Ein kleiner Scrollgriff oder ein Wechsel in die Lehrerwerkzeuge ist dafür nicht nötig. Bei gewähltem Stift/Marker hat Zeichnen Vorrang. Die Lehrerfläche behält ihren eigenen Scrollstand.
- Im Handmodus treffen Tipp, Klick und Tastatur das HTML-Material direkt. Eingabefelder, Buttons und paketdefinierte Interaktionen bleiben vorne bedienbar; ein zusätzlicher Eingabeschalter erscheint nicht. Ein aktives Eingabefeld behält seinen Cursor, wenn die andere Seite ein anderes Feld ändert. Der fachliche Zustand wird über die bestehende HTML-Brücke in beiden Fenstern aktualisiert.
- Fokussiert die Lehrkraft am Mac ein Eingabefeld in lokalem HTML, markiert Room genau das entsprechende sichtbare Feld mit einer warmen, klaren Kontur und dem kleinen Label `Lehrkraft`. Bei aktiver Lehrereingabe zeigt es zusätzlich einen warmen blinkenden Schreibstrich oder die gewählte Textspanne. Standard-Textfelder, Textareas und `contenteditable` verwenden dafür die am jeweiligen Room-Feld gemessene Textgeometrie der Lehrer-Auswahloffsets; Felder ohne lesbare Textauswahl behalten allein die Feldkontur. Am Textende steht der Schreibstrich vollständig hinter dem letzten sichtbaren Zeichen, auch in WKWebView; ein abschließender Zeilenumbruch führt auf die leere Folgezeile. Bei reduzierter Bewegung steht der Schreibstrich ruhig. Die Projektion folgt innerem Scrollen, ist pointerdurchlässig und verschwindet beim Wechsel des Lehrerfelds, bei Klick außerhalb des Lehrer-HTML, Zielwechsel oder Room-Ende. Ein Klick vorne erhält die Feldkontur, gibt aber dem eigenen nativen Room-Cursor Vorrang. Room übernimmt keinen Keyboard-Fokus; die weitergereichte Tastatur schreibt weiterhin in die aktive Lehrerinstanz. Bei noch abweichendem Feldinhalt erscheint kein veralteter Schreibstrich. Feldwerte laufen über den bestehenden Fachzustand. Kein permanenter Lehrermauszeiger und keine zusätzliche Bedienleiste.
- Die kleine Raumvorschau auf der Lehrerfläche zeigt nur den bestätigten Ausgabestand. Ihr Bildinhalt ist nicht als dritte Arbeitsblattinstanz bedienbar; ihre Fenster- und Zentrieraktionen bleiben erreichbar.

## Invarianten und Grenzen

- Die Lehrkraft behält Auswahl, Werkzeug, Kamera und ihren eigenen Rückgängig-Verlauf. Room speichert keine eigene Stunde. Bestätigte Raumstriche, Radier- und Objektänderungen sowie ihr Zurücknehmen/Wiederholen ändern denselben Stunden-Snapshot, aber nicht den Lehrer-Verlauf. Der flüchtige Room-Verlauf wird beim Ende der Raumpräsentation oder Stundenwechsel verworfen. Ändert die Lehrkraft ein betroffenes Objekt danach selbst, überspringt Room dessen veralteten Verlaufsschritt.
- Ein Wechsel von Stunde oder Anzeigeziel bricht eine laufende Raumgeste ab. Zwischenstände gelten nicht als gespeichert.
- Hand und Auswahl öffnen unabhängige Textnotizen per Doppeltipp in einem fokussierten Textdialog. Übernehmen verwendet die beim Öffnen gesehene Objektversion und den vorhandenen Room-Verlauf. Mehrfachauswahl gehört nicht zu diesem Eingabeslice. HTML-Formularzustand und deklarierter Paketzustand sind gemeinsam; Eingabefokus, Auswahl und Scrollstand bleiben je Fenster getrennt. Der lokale Scrollstand wird bei einer neuen Room-Projektion desselben Ziels wiederhergestellt und beim Zielwechsel verworfen. Gleichzeitige Änderungen an verschiedenen JSON-Feldern werden zusammengeführt; für dasselbe Feld entscheidet die zuletzt angenommene Änderung. Objektänderungen werden nur gegen die zuletzt gezeigte Revision und unveränderte native Version angenommen.
- Remote Canvas bleibt im bestehenden Berechtigungs- und Teilnehmermodell.
- Der Lehrerfokus einschließlich der sichtbaren Textauswahl ist ausschließlich flüchtige lokale Room-Präsenz. Er gehört weder in den Stunden-Snapshot noch in die öffentliche Remote-Projektion oder die kleine Raumvorschau. Fehlt der gemeldete Feldschlüssel in der Room-Instanz, erscheint kein Marker. Die tatsächliche DOM-Auswahl und der Keyboard-Fokus bleiben je Fenster getrennt.

## Abnahme

`Room starten → Werkzeuge → Hand in freier Canvasansicht ziehen → Lehrerkamera bewegen → HTML vorne anklicken → Leiste über den Griff von einem Embed wegziehen → Stift auf Clip → Lehrkraft wählt anderes Objekt und markiert außerhalb → Marker vorne → Raumleiste schließen und am neuen Ort wieder öffnen → Room-Fenster neu öffnen → Stunde neu laden`. Die freie Raumkamera darf durch die Handgeste nicht abweichen und muss der Lehrerkamera auch bei offener Leiste folgen. Beide Striche müssen im Lehrerfenster und nach Reload erhalten bleiben, die Lehrerauswahl während der Raumeingabe bestehen bleiben und der gehaltene Clip darf bei privater Lehrerkamerabewegung nicht springen. Der Griff darf dabei keinen Strich erzeugen. Browserprüfung ist Vorprüfung; Stiftlatenz, Touchziele und Position am Legamaster beziehungsweise Beamer bleiben Hardwarebefunde.

Zusätzliche Fokusprobe: Zwei Felder im Lehrer-HTML nacheinander fokussieren, in Room Kontur, `Lehrkraft` und blinkende Schreibposition prüfen. Im Lehrerfeld mitten im Wort tippen, mit Pfeiltasten navigieren und Text markieren; Schreibposition, Markierung und Inhalt müssen vorne folgen, ohne das Room-Feld zu fokussieren. Textarea mit Umbruch und innerem Scrollen sowie `contenteditable` prüfen. Am Room-Feld tippen: der eigene native Cursor und Inhalt bleiben bedienbar. Außerhalb des Lehrer-HTML klicken entfernt den Hinweis. Clip-/Materialwechsel, Stundenwechsel und Room-Neustart dürfen keine alte Markierung zeigen. Den Ablauf mit weitergereichter Mac-Tastatur am erweiterten Display gesondert prüfen.

### Präzise Schreibposition bei unterschiedlichen Feldlayouts (14. Oktober 2026)

Die blinkende Lehrer-Schreibposition und Textmarkierung folgen der tatsächlichen Textauswahl. Room misst diese Textposition an seiner eigenen Feld-/Schriftgeometrie, statt Lehrerrechtecke proportional auf eine abweichende Feldbreite zu strecken. Eingabefokus und echte DOM-Auswahl bleiben je Fenster unabhängig; bewusste Eingabe mitten im Wort bleibt dort sichtbar. Prüffälle: schmal/breit wie Drug-Harm-Lückenfelder, letzter Buchstabe und mittlere Position, Auswahl, rechts-/zentriert ausgerichteter Text, Umbruch, inneres Scrollen, Inhaltszoom und eigener Room-Fokus.

## Gegenseitiger HTML-Feldfokus (Nutzerauftrag, 14. Oktober 2026)

- Wählt jemand im lokalen Room ein HTML-Eingabefeld, markiert die Lehreransicht sofort das entsprechende Feld blau mit `Schüler`, auch ohne Wertänderung. Room behält seinen eigenen nativen blauen Eingabefokus. Die vorhandene Gegenrichtung bleibt orange mit `Lehrkraft`.
- Beide Richtungen verwenden dieselbe passive Feld-/Textpräsenzdarstellung. Schreibstrich und Textauswahl werden im empfangenden Feld gemessen; lokaler echter Fokus/Cursor hat Vorrang. Keine Kamera-, Dokument-Scroll-, Werkzeug- oder Auswahlübernahme; nur der schon vorhandene innere Textviewport darf den projizierten Schreibstrich sichtbar halten.
- Der bestehende lokale Room-Kanal transportiert Präsenz getrennt von fachlichen Eingaben. Nur die bestätigte aktuelle Generation/Revision und eine darin sichtbare Materialinstanz dürfen die Lehrer-Markierung setzen. Kein zweiter Zustandspfad für Feldwerte, kein Archiv-/Undo-Inhalt und keine Remote-Präsenz.
- Feldwechsel bewegt die Markierung; Klick außerhalb, Ziel-/Stundenwechsel, vollständiges Verdecken, Entfernen und Room-Ende räumen sie auf. Verspätete Meldungen dürfen keine alte Markierung wiederherstellen. Ein Fensterfokuswechsel erhält die letzte Feldkontur, blendet den inaktiven projizierten Schreibstrich aber aus.
- Abnahme: Room-Feldwahl vor Eingabe, leeres Feld, Feld-/Materialwechsel, beide gleichzeitigen lokalen Eingaben, Cursor-Endposition/Markierung, entfernte/abgedeckte Instanz, Ziel-/Stundenwechsel, verzögerte Meldung, Schließen und Reload; Browser und native Mac-Ansicht, Touch separat.


## Einheitliche Annotationbewegung – Nutzerauftrag 15. Oktober 2026

Text ohne Formcontainer sowie Stift- und Markerstriche verwenden bei bewusster Einzelbewegung dieselbe Blattbindung in Lehrer und Room: innerhalb bleibt sie erhalten, außerhalb wird sie gelöst, Zurücklegen beziehungsweise Wechsel auf ein anderes Blatt bindet neu. Der sichtbare Mittelpunkt entscheidet beim Abschluss; bloße Blattbewegung bindet nichts. Ziehen und Pfeiltasten verwenden dieselbe Entscheidung. Die vorhandene geclippte HTML-Projektion hält auch bewegte Stift-/Markerinhalte durchgehend sichtbar. Room erhält nur eine flüchtige, abgeleitete lokale Vorschau bis Bestätigung; kein zweiter Speicherpfad oder Remote-Vertrag. Echter Feldfokus und Textbearbeitung bleiben unverändert fensterlokal.

Room-Befehle und sein Undo arbeiten auf kanonischen Gruppen und echten Sperren, unabhängig vom Lehrer-Radierwerkzeug. Nur die native Engine erhält dessen Hilfszustand. Echte Objektsperren bleiben wirksam. Position und Bindung bilden einen gemeinsamen Verlaufsschritt; Ablehnung/Abbruch entfernt die Vorschau. Abnahme: alle drei Objektarten innen/außen/zurück/anderes Blatt, beide Fenster, Pfeiltasten, unterschiedliche HTML-Scrollstände, Zoom/Pan, Lehrer-Radierer während Room-Blattbewegung, Löschen, Undo/Redo, Reload. Mehrfachauswahl und in Formen gebundener Text behalten ihre bestehenden Gruppenwege; reale Touch-/Stiftabnahme bleibt separat.


### Textgrößenänderung D-265 (0.1.58)

Einzelner Standalone-Text verwendet [dieselben sechs Textgriffe](22_TEXTBOX_HANDLES_UI_BRIEF.md) wie die Lehrerfläche. Der bestehende lokale Objektbefehl trägt zusätzlich die Textgriffabsicht; keine neue Bearbeitungsfreigabe für Remote. Der Host berechnet Breite/Umbruch beziehungsweise proportionale Schrift aus seiner kanonischen Quelle. Flüchtige Vorschau und Rahmen bleiben bis zur bestätigten Mutation zusammen; bei Rich Text wird die alte abgeleitete Grafik ersetzt, nicht doppelt gezeigt. Materialbindung ändert sich durch Größenänderung/Drehen nicht.

## Bestätigte HTML-Eingabebereitschaft (30.10.2026)

Beim Start, Stunden- oder Clip-/Materialwechsel bleibt die HTML-Fläche zunächst
für Pointer und Tastatur gesperrt. Die HTML-Fläche ist bis
zur passenden Hostbestätigung gedämpft und als beschäftigt ausgezeichnet. Erst die akzeptierte `shown`-Meldung der
aktuellen Generation/Revision führt zur Eingabefreigabe. Kein zusätzlicher
Schalter oder neuer Bedienhinweis. Ein bereits fokussiertes Feld verliert beim
Sperren den Eingabefokus; nach Freigabe wird kein Fokus automatisch gesetzt.
Normale fachliche Antwortänderungen sperren die Fläche nicht erneut.
Lehreransicht und Remote-Berechtigungen bleiben getrennt.

## Strichende, Entwürfe und Rückmeldung bei der Eingabe

Ein im Clip gestarteter Stift- oder Markerstrich endet am ersten Schnitt seiner
Mittellinie mit dem Rand. Das gilt auch für die gedrehte Materialeinzelansicht.
Beim Zielwechsel schließt der Room-Textdialog. Ein erneuter Doppeltipp auf
dieselbe Notiz öffnet ihren ungespeicherten Entwurf in derselben Stundengeneration.
Abbrechen verwirft den Entwurf, Übernehmen schreibt über den Lehrerhost.
Überschreitet eine Notiz 50.000 Zeichen, lässt sich der vollständige Text im
Dialog kürzen. Bei einem zu großen Arbeitsblattzustand erscheint der Hinweis
am Bildschirmrand, auch in einem gezoomten Ausschnitt.
