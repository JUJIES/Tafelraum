# ![Tafelraum](docs/media/tafelraum-intro-banner.png)

<p align="center">
  <a href="README.de.md"><img src="docs/media/buttons/language-de-active.svg" alt="Deutsch (aktiv)"></a>
  <a href="README.md"><img src="docs/media/buttons/language-en.svg" alt="English"></a>
</p>

**Tafelraum ist eine quelloffene digitale Tafel mit lokalem Unterrichtsarchiv.** Du siehst die ganze Stunde mit Aufgaben, Lösungen und Notizen. Am Beamer zeigst du der Klasse den Ausschnitt, den du gerade brauchst.

Die Tafel funktioniert ohne Konto und ohne KI. In der Mac-App kannst du zusätzlich mit ChatGPT Unterrichtsmaterial erstellen.

<p align="center">
  <a href="https://tafelraum-demo.jujies.app/?lesson=kondensation"><img src="docs/media/buttons/lesson-de.svg" alt="Stunde ausprobieren"></a>
  <a href="https://youtu.be/1XvslVFzTSQ"><img src="docs/media/buttons/video-de.svg" alt="Video ansehen"></a>
  <a href="#tafelraum-für-mac"><img src="docs/media/buttons/mac-de.svg" alt="Für Mac laden"></a>
  <a href="#wie-tafelraum-funktioniert"><img src="docs/media/buttons/developers-de.svg" alt="Für Entwickler"></a>
</p>

*Die Browserdemo öffnet eine deutsche Beispielstunde mit einem Chat zum Mitlesen. Beim Neuladen werden deine Änderungen zurückgesetzt.*

