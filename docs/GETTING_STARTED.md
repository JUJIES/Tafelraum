# Your first lesson

You can teach with Tafelraum without an AI assistant. Use a small picture or PDF
that you can share, and a question such as “What do you notice?”

## 1. Choose how to start

| Route | What you can try | What happens to your work |
| --- | --- | --- |
| [Browser demo](https://tafelraum-demo.jujies.app/?lesson=condensation) | The English condensation lesson includes a read-only sample chat. | Reload to reset. No personal imports, account or live assistant connection. |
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

**Following the [video](https://youtu.be/_qb59liJ1io)?** In the Mac app, open the graduation cap, select **Willkommen im Tafelraum** and choose **Vorführung starten**. In the browser demo, the lesson opens directly.

If controls appear in German, select **Einstellungen → Sprache → English**.
Lesson and material titles keep their original language.

In the desktop app, use **Settings → Appearance → App zoom** to resize the
teacher window contents. Press **⌘ +** or **⌘ −** on Mac, **Ctrl +** or
**Ctrl −** on Windows. Use **⌘ 0** or **Ctrl 0** to return to 100%.
Larger windows offer higher zoom levels. To zoom just the board, hold
the same modifier and use the mouse wheel over the board.

## 2. Open or create a lesson

Expand the navigation on the left. A fresh local archive contains a starter
class, subject, unit and lesson; their initial names may be German. Open the
lesson. Rename it through its actions menu, or use **New lesson** under a unit
to create your own. If needed, create a class/course, subject and unit first.
The selected lesson is the destination for your materials and drawing.

In the browser demo, **8B → Physics → Heat → The glass of ice water** is already open. Select **Open assistant** on the right to read the sample conversation.

## 3. Add material and a question

In the local app, drop a picture or PDF onto the canvas. Images and PDF pages
become material you can move and resize; PDF pages are displayed as images.
Use **Text** to add your question, then **Pen** or **Highlighter** to annotate it.
Use **Select** to move objects and **Fit to content** if you lose the overview.
Undo reverses an accidental edit.

The browser demo already has two photos, a presentation and a worksheet. Select **Fit to content** to bring them all into view.

## 4. Choose what the class sees

Select **Capture clip**, then drag a frame around the picture and question.
This creates a numbered view of that part of your board. A clip changes the
presentation view; it does not duplicate or remove your materials.

Select **Start room view**. Allow the second window to open. On a Mac with multiple displays, use **Present** to choose a display before starting or **Change display** during the session.

Until you select a clip, the class sees **We’ll continue in a moment**. **Hide content** returns to that message. Use **Show the canvas live** only when you want the class to follow your board view.

Choose a clip number in the teacher window. Check the classroom display.
Try a second clip for the explanation and switch between them.

### Recreate the two views in the browser demo

1. Clip 1 already frames the worksheet. Select **Capture clip** and drag around the blue presentation below the two photos to create clip 2.
2. Select **Start room view** if Room is closed. Click **2** on the presentation. The green frame marks what the class sees.

![Teacher window with the lesson tree on the left, clip 2 around the presentation and the example chat on the right](images/condensation-teacher.jpg)

Check the second window. Only the presentation should appear there. The archive, worksheet and chat stay on your screen.

![Class display showing the first slide of Wasser in drei Zuständen from clip 2](images/condensation-room.png)

Clips and answer covers are presentation tools, not a way to protect confidential
information. Keep private notes in the separate lesson-notes feature.

### Try a worksheet

If your worksheet is a Word file, export it as a PDF before dropping it on
the board. Public Mac 1.0.0 can also convert DOCX files. Use the pen to
write over a PDF page. For typed answers, try the interactive worksheet in
the [condensation lesson](https://tafelraum-demo.jujies.app/?lesson=condensation).
With Room open, select **1** on the worksheet and type an answer. Check the same field in Room.
The answer key stays in the material tray.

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
