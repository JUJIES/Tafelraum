# Data, privacy and backups

Start with [storage locations](#where-are-my-lessons) and
[backup and restore](#how-do-i-back-up-and-restore). The public Mac download
1.0.0 works without signing in. The hosted demo
opens a sample lesson with a read-only chat. The optional built-in assistant
described below is available in the official Apple Silicon package.

In Mac builds with the assistant, the microphone button invokes macOS Dictation.
Audio processing depends on your system settings. Tafelraum receives the
text as an editable draft and does not upload audio or send the draft
automatically. The material window position belongs to the local app profile
and is separate from lessons and chat accounts.

[Desktop performance diagnostics](DESKTOP_PERFORMANCE.md) are off by default.
An optional one-time start flag lives in the teacher's local preferences.
The eight most recent runs stay in the app data folder under `performance`,
outside the archive. Reports contain activity times, aggregate counts,
resource use and UI timings. They exclude teaching content and are never
sent to an external service. Treat the reports as private.

## Where are my lessons?

| Route | Confirmed lesson storage | Before removing it |
| --- | --- | --- |
| Online demo | Temporary example state in the current tab; reload resets it | Do not use it as your lesson archive. |
| Browser app from source | `local-data/public-lessons/` at the repository root, shared by `npm start` and `npm run dev` | Copy the complete archive before deleting the checkout. |
| Official Public Mac app | `~/Library/Application Support/app.jujies.tafelraum.public/` contains the first archive in `unterrichtsarchiv/` and additional archives in `archives/<id>/unterrichtsarchiv/` | Back up each teaching archive separately. |
| Existing Public Windows installations | `%APPDATA%\app.jujies.tafelraum.public\unterrichtsarchiv\` | Use **Open local data folder** to confirm the actual Explorer-visible location; back up separately from the program. |

In the desktop app, **Open local data folder** opens the containing app-data
folder. The original archive stays in `unterrichtsarchiv`. Self-built apps may
use a different identity. The early Public 0.1.88 package used the older identity;
the [0.1.98 installation guide](https://github.com/JUJIES/Tafelraum/blob/v0.1.98/prototypes/surface-shell-a-b/distribution/public/INSTALLATIONSANLEITUNG.txt)
explains the separate archive and deliberate migration required.

The archive keeps the catalogue, saved boards, original imported materials and
associated files. Browser storage also holds caches and unconfirmed drafts.
Clearing browser data can discard those drafts. Changing browser, profile or
origin can make a pending draft unavailable even when the saved archive remains.

During a session the teacher window can retain recent pen outlines and
their stroke coordinates and pressures in memory to speed up return visits.
This includes strokes from a lesson you have left or deleted until eviction
or page reload. This cache creates no files and sends no data to the assistant.

## Teaching archives on Mac (development builds)

In **Settings → Teaching archives**, name an archive for a course, semester or
other group. On Mac, the archive name beside the class in the sidebar opens
the same dialog. Hover over a shortened name to see it in full.
Creating one leaves the current archive open until you choose
**Open and restart**. Finish work in other windows and stop external editing
before switching. Only the active archive is served. Keep the same app identity
when updating. The first launch registers the existing folder in place.
`archives.json` and its mirror hold names, IDs and startup state. Neither is
a lesson backup. Archives share device preferences and the same OS account.
A program with broad disk permissions can still read other folders.

If the active store is missing or its catalogue is invalid, the Mac app opens
the archive picker in recovery mode. Open a different archive, create one or
restore a backup as a new copy. The app preserves the original store. If the
archive registry itself has an unsupported version or neither copy can be
read, preserve the entire app-data folder before attempting repair.

Close external tabs before switching. Registered windows pause during final
saving where Web Locks and BroadcastChannel are supported. After a restart,
reload any previously open external tab. Earlier media URLs and agent sessions
expire. Local backup and archive copies still need the same privacy controls
as the original.

**Restore from backup** checks the encrypted file and installs a separate local
copy under a fresh ID. The original stays open. After checking the restored
archive you can move the backup elsewhere. Keep a safe independent copy.
Each backup covers one selected archive, including its saved private chats.
Use lesson packages for sharing across archives without those chats.

## What can a lesson recipient see?

[Local lesson exchange](LESSON_EXCHANGE.md) includes unplaced lesson material,
covered solutions, editable source files and searchable text. A display name does
not hide the original filename. Export removes archive folder names, assigns
neutral HTML package roots and drops unknown canvas metadata. Paths within
HTML resources, document metadata and visible labels can still identify people.
Review file contents, link destinations and names
before sharing. Only try or import interactive content from a source you trust.
There is no separate permission prompt for HTML.
New exports omit archive labels for the class, subject and unit. Names written
in the lesson title, board or attached materials remain visible.
An exchange file omits private notes and history and cannot restore an archive.
For files opened from the desktop, the app streams directly to its local
archive service. In packaged builds the app verifies the service on the
upload connection using a fresh challenge and a key shared over the child
process pipe. The teacher window receives the file size, progress and
review data. It cannot choose an arbitrary local path for that operation.
In the Mac app, **Share …** offers a temporary copy of the reviewed file to
macOS. The service you choose may upload or retain that copy. Check the
recipient and the service before sending.

## What does “private lesson notes” mean?

Course names and lesson notes are stored separately under
`_private/student-notes/` inside the archive. They are excluded from Room Canvas,
canvas/material exports and ordinary canvas-agent inspection. Copying a lesson
does not copy its private notes. A **complete archive backup includes them**.

“Private” describes these application boundaries. It does not promise encrypted
files or protection from someone or another program with access to your account,
archive or backups. Use your institution's rules for personal data and protect
the device and backup destinations accordingly.

Ordinary canvas text and imported documents are not private notes. Room receives
a presentation projection of the board. A clip or an answer cover is not a
confidentiality boundary; content outside the visible view or beneath a cover
must not be treated as secret.

On macOS, Room writes local display diagnostics to `tafelraum-room.log`
in the app log directory, outside the archive. Entries contain a timestamp,
a fixed event label and elapsed milliseconds. They omit lesson content,
device identifiers and window titles. The file restarts at 64 KiB.
Tafelraum does not upload this log.

## Can an AI assistant read my data?

[Private ChatGPT chats, sign-in and disconnecting](CHATGPT.md) · [Deutsch](CHATGPT.de.md)

**External assistant in 0.1.98.** The starting prompt gives a separate tool
local connection details. Check its permissions and provider policies.
Standard canvas inspection excludes private notes. A tool with direct file
access could still read them or your backups.

**Built-in assistant on Mac.** Before sending a request,
check the account and [Agent permissions](AGENT_WORKFLOW.md#built-in-assistant-on-mac).
Draft mode controls edits. It does not prevent data from reaching ChatGPT.

| Setting | What can leave your computer |
| --- | --- |
| Archive search off | Your messages, attachments, supplied context, visible catalogue and content retrieved from the starting lesson, including its board and materials |
| Search the archive | Relevant content from other lessons, eligible past conversations and saved context. Permission persists for this account and archive until revoked. Private student notes are excluded. |
| Automatic web search | Queries, page interactions and downloads can contact websites without individual approval. Page content can reach ChatGPT. |
| Automatic media | Image prompts and references can reach ChatGPT. If speech is also enabled, scripts and delivery instructions can go to the separately billed API. |

Check names in filenames, photos, worksheets and prior messages. Use only
content approved for this processing. Switching off access cannot recall
information already sent. See [account and memory](#account-and-memory)
and [Media API](#media-api-and-direct-checks) for separate controls.

### Web search and website access

Optional web research uses individual approval by default. The teacher can
authorize assistant-written queries across conversations in the
current ChatGPT connection. Disable automation to review each question.
Assistant-written search queries, image prompts and narration can contain
personal information from instructions, attachments, archive files and prior
messages. Automatic mode does not classify or redact sensitive information.
Only enable it for material cleared for this processing. Automatic research
runs live in the lesson thread and can draw on the authorized conversation
context. Disabling it interrupts an active assignment with native search.
With individual approval, only the approved question and fixed instructions
enter a separate temporary search thread. Codex may reformulate the question.
Review the text for private details before agreeing.
Search results return to the same assistant. Source titles and URLs are
stored in the local conversation. Opening a source contacts its website.

The Mac assistant can also open a separate visible browser.
Site names and direct addresses configured in the app can appear in the
assistant context. Review the destination before approving. The website
and its external services receive normal browser requests. Page text, form
contents and requested screenshots can reach ChatGPT and remain in private
conversation history. Check for student or account information first.
Website content is untrusted. Interactions can save changes immediately.
**Automatic web search** also allows public browser interactions, searches,
screenshots, page reading and supported file transfers without further
prompts, even in draft mode. Public research uses temporary contexts per
task, without saved site logins. Interactions can send data to websites.
Keep the switch off for individual approvals. Turning it off closes
assistant-controlled public research windows and cancels pending transfers.
Explicit account access follows the separate approval flow below.

Sign in on the website while the assistant waits. The optional checkbox
applies only to this origin and task. Without automatic search it covers
ordinary links. With automatic search it also covers recognized searches,
filters, preview controls, closing notices and rejecting optional cookies.
The browser checks control roles, forms and context before dispatch.
These checks cannot guarantee how a site will handle an interaction.
Leave the box unchecked to review each request. Combined actions reuse
existing permissions only when every step is covered. Other form edits
and ambiguous buttons require confirmation before the group starts. Source links open externally and may need a separate
sign-in. Browser sessions are isolated by HTTPS origin and ChatGPT recipient.

A temporary verification request brings the existing browser tab forward.
Complete any human check there. Choose **Continue** to return control and
share the refreshed page. If the prompt also mentions downloads, the
assistant can receive one supported file downloaded in that tab during
the pause. **Cancel** stops the transfer. Neither option saves a password
or enables persistent login. The pause expires after five minutes.

A browser download button can use the current website session, including
cookies. In account windows the assistant asks for confirmation before
using a download button, even with automatic search enabled. A click
can consume quota even if no usable file arrives. Public downloads can
load embedded verification widgets. When the button navigates to another
file host, the assistant can retrieve a public file there without forwarding
session cookies, the referring URL or signed parameters. The original page
remains open. A failed transfer can return visible page changes to ChatGPT.
The assistant accepts PDF, PNG, JPEG,
WebP, MP3, WAV and Ogg audio (Vorbis or Opus) up to 16 MiB per file.

With automatic search off, direct file retrieval requires separate approval
for the exact HTTPS address. The last PDF
can be read and saved again in this task using the same approved bytes.
An opaque file address can appear in the approval. Its eligible referring
page supplies the citation instead. A direct file transfer sends
no browser cookies and follows no redirects. Page text and rendered PDF
pages may reach ChatGPT. Approved files go to temporary scratch. Offering
a file can retain a private conversation copy and its eligible source.
Adding it to a lesson is a separate action.

**Stay signed in** stores an encrypted local snapshot outside the lesson
archive. Website hostnames are visible in the file names. **Save password**
is a separate choice for supported sign-in forms. Enter it in the native
Mac dialog, never in chat. Keychain holds the per-site encryption key and
the optional login. The local browser host can use those credentials to
sign in to a matching form on the approved origin. The model has no
password or cookie retrieval tool. Expired sessions, additional checks
and some providers require manual sign-in.

Disconnecting ChatGPT closes the live windows. Saved access remains available
when the same account reconnects on this Mac. To remove it, use **Teaching
assistant → Website logins** with that account connected. Removing local
access does not revoke website sessions elsewhere or erase chat results.

### Files, recordings and generated media

The lesson assistant can generate and scan QR codes locally. Scanning
returns decoded text to the connected model without opening links. A code
can contain private information. The text may remain in model history.
Converting a recording to MP3 with the bundled encoder also runs locally.

Pasted video transcripts are regular chat attachments. A YouTube link
identifies a local transcript by video ID. Opening YouTube is an explicit
external navigation. Transcript lookup does not fetch captions, use browser
cookies or download videos. Public web searches retain their own approval
rules. Saved transcripts use the existing private lesson context permissions.
For supported models, the assistant can send sampled images and sound from
an authorized local MP4 to ChatGPT. These excerpts and transcript text may
remain in private conversation history. Use sources cleared for this purpose.

For audio-capable models, the Mac lesson assistant can choose to send a
workspace recording or excerpt to the connected ChatGPT model for listening.
This includes synthesized speech, reopened results and authorized material
exports, including the first audio track of an MP4. Audio attachments initially
supply metadata. The agent can request a private working copy for editing or
listening. Audio may remain in private model history even after a rejection.
Use only recordings
cleared for this processing. The paid speech-generation switch controls
synthesis. Local timing measurements work independently of model audio
support. Only timing and activity data return to the model for this operation.

With automatic image permission, the lesson thread can generate images
directly through ChatGPT. Native outputs may be retained in private chat
history and saved as private material results. Local image operations run
offline. Previews and metadata requested by the assistant can return to
the connected model. Use only material cleared for that use.

For individual approval, the Mac assistant sends image prompts and optional approved
reference images through the connected ChatGPT account in a separate
temporary Codex thread. When the image tool is available, the lesson
workspace can read three bundled imagegen guidance files in the Codex
profile. This grants no profile directory access or image CLI access.
Limits may apply. There is no image API fallback.
The paid Realtime API receives each spoken passage with the chosen voice
and any delivery notes. Dialogue notes can include shared scene instructions,
a text profile for that voice and a cue for the line. Profiles apply only to
the current batch. Optional dialogue keeps a session per voice for
one batch. When the voice changes, Tafelraum sends the preceding generated
audio and its script to the next voice as context. This can add input
charges. The handoff cannot read other files. Individual approval is the default. Image-only
automation authorizes images across conversations without a speech key.
Speech still requires individual approval in this mode. Combined automation
covers both paths and requires an OpenAI API key for speech with no spending cap. Automatic grants end on revocation, disconnection or restart.
ChatGPT sign-in, archive read permission
and sentence checking do not authorize these requests. The host passes a
credential to the fixed provider adapter in memory only. The model receives
relative file names and results. The host temporarily checkpoints verified
PNG and WAV outputs as private conversation results. An interrupted turn
retains these copies. A completed chat also keeps verified segments of an
incomplete batch under the original source and recipient restrictions.
For complete batches a successful turn releases the checkpoints after saving,
keeping explicit offers, archived material and a sole standalone generation
when no offer or import exists. Private offers stay in the
archive under `_private/lesson-agent` until purged with their conversation.
Local conversation receipts retain request and output digests,
estimates, status, timing and available usage counters. For unexpected failures
the local turn may include a processing phase and an allowlisted error category.
It excludes raw error messages and stack traces. Media tool argument
text and raw provider responses are excluded from tool diagnostics.
Questions and answers can still contain the same words.

The optional [Mac lesson chat](../experiments/agent-integration/LESSON_CHAT.md)
keeps conversations, unfinished drafts including attachment bytes, selection
and operation receipts under `_private/lesson-agent/conversations/`. Complete
backups also retain the original lesson histories and saved context in sibling
lesson folders. The teacher can read local records without a model login.
Permanent deletion leaves a reimport marker and preserves the original V1
recovery files and independent teaching materials. [Recovery details](../experiments/agent-integration/LESSON_CHAT.md#local-records-and-recovery).
The personal host stores [bounded turn diagnostics](AGENT_DIAGNOSTICS.md)
in the same private conversation. Archive backups also include earlier worksheet
styles under `.history/worksheet-styles`. Treat CSS as lesson content.

For supported new uploads (images, PDFs, audio and MP4), the material-enabled
chat retains a verified private copy under
`_private/lesson-agent/material-results/<conversation>/`. This lets the teacher
transfer an original after sending or restarting. The copy is part of complete
backups and is purged with the conversation. Transfers require the original
recipient. Only an explicit import creates an independent lesson material.
Deleting a chat does not delete that material. Earlier name-only entries
cannot recover file bytes.

Direct text attachments also have a private conversation copy for follow-up
requests. The same recipient can reopen a recent source in that conversation.
These copies are included in backups and purged with the conversation. They
are not material cards. Text saved as lesson context follows the existing
lesson context lifecycle.
New exchanges carry a local recipient fingerprint and known source dependencies.
On a content read, the descriptor-based copy helper hashes the file bytes
or the relative names, structure and bytes of a package. A link uses its URL.
A listing alone records metadata and does not open each listed file. Automatic
conversation search excludes old exchanges without verified sharing provenance.
The local profile owns its conversations. Compatible native threads keep a
private local copy of model history including tool outputs. The copy is under
`_private/lesson-agent/native-threads`, backed up with the archive and removed
on permanent conversation deletion. Before reuse, the host checks the same
verified account, tool configuration and current source rights. The saved
history can include sensitive tool results and audio. A teacher stop
confirmed by Codex may keep the thread available after restart.

The model can delegate parts of a lesson task to native agents. They may
receive previous messages and tool outputs, including sound, and share the
same writable temporary folder. A fresh task omits the conversation history
but does not isolate files. Delegation can increase ChatGPT usage. Only the
writing thread can request Tafelraum tools and teacher approvals.

### Account and memory

The optional Mac assistant uses your own ChatGPT account through Codex sign-in
and the macOS Keychain. Public keeps its login, website credentials and browser
cache separate from Colleagues. Connecting does not grant Room access to chat.
Local lesson history belongs to the archive and remains there after logout.
Closing the app keeps the login. A private profile outside the archive
stores a random identifier and a digest of the verified user and workspace.
On restart the host checks that same identity before reconnecting. Temporary
Codex files are cleaned up separately. Credentials stay outside archive
backups. Permissions and protected offers from the previous login system
do not transfer automatically.

Opening teacher settings while connected requests the general Codex usage
limits for the verified ChatGPT account. The private view receives only
remaining percentages, window lengths and reset times. Tafelraum keeps these
in memory and excludes them from Room, lesson history, archives and exports.
No model turn or media API key is needed.

The brain button in the Mac assistant offers **Aus meiner Arbeit
lernen**. It starts off. Opting in retains native conversations, tool results
and derived memories in the private Tafelraum login profile outside the
archive. This is separate from the personal Codex app. ChatGPT can process
those records and receive summaries in later chats, increasing usage. This
can include sensitive details from previously shared materials. No additional
archive access is granted. Revoking source access cannot retract previously
learned details. The overview shows only summarized preferences.

Switching off stops new learning and recall requests. Existing records stay
on disk and work already submitted may finish. Permanent deletion removes
the associated native threads. Other sources remain and the shared summary
can take hours to change. Reset removes tracked sources and native memories
and turns learning off. Continuing a saved conversation can supply old
context again. The profile survives normal restarts while the verified login
is retained. Disconnecting, disabling the service or losing the login
binding removes that profile. Archive conversations remain intact.

After an interrupted session, a legacy scratch folder whose identity cannot
be fully verified after a Mac volume number change may remain in the private
account folder as `recovered-<uuid>`. Treat it as sensitive local chat data.
The assistant starts with fresh scratch. Archive search and work mode now
survive volume renumbering where directory birth times are available. If an
old setting no longer matches at first use, check **Agentenrechte** and the
work mode again. Recheck permissions before using an older build, which
reads only its own settings.

Use **ChatGPT trennen** to remove the local binding and request logout.
Even a successful local logout does not confirm server-side revocation.
[Active sessions](https://help.openai.com/en/articles/20001257-managing-active-sessions-in-chatgpt)
excludes Codex CLI sessions.
Disconnecting leaves local conversations and archived materials intact.
Live QA uses a temporary sign-in with a synthetic archive. Offline tests
use a local model fixture.

When starting a fresh native thread, the assistant can send checked text from
the current conversation to the newly connected ChatGPT account. The same
rules apply after restarting the app or changing accounts. Current access
and the recorded source proofs still govern which text can be restored.
The cold start has a 128 KiB text budget. Raw tool traces and old attachment
payloads are excluded from this restoration. For consecutive interruptions
at the end of the chat, only the original teacher messages can be restored
as text, and only for the same verified recipient.
For imported V1 text the selection explicitly identifies
the current ChatGPT account as recipient and warns that the previous recipient
and quoted sources are unknown. Changing connections clears this choice.

### Lesson changes and archive search

The personal assistant stores its work mode separately for the local
profile, archive and verified recipient. Choosing **Selbstständig vorbereiten**
permits ordinary changes in the bound lesson, including new materials, board
edits and clips. With collection access, the assistant can select and edit
other lessons identified by the assignment, one at a time. The model
interprets the request. The host checks access, identity and readiness for
each selected target. In this mode, a requested save of an attachment as
persistent context or import of authorized private context as classroom
material proceeds without a second write prompt. Source restrictions still
apply. The mode does not enable collection access, web searches or paid
media. A correction sent during an active turn goes to the same connected
model and belongs to that private conversation. Only the live teacher canvas
retains the prior scene for agent undo. No recovery token enters the chat log.
Board edits follow the account’s working mode under **Agentenrechte**.
**Vor Änderungen fragen** requests confirmation for changes. **Selbstständig
vorbereiten** permits authorized edits after target and revision checks.
Selection alone stays in the teacher window. Previewing a private HTML result
opens a temporary local link in the system browser. The browser may retain
its history. Opening the link does not import the package.
An empty lesson chat composer can request a follow-up suggestion from
Codex using a temporary copy of the authorized thread. This extra model
request uses the connected ChatGPT plan. Disable it in **Agentenrechte**
under **Eingabevorschläge**. The local preference stores only the switch
state. Source revocation cancels pending sampling and withdraws the
placeholder on the next status update. Ignored suggestions never become
lesson chat messages or drafts.

A connected model can receive the prompt,
attachments, ongoing model context and retrieved content. Changing the visible
lesson does not grant access to other conversations.
The teacher may enable persistent read access to the visible
teaching collection for the connected account under **Agentenrechte**.
The decision is held outside the archive in the local host profile. It is
bound to the archive and profile directories, permission version and verified
recipient. The consent covers eligible new dialogue, including archived
conversations, saved context and visible teaching content. It excludes
private student notes, trash, drafts and imported dialogue. Ordinary
materials may still contain personal information. The assistant chooses
which accessible sources to read without individual prompts. With archive
access off, the start lesson's materials and board, visible catalogue,
current chat, attachments and explicitly supplied context remain available.
In the development source, a tray reference stores a lesson and material
locator in the draft. A selection stores object IDs and a board revision.
The assistant receives the resolved references with the message and can
request authorised content separately. References grant no extra access.
Archive search permits reading text, object geometry, material references
and clips from other visible saved boards without opening them.
Imported excerpts require explicit selection by the teacher and cannot be
requested through an agent read prompt. Changes follow the work mode.
Revoke access in the same control, including during a turn. Ending access blocks
future use of the retired connection. Previously transmitted content is subject to
the provider's handling. Check institutional requirements before sharing
personal data, including names in ordinary materials and images.

### Media API and direct checks

The current development source includes separate built-in checks for approved
sentence and translation tasks. On supported Mac builds, the teacher
confirms each request in the teacher view. The direct check sends the approved
answer and the host's task context to OpenAI. The older Video Lab integration
requires an explicit material declaration and a configured local companion.
It uses the companion's own provider setup.

**Media API** opens a native Mac dialog. Saving checks the format locally.
From version 1.0.2, only clicking **Test connection** sends the typed
key to OpenAI to list models. This check reads no saved key and sends no
lesson data. It does not follow redirects, save the response or generate speech.
See [API key setup](MEDIA_API.md) for costs and revocation.

The app keeps the key in the
macOS Keychain for its app identity. The native process passes it through a
private pipe to its own local server for an approved direct check. The same
key can also authorise [paid speech generation](#files-recordings-and-generated-media)
in the Mac assistant. Manage it separately from ChatGPT sign-in. Local HTTP
offers no key management or key retrieval. Agents and embedded materials have
no access to the key. Windows, browser previews and unsupported desktop
sessions have this feature disabled. The development checks simulate the
native approval and provider. Native Keychain and provider acceptance for
signed builds requires separate evidence.
[Current HTML material contract (German)](implementation/04_INTERAKTIVE_HTML_MATERIALIEN.md#satz--und-übersetzungsprüfung--entwicklungsstand-05122026).

## When does the app contact other services?

- The local archive server listens on the local computer; it is not an online
  archive-sync service. Room is a second local presentation window.
- Online demos, YouTube embeds and links contact their respective hosts. Opening
  an external link uses your browser; that site's own rules apply.
- Official desktop updates contact the configured release service. Public desktop
  updates and binaries use GitHub; the stable download page is on
  `updates.jujies.app`. Update delivery does not synchronise your lesson archive.
- Optional phone capture needs a separately configured relay. Optional local
  document/image processing has its own setup and availability. These are not
  prerequisites for ordinary drawing, local material use or Room.

## How do I back up and restore?

### Removing a teaching archive on Mac

Only inactive archives can move to the system Trash. Close external editors
first. **Back up first** creates and verifies a password-protected backup.
Confirm **Delete archive** separately, even after a successful backup.
Tafelraum sends the folder to macOS and returns to the list. It does not
browse Trash or offer an undo action. Use **Restore from backup** to create
a separate archive. A folder returned to its original location by Finder
can still be recognised by its identity. Occupied paths are never overwritten.

The folder in Trash contains private lesson materials and chats. Moving it
does not securely erase data. The local registry and mirror retain the name,
ID and folder identity to recognise a return, even after Trash is emptied.
Browser caches, sibling workspaces and separate backups are outside that
folder. Keep a verified backup before emptying Trash.

### Encrypted Mac backups in builds with Archive backup

Open **Settings → Teaching archives** in the teacher window. Choose **Back up**
beside the archive you want to save. This also works without switching archives.
Enter the same password twice (at least 12 characters). Store the
`.tafelraum-backup` file outside the app data folder. Keep the password
separately. Tafelraum cannot recover a lost password. Save another copy on
a protected device in case the Mac fails.

The snapshot includes saved materials, board history, private notes and
archive chat data where present. It excludes external links' targets,
unsaved browser drafts, native thread storage, credentials held outside
the archive and app preferences. Finish editing in other windows and stop
external file editors first. Keep Tafelraum running until completion.

If saving is disabled for an interactive activity, choose **Keep content
when reopened** in that material before backing up, or reset the input
if you intend to discard it. Resolve pending inputs in other windows there.
Switching archives can discard local input only after confirmation.

On Mac, backups retain filenames such as `Wer bin ich?.pdf` in materials
and their history. Use a destination that supports those names. The same
backup may fail to extract on a filesystem that restricts those characters.

Under **Backup file**, **Restore** creates a separate managed archive.
**Verify** reads the encrypted file and checks its contents against the
manifest without reserving space for extraction. Creation and extraction
also check that board images and scan variants have a manifest entry and
a nonempty file. This does not decode or visually validate the images.
**Extract** creates a new, unencrypted `Unterrichtsarchiv`
inside a folder you choose. Protect that destination. Tafelraum refuses to
overwrite an existing folder and leaves the active archive unchanged.
Treat extracted HTML and files as private content from their original author.
On another volume an interrupted extraction can leave a hidden partial
folder named `.tafelraum-incoming-…` on that device.

### Manual folder backup and replacement

1. Finish editing, wait for saving, resolve warnings, then close Tafelraum and
   other tabs or programs writing to that archive. For source use, stop its
   local server after the saved teacher tab is closed.
2. Copy the **whole archive folder**, including hidden files and `_private`, to
   a dated folder outside the active archive. Keep another copy on a separately
   protected device or backup destination. A second folder on the same disk does
   not protect against device failure.
3. Check that the copy contains `archive.json`, lesson files and material files.
   Keep the original until you have checked the restored copy.
4. To restore, keep the app closed, preserve the current archive as another dated
   copy and restore the complete backup to the same edition's archive location.
   Replace the folder deliberately; do not merge archives or overwrite a running
   archive. Reopen and check the lessons and materials you need.

**Restoring in the same profile.** After the first successful catalogue
sync, a clean browser copy follows the restored archive. Close the app and
server before replacing the folder so that images are checked again.
Keep both folders until you verify the boards and original materials.
Before your first rollback with this version, open and finish syncing the
current archive. Older, unmarked profiles still use the one-time import
of browser-only titles. Pending edits can also be replayed. Clearing
browser storage can destroy unsaved recovery data.

**Before switching to an older app**, resolve any board recovery prompts
and verify the latest edits in the archive using the current app. Older
builds that request IndexedDB version 3 cannot open a version 4 cache.
If an edit is missing, reopen the newer app in the same profile and origin
before editing further. Keep the profile intact. An archive backup alone
cannot recover changes that only reached the browser.

Keep the complete board folder. The optional `board/viewport.json` holds
the latest teacher camera for the matching drawing. Without it the lesson
opens at the position embedded in the last full scene save. The board and
materials remain readable by older versions, which ignore this view file.

For scripted backups, developers can use the existing
[backup tools](../scripts/README.md) with an **explicit** `--archive-root` and
external output directory. Detailed integrity and isolated restore checks are
in the [backup contract (German)](implementation/03_BACKUP_UND_WIEDERHERSTELLUNG_LOKAL.md).

Canvas exports, browser caches and per-file histories are not full backups.
Ordinary app replacement keeps the separate archive, but builds and updates do
not automatically create full lesson backups. Deleting the source checkout
deletes its default archive too. An app-removal or cleanup tool may remove app
data: make the copy before using one. Do not assume a Windows QA result proves
the behaviour of a future installer or uninstaller.

### Catalog hierarchy on save

Before adopting staged canvases or writing the catalog, the archive server checks the merged hierarchy against its current classes. New invalid subject, series or lesson relationships return HTTP 409 (`catalog_hierarchy_conflict`). Unrelated edits and repairs remain possible in archives with existing broken references. Archive Doctor uses the same relationship checks.
