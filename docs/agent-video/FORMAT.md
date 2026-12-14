# Eine Datei für die eigene Darstellung

Eine klassische lokale JS-Datei setzt `window.lesson = {scenes, render}`. Genau ein JSON-Array zwischen `/* scenes */` und `/* /scenes */` enthält 1–200 Abschnitte mit `title` (maximal 100 Zeichen), `text` (maximal 210 Zeichen) und `seconds` (positive Lesedauer). Gesamtdauer höchstens 24 Stunden. Optional hält `"reveal":[0.69,"So bleiben"]` den Untertitel ab „So bleiben“ bis 69 % der Szene zurück. Damit erscheint das Ergebnis passend zur Rechnung. Die CLI liest nur diese Daten. Sie führt den Szenencode nicht aus. Fremden Code nur nach Prüfung in der vorgesehenen Sandbox öffnen. Den unveränderten Block als `scenes` verwenden. Mit eigenen lokalen SVG- oder HTML-Elementen arbeiten, keine Netzabrufe. Nur explizit ausgewählte Rasterbilder gelangen mit [--image](../agent-examples/MEDIEN.md) nach `assets/`. Weitere Dateien im Arbeitsordner bleiben privat.

`render(stage, index, progress)` zeichnet nur den Inhalt der 16:9-Fläche. Index ab 0, Fortschritt von 0 bis 1. Die Anzeige muss auch nach beliebigen Sprüngen sofort stimmen. DOM möglichst einmal aufbauen und nur geänderte Attribute setzen. Keine eigenen Timer, Autoplay, Speicher, Player oder Bridge. Der gemeinsame Player verwaltet Sekunden, Untertitel, Raumton und Wiedergabeposition. Geometrie und Bewegung gehören in die Szene.

