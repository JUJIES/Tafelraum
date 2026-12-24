# Current public application architecture

Use a synthetic archive. See [working states](WORKING_STATES.md) for build and delivery scope.

The [onboarding host](../prototypes/surface-shell-a-b/pilot/PRACTICE.md) opens a disposable synthetic session inside the existing teacher window when staged for personal or lesson-chat QA use. The teacher and practice hosts share [build asset delivery](../prototypes/surface-shell-a-b/build-assets.mjs), teacher UI and classroom material policy. Session permissions, archive roots and HTML entry points stay separate. See [tutorial authoring](../prototypes/surface-shell-a-b/pilot/README.md#adding-a-tutorial).

Teacher chat requests identify the initiating teacher session. Resolve its canvas from that session only. Archive operations can proceed without a mounted canvas. See [teacher conversations](../experiments/agent-integration/LESSON_CHAT.md).

## Runtime and ownership

```mermaid
flowchart TD
  Teacher[Teacher React UI / Excalidraw] -->|saved board and materials| Server[Local Node archive server]
  Server --> Archive[Local lesson archive files]
  Teacher -->|safe presentation projection| Room[Local Room Canvas window]
  Room -->|validated input commands| Teacher
  Agent[Optional external agent] -->|validated local commands| Server
  Server <-->|active canvas command broker| Teacher
  Native[Tauri native host] -->|starts and stops| Server
  Native -->|hosts| Teacher
  Native -->|opens| Room
```

The browser source route runs the web UI and local server without the Tauri host.
The hosted demo is a separate constrained build with resettable examples, not an
online instance of the local archive service.

## Change map

Paths below start at `prototypes/surface-shell-a-b/` unless marked **root**.
Use the matching row, then follow the imports. Run named scripts with
`npm run` in the app. For a test file use `node --experimental-test-module-mocks --test PATH`.
These are starting points. Add a case for the changed behaviour.

| Change | Follow the existing path | First checks |
| --- | --- | --- |
| Keyboard navigation in archive and chat menus | `src/ArchiveNavigation.tsx`, `src/ClassPicker.tsx` and `src/LessonChatPanel.tsx` share `src/menu-navigation.ts` for enabled actions. Each menu owns opening, dismissal and focus return. `ChatWorkspace.tsx` retains zoom focus at the size limits. Open dialogs and settings (`data-owns-escape`) take precedence over cancelling a pending archive copy. | `test:archive-trash-browser`, `lesson-chat-ui.browser.mjs` |
| Toolbar docking and material actions | `src/App.tsx` owns dock gestures. Check `src/button-states.css` together with `src/styles.css` for selected actions. | `test:ui-language`, `test:button-states` |
| Settings or button copy | `src/App.tsx` → `SettingsMenu` or its child. Keep German source, accessible name and `src/i18n/en.json` aligned. Check the [settings brief (German)](design/01_SURFACE_LAB_UI_BRIEF.md#geordnetes-einstellungsmenü-30102026). | `test:ui-settings`, `test:ui-language` |
| Material placement feedback | `src/material-motion.ts` shares a lightweight card between chat, archive and guided demonstrations. Native drags keep the real transfer and drop handlers. Keep the transparent drag image mounted for WebKit. During a drag, the canvas catches drops above embedded documents and below the tray. Pointer position stays exact. A damped spring adjusts tilt from lateral speed and its difference from cruising speed. Carry bounded residual rotation into release. Keep CSS dimensions independent of snapshot resolution. The accepted native drop binds the card to the placement promise and a transient onPlaced callback on its viewport point. Canvas insertion supplies actual dimensions and element ID. Crossfade after the card animations settle, canvas insertion and, for local video or HTML, first frame or load (bounded wait). Cancelled drags return to origin. Reduced motion skips spring and landing. Never delay a write for motion. Chat and tray resolve the dashed outline once at pickup via `src/canvas/material-drop-size.ts`, then project it at live zoom. Use the first PDF page and the native player, link or HTML geometry. Chat results expose sizing hints without the private URL. Older previews may only have image dimensions. Guided snap targets own their outline. Guided actions attach the same card to the scripted pointer. Chat and tray share the same canvas feedback. Reuse decoded images and video frames or show the type and title. For HTML thumbnails, prepare the passive markup in SVG image mode before adding the measurement script. Package assets may be omitted in this network-free drag image. Keep the real sandbox stationary because moving frames can swallow native WebKit drops. Link previews use the title and outbound arrow. Native canvas links keep their bound text and URL. On load and theme changes, only matching default colour pairs (including legacy blue) follow the shell variant. YouTube still uses its player. Audio cards snapshot the title, icon, playback state and seek position where available. Never start another player or fetch on drag. | After the web build run `node material-motion.browser.mjs` for both sources, outline vs saved geometry, placement and frame timings. Use `--stress` for a 12-page PDF, live HTML, media and fast drops across zoom levels. Add `--buttons` for chat-to-tray drops, button activation and the early mouse capture loss regression on a placed audio player. See also `lesson-chat-results.browser.mjs`, `pilot/check.mjs`, `pilot/check-welcome.mjs --full` |
| PDF placement | `src/material-import.ts` renders pages in order. `src/pdf-page-encoder.worker.ts` encodes full-size PNGs off the UI thread, reusing one worker per import. Keep the original page canvas for browsers without worker support and terminate the worker after the last page or an error. | Check a PDF from both sources with the material placement test above. |
| Material overlays and annotations | `CanvasSurface.tsx` indexes live covers once per scene change. `canvas-media-frames.ts` assigns pending strokes and notes to the topmost target. Covered moves use `material-bundle-drag.ts` with the pasted and current annotation groups. Include covers by owner ID even when only their note belongs to the group. | `image-annotation-groups.test.ts`, `image-cover.test.ts`, `test:canvas-formatting-browser` |
| Teacher edits during Room or agent actions | `canvas-edit-state.ts` identifies native edits, including an eraser held down. Room queues up to 32 scene actions while the teacher edits. `flushRoomActions` rejects entries older than five seconds even after input resumes. The agent reports busy. | `test:room-presentation-browser`, `test:agent-switch-browser` |
| Canvas quick actions | `CanvasSurface.tsx` selects actions and passes positions from `canvas-quick-actions.ts`. `CanvasQuickActionButtons.tsx` keeps Enter and Space on the focused button and shares labels and pressed states. | `test:room-presentation-browser`, `test:canvas-formatting-browser` |
| Multiline lists | `rich-text-selection.ts` toggles line prefixes. `rich-text.ts` maps retained characters and paragraphs to their original formatting. Both use `bulletPrefixPattern`. | `rich-text.test.ts`, `rich-text-selection.test.ts` |
| PDF import and preview | `src/material-import.ts` owns the PDF.js loading task in `withPdfDocument`. Release it even if the document fails to open or the preview is cancelled. `src/pdfjs-assets.ts` defines the decoder directory shared with Vite. | `test:developer-start`, `node scripts/live-canvas-raster-performance-browser-test.mjs` |
| Canvas drag lifecycle | `canvas-drag-events.ts` routes moves, releases and interruptions for crop, rotation, cover grips, text, the text and shape toolbars, projected media, covered materials and annotations. Each tool restores its preview on window blur, lost capture or pointer cancellation. For projected media moved directly in the host, mouse capture loss with no buttons down can precede release. Allow the matching pointerup to finish the move for up to 100 ms. Freeze the preview during this interval. WebKit may report zero buttons on capture loss mid-drag. A subsequent move with a button held on the same pointer or a missing release cancels only the original gesture. Ignore other pointer IDs. The shape toolbar restores its previous position, dock and orientation on interruption. In `useCanvasPan.ts` the starting canvas pointer owns the hand cursor until release or cancellation. Embedded HTML reports its own gesture separately. During image rotation, `CanvasSurface.tsx` also intercepts a second touch before the native canvas clears selection. | `test:canvas-formatting-browser`, `image-crop.test.ts` |
| Canvas media and print | `canvas-media-frames.ts` compares shared bounds and player-specific data. `AudioCanvasPlayer.tsx` keeps speed across source changes. `CanvasSurface.tsx` shares one print control and pending ID via `useCanvasMaterialPrint.ts`. Build the package descriptor URL from lesson and material IDs via `lessonInteractivePackageUrl`. Only the resource URL includes the encoded entry path. | `test:room-video-browser`, `test:html-state-browser`, `node scripts/worksheet-print-browser-test.mjs` after kit build |
| Material selection and focus | `CanvasSurface.tsx` reads the current selection once per change. `image-annotation-selection.ts` resolves material actions from selected objects and active groups. Modal dialogs handle Escape before focus is cleared. `canvas-double-click.ts` checks locks on the text and its container before editing. | `test:canvas-formatting-browser`, `test:html-state-browser` |
| External files | `useExternalMaterialDrop.tsx` handles file drags in the teacher shell. Only show OS-provided type hints before drop. `App.tsx` routes file pastes outside editors and chat. Canvas and neutral focus import and place, while the tray and its toolbar drop target only archive. Both use the lesson-bound import lifecycle in `material-placement.ts`. For single images and PDFs reuse the first decoded frame from `material-import.ts`. | After build run `node external-material.browser.mjs` in the app directory. Browser events do not verify Finder or OS clipboard formats. |
| Teacher ink and material drops | `useInkInput.ts` ends a stroke when the primary button is released. `material-placement.ts` uses `anchorMaterialDrop` before asynchronous work to keep the target fixed in scene coordinates. | `test:canvas-formatting-browser`, `test:device-import-browser` |
| Shape formatting | `src/canvas/ShapeFormattingToolbar.tsx` changes the scene. `CanvasSurface.tsx` saves snapshots. Check projection and allowed values before adding a property. | `src/live/public-projection.test.ts`, `test:canvas-formatting-browser`, undo and reload |
| Room display changes and board loss | `room-canvas-host.ts` publishes waiting frames. `room-main.tsx` hides editors on target changes and discards drafts on lesson changes. `LiveViewerCanvas.tsx` fits the shared viewport with `boundedCamera`. On macOS, `src-tauri/src/room_board.m` signals contact loss to Room and checks display identity before reconnecting. | `test:room-displays`, `test:room-input-browser`, `test:browser:clips` |
| Clip edits and undo | `src/live/ClipLayer.tsx` commits one completed edit through `CanvasSurface.tsx`. `src/canvas/clip-history.ts` registers it in the editor's chronological history with canvas actions. Restoration uses normal board persistence and respects archive removals. Showing a clip or cancelling a drag creates no entry. | `scripts/room-clip-edit-browser-test.mjs`, `npm run test:browser:clips` |
| Room output and input | `src/live/public-projection-plan.ts` → **root** `shared/live-canvas/protocol.ts` → `LiveViewerCanvas.tsx`. Keep render data and edit targets on one snapshot in `public-projection.ts`. `RoomObjectInput.tsx` owns gestures, `room-canvas-host.ts` validates commands and `room-history.ts` guards undo across teacher edits. Keep engine conversion outside the protocol. | `test:live`, `test:room-input-browser`, `test:browser:clips` for clip changes |
| Archive navigation and titles | `src/ArchiveNavigation.tsx` → `useLessonCatalog.ts` → `lesson-catalog.ts` and `archive-file-persistence.ts` → `archive-server.mjs`. On startup, read any pending draft again when the archive responds. Confirmed refresh uses the archive directly. Browser saves identify pending records and sibling orders in `catalogChanges`, separate from `trashChanges`. Startup and server writes share `mergeCatalogEntries` in `catalog-hierarchy.mjs`. | `src/lesson-catalog.test.ts`, `test:hardening-browser`, `test:archive-trash-browser` |
| Retry a board or asset write | `archive-server.mjs` keeps the file name registered in the asset manifest. `writeAtomicJson` owns its temporary file until replacement and attempts cleanup on failure. | `archive-server.test.mjs`, `test:hardening-browser` |
| Remove material from boards | `material-removal.mjs` shares annotation group IDs with the canvas. Remove copied and later annotations while retaining unrelated outer group members. | `archive-server.test.mjs`, `image-annotation-groups.test.ts` |
| Copy a lesson or subtree | `copyArchiveItem` assigns IDs. `archive-copy.ts` stages materials before `copyCanvasLessonState` remaps references across the copied subtree. `adoptCatalogCanvases` holds the new lesson queues through catalogue publication and reverses moves to `_unassigned` on failure. Keep existing paths and shared sources stable. | `archive-server.test.mjs`, `test:archive-copy-browser` |
| Paste editable images | `material-placement.ts` owns the placement from PNG matching through archive writes. `editable-image-paste.ts` enters native paste before focus moves, keeps the original scene position and waits for the inserted image IDs in the live scene. | `test:device-import-browser`, `node scripts/image-clipboard-browser-test.mjs chromium` and `webkit` after the app build |
| Switch lessons during a save | `App.tsx` waits for accepted placements and the source board save. `material-placement.ts` handles new files, links and existing archive material. Recheck Room and newly changed HTML answers before leaving. Preserve newer class selections. | `test:device-import-browser`, `test:agent-switch-browser`, `test:html-state-browser`, `test:archive-copy-browser`, `test:archive-trash-browser` |
| Search teaching materials | `experiments/agent-integration/studio.mjs` scopes catalogue entries and tracks reads. `lesson.mjs` loads inventory with `readOnly=1` and reads protected snapshots. `material-search.mjs` ranks bounded results. The same read-only inventory checks previously observed paths without writing restoration records. | `material-search.test.mjs`, `lesson.test.mjs`, `chat-host.test.mjs`, `archive-server.test.mjs` |
| Material lookup or import | `src/LessonMaterialPanel.tsx` → `src/lesson-materials.ts` → `archive-server.mjs` (`handleMaterialInventory` → `lessonMaterialBasis`). `saveLessonMaterialStream` queues publication only after receiving the complete file. The catalog has no material list. New and copied lessons always own their material directory. Preserve legacy shared paths only on existing records. Respect visible lessons and removals. For canvas checks and navigation use `lessonMaterialUsageLookup`. The optional `sameContentAs` path is valid only within one material listing. Listing can reactivate restored sources, so avoid polling every lesson for a search. | `src/lesson-materials.test.ts`, `archive-server.test.mjs`, `test:storage-material-browser` |
| Interactive HTML input | `interactive-html-state-bridge.mjs` ↔ `src/live/LiveInteractiveMaterialLayer.tsx` → `room-material-state.ts`. Check delayed echoes, retention and reload. | `src/live/room-material-state.test.ts`, `test:html-state-browser`, `test:browser:explanation` for tutorials |
| Inspect interactive packages and explanations | `material-browser.mjs` observes an isolated frame, including load failures, optional viewport and visible-target waits. `explanation-samples.mjs` shares scene rendering and image decoding with `scripts/check-explanation-browser.mjs`. Only the developer CLI receives raw page diagnostics. | `material-browser.test.mjs`, `stage-desktop.test.mjs`, `node scripts/explanation-browser-test.mjs chromium` |
| Author or inspect worksheets | `experiments/agent-integration/kit-authoring.mjs` stages either HTML/CSS or two package directories. `worksheet-check.mjs` uses the common checker and print host. `worksheet-proofs.mjs` binds each numbered image to its source role. `material-results.mjs` owns the private copy and `lesson.mjs` installs the frozen pair. | Run `node --test experiments/agent-integration/{kit-authoring,worksheet-check,worksheet-proofs,material-results}.test.mjs` from the root with a current web build. |
| Codex sign-in and recovery | `codex-session.mjs` verifies user and workspace. The personal Mac host restores a Keychain login. Live QA uses ephemeral credentials. `qa-provider.mjs` supplies the offline tool. `qa-lessons.mjs` owns synthetic seeds and example content. Both stay in QA packages. `chat-host.mjs` checks source rights. `app-server.mjs` binds isolated threads and `native-history.mjs` saves one verified rollout per generation. | `codex-session.test.mjs`, `codex-host.test.mjs`, `native-history.test.mjs`, `run-log.test.mjs`, `stage-desktop.test.mjs` |
| Search the web | `chat-host.mjs` binds the connection grant to the lesson runtime. `app-server.mjs` enables direct live search only in automatic mode. Individual approval uses `search-turn.mjs` and an isolated live thread. Both use `web-search.mjs` to validate citations. | `app-server.test.mjs`, `web-search.test.mjs`, `search-turn.test.mjs`, `chat-host.test.mjs` |
| Browse an approved website | The connection search grant also authorizes isolated public research and temporary downloads. Signed-in research controls require both automatic search and the per-origin task grant. Document references belong to individual tabs. Personal chat passes embedded app names and direct addresses as hints. `chat-host.mjs` owns the login lifetime. In `web-browser.mjs`, `openSite` selects the public or account context, `openTab` owns navigation cleanup and `requestFile` checks the page and approval before transfer. `browser-network.mjs` controls network access. `website-page.mjs` owns compact snapshots, page references and source URLs. `LessonChatPanel.tsx` assigns validated links to offers, inline citations or the remaining list. See [gallery and sources](../experiments/agent-integration/LESSON_CHAT.md#visible-online-browser-in-the-personal-mac-preview). `browser-map.mjs` annotates a separate bitmap. `browser-files.mjs` retrieves approved public documents independently of signed-in contexts and reuses `document-read.mjs`. `website-store.mjs` encrypts opt-in snapshots. The personal parent owns Keychain entries through `teacher_ai.rs` and `site_keychain.m`. Local package checks stay offline. | `web-browser.test.mjs`, `website-store.test.mjs`, `chat-host.test.mjs`, `lesson-chat-results.browser.mjs` |
| Follow a chat reference | `LessonChatPanel.tsx` cancels superseded lookups. `useChatReference.ts` waits for the destination canvas before focusing a clip or material. `App.tsx` opens the lesson and shows the archive fallback. | `lesson-chat-shell.browser.mjs` |
| Transfer chat material | `resolveChatMaterial` in `chat-material-transfer.tsx` resolves draft files, private uploads, generated results and references to a verified archive entry. `ChatArtifacts.tsx` scopes placement errors to the target lesson. `useChatMaterialDrop.ts` routes drag events and renders the drop preview through `App.tsx`. The app checks the lesson, conversation and canvas duplicates. See [transfer from chat](../experiments/agent-integration/LESSON_CHAT.md#transfer-from-chat). | `lesson-chat-shell.browser.mjs`, `lesson-chat-results.browser.mjs`, `material-results.test.mjs` |
| Create lesson media | `app-server.mjs` exposes the bundled imagegen guidance read-only for image authoring. `automation-grants.mjs` scopes media automation to images only or images and speech. `media-tools.mjs` binds permissions and receipts. `personal-media.mjs` routes approved images to a one-shot native Codex thread in `media-image.mjs` and spoken lines to the verified kit’s `scripts/lesson-realtime.mjs`. Optional dialogue scopes one session per voice to a single batch. The agent edits timing locally. | `media-approval.test.mjs`, `media-tools.test.mjs`, `media-image.test.mjs`, **root** `scripts/lesson-realtime.test.mjs` |
| Edit and review sound | `lesson_context`, export and reopen provide authorized workspace files. Bundled FFmpeg encodes MP3 via libmp3lame. `listen-audio.mjs` measures timing locally for workspace authors and passes checked clips to audio-capable models through native tool replies. Synthesis has separate approval. | `listen-audio.test.mjs`, `chat-host.test.mjs`, **root** `scripts/check-chat-ffmpeg.mjs` |
| Generate and check QR codes | `studio.mjs` routes `generate_qr_code` and `read_qr_code` to `qr-code.mjs`. Its worker `qr-codec.mjs` processes local snapshots. Worksheet scans use the existing protected `view_proof` route. | `qr-code.test.mjs`, `worksheet-proofs.test.mjs` |
| Route chat requests | In `chat-host.mjs`, `postActions` pairs each POST action with its handler and connection requirement. `handle` checks origin, content type, shutdown and the current connection before dispatch. Recheck ownership after asynchronous work in the handler. `parseTurnRequest` validates input and preserves the stored request fingerprint. `handleTurn` checks retries before reserving a new turn synchronously. | `chat-host.test.mjs`, `codex-host.test.mjs` |
| Reuse earlier contributions or finish a turn | In `chat-host.mjs`, `prepareRecall` resolves the selection and `createSourceTracker` records sources for the active connection. Both use `mergeMaterialPath`. `createTurnResults` owns the current turn’s reopened copies and proof access. `saveTurnThread` prepares an optional checkpoint. Recheck interruption before `planTurnArtifacts` and discard files only after the final write. `lesson-chats.mjs` settles outstanding receipts on completion and recovery. | From the root run `node --test experiments/agent-integration/{automatic-recall,chat-host,material-results}.test.mjs` with the offline runtime and web build. |
| Recover a draft or send | `lesson-chat-client.ts` reconciles per-conversation draft versions and turn IDs. `acknowledgeSend` handles both polled receipts and direct replies. The same client queues attachment reads through native exit. `ChatFiles.tsx` validates files and owns preview selection. `LessonChatPanel.tsx` presents conflicting versions. See [local records](../experiments/agent-integration/LESSON_CHAT.md#local-records-and-recovery). | `check-chat-lifecycle.mjs chromium --drafts`, `lesson-chat-ui.browser.mjs` |
| Poll chat state or remove a context file | `ChatFiles.tsx` tracks whether a preview came from the context list or the draft. In `chat-host.mjs`, `readChatState` binds a poll to its starting version. `projectMessages` filters private receipts. `handleLessonContext` rechecks access before returning bytes. `lesson-chat-client.ts` requests a full snapshot after a failed poll. | From the root run `node --test --test-name-pattern='removing lesson context' experiments/agent-integration/chat-host.test.mjs`. |
| Stop, answer or steer a running turn | `chat-host.mjs` binds the request to its connection, conversation and turn before dispatch. `ChatQuestion.tsx` keeps answer text and submission state with the request across conversation switches. `live-turn.mjs` owns the pending question and deduplicates hints until the host persists the receipt. `app-server.mjs` controls native steering availability. | From the root run `node --test experiments/agent-integration/{chat-host,app-server}.test.mjs` with the [offline runtime](../experiments/agent-integration/README.md#run-the-preview). |
| Read and preview beside the chat | `LessonChatPanel.tsx` retains the conversation. `ChatWorkspace.tsx` owns text zoom and the local viewer. `ChatPreview.tsx` resolves archived or private sources. [Workspace contract](../experiments/agent-integration/LESSON_CHAT.md#full-screen-workspace). | `lesson-chat-shell.browser.mjs` after build, `lesson-chat-results.browser.mjs`, `desktop-server.test.mjs` |
| Reopen or preview a private offer | `chat-host.mjs` checks the conversation, recipient and dependencies. `material-results.mjs` verifies the frozen bytes for preview, adoption and revision. `working-copy.mjs` only writes editable sources into fresh scratch. An explicit PDF uses the same original for PDF.js and browser opening. Print-proof PDFs never enter this store. Generated PNG/WAV checkpoints use this store for interrupted turns, incomplete batches and standalone results. Recovery compares file bytes or the digital package ID and version before repeating any import. Serve private media seeks with `mediaByteResponse` only after snapshot authorization. See [media recovery](../experiments/agent-integration/LESSON_CHAT.md#media-in-the-personal-mac-integration). | `material-results.test.mjs`, `material-pdf.test.mjs`, `lesson-chat-results.browser.mjs` |
| Agent commands and kit | `teaching-agent-protocol.mjs`, `canvas-agent-protocol.mjs`, `canvas-agent-server.mjs`. The teaching kit selects files via `agent-kit-contract.mjs` and **root** `scripts/prepare-agent-kit.mjs`. | **root** `scripts/agent-kit.test.mjs`, `test:agent-switch-browser` for lesson changes |
| Start and stop the desktop server | `src-tauri/src/server_process.rs` checks the reporting child and owns termination. `DesktopPersistenceGuard.tsx` confirms teacher writes before exit. `desktop-server.mjs` interrupts the teacher chat and releases agent polls before waiting for HTTP responses. | Native library tests, `desktop-server.test.mjs`, `lesson-chat-ui.browser.mjs` |
| Native host and distribution | `desktop-server.mjs`, `src-tauri/src/`, `distribution.json` and `distribution/desktop-channels.json`. Check [platform scope](RELEASE_MATRIX.md). | `distribution.test.mjs`, `test:update-channels` for updates |

## Data and command flow

- **Canonical editing happens in the teacher scene.** Manual input and accepted
  agent/Room commands change the same scene. Do not save Room's reduced projection
  back as the lesson or create another persistence model for an agent.
- **The archive is the confirmed file store.** Catalogue, boards and assets use
  local server validation and serialised writes. Board writes require a matching
  revision or an explicit first write. A material deletion can advance only
  the revision it actually cleaned. Browser
  caches/outboxes recover unconfirmed work; they are not a second confirmed
  archive. After a draft wins a conflict, `canvas-persistence.ts` keeps
  `preservePrevious` on the pending local record until the archive confirms
  the recovery write. Recovery and native save-before-exit are described in
  [stability contract56 (German)](implementation/56_APP_STABILITY_AND_PERFORMANCE.md).
- **Materials enter the archive before use.** Source assets and rendered content
  follow existing imports; canvas geometry references those materials. Images/PDF
  pages use raster objects, while HTML/media use host projections over persistent
  geometry. See [material projection contract (German)](implementation/02_VERTRAG_INTERAKTIVE_MATERIALPROJEKTION.md).
- **Room is local presentation and bounded input.** It receives a safe projection
  over the local channel. Validated commands return to the teacher with generation
  and revision checks. Clips constrain the presentation camera, not access to
  confidential board content. See [Room input contract (German)](implementation/23_ROOM_CANVAS_INPUT_TEST.md).
- **Private notes have a separate boundary.** `student-notes-store.mjs` handles
  `_private/student-notes/`; these files do not enter Room or canvas inspection.
  Complete backups include them. File-authorised agents remain outside that
  interface boundary. See [data and privacy](DATA_AND_PRIVACY.md).
- **Agents use shared product operations.** Lesson selection, material installation
  and active-canvas commands are distinct steps. An active teacher session is
  needed for canvas operations. No model or personal plugin is required by the
  protocol; direct board-file editing is not the normal preparation route.

Mac chat preview packaging owns [local media commands](../experiments/agent-integration/LESSON_CHAT.md#optional-local-media-editing).
`stage-desktop.mjs` builds them separately from the shared kit. The authoring
shell receives their paths and read permissions through `app-server.mjs`.

## Code layout and change boundaries

The historical `prototypes/surface-shell-a-b/` directory is the current teacher
app. `src/live/` contains the local Room presentation and preview code. Remote
Canvas belongs to historical implementation records.

Use [the script catalogue](../scripts/README.md) for commands and
[the browser-test guide](../scripts/BROWSER_TESTS.md) for synthetic checks. npm is
the documented app dependency workflow (`npm ci` and `package-lock.json`); Cargo
has its own native lockfile. The existing pnpm lockfile is not a second supported
setup instruction. Do not regenerate unrelated locks as part of a feature patch.

Keep platform and delivery differences at their adapters. Public and Colleagues
use this source without private history, archives, keys or publisher tools. See
[distribution boundary61 (German)](implementation/61_DISTRIBUTION_BOUNDARY.md).

Large components are candidates for focused extraction when responsibilities
are understood. Preserve gesture ordering, Room command validation, material
geometry and save/recovery semantics; splitting a file is not proof those
contracts still hold. A directory rename or canvas rewrite is not part of the
current Windows acceptance work.

## Desktop delivery and Windows status

Default source builds use manual updates. Public Mac and Windows use the GitHub
updater and Colleagues use the existing Beelink updater. Each channel retains
its identity and data location. Mac and Windows use separate binaries within
the Public update manifest.

The Public 0.1.92 release documented Mac ARM64 and Windows x64 packages from
the same frozen source commit. Installed Windows, Room, save/restart and isolated updater
acceptance are recorded in [Windows QA](WINDOWS_QA.md). The [source checks](WINDOWS_SOURCE.md)
and [historical native plan](WINDOWS_NATIVE_PLAN.md) retain earlier findings;
they do not supersede that acceptance record. Clean-machine, physical stylus and
other untested hardware scenarios remain limits, not implied coverage.
Read [release workflow](RELEASE_WORKFLOW.md) and [channel contract65](implementation/65_DESKTOP_RELEASE_CHANNELS.md)
before build/delivery changes. Publishing is a separate authorised action.
