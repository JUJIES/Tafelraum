# Gemeinsame Produktquelle und Distributionsgrenze

## Aktueller Entwicklungsvertrag · 30.12.2026

Public und Kollegen bauen aus derselben öffentlichen Produktquelle. Sie teilen
den Funktionsumfang einschließlich Room Canvas, Archiv, Materialien und
Werkzeugen für die Unterrichtsvorbereitung. Die getrennten Updatekanäle, App-Identitäten, lokalen Origins
und Datenbereiche beschreibt [Vertrag 65](65_DESKTOP_RELEASE_CHANNELS.md).
Entwicklungscommit, Installationen und Auslieferung werden separat belegt.
Siehe [Standregister](../WORKING_STATES.md) und [Release-Workflow](../RELEASE_WORKFLOW.md).

- **Private Zusätze** wie Lerndeck werden ausschließlich außerhalb der
  gemeinsamen Quelle im lokalen Benutzerprofil hinterlegt. Schlüssel, Archive,
  persönliche Konfiguration und Betriebswerkzeuge bleiben außerhalb der
  offiziellen Quellen und Pakete. Die Paketprüfung sperrt private
  Registrierungen, Assets und Dienstverweise.
- **Room Canvas** ist die aktive lokale Präsentation mit Clips und begrenzten
  Raumeingaben. Remote Canvas ist historisch. Die gemeinsame Quelle enthält
  keine Remote-Provisionierung, Wiederverbindung oder Teilnehmerpaketierung.
  `remoteCanvas: false` bleibt ein historischer Negativmarker des Quellprofils.
- **Medien-API** ermöglicht auf unterstützten offiziellen Mac-Builds die
  bestehenden Satz- und Übersetzungsprüfungen für freigegebene Materialien.
  Jede Anfrage benötigt die sichtbare, ausdrückliche Freigabe der Lehrkraft.
  Der Host nutzt den zur App-Identität gehörenden Schlüsselbund-Eintrag.
  Der Schlüssel und die Anbieteranbindung bleiben im Host. Der integrierte Stundenchat verwendet in unterstützten Profilen ChatGPT über Codex.
  Das lokale Werkzeugpaket bleibt für Archiv und Canvas erforderlich.

## Lokale Registrierung auf Apple Silicon

Die signierte gemeinsame App bleibt für alle identisch. Nur das native
Lehrerfenster am offiziellen Public-Origin kann beim Start eine geprüfte
Registrierung lesen. Der Befehl `read_approved_app` hat keine Parameter.
Er akzeptiert ausschließlich die mit `src-tauri/approved-app.sha256`
freigegebenen Bytes aus `embedded-app.json` im App-Datenordner. Die
Prüfsumme bindet Anbieter, Adressen, Icon und Room-Protokoll. Kein
ausführbarer Erweiterungscode, kein HTTP-Zugang und keine freie URL-Eingabe.

`src/main.tsx` lädt die Registrierung vor dem ersten Rendern in die bestehende
App-Liste. Fehlt sie oder weicht sie ab, bleibt die Liste leer. Im Archiv
bleibt die bisherige App-ID. Room erhält nur die bestehende Darstellung.
Bei einer geänderten Definition die Prüfsumme nach Review bewusst erneuern.
Nach dem Webbuild `node approved-app.browser.mjs` im App-Verzeichnis
ausführen. Eine Aktivierung verändert weder das Archiv noch die Anmeldung.

## Prüfen

Vom Repository-Root mit Node 24:

```sh
node scripts/check-distribution.mjs public
node --test scripts/check-distribution.test.mjs scripts/license-evidence.test.mjs
node scripts/check-source-distribution.mjs
```

Der Profilcheck läuft vor Builds, Tests und in CI. Er prüft das gemeinsame
Profil, die native Kanalzuordnung und den Ausschluss privater Komponenten.
Im Git-Checkout meldet er zusätzlich private oder generierte Indexpfade,
Dateiverknüpfungen und personenbezogene lokale Pfade in Quelldateien.
Quellarchive ohne Git-Index durchlaufen die Profil- und Komponentenprüfung.
Die Lizenz- und Herkunftsprüfungen laufen weiterhin über den normalen Build.

Desktop-Server und Vite enthalten keine Remote-Provisionierung. Frühere
`/api/live/`-Aufrufe liefern 404. Eine alte lokale Remote-Konfigurationsdatei
löst keinen Verbindungsversuch aus. Room Canvas bleibt ein lokaler Einstieg.
Lizenzprüfungen am Web-Build verwenden `--built app`.

Im Appverzeichnis die passenden Unit-, Typ- und Browserprüfungen mit einem
synthetischen Archiv ausführen. Für Desktop-Pakete Quellcommit, Kanal,
bereitgestellte Server- und Webressourcen sowie Agentenkit prüfen. Die
[Release-Matrix](../RELEASE_MATRIX.md) bestimmt die plattformspezifische
Abnahme. Einzelne bestandene Prüfungen sind Entwicklungsbelege.

