# Unterrichtsworkflow in Tafelraum

**Grundlage:** D-331 und die jeweils einschlägigen Fachentscheidungen
**Status:** Integrationsvertrag; keine Verallgemeinerung fachlicher oder gestalterischer Unterrichtsregeln

## Gemeinsamer Einstieg und eigene Unterrichtsregeln

Dieser Workflow und die Format-/Archivverträge sind die gemeinsame Grundlage.
Ein frischer Checkout und ein neu angelegtes Archiv benötigen keine persönlichen
Regeldateien, Fallkarten oder früheren Unterrichtsstände. Der aktuelle Auftrag
liefert Zielgruppe, Lernhandlung und Ausgabeformat; fehlende fachlich notwendige
Angaben klären, keine frühere Reihe oder Unterrichtspraxis erfinden.

Eigene Regeln bleiben maßgeblich in ihrem benannten Geltungsbereich:

- Die aktive Archivbasis mit `node scripts/tafelraum-unterricht.mjs status --url "$APP_URL"`
  bestimmen. `APP_URL` ist die Adresse aus dem Startauftrag der gewünschten
  Instanz. Darin vorhandene `_rules/source/ARBEITSWEISE_UNTERRICHT.md` und
  `_rules/source/SPIEGELMODELL_V0_1.md` vor entsprechender Unterrichtsarbeit
  vollständig lesen. Weitere ausdrücklich benannte eigene Regeln ebenso beachten.
- Im persönlichen Entwicklungsbestand vorhandene Herkunftskopien unter
  `data/unterrichtsarchiv/_rules/source/` gelten weiterhin für die dazugehörige
  Unterrichtsarbeit. Das ist eine lokale Kontextquelle, kein Rückfallziel für
  Archivbefehle und keine öffentliche Installationsvoraussetzung.
- Vorhandene reihenlokale Dokumente wie `reihenspiegel.md`, `README.md`, Reflexionen
  und Feedback nur für die betreffende Reihe und in ihrem benannten Umfang lesen.
  Ohne solche Dokumente aus Auftrag und tatsächlichem Archivbestand weiterarbeiten;
  weder einen Reihenspiegel als Voraussetzung anlegen noch vergangenen Unterricht
  rekonstruieren oder als gehalten ausgeben.
- Fehlende **optionale** Dateien sind ein normaler Erstzustand. Eine ausdrücklich
  vorausgesetzte, aber fehlende Regel oder ein Lesefehler ist dagegen zu klären;
  vorhandene Regeln nicht still ignorieren. Private Dateien nicht aus einem
  anderen Profil/Archiv beschaffen oder in den öffentlichen Quellstand kopieren.

Unveränderte Herkunftskopien bleiben Herkunftsnachweise; einzelne Entscheidungen
werden durch ihre Ablage nicht zu allgemeinen Produktregeln. Die technischen
Tafelraum-Vorgaben unten gelten unabhängig davon, einschließlich Druckfreigabe
und D-259 für neue hybride HTML-Arbeitsblätter.

## Unterricht weiterentwickeln

Was wurde nachweislich bearbeitet, was ist nur geplant oder vorbereitet?
Ein Termin, ein gespeicherter Clip oder ein ausgefülltes Feld allein belegt
weder Durchführung noch Lernerfolg. Nutze gezielt den vereinbarten Reihenstand
und passende Rückmeldungen. Bei fachlichem Bedarf kann schon eine frühere
Stunde aus dem freigegebenen Archiv eine hilfreiche Darstellung zeigen.
Sobald die Frage beantwortet ist, beende die Suche. Keine Archiv-Rundschau.

Entscheide aus dem nächsten Lernziel, ob Übernehmen, Anpassen, Kombinieren oder
ein neuer Ansatz mehr hilft. Was brauchen Lernende beim Wechsel des Mediums?
Bei geänderter Gruppengröße oder Reihenfolge auch betroffene Aufträge, Lösungen
und Clipziele abgleichen. Persönliche Vorlieben bleiben in ihrem Geltungsbereich.

