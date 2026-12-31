# ![Tafelraum](docs/media/tafelraum-folders.png)

<p align="center">
  <a href="README.de.md"><img src="docs/media/buttons/language-de-active.svg" alt="Deutsch (aktiv)"></a>
  <a href="README.md"><img src="docs/media/buttons/language-en.svg" alt="English"></a>
</p>

**Tafelraum ist eine quelloffene digitale Tafel mit lokalem Unterrichtsarchiv.** Du kannst die gesamte Stunde auf deinem Bildschirm vorbereiten und am Beamer gezielt einzelne Inhalte zeigen. Die Tafel funktioniert ohne Konto und ohne KI.

Mit deinem ChatGPT-Konto kannst du in der Mac-App Arbeitsblätter, Lösungen, Präsentationen, interaktive Übungen und Simulationen in HTML erstellen. Je nach Konto kannst du auch Bilder erzeugen.

---

<p align="center">
  <a href="https://tafelraum-demo.jujies.app/?lesson=kondensation"><img src="docs/media/buttons/lesson-de.svg" alt="Stunde ausprobieren"></a>
  <a href="https://youtu.be/_4mNDGkZZxQ"><img src="docs/media/buttons/video-de.svg" alt="Video ansehen"></a>
  <a href="#tafelraum-für-mac"><img src="docs/media/buttons/mac-de.svg" alt="Für Mac laden"></a>
  <a href="#wie-tafelraum-funktioniert"><img src="docs/media/buttons/developers-de.svg" alt="Für Entwickler"></a>
</p>
<p align="center"><em>Browserdemo auf Deutsch · Beispielchat zum Mitlesen · Beim Neuladen beginnt die Stunde von vorn.</em></p>

