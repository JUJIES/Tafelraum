# Your first lesson

You can teach with Tafelraum without an AI assistant. Use a small picture or PDF
that you can share, and a question such as “What do you notice?”

## 1. Choose how to start

| Route | What you can try | What happens to your work |
| --- | --- | --- |
| [Browser demo](https://tafelraum-demo.jujies.app/) | [Condensation in German](https://tafelraum-demo.jujies.app/?lesson=kondensation) or [volcanoes in English](https://tafelraum-demo.jujies.app/?lesson=volcanoes). The German lesson includes a read-only sample chat. | Reload to reset. No personal imports, account or live assistant connection. |
| [Public Mac 1.0.0](../README.md#download-tafelraum) | Teach on an Apple Silicon Mac. Sign in to ChatGPT only if you want to use the assistant. | Lessons stay on your Mac, separately from the app. |
| [Run from source](../README.md#try-it-on-your-computer) | Run the browser app with Git, Node.js and npm. This does not install the Mac assistant. | The archive lives in the checkout. |

**First launch on Mac.** Extract the release ZIP, move **Tafelraum Public.app**
to a permanent folder you can write to and open it there. The app is self-signed and has no Apple notarization. If macOS blocks it, read the
[1.0.0 installation guide](https://github.com/JUJIES/Tafelraum/blob/v1.0.0/prototypes/surface-shell-a-b/distribution/public/INSTALLATIONSANLEITUNG.txt).
Only approve a trusted app. Ask your administrator on a managed Mac.

**Updating an existing installation.** If you use Public 0.1.98 or earlier, install the new Mac ZIP once to receive future updates.
Keep the previous school app until you have migrated and verified your archive.
Check **Settings → Version and updates** for official Public updates.
If upgrading from 0.1.88, read the migration note first. Its archive stays separate.

**Following the video?** In builds with the graduation cap, select
**Willkommen im Tafelraum** to explore the guided practice lesson in German.

If controls appear in German, select **Einstellungen → Sprache → English**.
Lesson and material titles keep their original language.

## 2. Open or create a lesson

Expand the navigation on the left. A fresh local archive contains a starter
class, subject, unit and lesson; their initial names may be German. Open the
lesson. Rename it through its actions menu, or use **New lesson** under a unit
to create your own. If needed, create a class/course, subject and unit first.
The selected lesson is the destination for your materials and drawing.

In the online demo, select an existing example instead. Its navigation is a
demonstration, not your local archive.

## 3. Add material and a question

In the local app, drop a picture or PDF onto the canvas. Images and PDF pages
become material you can move and resize; PDF pages are displayed as images.
Use **Text** to add your question, then **Pen** or **Highlighter** to annotate it.
Use **Select** to move objects and **Fit to content** if you lose the overview.
Undo reverses an accidental edit.

![Teacher view with lesson navigation at the left, numbered clips on the canvas and tools below](images/teacher-canvas.png)

*Demo example: navigation is on the left, presentation controls at the top, and
drawing tools below. Your new lesson starts with an empty canvas.*

## 4. Choose what the class sees

Select **Capture clip**, then drag a frame around the picture and question.
This creates a numbered view of that part of your board. A clip changes the
presentation view; it does not duplicate or remove your materials.

- **Public Mac 1.0.0** — Open **Present → Room Canvas → Start**.
  Move the second window to your projector or put both windows side by side.
- **Newer controls** — Select **Start room view**. On Mac, use **Present**
  to choose a display first or **Change display** during a session.
  Without a selected clip, Room shows **We’ll continue in a moment**.
  **Hide content** returns to that message. **Show the canvas live** lets
  the class follow your board view.

Choose a clip number in the teacher window. Check the classroom display.
Try a second clip for the explanation and switch between them.

![Room Canvas showing one activity without the teacher navigation](images/room-canvas.png)

*Room example from a different demo lesson: only the selected activity is shown.
An interactive worksheet is optional; your first clip can contain just a picture
and a question.*

Clips and answer covers are presentation tools, not a way to protect confidential
information. Keep private notes in the separate lesson-notes feature.

### Try a worksheet

If your worksheet is a Word file, export it as a PDF before dropping it on
the board. Public Mac 1.0.0 can also convert DOCX files. Use the pen to
write over a PDF page. For typed answers, try the interactive worksheet in
the [volcanoes lesson](https://tafelraum-demo.jujies.app/?lesson=volcanoes).
Open its clip, type an answer and check the same field in Room.
Keep the answer key in a separate clip until the discussion.

For your own [interactive material](agent-examples/README.md), check the
fields on both screens and reopen the saved local lesson to verify answers.
For a handout, check the blank pages in the print dialog, including page
breaks and writing space. A working screen activity may be digital only.

## 5. Finish and reopen

Stop presenting, wait for saving to complete and resolve any save warning before
closing. In the desktop app, quit normally. For the source edition, close the
teacher tab after saving, then stop the server with **Ctrl+C** in its terminal.
Next time, open the same app or run `npm start` in the same checkout and select
the lesson. Your saved picture, question and annotations should still be there.

The online demo deliberately resets when reloaded. The local app saves to files;
read [Data, privacy and backups](DATA_AND_PRIVACY.md) before moving or deleting an
installation or checkout. For optional help, choose the
[assistant instructions for your version](AGENT_WORKFLOW.md).