## Historischer Entscheidungsweg · Oktober und November 2026

Die folgenden Festlegungen dokumentieren D-330 vom 29.10.2026 und D-331 vom
31.10.2026. Die erste lokale Vorbereitung führte weder einen Upload noch einen
Appaustausch oder ein Update aus. Die frühere Aufteilung der Funktionsprofile und der
Privat-zu-Public-Export wurden durch den Entwicklungsvertrag oben abgelöst.

### Produktgrenze

| Bestandteil | Persönliche Entwicklung / Kollegenpaket | Öffentlicher Quellstand |
| --- | --- | --- |
| Canvas, Archiv, Materialien, Notizen, lokale HTML-Pakete | enthalten | enthalten |
| Room Canvas, Clips, lokale Eingaben und Präsentation | enthalten | enthalten |
| Modellunabhängiger lokaler Agentenzugang | enthalten | enthalten; keine Abhängigkeit von einem KI-Key oder persönlichen Plugin |
| Lerndeck | bestehende Registrierung, direkt beim Öffnen verfügbar | keine Registrierung, Appauswahl oder Verbindungseinstellung; Icon ausgeschlossen |
| Experimenteller Modellanschluss für HTML | bestehende Keyverwaltung, Provider und freigegebene Satzprüfung | keine Keyverwaltung/-UI, Providerimplementierung oder aktive HTML-Modellbrücke |
| Remote Canvas | bestehender persönlicher Weg | keine Auswahl, Einrichtung oder Wiederverbindung; kein Remote-Dienst/Teilnehmerbuild |
| Official desktop updater | Existing signed colleagues channel | Manual by default; official Public desktop packages use a separate signed GitHub channel (contract65) |

Die Satzprüfung war ein erster Test des persönlichen Modellanschlusses für
HTML-Embeds, keine allgemeine KI-Funktion. Ein späterer öffentlicher Anschluss
benötigt einen eigenen anbieterunabhängigen Vertrag. BYOA bleibt davon getrennt.
Handyaufnahme und lokale Bildaufbereitung sind weiterhin optional und brauchen
eigene Einrichtung; ihr Umfang wird durch diese Entscheidung nicht erweitert.

### Eine gemeinsame App, kleine Distributionsadapter

`prototypes/surface-shell-a-b/distribution.json` beschreibt den geprüften Umfang.
Der gemeinsame Arbeitsbaum bleibt `personal`. Der öffentliche Export übernimmt
sechs kleine Adapter aus `distribution/public/`: Profil, persönliche Einstellungen,
serverseitige Einstellungsanbindung, Remote-Provisionierung, Modelllaufzeit und
HTML-Modellbrücke.
`selectPublicDistribution` in `scripts/public-distribution.mjs` führt eine feste,
reviewbare Auswahl aus; keine beliebigen Codeersetzungen aus einer Konfigdatei.

Lerndecks konkrete Registrierung liegt im persönlichen Profil. Die generische
Allowlist und vorhandene Objektmetadaten bleiben gemeinsam. Die öffentliche
Liste ist leer; gespeicherte Objekte berechtigen nie zu Anbieterrequests. Alte
Appträger werden nicht gelöscht oder migriert; ohne Anbieterregistrierung steht
ihre eingebettete Oberfläche dort nicht zur Verfügung. Generische Geometrie und
Referenzen bleiben im Snapshot. Seit31.10.2026 entfällt persönlich die Gerätefreigabe; die Anbieteranmeldung bleibt
unverändert; Schlüsselbund-Service und Account werden nicht geändert.

Das öffentliche HTML behält bestehende Manifestvalidierung und Sandbox.
Experimentelle `sentenceCheck`-Metadaten bleiben lesbar, aktivieren aber keinen
Provider: kein injizierter Modellclient, keine Frame-Requestbrücke und keine
Credentialroute; direkte Satzanfragen scheitern mit503. Normale HTML-Eingaben,
Wiedergabe, Druck, Materialzuordnung und Room-Projektion bleiben unverändert.

Remote wird auch hinter der UI gesperrt: keine Konfigurationsabfrage bei Öffnen,
keine Übernahme einer alten Hostsession, kein Einladungsaufbau und keine lokalen
Provisionierungsrouten. Der separate Dienst, Viewer und dessen Buildkommando
fehlen im Export. Die für Room benötigten gemeinsamen Projektions-, Clip-,
Protokoll- und Geometriedateien bleiben enthalten. Der historische Name
`test:live` umfasst deshalb weiterhin lokale Room-/Projektionsprüfungen.

