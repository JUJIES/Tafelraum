# Verbindungen im Stundenchat

In der Lehreransicht steht unter „Einstellungen → Unterrichtsassistent“ zuerst
„ChatGPT“. Der Schalter zeigt im verbundenen Zustand das aktive Konto.
„Agentenrechte“ verwaltet den Arbeitsmodus und die Freigaben. Der separate
Eintrag [Medien-API](29_SENTENCE_CHECK_SETTINGS_UI_BRIEF.md) verwaltet den
Schlüssel für unterstützte Funktionen. Die Anmeldung über Codex benötigt
keinen API-Schlüssel.

Der Unterrichtsassistent entscheidet innerhalb eines Auftrags selbst über
native Teilaufgaben. In der Eingabezeile, in den Agentenrechten und in der
Vorführung entfällt die Prüflupe. Rückfragen und Freigaben bleiben beim
Hauptgespräch. Interne Teilantworten erscheinen dort nicht separat.

Im Mac-Lehrerprofil öffnet der ausgeschaltete ChatGPT-Schalter den Dialog
„Mit ChatGPT verbinden“. Zwei gleichwertige Kacheln bieten „Im Browser
anmelden“ (Globus) und „Mit Gerätecode anmelden“ (Smartphone). Erst die
Auswahl startet die Anmeldung. Abbrechen oder Escape schließt die Auswahl
ohne Anmeldung. Der Dialog zeigt die geprüfte OpenAI-Adresse als lokal
erzeugten QR-Code und anklickbaren Link. Den separat angezeigten Gerätecode
gibt die Lehrkraft nach dem Scannen selbst ein. Er ist nie Teil der URL.
„Anmeldung abbrechen“ beendet nur den laufenden Versuch. Bei Erfolg
schließt der Dialog und der Schalter zeigt das Konto. Bei Fehler oder Ablauf
verschwindet der Code ebenfalls. Weder Room noch der Gesprächsverlauf zeigen ihn.

Eine gespeicherte Verbindung wird ohne Auswahl erneut geprüft. Bei
unterbrochener Verbindung bleibt die direkte Wiederholung erhalten.
Ausschalten trennt ein verbundenes Konto wie bisher.

„Websuche automatisch“ gilt auch für öffentliche Browseraktionen und
temporäre PDF- und Bilddownloads, unabhängig vom Unterrichtsmodus.
Die Hilfe erklärt die Weitergabe an ChatGPT und die Trennung von
gespeicherten Website-Zugängen. Es gibt keinen zweiten Downloadschalter.

Im persönlichen Mac-Profil zeigt „Website-Zugänge“ bei verbundenem Konto
die gespeicherten Websites. Entfernen braucht eine Bestätigung. Beim Öffnen
sind Linkfreigabe für den Auftrag und „Angemeldet bleiben“ freiwillig.
Bei einem unterstützten Anmeldeformular kann die Lehrkraft zusätzlich
das Passwort in einem eigenen macOS-Dialog speichern. Alle Optionen
starten abgewählt. Der Chat enthält keine Passwortfelder.

Nur im jeweiligen Profil verfügbare Einträge anzeigen. Das Testprofil
kennzeichnet die deaktivierte Medien-API. Wenn keine Verbindung verfügbar
ist, entfällt die Überschrift. Room zeigt keine Verbindungseinstellungen.
Der Stundenchat nutzt das mitgelieferte Werkzeugpaket intern.
