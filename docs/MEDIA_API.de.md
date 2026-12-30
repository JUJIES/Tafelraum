# OpenAI-API-Schlüssel auf dem Mac einrichten

[Zurück zu Tafelraum](../README.de.md) · [English](MEDIA_API.md)

Für Arbeitsblätter, interaktive Übungen, Präsentationen und die Bildgenerierung (sofern verfügbar) genügt die ChatGPT-Anmeldung im Unterrichtsassistenten. Du kannst diese Anleitung überspringen, wenn du nur diese Funktionen nutzt.

Einen **OpenAI-API-Schlüssel** brauchst du für Sprachdateien und für die direkte Prüfung von Sätzen oder Übersetzungen in dafür eingerichteten Aufgaben. Schlüssel von ElevenLabs oder anderen Anbietern funktionieren hier nicht. Gib sie nicht in dieses Feld ein.

## 1. Kosten prüfen und Schlüssel erstellen

1. Melde dich auf der [OpenAI-Plattform](https://platform.openai.com/) an. Wähle die Organisation und das Projekt aus, über die du die Nutzung abrechnen möchtest. Bei einem Schulkonto kläre die Freigabe mit der zuständigen Person.
2. Prüfe [Abrechnung](https://platform.openai.com/settings/organization/billing/overview) und [Preise](https://openai.com/api/pricing/). Die API wird [getrennt vom ChatGPT-Abo abgerechnet](https://help.openai.com/en/articles/9039756). Tafelraum setzt kein Ausgabenlimit.
3. Öffne [API Keys](https://platform.openai.com/api-keys), wähle **Create new secret key** und gib dem Schlüssel einen eindeutigen Namen, etwa „Tafelraum Mac“. Kopiere ihn direkt in das sichere Eingabefeld der App. Teile ihn nie im Chat, in Unterrichtsmaterialien oder auf Screenshots.

## 2. Schlüssel in Tafelraum hinterlegen

Öffne in der Mac-App **Einstellungen → Unterrichtsassistent → Medien-API**. Füge den Schlüssel ein und wähle **Speichern**. Tafelraum speichert ihn im macOS-Schlüsselbund. Beim Speichern wird nur das Format geprüft. Es geht keine Anfrage an OpenAI.

**Optional im Entwicklungsstand** · Falls **Verbindung testen** angezeigt wird, kannst du vor dem Speichern den eingegebenen Schlüssel prüfen. Tafelraum ruft damit die [Modellliste bei OpenAI](https://developers.openai.com/api/reference/resources/models/methods/list) ab. Es werden keine Unterrichtsdaten gesendet und keine Sprachdateien erzeugt. Der Test prüft weder Guthaben noch die Freigabe für einzelne Modelle. Ein eingeschränkter Schlüssel kann für diese Abfrage gesperrt sein.

In der Browserdemo gibt es dieses Feld nicht. Fehlt es auf dem Mac, prüfe die installierte Version. Die Anmeldung bei ChatGPT bleibt ein eigener Schritt. Ein API-Schlüssel schaltet sie in Public 0.1.98 nicht frei.

## 3. Nutzung und Zugriff kontrollieren

Lass die automatische Medienerstellung zunächst ausgeschaltet. Prüfe vor der Freigabe, welche Texte an OpenAI gehen. Verwende zum Ausprobieren einen kurzen Beispielsatz ohne persönliche Daten. Eine erzeugte Sprachdatei kann bereits Kosten verursachen.

Im selben Dialog kannst du den Schlüssel ersetzen oder mit **Entfernen** aus dem Schlüsselbund löschen. Soll er auch außerhalb dieses Macs nicht mehr funktionieren, widerrufe ihn unter [API Keys](https://platform.openai.com/api-keys). Wenn du ihn versehentlich geteilt hast, widerrufe ihn sofort und erstelle einen neuen.
