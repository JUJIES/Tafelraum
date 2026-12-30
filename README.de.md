# ![Tafelraum](docs/media/tafelraum.png)

<p align="center">
  <a href="README.de.md"><img src="docs/media/buttons/language-de-active.svg" alt="Deutsch (aktiv)"></a>
  <a href="README.md"><img src="docs/media/buttons/language-en.svg" alt="English"></a>
</p>

Tafelraum ist eine digitale Tafel für den Unterricht. Du kannst sie ohne Konto und ohne KI nutzen. Auf dem Mac speicherst du deine Stunden lokal und entscheidest, welchen Ausschnitt die Klasse sieht.

**Mit deinem ChatGPT-Konto** kannst du in der Mac-App gemeinsam mit dem Unterrichtsassistenten Arbeitsblätter, Lösungen und Präsentationen erstellen. Auch interaktive Übungen und Simulationen in HTML sind möglich. Wenn dein Konto die Bildgenerierung unterstützt, kannst du außerdem Illustrationen erstellen. Dafür brauchst du keinen separaten API-Schlüssel.

**Mit einem OpenAI-API-Schlüssel** kannst du zusätzlich Texte in Sprachdateien umwandeln, etwa für Hörübungen, Dialoge oder Erklärvideos. OpenAI rechnet diese Sprachausgabe (Text-to-Speech, TTS) separat ab.

---

<p align="center">
  <a href="https://tafelraum-demo.jujies.app/?lesson=kondensation"><img src="docs/media/buttons/lesson-de.svg" alt="Stunde ausprobieren"></a>
  <a href="https://youtu.be/WEj4NcAyuJ8"><img src="docs/media/buttons/video-de.svg" alt="Video ansehen"></a>
  <a href="#tafelraum-für-mac"><img src="docs/media/buttons/mac-de.svg" alt="Für Mac laden"></a>
  <a href="#wie-tafelraum-funktioniert"><img src="docs/media/buttons/developers-de.svg" alt="Für Entwickler"></a>
</p>