Native Updatebefehle prüfen das beim Kompilieren eingebettete Profil vor jeder
Aktion. Official native builds register the updater for their own channel; default
public source builds remain manual. Signature verification and orderly save
completion remain shared. No user-facing switch between product editions.

### Verbindliche Arbeitsregel je Repository (D-331, ergänzt31.10.2026)

[Standregister und Zielklärung](../WORKING_STATES.md) ist der kanonische Vertrag
für alle Agentenchats. [AGENTS.md](../../AGENTS.md) verpflichtet vor Änderungen
zum Lesen und zur Rückfrage bei mehrdeutigem Ziel. Änderungsziel
(Vollfassung/öffentlich/beide), tatsächliche Quellbasis, Prüfumgebung und
Auslieferung werden separat aufgelöst und im Start/Abschluss genannt.

`distribution.json` belegt das Quellprofil, nicht die Absicht des Nutzers.
Eindeutige Folgeaufträge übernehmen ihr Ziel; offene Tabs, gleiche Versionen
und lokale Exporte autorisieren weder Profilwechsel noch Installation oder
Veröffentlichung. Lokale Umgebungszuordnungen werden, soweit vorhanden, in
`local-data/development-environments.json` erfasst und live geprüft. Fehlende
Rechnerdateien sind keine Voraussetzung öffentlicher Checkouts.

Seit der Git-Freigabe wird Public als eigenständiger öffentlicher Quellstand mit
fortlaufender Historie gepflegt. Die Vollfassung bleibt ein eigener Arbeitsstand.
Gemeinsame Änderungen werden gezielt abgeglichen; ein Export aus der Vollfassung
ist nur ein Importkandidat und ersetzt niemals den aktuellen Public-Branch.
Insbesondere öffentliche Windows-Adapter, Quellstart, Room-Korrekturen und
öffentliche Beiträge beim nächsten Import erhalten. Vor dem Abgleich aktuelle
Commits und Anwendbarkeit je Variante festhalten; keine private Historie pushen.
Persönliche Konfigurationen/Daten und bestehende Installationen bleiben außerhalb
einer reinen Quelländerung. Die [Release-Matrix](../RELEASE_MATRIX.md) beschreibt
Mac/Windows-Pakete, Ressourcen, Tests und bewusst getrennte Auslieferungsstände.

### Arbeits- und Freigabeweg

1. Kleine nachvollziehbare Änderungen im privaten Entwicklungsstand prüfen und
   künftig regelmäßig lokal versionieren. Ein lokaler Commit ist kein Upload.
2. Für persönliche Installation einen geprüften Build einfrieren und lokal
   abnehmen. Kollegen können nach gesondertem Auftrag genau dieses Paket über
   den bestehenden Updatekanal erhalten; kein Neubuild beim Hochladen.
3. Für GitHub vom aktuellen öffentlichen Branch ausgehen. Gemeinsame Änderungen
   aus einem festgehaltenen Quellstand gezielt auswählen, gegebenenfalls über den
   festen Export als Vergleich. Public-eigene Änderungen erhalten und den
   tatsächlich integrierten Stand prüfen. Private Historie nicht mitübernehmen.
4. Nach dem ersten Upload eine fortlaufende öffentliche Historie pflegen;
   weder private Commits blind pushen noch bei jeder Aktualisierung neu beginnen.

Die ursprüngliche Profiltrennung richtete keine Branches/Remotes ein; inzwischen
sind öffentliche Historie und Beiträge im eigenen Repository regulär zu pflegen. Die Profilgrenze wählt nur den genannten
Funktionsumfang; weitere Featureauswahl bleibt eine bewusste Quellentscheidung.
Der bisherige Updatekanal ist öffentlich erreichbar, kein zugangsgeschützter
Kollegenbereich. Private Schlüssel, Unterricht und persönliche Konfigurationen
werden weiterhin nie exportiert.

### Gemeinsame UI-Pflege (30.10.2026)

Room-Einklappen und Versionseinstieg werden in den gemeinsamen Komponenten
gepflegt und unverändert exportiert. Alle Kanäle zeigen `Über Tafelraum`. Der native Auslieferungskanal
bestimmt, ob die Updateprüfung darin verfügbar ist. Offizielle Public-Pakete und Kollegenpakete bieten
ihren jeweils getrennten Updater; manuelle Public-Builds bleiben manuell. `npm run test:ui-settings` prüft beide Profile mit demselben Browserflow.
Der lokale Kandidat unter `output/ui-settings-public-final/source/` enthält
diese Änderungen; kein Git-Remote, Upload oder installierter Appaustausch.


### Superseding updater boundary (2026-11-02)

The earlier blanket ban on public updating is superseded by
[contract65](65_DESKTOP_RELEASE_CHANNELS.md). Public default builds remain manual;
the official public desktop build enables its own GitHub updater. The colleagues
key, endpoint and identity must never be used for a public update.