Beispiel: Für Kurzvorträge über erfundene Inseln könnte eine Probeerzählung
zeigen, welche Unterschiede sich beim Zuhören tatsächlich notieren lassen.
Für eine freie Diskussion wäre vielleicht eine gemeinsame Karte ergiebiger.
Weder Tabelle noch Vortrag sind Vorgaben.

## Material zuerst: verbindliche Autorisierungsstufen

Unterrichtsmaterial wird standardmäßig zunächst ausschließlich im Ausgabebereich erstellt, geprüft und mit der Lehrkraft abgestimmt. Ein Auftrag wie `erstelle`, `überarbeite`, `bereite vor` oder `prüfe das Material` autorisiert deshalb weder die Anlage einer Stunde noch die Übernahme in ein Stundenarchiv oder auf eine Unterrichtsfläche.

Die drei Stufen sind getrennt:

1. **Ausgabebereich:** Materialentwurf, lokale Vorschau, technische Prüfung und Überarbeitung;
2. **Materialarchiv:** ausdrücklich angeforderte additive Übernahme in eine vorhandene Stunde;
3. **Canvas:** ausdrücklich angeforderte Platzierung des archivierten Materials auf der Fläche.

Die Lehrkraft kann mehrere Stufen bereits im Ausgangsauftrag freigeben. Ohne eine solche Angabe endet Materialerstellung nach Stufe 1. Eine reine Archivfreigabe endet nach Stufe 2 und verändert den Canvas nicht. Dadurch bleiben typische drei- oder viermalige Überarbeitungen schnell, und zustandsreiche UI-Aktionen werden erst ausgeführt, wenn das Material fachlich und visuell hinreichend geklärt ist.

## Zielstunde aus jedem Chat (D-304)

Der gewählte Agent unterstützt die Vorbereitung; Tafelraum hält das kanonische Archiv und dient der
Präsentation sowie dem gemeinsamen Unterricht. Ein Chat ist keine feste
Reihenzuordnung. Aktueller ausdrücklicher Zielauftrag hat Vorrang vor einem
bisherigen Gesprächsziel; die offene App-Stunde ersetzt kein genanntes Ziel.
Materialquelle und Zielstunde unabhängig auflösen. Der neue lokale Skill
`tafelraum-unterricht-organisieren` nutzt `scripts/tafelraum-unterricht.mjs`,
findet reale aktive Stunden und nennt Klasse → Fach → Reihe → Stunde.
Nur bei tatsächlicher Mehrdeutigkeit nachfragen.

„Gut, füge hinzu“ autorisiert bei eindeutigem Bezug die Archivierung des
besprochenen Materials. „Bereite den Canvas vor“ und „clippe die Materialien“
autorisieren die entsprechenden Schritte für das bekannte Ziel. Mehrere Stufen
können im selben Auftrag beauftragt sein; bekannte Angaben oder Freigaben nicht
wiederholt abfragen. Materialerstellung allein bleibt Stufe 1. Inhalt, Gestaltung,
HTML-/Room-Prüfung und Druckstatus folgen den Regeln unten.

Der Agentstandard bindet Anlage und Import an den laufenden Archivserver, ohne
stille Dateifallbacks. Der ältere Archivbefehl unten bleibt für explizite
Offline-/Migrationsarbeit dokumentiert. Aktueller Vertrag und Beispiele:
[Unterricht organisieren](../implementation/47_TEACHING_AGENT.md).

## Verbindliche Canvas-Abnahme für ausfüllbare Arbeitsblätter

Die Regel gilt für alle Fächer, ausdrücklich auch für Englisch.

