# Animationstechniken nach Lernhandlung

Fünf stumme Textfassungen mit editierbarem SVG. Wähle bei Bedarf eine passende Bewegung aus. Stil, Dauer und Zahl der Abschnitte sind frei. Der [Erklärleitfaden](../README.md) beschreibt, wie du aus einer Quelle ein Paket erzeugst und prüfst.

## [Wetter](wetter.js) · Ein Luftpaket verfolgen

Der Pfeil folgt der Luft über den Berg und dreht sich mit der Bahn. Eine Schnittmaske begrenzt den Regen am Hang. Im ersten Entwurf blieben Luv und Lee unerklärt. Halte beim ersten Auftreten jeder Seite an. Die Windrichtung muss die Zuordnung „dem Wind zugewandt“ und „vom Wind abgewandt“ verständlich machen. Prüfe beim Aufstieg auch die Reihenfolge. Erst erreicht die Luft die Sättigung, dann bilden sich Wolkentröpfchen. [Fachgrundlage zur Wolkenbildung](https://www.weather.gov/source/zhu/ZHU_Training_Page/clouds/cloud_development/clouds.htm)

## [Lauf](lauf.js) · Den Moment ohne Bodenkontakt erkennen

Die Kamera folgt der Figur. Zielpunkte für die Füße bestimmen die Gelenkwinkel. Ein weißer Bahnstreifen täuschte Bodenkontakt vor. Eine eigene Bodenlinie und zwei kurze Abstandsanzeigen machen die Flugphase erkennbar. Gehe Absprung und Landung bildweise durch. Zwischen beiden Ereignissen muss unter beiden Schuhen Luft bleiben. Die Phasen sind unterschiedlich gedehnt und eignen sich nicht zur Zeitmessung. [Studie zur Laufbewegung](https://pmc.ncbi.nlm.nih.gov/articles/PMC11644620/)

## [Fläche](flaeche.js) · Begründen, warum die Fläche gleich bleibt

Das Dreieck gleitet ohne Drehung oder Größenänderung vom Parallelogramm zum Rechteck. Gestrichelte Linien zeigen Ausgangs- und Zielposition. Halte auf halbem Weg an. Eine Maßlinie an der unvollständigen Grundseite wäre irreführend und bleibt deshalb ausgeblendet. Die Formel erscheint in Bild und Untertitel erst nach dem Zusammenfügen. Prüfe bei anderer Schräglage, ob der Lotfuß noch auf der Grundseite liegt. [Open Up Resources zur Flächenzerlegung](https://access.openupresources.org/curricula/our6-8math-tn/en/tn/grade-6/unit-1/family.html)

## [Satz](satz.js) · Satzposition und Wortnummer unterscheiden

„Mila“ und „am frühen Morgen“ tauschen auf getrennten Bahnen die Plätze. „fährt“ bleibt stehen. Eine zu breite Klammer machte die Zählung mehrdeutig. Prüfe das Schlussbild von oben nach unten. Die erste Klammer umfasst genau „Am frühen Morgen“. Die Wortzählung darunter zeigt „fährt“ als viertes Wort an zweiter Satzposition. [IDS grammis zur Verbzweitstellung](https://grammis.ids-mannheim.de/terms/view/289)

## [Fähre](faehre.js) · Die gesamte Strecke ablesen

Die feste Maßlinie kennzeichnet die 450 m zwischen Start und Ziel. Nur die Fähre legt diese Strecke zurück. Variante A zeichnet Schiff, Wellen und Wolken direkt in SVG. Für diese Szene waren weder PNG noch eine Vektorisierung mit VTracer nötig. Auch die kleinen Umgebungsbewegungen folgen der Playerzeit. Pausiere auf halber Strecke, springe vor und wieder zurück. Schiff, Wellen und Wolken müssen stillstehen und bei gleicher Zeit wieder gleich aussehen. Die Maßlinie bleibt durchgehend an beiden Endpunkten verankert.
