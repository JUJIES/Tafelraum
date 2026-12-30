# ![Tafelraum](docs/media/tafelraum.png)

🇩🇪 Deutsch · [🇬🇧 English](README.md)

Tafelraum ist eine digitale Tafel, die du ohne Konto und ohne KI nutzen kannst.

Tafelraum 1.0 für Mac speichert deine Stunden lokal und enthält den optionalen Unterrichtsassistenten aus dem Video. In der Browserdemo kannst du die Stunde ausprobieren und einen Beispielchat lesen.

**Mit deinem eigenen ChatGPT-Konto** kannst du in der Mac-App Arbeitsblätter, Lösungen und Präsentationen direkt in der Stunde erstellen. Die Anmeldung läuft über Codex. Du brauchst dafür weder ein separates Codex-Fenster noch einen API-Schlüssel. Die Limits deines Kontos gelten auch für die Bildgenerierung, sofern verfügbar.

---

<p align="center">
  <a href="https://tafelraum-demo.jujies.app/?lesson=kondensation"><strong>🧪&nbsp;Stunde&nbsp;ausprobieren</strong></a>&emsp;
  <a href="https://youtu.be/WEj4NcAyuJ8"><strong>▶️&nbsp;Video&nbsp;ansehen</strong></a>&emsp;
  <a href="#tafelraum-für-mac"><strong>⬇️&nbsp;Für&nbsp;Mac&nbsp;laden</strong></a>&emsp;
  <a href="#wie-tafelraum-funktioniert"><strong>🛠️&nbsp;Für&nbsp;Entwickler</strong></a>
</p>

[![Zum Video. Auf der Tafel der Lehrkraft liegen drei Folien, Arbeitsblatt und Lösung. Die Klasse sieht nur das Eisglas mit der Einstiegsfrage.](docs/media/welcome-de.jpg)](https://youtu.be/WEj4NcAyuJ8)

*Whiteboard meets ChatGPT · 7:14 Minuten · Deutsch · [Zum Mitlesen](docs/welcome.de.md)*

**Warum wird ein kaltes Glas außen nass?** Sammle Vermutungen, markiere die Tropfen mit dem Stift und decke die Erklärung auf, wenn die Klasse so weit ist.

[Mach direkt in der Stunde aus dem Video weiter](https://tafelraum-demo.jujies.app/?lesson=kondensation). Du brauchst weder ein Konto noch eine Installation. Beim Neuladen beginnt die Demo von vorn.

## Warum ich Tafelraum baue

In OneNote konnte ich meine Stunden gut organisieren. Vor der Klasse wollte ich das Arbeitsblatt, die Lösung und meine nächste Frage vor mir haben, während am Beamer nur das Foto zu sehen ist.

Mit ChatGPT kam eine neue Frage dazu. Wie kommt das Arbeitsblatt aus dem Chat eigentlich auf meine Tafel? Ich wollte die Stunde nicht zwischen meinen privaten Chats suchen oder im Unterricht nebenbei ein Entwicklerwerkzeug wie Codex offen haben. Und wer einfach eine Aufgabe für morgen braucht, soll sich dafür nicht erst durch technische Einstellungen arbeiten müssen.

Deshalb ist der Unterrichtsassistent direkt neben der Tafel. Ich schreibe einfach „Erstell mir zu diesen Folien ein Arbeitsblatt mit Lösungen“ und arbeite in derselben Stunde weiter. Wenn ich die Stunde wieder öffne, liegen die Materialien schon dort. Was davon die Klasse sieht und wann, entscheide ich.

Ich nutze Tafelraum selbst im Unterricht und ändere, was mir dabei im Weg steht.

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

**Deine erste Stunde** · Öffne links eine Stunde, ziehe ein Bild oder PDF auf die Tafel und schreibe eine Frage dazu. Wähle **Clip aufnehmen** und rahme beides ein. Starte über **Präsentieren → Room Canvas → Starten** das zweite Fenster, schiebe es auf den Beamer und wähle die Clipnummer. Warte vor dem Beenden, bis die Stunde gespeichert ist.

**Bisherige Installationen** · Bis Public 0.1.98 installierst du das Mac-Paket einmal manuell. Behalte die bisherige Kollegen-App bis zur geprüften Datenübernahme.

## Unterrichtsassistent aus dem Video

In Tafelraum 1.0 für Mac öffnest du **Einstellungen → Unterrichtsassistent → ChatGPT**. Wähle **Im Browser anmelden** oder **Mit Gerätecode anmelden**. Prüfe danach unter **Agentenrechte** das Konto. Wähle zum Ausprobieren **Entwerfen** und lass **Archiv durchsuchen** sowie automatische Websuche und Medien ausgeschaltet.

Öffne den Unterrichtsassistenten in der gewünschten Stunde und probiere diesen Auftrag mit einem Beispiel ohne personenbezogene Daten aus.

> Erstelle zum Foto des kalten Glases ein Arbeitsblatt für Klasse 8. Lass die Klasse zuerst vermuten, woher die Tropfen kommen. Lege die Lösung getrennt an.

Auch beim Entwerfen können Nachrichten, Anhänge und abgerufene Inhalte der Stunde an ChatGPT gehen. Eine Archivfreigabe erweitert den Zugriff auf weitere Stunden und bleibt bis zum Widerruf bestehen. Prüfe das Ergebnis, bevor du es auf die Tafel übernimmst.

Unter **Einstellungen → Unterrichtsassistent** findest du auf unterstützten Macs auch die optionale **Medien-API**. Erzeugte Sprachaufnahmen mit Sprechregie und unterstützte direkte Satz- oder Übersetzungsprüfungen benötigen einen eigenen OpenAI-API-Schlüssel und können zusätzliche Kosten verursachen. Tafelraum setzt dafür kein Ausgabenlimit. Im Mac-Dialog kannst du den Schlüssel im Schlüsselbund speichern, ersetzen oder entfernen. Gib ihn nie im Chat ein.

Auf Englisch · [Erste Stunde und Materialien](docs/GETTING_STARTED.md) · [Daten und Sicherungen](docs/DATA_AND_PRIVACY.md) · [Unterrichtsassistent und Freigaben](docs/AGENT_WORKFLOW.md)

## Wie Tafelraum funktioniert

Wie kommt das Glas auf den Beamer, während die Lösung auf deinem Laptop bleibt?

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