Der Generator prüft Szenendaten und Paketstruktur. Erst der Browser lädt auch dynamisch gesetzte Bilder. Im Stundenchat kann der Agent mit dem optionalen [Szenencheck](README.md#optional-observations-in-the-lesson-chat) Ausschnitte prüfen. Im Entwicklungsrepo prüft `"$NODE" "$REPO/scripts/check-explanation-browser.mjs" PAKETORDNER` (mit absolutem Checkout-Pfad in `REPO`) das erzeugte Paket offline auf Ressourcen- und Bildfehler an Anfang, Mitte und Ende jeder Szene sowie beim Zurückspringen. Zwischenstände und die fachliche Abstimmung von Bild, Antwort und Ton weiterhin selbst sichten.

## Optionale Sprache

Alle folgenden Kit-Befehle im eigenen beschreibbaren Arbeitsordner ausführen. Dort liegen Quellen und neue Ausgabeordner. Das Agentenpaket bleibt schreibgeschützt. Vorher `NODE` auf den absoluten Pfad der Node-Laufzeit aus dem Startauftrag setzen und `KIT` auf den absoluten Ordner der dort genannten `README.md`. Unter Windows in PowerShell dieselben Pfade als `$NODE` und `$KIT` setzen und z. B. `& $NODE "$KIT/scripts/create-explanation.mjs" --text mein-film.js` verwenden.

```sh
"$NODE" "$KIT/scripts/create-explanation.mjs" --text mein-film.js
"$NODE" "$KIT/scripts/create-explanation.mjs" mein-film.js mein-film "Mein Thema" ./sprache
```

Der erste Aufruf liefert Dateinamen und verbindliche Sprechtexte. Verwende eigene Aufnahmen oder die [Medienwerkzeuge](../agent-examples/MEDIEN.md) nach bestätigter Freigabe. Die Ausgabe bleibt offline. Keine automatischen Anbieteraufrufe. Bei synthetischer Stimme als KI-generiert kennzeichnen. Nur die nötigen Texte übermitteln. Bestehende Aufnahmen nur bei gleichem Text, Sprecher und gleicher Regie wiederverwenden.

Im separaten Sprachordner genau eine Mono-PCM16-WAV je Abschnitt, gleiche Samplerate (8 bis 96 kHz), 01.wav, 02.wav usw. Der zweite Aufruf misst die Samples, verbindet sie und ersetzt die Lesedauern. Der Abspielkopf der Tonspur steuert alle Szenen. Das ist abschnittsgenau, keine automatische Wortausrichtung. Bei präzisen Markierungen Abschnitte kürzen oder Einsätze in der Szene nach dem Anhören anpassen. Rohaufnahmen und Regie im geschützten Arbeitsordner behalten. Das selbstständig abspielbare Paket enthält nur die fertige Tonspur.

For a targeted revision without the original scene WAVs, reuse the old mix
only after confirming it is the generator's mono PCM16 concatenation. Read
`timing.js` as data. For each original duration, verify that multiplying it by
the WAV sample rate gives the original sample count to rounding precision.
Sum those integer counts for consecutive sample boundaries. Require one count
per original scene, positive counts and an exact match to the WAV data length
(two bytes per sample). Extract each unchanged scene at those boundaries into
its own PCM16 WAV. Check the first and last words at the cuts. Match the sample
rate of the replacement before assembly with a verified local conversion if
necessary. Review the narration, captions and animation after rebuilding.
Unknown mixes or unverified boundaries require the original recordings or a
new authorized recording.

## Timed captions and exercises

Optional scene fields use fractions of the measured scene duration. `captions: [[0,0],[0.45,13]]` shows one phrase at a time. Each pair gives the start fraction and the UTF-16 offset of the first character in the original narration. Start at zero, use increasing word boundaries and omit `reveal` in that scene. For example, in “Find a verb. Check it.” the second phrase starts at offset 13. Align each phrase and visual cue with the recorded speech. Keep the answer hidden when a scene asks learners to solve the question before the intended reveal.

Use `pauseAt: 0.94` in a quiet tail after the question. The player stops before rendering the next scene. Provide `lesson.isSolved(index)` for checked answers. Play repeats an unfinished task, Next cannot bypass it. Explicit seek and chapter selection remain available to the teacher. Use `lesson.getResponses()` and `lesson.applyResponses(value)` for JSON answers and attempts, and emit `tafelraum:statechange` after local edits. Applying a remote response must be idempotent, preserve the input cursor and emit no edit. Do not override the player state bridge. Never save animation frames or audio objects.

## Language Bites · required series profile

For **every new Language Bites episode**, put `"series":"language-bites"` in the first scene only and start the package title with “Language Bites”. Use the shared player in this directory. Existing exported episodes remain standalone. Ordinary explanations keep their standard controls.

- Set `episode` (e.g. `'02'`), `topic` and `continueInTask:true` on the lesson. On each scene change call `const box = window.lesson.openScene(stage,index)` once. It mounts the series heading, counter and English article. Keep the cream background, teal rule, large serif headline, system text, light icon buttons, bottom centre clearance and built-in chapter selector. Use the shared .row, .word, .tag, .line, .feedback, .good, .bad and .plain classes. No second transport, progress bar or duplicate Next button.
- Use phrase captions and pair colour with another cue. An opening task, fewer hints as learners gain confidence and a fresh application can support the episode’s learning goal.
- Use an explicit button and Enter for Check. Call `window.lesson.setCheckAction(button, solved)` after each change. On a confirmed correct answer the same button becomes Continue. Its next click calls `window.lesson.continueTask()`. For graduated feedback use `lesson.countAttempts(previous, values, hits)` on Check. It returns a new counter per field, counting only nonempty incorrect attempts. Keep correct components visible. Offer a specific hint, a stronger clue on the next attempt and a model on the third. Keep language-specific rules in the episode.
- Verify unresolved replay, intentional chapter jump, incorrect and correct answers, correction, continuation, backward navigation and restored responses in teacher and Room views. Test with both Chromium and WebKit.
