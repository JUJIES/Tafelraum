# Private Stundennotizen

## Entscheidung vom 26.12.2026

Ein privater Freitext je Stunde ersetzt D-302 mit Kurslisten und einzelnen
Personeneinträgen. Namen sind gewöhnlicher Text. Die Notiz bleibt außerhalb
von Szene, Room, Materialexport, Stundenkopie und Canvas-Inspektion.

- `src/LessonNotes.tsx` öffnet das [Notizfeld](../design/30_LESSON_NOTES_UI_BRIEF.md).
  `src/lesson-notes.ts` hält unbestätigte Entwürfe pro Archiv und Stunde
  lokal vor. Alte, unbestätigte v1-Entwürfe bleiben im ursprünglichen
  Browserprofil und werden nicht automatisch gesendet.
- GET und PUT auf `/api/archive/lessons/:lessonId/lesson-notes` benötigen
  `X-Tafelraum-Lesson-Notes: 1` und lokalen Lehrerzugriff. PUT sendet
  ausschließlich Text mit Basisrevision. Konflikte liefern 409.
- `lesson-notes-store.mjs` schreibt atomar mit Historie unter
  `_private/student-notes/lessons/<lessonId>.json`. Version 2 enthält Text,
  Stunden- und Kurs-ID, Zeitstempel und das Datum beim ersten Eintrag.
  Version 1 wird beim Lesen mit der alten Kursliste als Freitext dargestellt.
  Nur Einträge mit Inhalt erhalten den bisherigen Namen als Präfix.
  Erst eine Änderung schreibt die betroffene Stunde in Version 2.
  Alte Kursdateien bleiben für weitere Stunden und Rückfallkopien erhalten.
- GET auf `/api/archive/lesson-notes?classId=…` und
  `node scripts/read-lesson-notes.mjs --help` nutzen dieselbe Abfrage
  mit Fach-, Reihen- und Datumsfiltern. Jede Stunde liefert höchstens einen Eintrag.