1. Liegt beim beauftragten Einfügen oder Austauschen eines Arbeitsblatts eine
   ausfüllbare HTML-Fassung vor, diese als interaktives HTML-Embed auf dem
   Canvas platzieren. PDF, Screenshot und Rasterbild dienen gegebenenfalls
   als Druck- oder Archivfassung.
2. Nach dem Einfügen das platzierte Embed in der laufenden Tafelraum-App
   öffnen. In einem repräsentativen Antwortfeld kurz eine Eingabe machen,
   prüfen, ob sie sichtbar übernommen wird, und die Testeingabe wieder
   entfernen. Bei unterschiedlichen Feldtypen je einen prüfen. Die
   Vorschau außerhalb des Canvas ersetzt diese Prüfung nicht.
3. Erst nach erfolgreicher Eingabeprobe und bestätigter Speicherung die
   Platzierung als geprüft melden. Scheitert die Probe, das Embed
   korrigieren oder die offene Prüfung konkret benennen.

## Verbindliche Druckbarkeit von Arbeitsblättern

Ein Auftrag für ein `Arbeitsblatt`, `AB` oder `Hybrid-Arbeitsblatt` umfasst grundsätzlich eine druckbare Ausgabe. Bei HTML muss das Paket eine echte `print`-Fähigkeit mit A4-Vorlage besitzen. Ausnahme: ausdrücklich bestellte rein digitale Fassung oder anderes Ausgabeformat. Aktuelle Canvas-Nutzung, ein früherer digitaler Bogen oder vorläufig kein geplanter Ausdruck sind keine stillschweigende Ausnahme. Ausgabeweg, Soll-Seitenzahl und eine bewusste Ausnahme mit Nutzerquelle werden vor Erstellung im Brief festgehalten.

Für HTML-Arbeitsblätter sind `check-interactive-material.mjs --require-print` und bei freigegebener Übernahme `install-interactive-material.mjs --require-print` verbindlich. Der gemeinsame Paketleser bricht bei fehlender Druckfähigkeit ab und prüft deklarierte A4-Einstellungen sowie die lokale Einstiegsdatei. Der bisherige Basischeck bleibt für digitale Tools und ausdrücklich digitale Arbeitsblätter nutzbar; sein Erfolg allein belegt keine Arbeitsblattfreigabe. Keine Titel-/Ordnerheuristik und keine neue Materialkategorie im Manifest.

Zur Vorprüfung gehören technische Paket- und A4-Checks sowie die agentische
Qualitätskontrolle der aktuellen Fassung. Bei neuen oder druckrelevant
geänderten Arbeitsblättern alle betroffenen gerenderten Druckseiten beider
Fassungen und die relevanten digitalen Zustände ansehen. Inhalt, Lesefluss,
Seitenumbrüche und Schreibraum anhand des Auftrags beurteilen. Technische
Fehler vor der Übergabe beheben. Automatisch erzeugte Prüf-PDFs sind
vorübergehende Hilfsmittel. Archiviert werden die beiden HTML-Fassungen.
Ein eigenständiges PDF kann ausdrücklich beauftragt werden.

**Übergabe bei offener nativer Druckfreigabe (8. Dezember 2026).** Im
autorisierten selbstständigen Arbeitsmodus darf ein Arbeitsblatt nach
erfolgreicher technischer Vorprüfung und agentischer Qualitätskontrolle
archiviert und auf dem Canvas platziert werden. Die beauftragten Stufen
bestimmen die erlaubten Änderungen. Liegt die native Druckabnahme noch
nicht vor, den Stand als „technisch vorgeprüft, native Druckfreigabe offen“
melden. Der offene native Druckstatus allein erfordert keine zusätzliche
Bestätigung. Die Lösungsfassung bleibt separat erreichbar. Auf den Canvas
kommt regulär die Schülerfassung.

## Standard für neue hybride HTML-Arbeitsblätter (D-259)