[![Video ansehen. Auf der Tafel der Lehrkraft sind Archiv, Unterrichtsmaterial und Unterrichtsassistent zu sehen. Die Klasse sieht nur die ausgewählte Folie über Wasser in drei Zuständen.](docs/media/condensation-de.png)](https://youtu.be/_4mNDGkZZxQ)

*Digitales Whiteboard meets ChatGPT · 7:14 Minuten · Deutsch · [Zum Mitlesen](docs/welcome.de.md)*

## Warum ich Tafelraum entwickelt habe

Lange habe ich meinen Unterricht mit OneNote vorbereitet. Mir fehlte vor allem die Möglichkeit, auf meinem Bildschirm die gesamte Stunde zu sehen und am Beamer gezielt einzelne Inhalte zu zeigen.

Als ich anfing, mit ChatGPT zu arbeiten, verteilten sich meine Unterrichtsmaterialien auf verschiedene Chats, teilweise zwischen privaten Unterhaltungen. Codex konnte bereits vieles davon automatisieren, war mir für den Unterrichtsalltag aber zu technisch.

Heute öffne ich vor dem Unterricht die Stunde und habe Tafelbild, Arbeitsblatt und Lösung zusammen.

## In deinem Unterricht

| Schritt | Was du machen kannst |
| --- | --- |
| Stunde anlegen | Klasse, Fach und Reihe auswählen und eine neue Stunde anlegen. |
| Materialien erstellen | Mit dem Unterrichtsassistenten etwa ein Arbeitsblatt mit separater Lösung oder eine interaktive Übung erstellen. |
| Tafel vorbereiten | Bilder, PDF-Seiten und Videos anordnen und die Lösung abdecken. |
| Präsentieren | Eine Aufgabe einrahmen und den nummerierten Ausschnitt am Beamer zeigen. |
| Gemeinsam arbeiten | Auf der Tafel schreiben, eine Simulation ausprobieren und die Lösung aufdecken. |
| Weiterarbeiten | Die gespeicherte Stunde mit Materialien und Notizen im lokalen Archiv wieder öffnen. |

## Tafelraum für Mac

**[Für Mac laden · Apple Silicon · 1.0.0](https://github.com/JUJIES/Tafelraum/releases/download/v1.0.0/Tafelraum-Public-1.0.0-macOS-arm64.zip)** · [Anleitung zum ersten Start](https://github.com/JUJIES/Tafelraum/blob/v1.0.0/prototypes/surface-shell-a-b/distribution/public/INSTALLATIONSANLEITUNG.txt) · [Alle Versionen](https://github.com/JUJIES/Tafelraum/releases)

Entpacke die ZIP-Datei und verschiebe **Tafelraum Public.app** in einen dauerhaften Ordner mit Schreibzugriff. Öffne sie dort. Die App ist selbstsigniert und hat keine Beglaubigung durch Apple. Beachte die Anleitung im Paket und auf Schulgeräten die Vorgaben deiner IT.

[Erste Stunde und Updates](docs/GETTING_STARTED.md#1-choose-how-to-start) · [Daten und Sicherungen](docs/DATA_AND_PRIVACY.md) · Beide Anleitungen auf Englisch

## Unterrichtsassistent

Melde dich in der Mac-App unter **Einstellungen → Unterrichtsassistent → ChatGPT** an. Für die Materialerstellung mit ChatGPT brauchst du keinen separaten API-Schlüssel.

Auch bei Entwürfen können Nachrichten, Anhänge und Inhalte der Stunde an ChatGPT gehen. Verwende für den ersten Versuch ein Beispielfoto ohne personenbezogene Daten.

> Erstelle zum Foto des kalten Glases ein Arbeitsblatt für Klasse 8. Lass die Klasse zuerst vermuten, woher die Tropfen kommen. Lege die Lösung getrennt an.

Für Sprachdateien, etwa für Hörübungen oder Dialoge, brauchst du einen **OpenAI-API-Schlüssel**. OpenAI rechnet die Sprachausgabe separat ab.

[API-Schlüssel einrichten und Kosten prüfen](docs/MEDIA_API.de.md) · [Anmeldung und Freigaben (Englisch)](docs/AGENT_WORKFLOW.md#built-in-assistant-on-mac)

## Wie Tafelraum funktioniert

Die Tafel basiert auf React und Excalidraw. Der [Projektionsplan](prototypes/surface-shell-a-b/src/live/public-projection-plan.ts) legt fest, was die Klasse im zweiten Fenster sieht. Das lokale Archiv speichert die Tafel zusammen mit den Materialien der Stunde. Du kannst auch [interaktive Übungen mit HTML entwickeln](docs/agent-examples/README.md).

[Architektur](docs/ARCHITECTURE.md#change-map) · [Mitentwickeln](CONTRIBUTING.md) · [Dokumentation](docs/README.md)

### Lokal starten

<details>
<summary>Anleitung für Git, Node.js ab 22.18 und npm</summary>

```sh
git clone https://github.com/JUJIES/Tafelraum.git
cd Tafelraum/prototypes/surface-shell-a-b
npm ci
npm start
```

Mit `npm start` läuft die Browserfassung ohne den integrierten Unterrichtsassistenten der Mac-App. Öffne die Adresse aus dem Terminal. Mit `npm run dev` werden Änderungen automatisch neu geladen. Für die mitgelieferte Excalidraw-Version brauchst du das ganze Repository. Sichere vor dem Löschen dein Archiv unter `local-data/public-lessons/` im Stammordner des Repositorys.

</details>

[Mac-App mit Unterrichtsassistent selbst bauen](docs/DEVELOPMENT_MAC.md)

[Fehler melden oder eine Idee vorschlagen](https://github.com/JUJIES/Tafelraum/issues). Verwende nur Beispiele, die öffentlich sichtbar sein dürfen.

### Lizenz

Copyright © 2026 JUJIES und Mitwirkende. Du darfst Tafelraum unter der [GNU GPL Version 3 oder einer späteren Version](LICENSE) (`GPL-3.0-or-later`) nutzen, verändern und weitergeben. Tafelraum wird ohne Gewähr bereitgestellt.

[Geltungsbereich](docs/implementation/55_PROJECT_LICENSE_AND_PUBLIC_IDENTITY.md) · [Lizenzen Dritter](THIRD_PARTY_NOTICES.md) · [Mitentwickeln](CONTRIBUTING.md)
