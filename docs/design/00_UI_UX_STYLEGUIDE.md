# Tafelraum UI and interaction guide

These rules apply to the teacher view, the classroom display, prototypes, mockups and implemented controls. The canvas and its lesson materials should be the first things a teacher notices.

## What to show

Show information when it helps the teacher decide or act. Keep frequent actions immediately available. Show tool or object options in context and put infrequent or consequential operations one level deeper. Diagnostics belong in their own development mode. Do not add placeholder controls for future features or panels to fill space.

Keep core actions in familiar positions. Use recognisable names and icons. Make the active tool and current state clear without requiring hover, a tutorial or an undocumented gesture. Give each area one dominant action. Secondary and destructive actions need distinct visual weight. Prefer undo for easily reversible edits. Ask for confirmation when the consequences are substantial or hard to reverse.

The teacher and Room views share a visual language but have separate tools, shell state and responsibilities. The Room window is the class display. It does not mirror all teacher controls. Use motion to explain a change of state and offer reduced motion.

## Interface text

Before adding persistent text, ask whether the user needs it now and whether it helps with a decision. If position, a label, an icon or the visible state already explains the action, remove the repetition. Retain information about data loss, privacy and consequences. Brief contextual help is preferable to explanatory paragraphs beside every control.

Use short, concrete action labels such as **Add material** and **Fit to content**. Use concise save states. Avoid marketing copy, motivational text, technical jargon, all-caps labels and subtitles that repeat a heading. Give the same action the same name wherever it appears.

A single **Add material** button is enough when its effect is clear. A confirmation about moving a lesson to the trash may need to say that its canvas and materials can be restored. The title and action labels should do most of the work.

## Icons and layout

The teacher header centers the decorative G0 folder wordmark independently of the grid. Keep at least 28 px clear on each side at rest. Fade the entire mark out when space runs short and hide it immediately on overlap. The date, lesson title and actions keep their normal layout. Respect reduced motion and keep the mark out of Room and keyboard navigation.

For 24 × 24 UI icons, express strokes inherited from the outer SVG as percentages of the viewBox, e.g. `calc(1.8 * 100% / 24)`. Keep fixed Lucide weights in the matching rules in `src/styles.css`. For variable weights, pass the percentage directly as in `ShapeStrokePicker.tsx` and check every width. Check the settings gear at 100% and 200% page zoom in macOS WKWebView. Numeric strokes can scale twice there even when CSS zoom looks correct.

Check open controls while zooming from a wide window to a 760 × 600 CSS viewport. Keep every ink swatch reachable with the archive open and closed. Recalculate the notes popup from its live trigger after toolbar paging and preserve text focus. Check both the narrow layout and native page zoom.

Use `lucide-react` for shell and contextual actions. The teacher toolbar combines Fluent icons and colour previews with purpose-built SVGs for gestures that require separate moving parts. Teacher dock icons use 20–22 px base artwork at 108% scale. Scale gesture layers with their icons and preserve the separate active-state transform.

The active teacher tool has a short indicator on the canvas-facing edge. Preserve ink and shape previews. The indicator follows exclusive tools, including the pointer, clip and cover modes. One-shot actions leave it in place. Respect reduced motion. Room keeps its own controls.

The teacher dock uses icons on all four edges. Page in whole targets and preserve order and keyboard access when docking. Give each command a 48 × 48 CSS pixel target, a delayed tooltip with any available shortcut and an accessible name. End the tool group with pointer, cover and clip. Use 10 px gaps before pen, text and pointer. Separate tools, insertions and canvas commands with two subtle dividers and at least 6 px on either side when space permits. Compact docks drop those gaps before paging. Mark the active tool on the edge facing the canvas. Keep active tools identifiable without relying on colour alone. Room Canvas retains its floating toolbar and existing labels. Icon-only global actions also need accessible names.

Give the canvas the largest uninterrupted area. Group tools by task and distinguish tool selection from global actions. Show stroke width and colour only where relevant. Keep reset, diagnostics and infrequent settings out of the primary tool group. Use spacing for grouping before adding dividers, headings, shadows or cards.

## Touch, pen and appearance

Touch targets in the prototype have an active area of at least **48 × 48 CSS pixels**, with space between neighbouring actions. No core flow can depend on hovering or on a tiny drag handle as its only input. Indicate selection, disabled state, keyboard focus and pending saves in more than colour alone. Larger displays may need larger targets. Desktop browser tests do not verify reach, pen input or touch on a physical smartboard.

