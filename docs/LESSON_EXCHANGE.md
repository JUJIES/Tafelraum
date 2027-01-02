# Local lesson exchange · version 1 (development)

In the local teacher view, use **Export lesson…** on a lesson and **Import
lesson** above the bin. Open the file first, then review the title, class,
subject and unit in one dialog. Choose an existing entry or create one at
each level. A unit's context menu preselects that exact destination.
New exports omit class, subject and unit labels. Import starts in the
recipient’s selected class and uses the active lesson’s subject and unit
when available. An explicit drop target takes precedence. Older files may
still suggest subject and unit labels within the selected class.
New entries are marked directly beside their fields.
Check the listed materials and title. When saving, choose an unused filename. Import
creates an editable copy. A collection with an empty board opens its materials.
The review shows the package size in decimal B, KB or MB.

## Selecting lessons in the current class

Use Command/Ctrl-click to toggle lessons, Shift-click for a visible range and
Command/Ctrl-A with focus in the tree to select all lessons in the current
class, including collapsed branches. A normal click opens a lesson. Escape
dismisses the menu first, then clears the selection and copy mode. Changing
class clears the selection. Right-click a checked row to act on the group.
Shift skips closed branches. A first Command/Ctrl-click ignores a hidden
anchor. Explicit marks survive collapsing a branch. Shift-F10 focuses the
action menu. Copy and closing the export review return focus to the row.
Copy marks all sources with the existing animated outline. Paste into a unit
to make independent copies. A single trash confirmation covers the group.
The teacher must have a remaining lesson and can restore each entry separately.

Before planning a new copy, wait for queued catalogue saves and use the
current projection. The material service rejects unregistered sources.
While publishing staged data, hold the affected board queues through the
catalogue write. On a write error, move newly adopted directories back to
staging before allowing further edits. This handles reported failures,
without a crash journal for process termination or power loss.

Copy reads the source directly after flushing pending edits. It never advances
the live editor's revision or adopts a recovery draft. Only an explicit 404
means an absent board. A failed read stops publication of the group. When a
catalogue acknowledgement is lost, the save queue checks the receipt for
that exact write. A pending copy can be saved on reload. An immediate retry
reuses its target IDs. Failed staging triggers cleanup even when the response
from the material service was lost.

**Export lessons…** saves or shares a standard ZIP in tree order. Extract it
before importing individual lessons. This is a selection of teaching copies,
not a backup. Each numbered child uses the same v1 rules below. The ordered
`sammlung.json` index (format `tafelraum-selection`, version 1) lists paths,
titles, sizes and SHA-256 digests without class labels or local IDs. Titles and
content can still contain personal information. Review before sharing.

One transfer ticket builds up to 512 children sequentially, with a combined
child size limit of 2 GiB and the usual per-lesson limits. A failed child
cancels the selection and identifies its position and title in the UI.
The parent stores each ZIP without recompression. Derived filenames replace
directional control characters. Titles in the lesson remain unchanged.

Each child supports up to 4,096 material records including links, subject
also to the ZIP entry and byte limits. Equal display names use the packaged
path for clarification. Preview remains available during browser download.
Each row lists content counts and shelf-only items. Expand it to fetch
details. Preview reads the stored child from the reviewed ZIP using the
writer's offset, even when the source has changed. Per-ticket review files
are temporary and excluded from the ZIP. Browser downloads can be cancelled
while the response is being buffered. Native save and share use their own
system dialogs.
This is not a point-in-time archive snapshot. Direct ZIP import is unsupported.
Check with `npm run test:archive-selection-browser` in the app directory.

## Sharing on macOS

Select **Share …** beside **Save file** in the Mac export review. Choose a
service in the system menu. Destinations depend on installed extensions and
file support. Dismissing the picker keeps the review open. If a service
is unavailable, save the file instead.

The main window passes the current ticket, filename and relative button
bounds to `share_lesson_package`. It validates the same source as native save
and creates a temporary copy inside the ticket. `src-tauri/src/lesson_share.m`
anchors the AppKit picker to the webview. Keep the copy through the service
callback. Release it on completion, cancellation, failure, window close or a
ten-minute timeout. A completed handoff does not confirm delivery to a recipient.

## Opening a file