Die Nutzerentscheidung vom 14. Oktober 2026 gilt standardmäßig für neue Hybrid-ABs im Tafelraum-HTML-Workflow. Die Lehrkraft muss die technischen Layoutdetails nicht bei jedem Materialauftrag erneut angeben. Sie legt Inhalt, Lernziel und gegebenenfalls Ausgabeformat fest; die Standardpipeline übernimmt den Papier-/Interaktionsvertrag.

- `tafelraum-unterrichtsmaterial` führt in den Reihenkontext und übergibt HTML an `tafelraum-interactive-html`. Das ist der gemeinsame Einstieg, keine dritte Materialpipeline.
- Neue hybride HTML-Pakete deklarieren `print.layout = shared-pages`, denselben Bildschirm-/Druck-Entry und vollständige `data-tafelraum-page`-Abschnitte. Initial sind Seitenproportionen, Aufgabenanordnung und Seitenumbrüche in Lehrer-/Room Canvas und Druck gleich. Die erste vollständige A4-Seite bildet den Ausgangsviewport; weitere Seiten scrollen im Dokument.
- Zugehörige Lösungsblätter, ausgefüllte Fassungen und Musterantworten übernehmen diesen Modus automatisch: ebenfalls gemeinsame A4-Seiten, dieselbe Orientierung, korrespondierendes Grundlayout und gleiche Aufgabenbezüge. Keine gesonderte responsive Lösungsansicht. Falls längere Musterantworten mehr Platz brauchen, Fortsetzungsseiten bewusst planen und druckprüfen, statt Inhalte abzuschneiden oder kleinzuskalieren. Lösungen zu ausdrücklich digitalen Tools bleiben im passenden digitalen Modus.
- Der äußere Blattträger wird proportional am Eckgriff skaliert. Digitale Antwortfelder dürfen anschließend manuell nach unten wachsen und innen scrollen. Folgeaufgaben dürfen dadurch digital nach unten rücken; Papier-Schreibraum, Druckseiten und frische leere Vorlage bleiben unverändert. Mehr digitaler Platz ersetzt keine ausreichende Handschriftkapazität im Ausdruck.
- Farben, Typografie, Aufgabenformen, Seitenzahl und Randgestaltung bleiben materialabhängig. Die Referenz-CSS ist ein technisches Beispiel, keine fachübergreifende Designvorlage. Ein ausdrücklich rein digitales Tool oder anderes Ausgabeformat erhält seinen passenden Vertrag.
- `--require-print` gilt für Vorprüfung und Übernahme. Die formale Druckfreigabe erfordert die separate Ziel-Druckabnahme. Nach freigegebener Archivinstallation den **installierten** Manifeststand prüfen; nach freigegebener Canvasplatzierung das echte Archiv-Einfügen prüfen: komplette erste Seite, proportionaler Eckgriff, keine alte Inhaltszoomleiste. Ein Output-Entwurf oder ein Appupdate allein aktiviert keine Materialvorlage. Ohne produktive Platzierungsfreigabe in einer getrennten QA-Basis testen und den produktiven Einfügecheck offen dokumentieren.
- Bestehende responsive Pakete bleiben lesbar. Ihre Umstellung benötigt eine eigene Materialrevision und gegebenenfalls Sicherung; gespeicherte Altinstanzen werden nicht still neu gesetzt. App-Unterstützung besteht seit 0.1.50; neue hybride Pakete erst in einer unterstützenden installierten App aktivieren. Native Querformatdruckorientierung benötigt weiterhin eine eigene Ziel-Druckabnahme.

## Erprobte Best Practices für hybride Arbeitsblätter

Ein Hybridblatt verbindet Eingabe und leere A4-Vorlage in einem Paket.
Eine zusätzliche PDF als Unterrichtsmaterial nur auf Wunsch ausgeben.
Für offene Antworten den Platz dort prüfen, wo die Antwort entstehen soll.
Die [Layoutorientierung](../agent-references/LAYOUT.md) bietet bei Bedarf
weitere Entscheidungshilfen.

