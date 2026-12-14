# Data, privacy and backups

This guide describes the public edition. The demo, a source checkout and an
installed app have different storage locations. A local archive does not mean
every optional service or assistant works offline.

In the personal Mac build, the microphone button invokes macOS Dictation.
Audio processing depends on your system settings. Tafelraum receives the
text as an editable draft and does not upload audio or send the draft
automatically. The material window position belongs to the local app profile
and is separate from lessons and chat accounts.

## Where are my lessons?

| Route | Confirmed lesson storage | Before removing it |
| --- | --- | --- |
| Online demo | Temporary example state in the current tab; reload resets it | Do not use it as your lesson archive. |
| Browser app from source | `local-data/public-lessons/` at the repository root, shared by `npm start` and `npm run dev` | Copy the complete archive before deleting the checkout. |
| Official Public Mac app | `~/Library/Application Support/app.jujies.tafelraum.public/unterrichtsarchiv/` | Back up this folder separately from the application. |
| Official Public Windows app | `%APPDATA%\app.jujies.tafelraum.public\unterrichtsarchiv\` | Use **Open local data folder** to confirm the actual Explorer-visible location; back up separately from the program. |

In the desktop app, **Open local data folder** opens the containing app-data
folder; `unterrichtsarchiv` is the lesson archive inside it. Self-built apps may
use a different identity. The early Public 0.1.88 package used the older identity;
its [installation guide](../prototypes/surface-shell-a-b/distribution/public/INSTALLATIONSANLEITUNG.txt)
explains the separate archive and deliberate migration required.

The archive keeps the catalogue, saved boards, original imported materials and
associated files. Browser storage also holds caches and unconfirmed drafts.
Clearing browser data can discard those drafts. Changing browser, profile or
origin can make a pending draft unavailable even when the saved archive remains.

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

## Can an AI assistant read my data?

Tafelraum does not require an AI account. Connecting an external assistant provides
local instructions and tools. The external assistant selects its provider.
The optional built-in lesson chat uses ChatGPT. The normal
canvas tools do not expose private lesson notes. However, an assistant with file
access may read archive files, including private notes, through that separate
permission. A cloud-backed assistant may send content it reads to its provider.

Choose its working directory and permissions deliberately, use invented names
for trials and public bug reports, and review the provider's own data settings.
See [agent access and privacy](AGENT_WORKFLOW.md#compatibility-and-privacy).

Optional web research uses individual approval by default. The teacher can
authorize assistant-written queries across conversations in the
current ChatGPT connection. Disable automation to review each question.
Assistant-written search queries, image prompts and narration can contain
personal information from instructions, attachments, archive files and prior
messages. Automatic mode does not classify or redact sensitive information.
Only enable it for material cleared for this processing. OpenAI receives that question and fixed
instructions through a separate temporary Codex search thread. It can reformulate the
question for search. Review the text for private details before agreeing.
Search results return to the same assistant. Source titles and URLs are
stored in the local conversation. Opening a source contacts its website.

The lesson assistant can generate and scan QR codes locally. Scanning
returns decoded text to the connected model without opening links. A code
can contain private information. The text may remain in model history.
Converting a recording to MP3 with the bundled encoder also runs locally.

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

The personal Mac assistant sends image prompts and optional approved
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

The optional [Mac lesson chat experiment](../experiments/agent-integration/LESSON_CHAT.md)
keeps conversations, unfinished drafts including attachment bytes, selection
and operation receipts under `_private/lesson-agent/conversations/`. Complete
backups also retain the original lesson histories and saved context in sibling
lesson folders. The teacher can read local records without a model login.
Permanent deletion leaves a reimport marker and preserves the original V1
recovery files and independent teaching materials. [Recovery details](../experiments/agent-integration/LESSON_CHAT.md#local-records-and-recovery).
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
history can include sensitive tool results and audio.

The personal Mac assistant uses Codex sign-in and the macOS Keychain.
Closing the app keeps the login. A private profile outside the archive
stores a random identifier and a digest of the verified user and workspace.
On restart the host checks that same identity before reconnecting. Temporary
Codex files are cleaned up separately. Credentials stay outside archive
backups. Permissions and protected offers from the previous login system
do not transfer automatically.

Use **ChatGPT trennen** to remove the local binding and request logout.
If the app cannot confirm revocation, check the ChatGPT account settings.
Disconnecting leaves local conversations and archived materials intact.
Live QA uses a temporary sign-in with a synthetic archive. Offline tests
use a local model fixture.

When starting a fresh native thread, the assistant can send checked text from
the current conversation to the newly connected ChatGPT account. The same
rules apply after restarting the app or changing accounts. Current access
and the recorded source proofs still govern which text can be restored.
The cold start has a 128 KiB text budget. Raw tool traces and old attachment
payloads are excluded from this restoration.
For imported V1 text the selection explicitly identifies
the current ChatGPT account as recipient and warns that the previous recipient
and quoted sources are unknown. Changing connections clears this choice.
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
Imported excerpts require explicit selection by the teacher and cannot be
requested through an agent read prompt. Changes follow the work mode.
Revoke access in the same control, including during a turn. Ending access blocks
future use of the retired connection. Previously transmitted content is subject to
the provider's handling. Check institutional requirements before sharing
personal data, including names in ordinary materials and images.

The current development source includes separate built-in checks for approved
sentence and translation tasks. On supported official Mac builds, the teacher
confirms each request in the teacher view. The direct check sends the approved
answer and the host's task context to OpenAI. The older Video Lab integration
requires an explicit material declaration and a configured local companion.
It uses the companion's own provider setup.

**AI connection** opens a native Mac dialog. The app keeps the key in the
macOS Keychain for its app identity. The native process passes it through a
private pipe to its own local server for one approved direct check. Local HTTP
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