- Drop one `.tafelraum` file on the teacher window. A recognized lesson
  temporarily reveals the archive and highlights its destination. Drop on a
  unit to pick it, on a subject to match the unit there, or on a class in
  the class picker. Dropping elsewhere uses the selected class. The bin
  rejects lessons. Cancelling leaves the archive and its open state unchanged.
- Some webviews hide the filename and type until release. Move to the left
  edge to reveal the archive for an unknown file. The final filename decides
  routing before any material handler runs.
- Dropping ordinary supported material on the open material panel stores it
  without placing it on the board. Dropping on the board still places it.
- Installed Mac and Windows builds declare the file association. When the OS
  selects Tafelraum, opening a local document starts the app or focuses its
  existing window. QA builds leave default associations alone. The regular
  file picker remains available without any OS association.
- The desktop queue accepts up to 32 pending local paths from the OS. Use
  regular files on local drives. After loading the archive the teacher window
  opens the review as soon as it has the file size. Longer reads show progress
  and a separate checking state. Cancel or press Escape to stop preparation.
  The usual 256 MiB limit, inspection and confirmation apply.
  An exact path is queued once while pending, opening or under review.
  File provider I/O runs outside the queue lock. Closing a review releases
  the next request. No automatic import occurs.
  A rejected file advances the queue. A desktop command failure stops the
  drain until another open event, so an unavailable bridge cannot loop alerts.
  If registration fails, drain the startup queue once and suggest the picker.
  Imports wait for an outstanding catalogue save. **Check again** retries a
  failed preparation without requiring a second file selection. Initialise
  destination and title on the first successful review only.

## Boundaries

- The export represents the saved teaching template. Materials used on the board
  are always included, along with every item owned by the lesson, including
  unplaced materials. A shared shelf contributes only items used on the board.
  Expand a category to see its contents. Board and numbered clip thumbnails
  enlarge on click. PDF previews show page one. Local audio/video loads on
  request. External links open in the browser only on explicit activation.
  A file's display name can differ from its original name. Review the
  original documents and HTML resources separately before sharing.
  Sensitive query and fragment keys are blocked. Ordinary anchors are retained.
  Open covers retain their geometry and stay open. Check solutions before sharing.
- Review text, handwriting, hidden answers, file metadata, HTML source, link
  destinations and redistribution rights before sending. The recipient can
  inspect every included file. Links remain online references.
- Private notes, archive history, chat, trash, deleted scene elements, wheel
  lists and saved HTML answers are excluded. This does not anonymise visible
  content or documents. The text index is derived after filtering, without OCR.
- Import includes HTML without a separate confirmation. Expanding a category
  never starts scripts. **Try it** starts the selected activity in an isolated
  frame. The preview has no Room or persistence bridge and discards input.
  Script-driven activities may show a blank static thumbnail.
  Embedded desktop apps and materials declaring external sentence checking are
  unsupported. Only accept interactive packages from a trusted source.

## Local previews

LessonPackagePreview.tsx uses the same transient ticket for both directions.
The server selects resources by validated inventory index. An export reads
only the requested group from the frozen ZIP. Imports read the staging area.
Frames receive a separate short-lived read handle scoped to one activity.
The frame sandbox and response CSP disallow scripts in thumbnails.
Board rendering uses the saved scene with a 24 MiB image budget. At most
eight upright HTML overlays are drawn. Media and complex layouts can look
different from the live canvas. No previews are added to the package.

## Container

A ZIP with UTF-8 paths, Stored or Deflate entries and no filesystem links.
The first entry is the stored mimetype string `application/vnd.tafelraum.lesson+zip`.
The central directory locates entries independently of order. Large media use
Stored. Compressed and expanded sizes are each limited to 256 MiB, at most
4,096 entries, a 1 MiB manifest and a 32 MiB scene. No cross-file deduplication
in this version.