[![Video ansehen. Auf der Tafel der Lehrkraft sind Archiv, Unterrichtsmaterial und Unterrichtsassistent zu sehen. Die Klasse sieht nur die ausgewählte Folie über Wasser in drei Zuständen.](docs/media/condensation-de.png)](https://youtu.be/1XvslVFzTSQ)

**[Video ansehen](https://youtu.be/1XvslVFzTSQ)** · Willkommen im Tafelraum · 7:14 Minuten · [Transkript](docs/welcome.de.md)

## Eine Stunde ausprobieren

**Warum wird ein Glas mit Eiswürfeln außen nass?** Öffne die [Physikstunde der Klasse 8b](https://tafelraum-demo.jujies.app/?lesson=kondensation) und probiere die Raumansicht aus.

1. Zoome zum Arbeitsblatt und wähle die Hand. Trage bei „Eis ist“ eine Antwort ein.
2. Wähle **Raumansicht starten** und klicke auf die **1** am Arbeitsblatt. Im zweiten Fenster sieht die Klasse nur das Blatt. Ergänze eine Antwort und beobachte, wie sie dort erscheint.
3. Wähle **Inhalt finden**, dann **Clip aufnehmen**. Ziehe einen Rahmen um die blaue Präsentation und klicke auf die **2**.

Ein **Clip** ist ein nummerierter Tafelausschnitt. Du kannst zwischen den Ausschnitten wechseln, ohne das Material auf der Tafel zu verschieben.

## Tafelraum für Mac

**[Für Mac laden · Apple Silicon · 1.0.2](https://github.com/JUJIES/Tafelraum/releases/download/v1.0.2/Tafelraum-Public-1.0.2-macOS-arm64.zip)** · [Anleitung zum ersten Start](https://github.com/JUJIES/Tafelraum/blob/v1.0.2/prototypes/surface-shell-a-b/distribution/public/INSTALLATIONSANLEITUNG.txt) · [Alle Versionen](https://github.com/JUJIES/Tafelraum/releases)

Entpacke die ZIP-Datei und verschiebe **Tafelraum Public.app** in einen dauerhaften Ordner mit Schreibzugriff. Öffne sie dort. Die App ist selbstsigniert und nicht von Apple beglaubigt. Beachte auf Schulgeräten die Vorgaben deiner IT.

**Deine erste eigene Stunde** legst du im Archiv unter Klasse, Fach und Reihe an. Ziehe Bilder oder PDFs auf die Tafel, ergänze Notizen und lege Clips für einzelne Aufgaben an. Wenn du die Stunde wieder öffnest, findest du Tafelbild, Materialien und Notizen zusammen im lokalen Archiv.

[Erste Stunde und Updates](docs/GETTING_STARTED.md#1-choose-how-to-start) · [Daten und Sicherungen](docs/DATA_AND_PRIVACY.md) · Beide Anleitungen auf Englisch

## Unterrichtsassistent

Du brauchst ein ChatGPT-Konto mit Codex-Zugang. Melde dich in der Mac-App unter **Einstellungen → Unterrichtsassistent → ChatGPT** an. Damit erstellst du Arbeitsblätter, Lösungen, Präsentationen, interaktive HTML-Übungen und Simulationen. Je nach Konto kannst du auch Bilder erzeugen. Es gelten die Nutzungslimits deines Kontos. Die Balken zeigen das verbleibende Codex-Kontingent. Klappe die Zeile auf, um die gemeldeten Erneuerungszeiten zu sehen oder die Werte zu aktualisieren.

**Welches Modell soll ich wählen?** Wir empfehlen **Astra 6.3**, besonders wenn du Aufgaben zu einer Höraufnahme erstellen möchtest. Du kannst im Chat auch ein anderes Modell wählen. [Was ändert sich beim Wechsel?](docs/CHATGPT.de.md#welches-modell-soll-ich-wählen)

[Kann Tafelraum meine privaten ChatGPT-Chats lesen?](docs/CHATGPT.de.md) Hier erfährst du, welche Daten übertragen werden, was auf dem Mac bleibt und wie du die Verbindung trennst.

Auch bei Entwürfen können Nachrichten, Anhänge und Inhalte der Stunde an ChatGPT gehen. Verwende nur Material, das du teilen darfst.

**Probiere es mit einem Foto eines kalten Glases aus.** Hänge das Foto an und stelle dem Assistenten diese Aufgabe.

> Erstelle zum Foto ein Arbeitsblatt für Klasse 8. Lass die Klasse zuerst vermuten, woher die Tropfen kommen. Welche Beobachtung könnte zeigen, ob das Glas undicht ist? Lege die Lösung getrennt an.

Für die genannten Materialien genügt die Anmeldung. **Einen separaten OpenAI-API-Schlüssel** brauchst du für Sprachausgabe und die direkte Prüfung von Sätzen oder Übersetzungen in dafür eingerichteten Aufgaben. Diese Nutzung wird separat abgerechnet.

[Anmeldung und Freigaben (Englisch)](docs/AGENT_WORKFLOW.md#built-in-assistant-on-mac) · [API-Schlüssel einrichten und Kosten prüfen](docs/MEDIA_API.de.md)

## Warum ich Tafelraum entwickelt habe

Lange habe ich meinen Unterricht mit OneNote vorbereitet. Mir fehlte vor allem die Möglichkeit, auf meinem Bildschirm die gesamte Stunde zu sehen und am Beamer gezielt einzelne Inhalte zu zeigen.

Als ich anfing, mit ChatGPT zu arbeiten, verteilten sich meine Unterrichtsmaterialien auf verschiedene Chats, teilweise zwischen privaten Unterhaltungen. Codex konnte bereits vieles davon automatisieren, war mir für den Unterrichtsalltag aber zu technisch.

Heute öffne ich vor dem Unterricht die Stunde und habe Tafelbild, Arbeitsblatt und Lösung zusammen.

## Wie Tafelraum funktioniert

Die Tafel basiert auf React und Excalidraw. Der [Projektionsplan](prototypes/surface-shell-a-b/src/live/public-projection-plan.ts) legt fest, was die Klasse im zweiten Fenster sieht. Das lokale Archiv speichert die Tafel zusammen mit den Materialien der Stunde. Du kannst auch [interaktive Übungen mit HTML entwickeln](docs/agent-examples/README.md).

[Architektur](docs/ARCHITECTURE.md#change-map) · [Dokumentation](docs/README.md)

### Lokal starten

<details>
<summary>Aus dem Quellcode starten mit Git, Node.js ab 22.18 und npm</summary>

```sh
git clone https://github.com/JUJIES/Tafelraum.git
cd Tafelraum/prototypes/surface-shell-a-b
npm ci
npm start
```

Öffne nach `npm start` die Adresse aus dem Terminal. Die Tafel läuft lokal im Browser ohne den integrierten Unterrichtsassistenten der Mac-App. Mit `npm run dev` werden Änderungen automatisch neu geladen.

Für die mitgelieferte Excalidraw-Version brauchst du das ganze Repository. Sichere vor dem Löschen dein Archiv unter `local-data/public-lessons/` im Stammordner des Repositorys.

</details>

[Mac-App mit Unterrichtsassistent selbst bauen](docs/DEVELOPMENT_MAC.md)

## Mitmachen

Ich entwickle Tafelraum für meinen eigenen Unterricht. Wenn du es ausprobierst, interessiert mich, was bei dir funktioniert, was fehlt und was umständlich ist.

Du kannst auf Deutsch oder Englisch [eine Idee einbringen oder einen Fehler melden](https://github.com/JUJIES/Tafelraum/issues/new/choose). Wenn du am Code oder an der Dokumentation mitarbeiten möchtest, hilft dir die [Anleitung zum Mitmachen](CONTRIBUTING.de.md).

Bitte melde [Sicherheitslücken vertraulich](SECURITY.de.md).

## Lizenz

Copyright © 2026 JUJIES und Mitwirkende. Du darfst Tafelraum unter der [GNU GPL Version 3 oder einer späteren Version](LICENSE) (`GPL-3.0-or-later`) nutzen, verändern und weitergeben. Tafelraum wird ohne Gewähr bereitgestellt.

[Geltungsbereich](docs/implementation/55_PROJECT_LICENSE_AND_PUBLIC_IDENTITY.md) · [Lizenzen Dritter](THIRD_PARTY_NOTICES.md)