## Verbindliche Druckfreigabe für Unterrichtsmaterial

Diese Regel gilt fachübergreifend für druckbare Materialien, insbesondere für HTML-Arbeitsblätter mit `print`-Fähigkeit. Sie legt keine Gestaltung oder Seitenzahl fest. Die Lehrkraft hat am 5. Oktober 2026 ausdrücklich bestätigt: **Der tatsächliche Ausgabeweg entscheidet über die Druckfreigabe.**

1. Zielumfang und Druckweg festhalten. In der laufenden Tafelraum-App `Material drucken` bei zwei Canvas-Zoomstufen aufrufen und die Ausgabe vergleichen. Bei ausdrücklich anderer Nutzung gilt der entsprechende Druckdialog. Paketvalidierung, Bildschirmansicht und Headless-/Chromium-PDFs sind Vorprüfungen, kein Ersatz für diesen Zielweg. Ein Safari-Dialog allein bestätigt keine Tafelraum-Druckfreigabe.
   Für reguläre A4-Arbeitsblätter einschließlich Lösungsblättern und Layoutreferenzen gilt ein Satzspiegel mit **10 mm oben und unten, 13 mm links und rechts**. Diesen Rand im Seitenlayout einmal vorsehen. Bei Platzmangel zuerst Abstände, Schreibbedarf und Aufgabenverteilung prüfen. Eine ausdrücklich gewünschte abweichende Vorlage in der Materialnotiz benennen.
2. Die aktuelle Fassung im Ziel-Druckdialog bei `100 %`, passendem Papierformat und realistischen Rändern prüfen. Browserkopf/-fußzeilen bewusst einstellen und dokumentieren. Tatsächliche Seitenzahl mit dem vorgesehenen Umfang vergleichen; keine automatische Verkleinerung verwenden, um Überlauf zu verbergen.
   - Bei mehrseitigen HTML-Arbeitsblättern im selben Dialog das Druckerprofil wechseln (z. B. Standardprofil und Schuldrucker). Papierformat und Skalierung erneut kontrollieren. In beiden Vorschauen müssen Seitenzahl, letzte Inhaltszeile und Fußzeile jedes Blatts zusammenpassen. Ist nur ein Profil verfügbar, als Vorprüfung zusätzlich mit größerem A4-Rand (z. B. 20 mm) rendern und den tatsächlichen Profilwechsel als ungeprüft vermerken.
   - Bei Überlauf zuerst die Druckregeln des Pakets prüfen. Die A4-Geometrie für den Bildschirm beibehalten. Im Druck die Seitenbreite dem bedruckbaren Bereich überlassen, papierhohe Mindesthöhen zurücksetzen und den Umbruch zwischen den geplanten Blättern setzen. Reicht der Platz für Inhalt und Schreibfelder weiterhin nicht, die Inhalte neu verteilen.
3. **Aus genau diesem Dialog eine Prüf-PDF erzeugen** (`Als PDF sichern` oder `In Vorschau öffnen` und lokal sichern). Unter `output/material-checks/<id>/` außerhalb des Materialpakets und Unterrichtsarchivs ablegen. Diese PDF dient der Qualitätssicherung und ist kein zusätzlich bestelltes Unterrichtsmaterial.
4. **Alle Seiten dieser Druck-PDF rendern und visuell ansehen.** Seitenzahl allein genügt nicht. Prüfen: vollständiger Text, passende Abschnitts-/Aufgabenumbrüche, keine Leer-/Überlaufseiten, abgeschnittenen Felder oder Überlagerungen, lesbare Schrift und Grafiken, sichere Ränder und ausreichende Antwortkapazität anhand einer Beispielantwort. Die Bildschirmansicht wird ergänzend für digitale Bedienung und Reflow geprüft.
   Für den Standardrand die tatsächliche Prüf-PDF zusätzlich messen: `node scripts/check-interactive-material.mjs --source-dir PAKET --require-print --print-pdf Bogen.pdf --pages 1` (Sollseitenzahl anpassen; Poppler). Der Check prüft A4, die deklarierte Ausrichtung jeder Seite, Seitenzahl, leere Seiten und sichtbaren Inhalt innerhalb des Satzspiegels. Der untere Weißraum darf je nach Aufgabenlänge größer sein. Die genauen Layoutwerte im Paket und die vollständige Seitensichtung bleiben Teil der Freigabe.