| Entry | Role |
| --- | --- |
| manifest.json | format `tafelraum`, formatVersion 1, title, legacy read-only hints (className, subjectName, seriesName), files array of path, bytes and SHA-256 for every other entry. Unknown required features fail closed. |
| board/scene.json | StoredCanvasSnapshot v1 with local element and clip identities. Material elements use customData.packageMaterialId. |
| assets/manifest.json and assets/* | Referenced file IDs and bytes, including scan originals. |
| material/index.json | Ordered v1 materials array with package ID, path, kind, name, optional displayName and link or HTML details. |
| material/* | Original documents and self-contained HTML trees. Links have no file payload. |
| content.json and content.md | Search and reading aids. Ignore on import. Treat all input as untrusted. |

Export flattens ordinary files to their basenames with unique suffixes for
collisions. This includes ordinary files directly under `interaktiv/`.
HTML trees get neutral `interaktiv/activity-N` roots and matching manifest
IDs. Relative paths inside each tree stay intact. Resolve references by the
original archive path before rebinding them by package ID. Rebuild local
media filenames from the mapped paths. Existing v1 packages with valid
subdirectories remain readable.

Both directions use `lesson-package-elements.mjs` to project known drawing
fields and nested teaching data. Sparse text gets defaults for group IDs,
ink and typography. Unknown extension metadata is dropped. Before extending
the canvas schema, test the corresponding portable projection.

## Ownership and recovery

Before exporting an inactive lesson, flush its queued writes and wait for
acknowledgement. A remaining recovery draft still requires opening the lesson.
For the active lesson, flush through the canvas port. Never export mid-stroke.

The archive server serialises export with catalogue, material and lesson writes
in that order. External edits to archive files during export are unsupported.
Resolve the visible catalogue once per export. Only index material roots when
the board references material. Choose the closest matching visible ancestor.
Validate the complete owned shelf. In shared or foreign shelves visit only
referenced items and their ancestors, so unrelated broken packages cannot
block export. A missing referenced item still blocks export.

The local package routes require the teacher origin and an explicit header.
`lesson-transfer-server.mjs` owns the temporary tickets and preview handles.
`src/lesson-transfer.ts` owns client requests and file handoff. Both sides use
`lesson-transfer.json` for transfer limits and renewal timing. A Rust test
checks the native upload and review limits against the same file.
Keep the server and JSON contract in the desktop staging list.

The UI sends `X-Tafelraum-Review: 1` for compact responses. Omit the redundant
material labels and paths arrays. Limit all review responses to 32 MiB of
UTF-8 JSON before sending. Release unfinished responses on disconnect. The
first renew confirms the UI received a compact response. Until then the
ticket expires in 15 seconds and only renew and cancellation are accepted.
Older local callers retain the original response shape and ticket lifetime.

For desktop file opens, only the main teacher page at the configured loopback
origin may call the three native commands. `next_opened_lesson` opens an OS
queue entry and returns its ID and size. `inspect_opened_lesson` streams the
open handle in bounded chunks directly to the existing local inspection route
with no proxy or redirect. The webview receives byte counts and review JSON.
It cannot supply a path or URL. The bar measures file reads, not ZIP validation.
A ticket retry rewinds the same handle after checking size and modification time.
`release_opened_lesson` aborts only the matching transfer and releases the file.
Keep file chooser and drop requests on their existing browser File path.

In packaged builds the local child provides a random session key in its
ready line over the private stdout pipe. Never log the line. Rust sends a
fresh challenge to `HEAD /api/archive/packages/service` and verifies the
HMAC-SHA256 response on the same connection used for the subsequent POST.
No file bytes are sent on proof failure. The child and parent must ship
together. Vite development uses a separately started server. The native
test shell supplies its own isolated session to exercise verification.

Closing the review aborts pending preparation. The server stops ZIP work on
disconnect and cancels previews on ticket release. The last reader releases
the staging directory. A commit already in progress must finish or roll back.
Escape closes the innermost preview or review without acting on the board.
The ZIP transport limits each stream and verifies the inventory. Checksums
detect corruption, they cannot authenticate a sender.

Inspection reconstructs a new lesson under a private temporary directory.
The review dialog renews its ten-minute ticket every two minutes. The ticket
owns the new lesson ID. Label hints never select filesystem paths. Legacy
files work without hints. Recheck existing IDs, labels and parents under the
catalogue lock, rebind staged materials to the selected destination, move the
prepared directory and publish parents and lesson in a single archive.json
write through the shared lesson creation code. On failure before publication,
remove only newly created empty parents. A projection failure after publication
is a saved copy with a repair action. Declining to open it does not undo import.
Retrying with the same ticket repairs projections and keeps one ID. A new inspection
intentionally creates a distinct copy. On HTTP 410, **Check again** lets the
teacher inspect the same file with the edited title and destination retained.
A fresh confirmation is required. Never automatically repeat a commit.
Cancellation stops pending commits even while they wait in write queues.
After entering the write section cancellation returns HTTP 409. Cleanup
waits for readers and writers to finish.

On the first archive request after restart, reclaim only marked imports
from a stopped process on the same host. A moved folder must match the recorded
filesystem identity and have no catalogue or trash entry. Ambiguous cases
require manual review. Native save opens the source before the system picker,
syncs a sibling temporary file and publishes without replacement. A hard exit
may leave a .part file or a temporary export. Check the catalogue before retrying.

The importer and editor share `readClipFrames` in `canvas-agent-protocol.mjs`. HTML frames can recover missing titles from the validated manifest. Code lives in prototypes/surface-shell-a-b. See lesson-package-zip.mjs,
lesson-package.mjs, archive-server.mjs, src/LessonPackageDialog.tsx and
src-tauri/src/lesson_package.rs. OS handoff lives in src-tauri/src/lesson_open.rs
and src/useLessonFileOpen.ts. File drops use src/useFileDrop.ts. Keep the server module list and zip.js licence
in scripts/stage-desktop-common.mjs in sync. Exercise with
`node --test lesson-package.test.mjs` and
`node ../../scripts/lesson-package-browser-test.mjs chromium` or `webkit`.
Use a fresh synthetic archive and a separate webview origin or profile for
each independent native test. Reusing an origin with a different empty
archive can merge the previous browser catalogue at startup. For a restart
test, deliberately keep both the same archive and origin.

### Transfer measurements

From the repository root run `node scripts/lesson-transfer-performance.mjs`.
Five timed HTTP round trips follow one warm-up per case. Each source and
destination is synthetic and temporary. Timings separate export preparation,
download, inspection and commit. Import total includes inspection and commit.
The fixtures include a large catalogue, many small PDFs and padded MP4 files.
File pickers, interactive rendering, native copying and delivery are outside
these measurements. Compare the same cases locally without fixed CI thresholds.

On macOS run `node scripts/lesson-open-native-test.mjs --measure` from the
repository root with app dependencies and the locked Cargo dependencies
cached. The temporary Tauri shell exercises the real inbox, WebKit and
archive service. It opens synthetic 1, 32, 128 and 240 MiB files. Times in
milliseconds start at the native dequeue call. `feedback` measures first
status or dialog insertion, `dialog` the open dialog, `frame` a second
animation frame after feedback and `ready` the editable title. A rendering
opportunity is not a measurement of physical screen output. Compare medians
over repeated runs, sample WebKit content RSS separately from desktop RSS
and report cold launch and OS association separately if tested.

Without `--measure` only the regression sequence runs. Reject an incorrect
service proof, retry, cancel during upload and inspection, handle a damaged
file and expire a review before confirmation. Only the explicitly confirmed
copy may remain. No installer or Finder registration is involved.

### Drag responsiveness

Keep hover state inside ArchivePanel. Its children retain the same lesson tree
while the class menu changes. Mark the current target on both dragenter and
dragover. Resolve the actual drop independently and synchronously, including
an immediate release over an icon. LessonPackageReview owns the queue and
dialog so opening a review does not rebuild the teacher board or archive.
Group duplicate destination labels once per list.

From the repository root, compare built frontends on the same machine with
`node scripts/lesson-drop-performance.mjs chromium /path/to/dist 2000 2`
and `node scripts/lesson-drop-performance.mjs webkit /path/to/dist 600 120`.
The last two arguments count lessons and units. Run both engines on both
fixtures. Each run creates its own temporary archive. Synthetic events
exercise steady hover, rapid target changes, internal reordering without
committing, and six immediate drops. Times
are milliseconds. Each timing pair records the first sampled open dialog
and the first sampled destination selector after release. These measurements
exclude OS pointer delivery and large-media decoding. Compare with idle
frames and separate the first open from subsequent opens. Do not enforce
machine-specific timing thresholds in CI.
