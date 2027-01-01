# Kann Tafelraum meine privaten ChatGPT-Chats lesen?

[English](CHATGPT.md) · [Zurück zur Übersicht](../README.de.md)

> [!IMPORTANT]
> **Tafelraum ruft deine bisherigen ChatGPT-Chats und gespeicherten ChatGPT-Erinnerungen nicht ab.**
>
> Wenn du den Unterrichtsassistenten auf dem Mac nutzt, können deine Nachrichten, Dateien und Unterrichtsinhalte an OpenAI gehen. Das gilt auch für private Chats, die du selbst einfügst oder anhängst.

Du kannst die Tafel, deine Materialien und die Raumansicht ohne ChatGPT nutzen. Allein das Öffnen der Anmeldeauswahl startet keine Anmeldung.

## Könnte Tafelraum theoretisch auf meine privaten Chats zugreifen?

Die Anmeldung erlaubt dem Assistenten, über Codex Anfragen mit deinem Konto zu stellen. In den geprüften Anmeldeberechtigungen ist kein ausdrückliches Leserecht für private ChatGPT-Chats oder Erinnerungen ausgewiesen. Ob OpenAI jeden solchen Zugriff technisch ausschließt, lässt sich aus dem öffentlichen Code allein nicht feststellen.

**Was bestätigt OpenAI?**

