# Bilder und Sprache

Nur den benötigten Abschnitt lesen. Lokale Dateien genügen. Eine Chatverbindung richtet keinen Mediendienst ein.

Alle folgenden Kit-Befehle im eigenen beschreibbaren Arbeitsordner ausführen. Dort liegen Quellen und neue Ausgabeordner. Das Agentenpaket bleibt schreibgeschützt. Vorher `NODE` auf den absoluten Pfad der Node-Laufzeit aus dem Startauftrag setzen und `KIT` auf den absoluten Ordner der dort genannten `README.md`. Unter Windows in PowerShell dieselben Pfade als `$NODE` und `$KIT` setzen und z. B. `& $NODE "$KIT/scripts/create-explanation.mjs" --text fahrt.js` verwenden.

## Bild oder Illustration

- Für eine schnelle Illustration ein vorhandenes passendes Bild oder ein verfügbares Bildwerkzeug wie ImageGen nutzen. Motiv, Perspektive, gewünschte Freistellung und Lernzweck knapp angeben. Beispiel „Schräg von vorn sichtbares Rettungsboot ohne Schrift, klare Kontur, transparenter Hintergrund, für eine kleine Abbildung neben einer Aufgabe“. Keine privaten Aufnahmen oder Schülerdaten an externe Dienste senden.
- Für genaue Geometrie und animierte Teile lokales SVG wählen. Maßzahlen, Beschriftungen und Lösungen separat als HTML oder SVG setzen. Bild in Zielgröße prüfen, bei Freistellern auch auf hellem und dunklem Grund. Herkunft, Bearbeitungsrecht und bei Generierung Werkzeug und Auftrag im Arbeitsprojekt festhalten.
- **Einzelbild** als fertige PNG- oder JPEG-Datei über den Unterrichts-Skill importieren. Bei Canvasauftrag das archivierte Bild platzieren, Seitenverhältnis und sichtbaren Ausschnitt prüfen.
- **HTML oder Arbeitsblatt** nur mit ausgewählten lokalen Dateien in `assets/`. Beispiel `<img src="assets/boot.png" alt="Rettungsboot auf dem Wasser">`. Bei Druck auch Graustufen und Platzbedarf prüfen.
- **Erklärung** fügt pro `--image` eine lokale PNG-, JPEG- oder WebP-Datei hinzu. Im Szenencode denselben Pfad `assets/boot.png` verwenden. Einfacher eindeutiger Dateiname aus ASCII-Buchstaben, Ziffern, Punkt, Bindestrich oder Unterstrich. Keine Ordner oder Links. Die CLI prüft nur grundlegende Formatmerkmale. Dekodierung, Transparenz und Bildinhalt im Browser kontrollieren.

```sh
"$NODE" "$KIT/scripts/create-explanation.mjs" fahrt.js fahrt-film "Die Überfahrt" --image boot.png
```

## Stimme oder Hörübung

Eigene Aufnahmen, ein lokales Sprachmodell oder ein freigegebener Sprachdienst können dieselben nummerierten WAVs liefern. Für Erklärungen gelten [Format und Synchronisation](../agent-video/FORMAT.md). Für einzelne Hörtexte genügt eine UTF-8-Datei mit Endung `.txt`. Jede nicht leere Zeile ergibt eine WAV-Datei. Maximal 200 Abschnitte mit je 210 Zeichen. Für Dialoge verschiedene Stimmen in getrennten Arbeitsordnern erzeugen und die geprüften Aufnahmen in Sprechreihenfolge nummerieren.

Der optionale Adapter liest nur die Umgebungsvariable seines Anbieters aus dem lokalen Prozess. Schlüssel im geschützten Aufrufkontext bereitstellen. Niemals Schlüssel in Chat, Befehlsargument, Paket, Archiv oder Versionsverwaltung schreiben. Der persönliche App-Schlüssel zur Satzprüfung bleibt getrennt. Für die lokale Vorschau wird kein Schlüssel benötigt.

| Anbieter | Variable | Stimme | Ausgabe |
| --- | --- | --- | --- |
| [OpenAI](https://developers.openai.com/api/docs/guides/text-to-speech) | `OPENAI_API_KEY` | z. B. `alloy` | `gpt-4o-mini-tts`, PCM |
| [ElevenLabs](https://elevenlabs.io/docs/api-reference/text-to-speech/convert) | `ELEVENLABS_API_KEY` | eigene verfügbare Voice-ID | `eleven_multilingual_v2`, PCM 24 kHz |

```sh
"$NODE" "$KIT/scripts/create-explanation.mjs" --text fahrt.js
"$NODE" "$KIT/scripts/lesson-speech.mjs" openai fahrt.js sprache alloy
"$NODE" "$KIT/scripts/lesson-speech.mjs" elevenlabs hoertext.txt hoerprobe VOICE_ID
```

Vorschau und Versand verlangen UTF-8 ohne Nullzeichen, auch im dekodierten Szenentext. Der Sprachadapter bricht bei erkennbaren JSON- oder Fehlerseiten und bei weniger als 10 ms PCM ab. Diese Plausibilitätsprüfung gilt nur für Anbieterantworten. Fertige WAVs bleiben erhalten.

Diese Aufrufe bleiben lokal. Texte, Aussprache, Anbieter und Kostenrahmen prüfen. Nur bei beauftragter externer Sprachsynthese an den ausgewählten Sprachbefehl `--send` anhängen. Je Abschnitt gehen Sprechtext, Stimme und Formateinstellungen an den Anbieter. Keine privaten Informationen einfügen. Ausgabe in einen neuen Ordner, eine nummerierte Mono-WAV pro Abschnitt. Jeder Aufruf verwendet genau einen Anbieter. Bei Fehlern kein automatischer Wechsel oder erneuter Versand. Vorhandene Aufnahmen prüfen und nur fehlende Texte neu erzeugen, um Mehrkosten zu vermeiden. Ohne Dienst lokale WAVs einsetzen oder ausdrücklich als stumme Textfassung übergeben.

```sh
"$NODE" "$KIT/scripts/create-explanation.mjs" fahrt.js fahrt-mit-ton "Die Überfahrt · KI-Stimme" sprache --image boot.png
```

Einzelne WAVs können als Audio importiert oder in lokalen HTML-Paketen verwendet werden. KI-Stimmen kenntlich machen. Beim Medienwechsel prüfen, dass nur die vorgesehene Ausgabe hörbar ist. Hörtexte vor Übergabe vollständig anhören. Erstellung, Archivübernahme und Canvasplatzierung folgen dem [Unterrichtsworkflow](../../.agents/skills/tafelraum-unterrichtsmaterial/SKILL.md).
