# UI Brief – Optionale Medien-API

In der Lehreransicht unterstützter offizieller Mac-Builds öffnet
`Einstellungen → Unterrichtsassistent → Medien-API` den nativen Dialog.
Browser, Windows und Room bieten diese Aktion nicht an. Die [ChatGPT-Anmeldung](31_AGENT_CONNECTION_UI_BRIEF.md) ist davon unabhängig.

- Status anzeigen, Schlüssel hinterlegen, ersetzen oder entfernen. Der native
  Dialog verwaltet die sichere Eingabe und den macOS-Schlüsselbund je App-Identität.
  Die Weboberfläche erhält keinen Schlüssel. Keine Testanfrage beim Speichern.
- Unter dem Eingabefeld stehen Anbieter, separate Abrechnung und Testzweck.
  **Verbindung testen** fragt nur auf Klick mit dem eingegebenen Schlüssel
  die OpenAI-Modellliste ab. Änderungen und Schließen verwerfen den Test.
  Die Rückmeldung bestätigt weder Guthaben noch Modellzugriff.
- Die Lehrkraft prüft und bestätigt jede freigegebene Satz- oder
  Übersetzungsanfrage in der Lehreransicht. Keine automatische Übertragung.
  [Datenfluss und Grenzen (Englisch)](../DATA_AND_PRIVACY.md).
- Bestehende Theme-Tokens, sichtbarer Fokus und 48-px-Ziele. Bei fehlgeschlagenem
  Öffnen kurze lokale Fehlermeldung. Keine doppelte Aktion bei erneutem Klick.
- Abnahme mit simuliertem Host und Anbieter, einschließlich Abbruch und fehlender
  Verfügbarkeit. Nativer Schlüsselbund, echter Anbieter und Touchhardware
  erfordern separate Nachweise.