Use readable typography, functional whitespace, neutral surfaces and a restrained accent. Light and dark themes share components, hierarchy and semantic colours. Preserve the original appearance of images, PDFs and subject-specific colours when switching themes. Keep edges, shadows and transitions quiet. Avoid heavy blur, decorative card grids, low-contrast icons, competing accents and promotional hero text in working views.

The exact colour values, default theme, type sizes, radii, shadows, spacing and docking position depend on prototype comparisons and real hardware tests.

## Feedback and help

Keep save feedback concise. Avoid a success toast if the result is already visible. An error should identify what happened and what the user can do next. Empty states need at most a short orientation and a primary action. Avoid unexplained codes and permanent warning banners for conditions that can be shown locally. Attention cues should be brief, interruptible and local to the affected material.

Core interactions must be discoverable without onboarding. Teach unfamiliar concepts in short, optional, contextual help. Help remains available on demand without occupying the working surface permanently.

## Original Surface Lab prototype

The original 0.1 study used a single working shell for the canvas and for testing touch, pen input and toolbar placement. It was not the final planning or presentation interface. It had a central workspace, concise lesson date and save status, and tools for hand, selection, pen, highlighter, eraser, text and shapes. Undo, redo, adding material, finding content and fullscreen had to remain reachable.

The teacher toolbar occupies a dedicated slot. Drag the grip to any edge, click for a position menu or use arrow keys on the grip. Light and dark are states of the same shell. Fullscreen hides browser chrome and does not start a presentation.

## Briefs, mockups and review

Before building a new surface or major state, write a short [UI brief](UI_BRIEF_TEMPLATE.md). Identify the user and situation, one primary action, one design question, required and excluded elements, exact visible text, real content, the variable under test and what must remain stable. Record acceptance criteria and hardware assumptions. Aim for one page.

ImageGen mockups should identify themselves as UI mockups and test one stated question. Use approved content, realistic touch targets and identical lesson material across variants. Do not invent menus, badges, dashboard cards or future AI or presentation functions to make one option look better. Keep development switches distinct and check generated labels. A selected mockup is a visual reference, not an unchecked implementation specification.

Review the change using the real task. Confirm that the action is discoverable, the main and secondary controls are distinct, text is necessary, focus is visible and the canvas remains dominant. Record anything still unverified on hardware. Iterate on one visual observation at a time, make a focused change and compare the same browser state. Preserve unrelated content and data flow. Screenshots are evidence for visual behaviour only.

## Control motion

Show contact on teacher icons and folded rails on the first paint. Reuse
the existing hover shape. Keep activation on click so dragging away still
cancels the command. Use the shared timings for press motion (70 ms),
hover (100 ms), selection (140 ms), menus (110 ms) and previews (180 ms).
Settings and material start partially visible like the archive and chat
menus. Move them without scaling their text. Archive and assistant
toggles share a 190 ms curve with the visible canvas edge. A toolbar fold
uses 140 ms ease-out. A rail shared with a moving sidebar follows that
sidebar. Keep startup, window resizing and divider drags immediate.
Remove the temporary panel gradient and its base colour together when the
slide ends. A separate colour fade briefly hides the continuous frame lighting.
Fade in archive and chat menus without moving focus or drop targets. Respect reduced motion. Do not delay commands,
animate ink or change the projected scene to provide control feedback.

Chat thumbnails and loading placeholders share a 6 px corner radius.
Apply it to the visible media as well as the frame when their aspect
ratios differ. Preserve the full image and the reserved slot. Animate
only the light and glint inside it with opacity and transforms. Crossfade
after decode using the shared preview timing, with a static reduced-motion
state. Loading must not block opening authorized interactive material.

## Renaming

Use a checkmark to confirm and an X to cancel, in that order. Give both
buttons a localized accessible name and tooltip. Keep Enter and Escape
available in the name field. Chat and class editors share `RenameActions`.

## Teacher frame since 0.2.2

Use Warm for day and Graphite for night. Keep legacy palettes readable for
existing scenes and Room. The header, sidebars and dock share a continuous
background. The archive seam runs the full window height. Start the header
divider at that seam. Keep 14 px between the class picker row and the archive
scrollport, even while scrolling. Apply the inset and corner radius only to the teacher viewport.
Neither export nor Room should gain a frame. Keep open header menus above
the toolbar at every dock position. Reserve a 48 px labelled rail
for each folded panel. On hover and keyboard focus, highlight only the icon
and label together. Keep the full rail clickable. Folded tools and a folded sidebar on the same side
share a rail with independent targets. Keep the last previewed edge through
the centre and restore the previous scroll position on cancellation. See
`teacher-frame.css`, `archive-path.css`, `useToolbarDock.tsx` and `toolbar-motion.css`.

