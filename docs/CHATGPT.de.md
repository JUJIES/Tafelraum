# Kann Tafelraum meine privaten ChatGPT-Chats lesen?

[English](CHATGPT.md) · [Zurück zur Übersicht](../README.de.md)

**Der Unterrichtsassistent der Mac-App ruft deine bisherigen ChatGPT-Chats und gespeicherten ChatGPT-Erinnerungen nicht ab.** Er verwendet dein Konto für eigene Anfragen über Codex. Kopierst du einen privaten Chat in eine Nachricht oder hängst ihn als Datei an, kann dieser Inhalt natürlich mitgesendet werden.

Du kannst die Tafel, deine Materialien und die Raumansicht ohne ChatGPT nutzen. Wenn du unsicher bist, wähle **Abbrechen**. Allein das Öffnen der Anmeldeauswahl startet keine Anmeldung.

## Wo gebe ich mein Passwort ein?

Unter **Einstellungen → Unterrichtsassistent → ChatGPT** wählst du den Browser oder einen Gerätecode. In beiden Fällen meldest du dich bei OpenAI an, gegebenenfalls über deinen Anmeldeanbieter. Prüfe die Adresse `auth.openai.com`. Gib den Gerätecode nur dort ein und teile ihn mit niemandem. Tafelraum fragt dein ChatGPT-Passwort nicht ab.

Codex erhält Sitzungsschlüssel (Tokens), mit denen es in deinem Namen Anfragen stellen und den Zugang erneuern kann. Die Anmeldung und die erneute Verbindungsprüfung können OpenAI kontaktieren. Tafelraum prüft Konto, Arbeitsbereich und verfügbare Modelle. Die Kontoauskunft kann E-Mail-Adresse und Tarif enthalten. Die E-Mail kann in den Einstellungen erscheinen. Diese Prüfung lädt kein Unterrichtsarchiv hoch.

Die Browseranmeldung fordert auch Rechte zum Lesen und Aufrufen von Konnektoren an. Tafelraum deaktiviert die integrierten Codex-Apps und -Plugins. Angeforderte Rechte beschreiben nicht abschließend, was OpenAI serverseitig erlaubt oder verarbeitet. Die Aussagen oben beziehen sich auf das Verhalten der geprüften Mac-App.

## Was kann beim Arbeiten an OpenAI gehen?

- **Schon ohne Archivsuche** können deine Nachricht, Anhänge, Klassen- und Stundennamen, bisheriger Gesprächskontext und abgerufene Inhalte der Ausgangsstunde wie Tafelbilder und Materialien an OpenAI gehen. Der Assistent arbeitet mit einem begrenzten Arbeitsordner und Werkzeugen. Die Anmeldung gibt ihm keinen allgemeinen Dateizugriff auf deinen Mac.
- **Mit Archivsuche** können weitere Stunden, gespeicherter Kontext und zugelassene ältere Tafelraum-Gespräche einfließen. Private Schülernotizen sind von der Suche ausgenommen. Prüfe unter **Agentenrechte** die Freigaben. Auch im Entwurfsmodus werden Daten übertragen. Selbst bei leerem Eingabefeld können **Eingabevorschläge** eine weitere Anfrage auslösen.
- **Bei Webzugriff** können Suchanfragen und Aktionen externe Websites erreichen. Seiteninhalte können an OpenAI gehen. Sprachausgabe und direkte Satz- oder Übersetzungsprüfungen verwenden einen separaten, kostenpflichtigen API-Schlüssel.

Prüfe auch Dateinamen, Fotos und frühere Nachrichten. Teile nur, was du nach den Vorgaben deiner Schule weitergeben darfst. Für die Verarbeitung bei OpenAI sind Konto und [Datenkontrollen](https://help.openai.com/en/articles/7730893-data-controls-in-chatgpt) relevant.

**Was sieht die Klasse?** Die Raumansicht erhält die Präsentation der Tafel. Anmeldedaten, Gerätecode und Assistentenchat gehören nicht dazu. Übernimmst du Inhalte auf die Tafel, können sie dort sichtbar werden. Ein Ausschnitt oder eine Abdeckung schützt keine vertraulichen Inhalte. Beim Teilen des ganzen Bildschirms kann auch das Lehrerfenster sichtbar sein.

## Was bleibt auf dem Mac?

- Codex speichert die Anmeldung im macOS-Schlüsselbund. Ein eigenes Profil außerhalb des Archivs verbindet eine zufällige Kennung mit einem Prüfwert für Benutzer und Arbeitsbereich. Tafelraum verwendet dafür nicht das Profil deiner persönlichen Codex-App. Beim Neustart kann die Verbindung wiederhergestellt werden.
- Im Unterrichtsarchiv bleiben Gespräche, Entwürfe und Kopien von Anhängen. Vollständige Sicherungen enthalten sie ebenfalls. Wer Zugriff auf das Archiv hat, kann lokale Inhalte auch ohne ChatGPT-Anmeldung lesen. Beim Fortsetzen kann geprüfter Text aus diesem Gespräch auch an ein neu verbundenes Konto gehen.
- **Aus meiner Arbeit lernen** ist anfangs aus. Aktivierst du es, kann Codex im eigenen Tafelraum-Profil Gespräche, Werkzeugergebnisse und daraus abgeleitete Erinnerungen behalten. OpenAI kann sie verarbeiten und Zusammenfassungen für spätere Anfragen erhalten. Ausschalten beendet neues Lernen und Abrufen. Bestehende Daten bleiben bis zum Zurücksetzen oder Trennen erhalten.

## Wie trenne ich die Verbindung?

Wähle unter **Einstellungen → Unterrichtsassistent** die Aktion **ChatGPT trennen**. Schließen der App genügt nicht. Beim erfolgreichen Trennen entfernt Tafelraum die lokale Zuordnung und das zugehörige Lernprofil. Codex soll die Anmeldedaten entfernen und versucht, den Zugang bei OpenAI zu widerrufen. **Auch eine erfolgreiche lokale Abmeldung bestätigt den Widerruf auf dem Server nicht.** Die Liste [Aktive Sitzungen](https://help.openai.com/en/articles/20001257-managing-active-sessions-in-chatgpt) erfasst Codex-CLI-Sitzungen nicht.

Trennen holt keine versendeten Inhalte zurück. Archiv, Sicherungen und eigenständige Materialien bleiben erhalten. Entferne gespeicherte **Website-Zugänge** bei Bedarf vor dem Trennen mit demselben Konto. Verwalte den API-Schlüssel separat. Melde dich auf gemeinsam genutzten Geräten auch im Browser ab.

[Technische Belege und Grenzen der Prüfung (Englisch)](CHATGPT.md#technical-evidence) · [Daten, Sicherungen und Freigaben (Englisch)](DATA_AND_PRIVACY.md#can-an-ai-assistant-read-my-data)
