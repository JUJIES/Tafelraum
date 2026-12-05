# Erklärungen und Tutorials für Tafelraum

Verbindlicher Einstieg für neue Tafelraum-Videos, auch bei einem vorhandenen Unterrichtsbeispiel. Verwende die lokale HTML-Erstellung aus diesem Paket. Kein Wechsel zu Video Lab, Remotion oder externen Projekten. Bestehende Fremdpakete bleiben abspielbar. MP4 nur auf gesonderten Auftrag, dieser Kern erzeugt HTML.

## Entwurf

1. Was können die Lernenden schon? Welche Handlung gelingt ihnen danach? Leitfrage und Antwort klären. Optional helfen die [Fallkarten](FALLKARTEN.md) beim Aufbau einer Erklärung und die [Animationstechniken](animationstechniken/README.md) bei einzelnen Bewegungen. Lies nur das passende Beispiel und die zugehörige Reviewnotiz. Eine eigene Szene darf mit einer leeren Quelldatei beginnen.
2. Bei Rechenbeispielen hilft häufig die vollständige Aufgabe vor ihrer Zerlegung. Zeige Angaben, wenn sie gebraucht werden. Prüfe auch Untertitel auf vorzeitige Lösungen. Ein Entdeckungsauftrag darf anders beginnen.
3. Für zeitgesteuerte Filme übernimmt der gemeinsame Player die Wiedergabe. 16:9, Textlänge und WAV-Vorgaben betreffen diesen [Generator](FORMAT.md). Bei einer selbstgesteuerten Erkundung ohne Zeitachse ein digitales HTML-Paket mit eigenen Ansichten und semantischem Zustand erstellen. Keine künstlichen Szenen oder Abspieltasten. Bei einer Mischform auch den Wiedergabevertrag erfüllen, sobald Ton oder Film synchron laufen soll.

## Erstellen und prüfen

Pfade ab Checkout- oder Agentenpaketwurzel. Verwende die angegebene Node-Laufzeit. Der Elternordner muss existieren. Der neue Zielordner ist die Paket-ID (ASCII-Buchstabe oder Ziffer zuerst, danach zusätzlich Punkt, Bindestrich und Unterstrich). Der sichtbare Titel darf Umlaute und Leerzeichen enthalten, maximal 160 Zeichen. Das Beispiel funktioniert vollständig offline.

```sh
node scripts/create-explanation.mjs docs/agent-video/examples/tauchgang.js /tmp/tauchgang-demo "Tauchgang in die Tiefe"
node scripts/check-interactive-material.mjs --source-dir /tmp/tauchgang-demo
```

Unter Windows einen eigenen beschreibbaren Pfad wählen. Kein npm, Konto, TTS-Dienst oder Medienserver erforderlich. Der Ordner enthält die editierbare Darstellung, Untertitel, Zeiten, Player und optional eigenes lokales Audio. Spätere Änderungen aus der Quelle in einen neuen Ordner erzeugen. Die Prüfung bestätigt das Paketformat, nicht die Qualität der Erklärung.

Für lokale Bilder, ImageGen und optionale Sprachsynthese nur den passenden Abschnitt in [Bilder und Sprache](../agent-examples/MEDIEN.md) lesen.

## Vor Übergabe

- Bei einem Film im Browser Start, Mitte und Schluss ansehen, vor- und zurückspringen, anhalten und neu laden. Auf kleiner Fläche und an der Tafel Schrift, Kontrast, Bildränder und Untertitel prüfen. Kein Überdecken oder stilles Vorwegnehmen durch Untertitel.
- Stimmen gesprochener und sichtbarer Schritt überein? Frage, Rechnung, Einheit, Ergebnis und Antwort unabhängig gegenprüfen. Bei Anleitungen Handlung und beobachtbares Ergebnis prüfen. Bei mehreren Erklärwegen sichtbar zum Ausgangsproblem zurückkehren.
- Falls vorhanden, Tonfassung anhören. Zeitgrenzen je Abschnitt messen, innere Einsätze am Ton prüfen. Bei fehlender Stimme ausdrücklich als Textfassung kennzeichnen. Nur freigegebene lokale Medien, keine Schlüssel, privaten Chatverläufe oder unklar lizenzierten Aufnahmen.
- Übergabe als `--mode digital` über HTML-Skill und bestehenden Stunden- und Canvasweg. Im Room von beiden Seiten bedienen. Bei Filmen Pause und Sprung mit echtem Klick testen, auch im Materialclip. Die Mitte unten für den Werkzeugknopf freihalten. Ton nur bei Tonfassung und nur am Ausgabeort. Bei selbstgesteuerten Formaten stattdessen den Wechsel der Ansichten und den gespeicherten Stand prüfen. Nicht durchgeführte Abnahmen nennen.

**Language Bites:** Every new episode must use the [shared series profile and task controls](FORMAT.md#language-bites--required-series-profile). Keep the common navigation, typography, timed captions and checked progression across episodes. This applies to both editions.