## Widget footer controls · 2026-12-28

Use `src/widgets/widget-actions.css` for bottom action rows in canvas widgets.
Centre 22 px icons in adjacent 48 px targets without a bar or button fill.
Provide a localized accessible name and tooltip for each action. Mark enabled
toggles with jade ink and a dot. Keep keyboard focus visible. On desktop
lift the hovered icon and its neighbours, leaving hit areas stationary.
Touch uses press feedback only. Skip motion when reduced motion is enabled.
Keep values, input labels, results and keypad legends readable. These rules
apply only to widget footers.

Keep Lucide strokes relative to the square 24-unit viewBox in the shared
`.canvas-widget-layer` rule (2 units as a percentage). Production minification
converts a bare `2` to `2px`. On macOS 26.2, WKWebView scales pixel lengths and
SVG stroke attributes twice under CSS zoom. Check the monitor arrow and muted
controls at 2.2× and 6× in the built app. Playwright WebKit can miss this issue.

Apply the same viewBox rule to zoomed audio and video players. Preserve
1.9 units for video buttons and audio actions, 2 for the remaining icons.
At high zoom, check that the seek arrows still surround an open space and
the three slider lines remain distinct in Safari.

## Teacher dialogs and popovers

Use [dialogs.css](../../prototypes/surface-shell-a-b/src/dialogs.css) for shared teacher
surfaces. Centred dialogs use 20 px corners, a 20 px heading, the dialog shadow
and a dimmed, softly blurred backdrop. Anchored popovers and menus use 16 px
corners and the soft shadow. Keep width, anchoring, scrolling and special content
in the feature stylesheet. Leave native system prompts and embedded content alone.

- Use `dialog-close` on a labelled close button. The 20 px glyph sits in a 48 px
  target with the shared circular hover and keyboard tint. Give focus to a useful
  control and return it to the opener on dismissal. Keep focus on the safe choice
  for destructive confirmations and on the editable field for text entry.
- Use the existing action rows or `dialog-action` for standalone actions. Secondary
  actions use the neutral surface. Use `is-primary` for the main action and
  `is-danger` for destructive confirmation. Keep links and menu entries quiet.
  Wrap actions when space runs out. Preserve disabled states and system focus colours.
- Check both themes with `npm run test:button-states` and `npm run test:ui-settings`
  from the shell directory. Include a small window and keyboard dismissal.

The text note editor shares its component with Room. Keep the classroom
editor in [room-view.css](../../prototypes/surface-shell-a-b/src/live/room-view.css)
with dark text and a dark caret on white paper in both themes. Room loads
its own stylesheet independently of the teacher dialogs.

## Shared neutral button states

Teacher and Room controls use `src/button-states.css`. Keep the hit area
independent of the painted hover surface. Teacher top bar, toolbar and
sidebar icon controls use a centred 32 px circle with 8% text colour.
Keyboard focus uses the same circle with stronger contrast. Keep at least
48 × 48 CSS pixels available for input. Selected teacher tools use jade
(`--success`) and retain the dock edge marker in normal and guided use.
Preserve ink tips and shape colours. Use a jade shadow for the shape icon. Keep semantic actions such as Send, destructive actions and canvas
handles distinct.

Archive and conversation entries retain their row shape. Use 5% text
colour for hover. In the archive, use a theme-accent path from subject through
series to lesson, ending in a stationary dot. Leave 3 px of clearance around
folder icon boxes along the active path. Fade the dot out before retracting
the path. Keep a text-weight cue and visible keyboard focus.
When a pointer crosses onto a separate add or restore button, clear the
parent hover immediately. A labelled action remains a single target.

Other neutral buttons use the internal `--button-hover-bg` surface for
pointer and keyboard. Keep focus visible inside the control. With forced system colours, use
an inset system highlight outline because background cues can disappear.
Keep toolbar masks visible in the parent button’s system text colour.
Check the toolbar, both sidebars and keyboard focus with `lesson-chat-shell.browser.mjs`
after building, and run `npm run test:button-states` for shared controls.

Selected material quick actions use `--on-accent` on `--accent`. Hover and keyboard focus change the background to `--accent-strong` while keeping the icon legible. Disabled actions keep their resting appearance on hover.

A selected pen width already has an inset accent border. Use a solid accent fill with the stroke and check mark in `--on-accent` for hover and keyboard focus so both states remain distinct from rest.

In a removal dialog, wrap long material names even when they have no spaces. The identifying suffix must remain readable without horizontal scrolling.