[![Zum Video. Auf der Tafel der Lehrkraft liegen drei Folien, Arbeitsblatt und Lösung. Die Klasse sieht nur das Eisglas mit der Einstiegsfrage.](docs/media/welcome-de.jpg)](https://youtu.be/WEj4NcAyuJ8)

*Whiteboard meets ChatGPT · 7:14 Minuten · Deutsch · [Zum Mitlesen](docs/welcome.de.md)*

[Mach direkt in der Stunde aus dem Video weiter](https://tafelraum-demo.jujies.app/?lesson=kondensation). Du brauchst weder ein Konto noch eine Installation. Beim Neuladen beginnt die Demo von vorn.

## Warum ich Tafelraum entwickelt habe

Lange habe ich meinen Unterricht mit OneNote vorbereitet. Mir fehlte vor allem die Möglichkeit, auf meinem Bildschirm die gesamte Stunde zu sehen und am Beamer gezielt einzelne Inhalte zu zeigen.

Als ich anfing, mit ChatGPT zu arbeiten, verteilten sich meine Unterrichtsmaterialien auf verschiedene Chats, teilweise zwischen privaten Unterhaltungen. Codex konnte bereits vieles davon automatisieren, war mir für den Unterrichtsalltag aber zu technisch.

Daraus ist Tafelraum entstanden. Die App verbindet mein Unterrichtsarchiv mit einer digitalen Tafel und einem optionalen Unterrichtsassistenten.

## In deinem Unterricht

| | Was du machen kannst |
| --- | --- |
| Vorbereiten | Bilder, PDFs und Videos auf einer Tafel zusammenstellen. |
| Unterrichten | Schreiben, markieren und Antworten nach und nach aufdecken. |
| Präsentieren | Eine Aufgabe einrahmen und mit nummerierten Ausschnitten zur nächsten wechseln. |
| Erkunden | Gemeinsam ein interaktives Arbeitsblatt bearbeiten oder eine Simulation ausprobieren. |
| Unterrichtsassistent nutzen | In unterstützten Desktopversionen eine Aufgabe erstellen und auf der Tafel platzieren lassen. |
| Weiterarbeiten | Die Stunde im lokalen Archiv öffnen und dort weitermachen, wo ihr aufgehört habt. |

## Tafelraum für Mac

**[Für Mac laden · Apple Silicon · 1.0.0](https://github.com/JUJIES/Tafelraum/releases/download/v1.0.0/Tafelraum-Public-1.0.0-macOS-arm64.zip)** · [Anleitung zum ersten Start](https://github.com/JUJIES/Tafelraum/blob/v1.0.0/prototypes/surface-shell-a-b/distribution/public/INSTALLATIONSANLEITUNG.txt) · [Alle Versionen](https://github.com/JUJIES/Tafelraum/releases)

Entpacke die ZIP-Datei und verschiebe **Tafelraum Public.app** in einen dauerhaften Ordner mit Schreibzugriff. Öffne sie dort. Die App ist selbstsigniert und hat keine Beglaubigung durch Apple. Beachte die Anleitung im Paket und auf Schulgeräten die Vorgaben deiner IT.

[Erste Stunde und Updates](docs/GETTING_STARTED.md#1-choose-how-to-start) · [Daten und Sicherungen](docs/DATA_AND_PRIVACY.md) · Beide Anleitungen auf Englisch

## Unterrichtsassistent

Melde dich unter **Einstellungen → Unterrichtsassistent → ChatGPT** an. Öffne eine Stunde mit einem Beispielfoto und probiere diesen Auftrag aus.

> Erstelle zum Foto des kalten Glases ein Arbeitsblatt für Klasse 8. Lass die Klasse zuerst vermuten, woher die Tropfen kommen. Lege die Lösung getrennt an.

Auch bei Entwürfen können Nachrichten, Anhänge und Inhalte der Stunde an ChatGPT gehen. Verwende zum Ausprobieren Material ohne personenbezogene Daten.

[Anmeldung und Freigaben](docs/AGENT_WORKFLOW.md#built-in-assistant-on-mac) · [Optionale Medien-API und Kosten](docs/AGENT_WORKFLOW.md#which-tasks-need-a-key) · Auf Englisch

## Wie Tafelraum funktioniert

Die Lehrkraft bearbeitet eine Szene mit React und Excalidraw. Der [Projektionsplan](prototypes/surface-shell-a-b/src/live/public-projection-plan.ts) legt fest, was das zweite Fenster für die Klasse erhält. Das lokale Archiv hält Tafel und Materialien zusammen. Eigene interaktive Übungen lassen sich mit HTML entwickeln.

[Architektur](docs/ARCHITECTURE.md#change-map) · [Mitentwickeln](CONTRIBUTING.md) · [Dokumentation](docs/README.md)

<details>
<summary>Lokal starten mit Git, Node.js ab 22.18 und npm</summary>

```sh
git clone https://github.com/JUJIES/Tafelraum.git
cd Tafelraum/prototypes/surface-shell-a-b
npm ci
npm start
```

Öffne die Adresse aus dem Terminal. Mit `npm run dev` werden Änderungen automatisch neu geladen. Für die mitgelieferte Excalidraw-Version brauchst du das ganze Repository. Sichere vor dem Löschen dein Archiv unter `local-data/public-lessons/` im Stammordner des Repositorys.

</details>

## Tafelraum mitgestalten

Was würdest du gern in deiner Klasse ausprobieren? Woran würdest du gern mitentwickeln? [Erzähl mir davon](https://github.com/JUJIES/Tafelraum/issues) und verwende dafür ein Beispiel, das öffentlich sichtbar sein darf.

Quellcode einsehbar unter der [MIT-Lizenz mit Commons Clause 1.0](LICENSE) · [Lizenzen Dritter](THIRD_PARTY_NOTICES.md)