- **Erinnerungen.** [OpenAI erklärt die getrennten Speicher](https://learn.chatgpt.com/docs/customization/memories) für ChatGPT im Web und lokale Codex-Anwendungen. Wenn du in Tafelraum „Aus meiner Arbeit lernen“ aktivierst, baut der Assistent eigene Erinnerungen auf.
- **Chatverlauf.** [OpenAI beschreibt einen eigenen Codex-Verlauf](https://help.openai.com/en/articles/11369540-using-codex-with-your-chatgpt-plan) in der ChatGPT-Desktop-App. Die Seite macht keine vollständige Aussage über die Zugriffsrechte der Tafelraum-Anmeldung.

## Kann ich selbst überprüfen, was Tafelraum macht?

Ja. Tafelraum und der verwendete Codex-Client sind quelloffen. Im Tafelraum-Code kannst du [die Anmeldung](../experiments/agent-integration/codex-session.mjs), [die Kommunikation mit Codex](../experiments/agent-integration/app-server.mjs) und [die Auswahl der Unterrichtsinhalte](../experiments/agent-integration/chat-host.mjs) nachvollziehen. Weitere Belege findest du am Ende dieser Seite.

## Wo gebe ich mein Passwort ein?

Unter **Einstellungen → Unterrichtsassistent → ChatGPT** wählst du den Browser oder einen Gerätecode. In beiden Fällen meldest du dich bei OpenAI an, gegebenenfalls über deinen Anmeldeanbieter. Prüfe die Adresse `auth.openai.com`. Gib den Gerätecode nur dort ein und teile ihn mit niemandem. Tafelraum fragt dein ChatGPT-Passwort nicht ab.

Bei der Anmeldung und beim Wiederverbinden kann Tafelraum OpenAI kontaktieren, um Konto, Arbeitsbereich und verfügbare Modelle zu prüfen. Die Kontoauskunft kann E-Mail-Adresse und Tarif enthalten. Die E-Mail kann in den Einstellungen erscheinen. Diese Prüfung lädt kein Unterrichtsarchiv hoch.

## Welches Modell soll ich wählen?

Wenn dein Konto **GPT-6.3-Astra** anbietet, empfehlen wir dir dieses Modell. Tafelraum ist darauf abgestimmt. Für eine Hörübung kann Astra die Aufnahme anhören und Fragen zum Inhalt erstellen. Manche andere Modelle können zwar die Dauer messen, aber den gesprochenen Text nicht verstehen.

Klicke beim Eingabefeld auf den Modellnamen, um die verfügbaren Modelle zu sehen. Du entscheidest, welches du nutzt. Beim Wechsel bleiben der Chat und gespeicherte Materialien erhalten. Das neue Modell startet mit einem leeren Arbeitsbereich. Wenn du mit einer Aufnahme weiterarbeiten möchtest, hänge sie bei Bedarf erneut an.

## Was kann beim Arbeiten an OpenAI gehen?

- **Schon ohne Archivsuche** können deine Nachricht, Anhänge, Klassen- und Stundennamen, bisheriger Gesprächskontext und abgerufene Inhalte der Ausgangsstunde wie Tafelbilder und Materialien an OpenAI gehen. Der Assistent arbeitet mit einem begrenzten Arbeitsordner und Werkzeugen. Die Anmeldung gibt ihm keinen allgemeinen Dateizugriff auf deinen Mac.
- **Mit Archivsuche** können weitere Stunden, gespeicherter Kontext und zugelassene ältere Tafelraum-Gespräche einfließen. Private Schülernotizen sind von der Suche ausgenommen. Prüfe unter **Agentenrechte** die Freigaben. Auch im Entwurfsmodus werden Daten übertragen. Selbst bei leerem Eingabefeld können **Eingabevorschläge** eine weitere Anfrage auslösen.
- **Bei Webzugriff** können Suchanfragen und Aktionen externe Websites erreichen. Seiteninhalte können an OpenAI gehen. Sprachausgabe und direkte Satz- oder Übersetzungsprüfungen verwenden einen separaten, kostenpflichtigen API-Schlüssel.

Prüfe auch Dateinamen, Fotos und frühere Nachrichten. Teile nur, was du nach den Vorgaben deiner Schule weitergeben darfst. Für die Verarbeitung bei OpenAI sind Konto und [Datenkontrollen](https://help.openai.com/en/articles/7730893-data-controls-in-chatgpt) relevant.

**Was sieht die Klasse?** Die Raumansicht erhält die Präsentation der Tafel. Anmeldedaten, Gerätecode und Assistentenchat gehören nicht dazu. Übernimmst du Inhalte auf die Tafel, können sie dort sichtbar werden. Ein Ausschnitt oder eine Abdeckung schützt keine vertraulichen Inhalte. Beim Teilen des ganzen Bildschirms kann auch das Lehrerfenster sichtbar sein.

## Was bleibt auf dem Mac?

- Codex speichert die Anmeldung im macOS-Schlüsselbund. Tafelraum nutzt ein eigenes Profil außerhalb des Archivs, getrennt von deiner persönlichen Codex-App. Beim Neustart kann die Verbindung wiederhergestellt werden.
- Im Unterrichtsarchiv bleiben Gespräche, Entwürfe und Kopien von Anhängen. Vollständige Sicherungen enthalten sie ebenfalls. Wer Zugriff auf das Archiv hat, kann lokale Inhalte auch ohne ChatGPT-Anmeldung lesen. Beim Fortsetzen kann geprüfter Text aus diesem Gespräch auch an ein neu verbundenes Konto gehen.
- **Aus meiner Arbeit lernen** ist anfangs aus. Aktivierst du es, kann Codex im eigenen Tafelraum-Profil Gespräche, Werkzeugergebnisse und daraus abgeleitete Erinnerungen behalten. OpenAI kann sie verarbeiten und Zusammenfassungen für spätere Anfragen erhalten. Ausschalten beendet neues Lernen und Abrufen. Bestehende Daten bleiben bis zum Zurücksetzen oder Trennen erhalten.

## Wie trenne ich die Verbindung?

Wähle unter **Einstellungen → Unterrichtsassistent** die Aktion **ChatGPT trennen**. Schließen der App genügt nicht. Beim erfolgreichen Trennen entfernt Tafelraum die lokale Zuordnung und das zugehörige Lernprofil. Codex soll die Anmeldedaten entfernen und versucht, den Zugang bei OpenAI zu widerrufen. **Auch eine erfolgreiche lokale Abmeldung bestätigt den Widerruf auf dem Server nicht.** Die Liste [Aktive Sitzungen](https://help.openai.com/en/articles/20001257-managing-active-sessions-in-chatgpt) erfasst Codex-CLI-Sitzungen nicht.

Trennen holt keine versendeten Inhalte zurück. Archiv, Sicherungen und eigenständige Materialien bleiben erhalten. Entferne gespeicherte **Website-Zugänge** bei Bedarf vor dem Trennen mit demselben Konto. Verwalte den API-Schlüssel separat. Melde dich auf gemeinsam genutzten Geräten auch im Browser ab.

[Daten, Sicherungen und Freigaben (Englisch)](DATA_AND_PRIVACY.md#can-an-ai-assistant-read-my-data)

<details>
<summary>Technische Details und Quellen zur Anmeldung</summary>

Geprüft wurden Tafelraum Public für Mac 1.0.0 und der anschließende Quellstand mit [Codex 0.180.0](../scripts/prepare-chat-runtime.mjs).

- **Anmeldung.** Tafelraum verwendet die [vom Codex App Server verwaltete Anmeldung](https://developers.openai.com/codex/app-server/). Codex erhält OAuth-Tokens, mit denen es Anfragen stellen und den Zugang erneuern kann. Die [Browserschnittstelle](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/login/src/server.rs#L691-L705) fordert `openid profile email offline_access api.connectors.read api.connectors.invoke` an. Dazu gehören Rechte zum Lesen und Aufrufen von Konnektoren. Tafelraum deaktiviert die integrierten Codex-Apps und -Plugins. Beim [Gerätecode](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/login/src/device_code_auth.rs) lässt sich der genaue Umfang der Freigabe nicht aus der Browseranfrage ableiten.
- **Technische Grenze.** Der [Codex App Server](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/app-server/src/request_processors/account_processor.rs#L1142-L1206) kann einer aufrufenden Anwendung unter bestimmten Bedingungen den Zugriffstoken ausgeben. Tafelraum fordert ihn auf diesem Weg nicht an. Welche Anfragen OpenAI mit diesem Token akzeptiert, entscheidet der Dienst.
- **Lokales Profil.** Eine zufällige Profilkennung und ein Prüfwert für Benutzer und Arbeitsbereich dienen zur Wiedererkennung. [Lokale Erinnerungen](../experiments/agent-integration/native-memory.mjs) · [Sitzungsverwaltung](../experiments/agent-integration/LESSON_CHAT.md#chatgpt-account-continuity) · [Widerruf durch Codex](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/login/src/auth/revoke.rs)

</details>