5. Bei Abweichungen Layout korrigieren und erneut durch denselben Ziel-Druckdialog ausgeben. Nach der letzten druckrelevanten Änderung muss die aktuelle Fassung geprüft sein; eine PDF einer früheren Version genügt nicht.
6. In der Materialnotiz kurz Ziel-App/Version, Druckeinstellungen, Soll-/Ist-Seitenzahl, Pfad der tatsächlich erzeugten Prüf-PDF und Ergebnis der Seitensichtung festhalten. Nur diesen belegten Stand als „druckgeprüft“ melden; physischer Ausdruck und Unterrichtserprobung bleiben getrennte Nachweise.

Ist der Ziel-Druckdialog noch nicht erreichbar, den offenen Druckstatus
ausweisen. Für eine Übergabe gilt die Regel zur
[offenen nativen Druckfreigabe](#verbindliche-druckbarkeit-von-arbeitsblättern).
Tests außerhalb der beauftragten Stufen in einer getrennten QA-Basis durchführen.

## Gestaltungsbeispiele als Orientierung

Bei Bedarf Beispiele nach Lernhandlung, Gestaltungsproblem oder Technik
auswählen. Der [Kit-Index](../agent-references/README.md), eine gezielt
freigegebene Archivquelle oder die gewählte Ausgangsfassung können den
Entwurf oder seine Prüfung unterstützen. Eine [Aufnahme](../agent-examples/README.md#adding-a-reference)
ist eine eigene Entscheidung.

## Neue Verbindung zur Anwendung

Wenn ein Agent ausdrücklich beauftragt ist, eine neue Unterrichtsstunde für eine bereits vorhandene Klasse, ein Fach und eine Reihe anzulegen, entsteht gleichzeitig ein echter Tafelraum-Unterricht:

```text
Unterrichtsauftrag mit ausdrücklich freigegebener Stundenanlage
→ bestehende Klasse, Fach und Reihe im Archiv eindeutig auflösen
→ Lesson-Eintrag mit stabiler ID anlegen
→ eigener Stundenordner mit `material/` für die Originalartefakte anlegen
→ Canvas und technische Renditions getrennt in `board/` und `assets/` halten
→ bisherige Spiegel-, Material- und Reflexionsarbeit fortführen
```

Ein vorhandener Reihenspiegel bleibt die lesbare inhaltliche Kontinuität; seine Anlage ist keine Voraussetzung für einen Tafelraum-Eintrag. `archive.json` und `lesson.json` machen dieselbe Stunde in der Anwendung sichtbar und adressierbar.

## Verbindlicher Agentenablauf

1. Die tatsächliche Archivbasis mit `status --url "$APP_URL"` lesen.
   Für Entwicklung die getrennte Testserveradresse verwenden.
   Zielklasse, Fach, Reihe und Stunde eindeutig auflösen. Kein stiller Wechsel
   zum persönlichen Desktoparchiv oder zur Entwicklungsreferenz unter `data/`.
2. Den passenden Kontext über die aufgelöste Hierarchie und `materialBasis`
   bestimmen. Einschlägige vorhandene eigene Regeln und Reihendokumente gemäß
   dem Einstieg oben lesen. Fehlende optionale Altdateien blockieren kein neues Archiv.
3. Eine ausdrücklich beauftragte neue Stunde mit `create --url "$APP_URL"`
   und der bestätigten Archivwurzel und Reihen-ID anlegen. Titel aus dem Auftrag; Datum nur bei
   bekanntem Termin, kein erfundener Termin. Beispiele/Befehle stehen in
   [Unterrichtsorganisation47](../implementation/47_TEACHING_AGENT.md).
4. Material im Ausgabebereich erstellen und prüfen. Bei beauftragter Übernahme
   `import`, `link` beziehungsweise `install-html` mit ausdrücklicher Ziel-ID
   verwenden; sie nutzen die bestehende additive Archivpipeline. Ein Import ist
   noch keine Canvasplatzierung. Worksheet-/Druckregeln gelten unverändert.
5. Bei beauftragter Canvasvorbereitung die Stunde mit `open` öffnen, frische
   Canvas-Agent-Sitzung/Revision lesen und den Canvas-Skill verwenden.
   Bestätigte Archivierung, bestätigte Canvas-Speicherung und Präsentation
   getrennt berichten. Ein Cacheeintrag allein ist keine Archivbestätigung.
6. Einen vorhandenen vereinbarten Reihenspiegel/Stundenstand nur mit dem
   tatsächlich erreichten Stand aktualisieren; Beobachtung, Nutzerbestätigung,
   Rekonstruktion und Planung unterscheiden. Ohne eigene Spiegeldatei kein
   zweites Planungsmodell für den Agentenzugang anlegen.

Das historische `create-archive-lesson.mjs` bleibt ein explizites Migrations-/
Offlinewerkzeug; der normale Agenteneinstieg verwendet den laufenden lokalen
Archivserver gemäß Vertrag47. Dessen CLI-Defaults sind kein allgemeines Schreibziel.

## Historischer Offline-/Migrationsbefehl

- Er verändert ausschließlich die Tafelraum-Dateibasis.
- Er löst Namen nur innerhalb der angegebenen Hierarchie auf; bei Mehrdeutigkeit verlangt er eine stabile ID.
- Er erzeugt eine eigene `materialBasis` unter `stunden/<lesson-id>/material/`; neue Stunden teilen keinen stillen Reihenpool.
- Er legt `lesson.json`, den stabilen Stundenordner und den Materialordner an. Ein Canvas darf zunächst leer beziehungsweise noch nicht vorhanden sein.
- Derselbe Titel mit demselben Termin in derselben Reihe wird bei einer Wiederholung als vorhandene Stunde erkannt. Nur `--allow-duplicate` erzeugt bewusst eine weitere Stunde.
- Schreibvorgänge sind atomar und bewahren den vorherigen Archivstand in `_history/`.
- Mit explizitem `--api` verwendet der Befehl bei passender Archivbasis den serialisierten Pfad des laufenden Servers (Desktop: 49317). Andernfalls schreibt er direkt und atomar in die ausdrücklich angegebene Dateibasis. Die älteren CLI-Defaults zeigen auf die Entwicklungsreferenz und Port 5175; sie sind keine produktive Archivwahl.

## Grenze dieser Entscheidung

Damit ist keine Unterrichtsmethodik, Arbeitsblattgestaltung oder allgemeine Generierungsregel neu festgelegt. Bestätigt ist nur:

> Eine durch einen Agenten neu angelegte Stunde wird nicht mehr ausschließlich als Spiegel- oder Materialzustand geführt, sondern gleichzeitig als reale Tafelraum-Lesson derselben Reihe.

Persönlicher historischer Migrationsstand: Die Portierung des früheren Ordners `<frueherer-unterrichtsordner>` ist abgeschlossen. Er ist keine Arbeitsquelle mehr. Neue Spiegel, Materialien, Arbeitsblätter und Reflexionen entstehen ausschließlich im Tafelraum-Unterrichtsarchiv; ein unveränderlicher Rückfall-Snapshot bleibt nur zur Wiederherstellung erhalten.
