# Bei Tafelraum mitmachen

[Deutsch](CONTRIBUTING.de.md) · [English](CONTRIBUTING.md)

## Aus dem Unterricht berichten

Du kannst auf Deutsch oder Englisch [eine Idee einbringen oder einen Fehler melden](https://github.com/JUJIES/Tafelraum/issues/new/choose). Was wolltest du im Unterricht machen? Was ist passiert? Ein kurzes Beispiel hilft. Verwende erfundene Inhalte. Lass Namen, Zugangsdaten und echte Unterrichtsarchive aus öffentlichen Beiträgen heraus. [Melde Sicherheitslücken vertraulich](SECURITY.de.md).

## Eine Änderung vorschlagen

1. Erstelle auf GitHub eine eigene Kopie des Projekts (Fork). Klone sie auf deinen Rechner und lege einen Branch auf Basis des aktuellen `main` an. Für Commits kannst du deine GitHub-Noreply-Adresse verwenden.
2. Folge in deiner Kopie der [Anleitung zum lokalen Start](README.de.md#lokal-starten). Bei reinen Textänderungen prüfe die Vorschau und die Links. Halte bei zweisprachigen Anleitungen beide Fassungen aktuell.
3. Öffne einen Pull Request für den Branch `main` von `JUJIES/Tafelraum`. Beschreibe das Problem, deine Änderung, die durchgeführten Tests und was noch zu prüfen ist. Verwende auch für Screenshots erfundene Beispiele.

## An der App arbeiten

Die [Architektur](docs/ARCHITECTURE.md) erklärt, wie Tafel, Raumansicht, Archiv und Unterrichtsassistent zusammenspielen. Bei plattformübergreifenden Änderungen hilft die [Release-Übersicht](docs/RELEASE_MATRIX.md). Die technischen Anleitungen sind überwiegend auf Englisch.

Nutze npm mit der `package-lock.json` der App. Lass die historische pnpm-Lockdatei unverändert. Cargo hat eine eigene Lockdatei. Im Ordner `prototypes/surface-shell-a-b/` startet `npm run dev` die Entwicklungsversion mit automatischem Neuladen. `npm start` baut die optimierte Browserfassung und startet den lokalen Archivserver. Beide verwenden dasselbe Archiv im Projektordner. Die Desktop-App wird dabei weder gebaut noch installiert.

## Änderungen prüfen

- Führe im Stammordner `node scripts/check-distribution.mjs public` aus. Wähle mithilfe der [Änderungsübersicht](docs/ARCHITECTURE.md#change-map) die passenden Tests aus.
- Prüfe bei Änderungen an der Oberfläche die sichtbaren Zustände. Teste Speichern und erneutes Öffnen mit erfundenen Daten. Bei parallelen Änderungen prüfe auch verzögerte Antworten. Die [Browsertests](scripts/BROWSER_TESTS.md) beschreiben die Abläufe.
- Installiere im App-Ordner nach `npm ci` den Testbrowser mit `npm exec -- playwright install chromium`, unter Linux mit `npm exec -- playwright install --with-deps chromium`.
- Führe vor einem Pull Request mit App-Änderungen `npm test` und `npm run build` aus. Für Zwischenprüfungen gibt es `npm run typecheck`, `npm run typecheck:live`, `npm run test:live` und `npm run test:html-playback`. Die [CI](docs/CI.md) prüft die Plattformen. Lege Node-Tests als `*.test.{js,mjs,cjs,ts}` im App-Ordner, unter `src/` oder im zentralen Ordner `scripts/` ab.
- Prüfe vor neuen Abhängigkeiten, was das Projekt schon kann. Berücksichtige Paketgröße, Wartung, Sicherheit, Lizenz und die Lesbarkeit bestehender Dokumente. Aktualisiere bei direkten npm-Abhängigkeiten die [Hinweise zu Drittanbietern](THIRD_PARTY_NOTICES.md) mit Version, Lizenz und Gruppe. Prüfe sie im Stammordner mit `node --test scripts/distribution-notices.test.mjs`.

## Lizenz für Beiträge

Mit deinem Beitrag stellst du eigene Arbeiten unter die [GNU GPL Version 3 oder später](LICENSE) (`GPL-3.0-or-later`) und bestätigst, dass du dazu berechtigt bist. Dein Urheberrecht bleibt bei dir. Nenne bei fremdem Material Quelle, Lizenz und Änderungen. Behalte Urheberhinweise beim Material und ergänze neue Abhängigkeiten in den [Lizenzhinweisen](THIRD_PARTY_NOTICES.md). Kontakt: mail@jujies.app
