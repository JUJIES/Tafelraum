# Display density for newly authored HTML

## Shared digital viewport

Every new digital embed uses `"displayDensity":"v1"` with one viewport.
Apply the same contract to any activity, independent of subject or type.
The [interactive starter](../../../docs/agent-examples/starter-interactive/index.html)
shows the structure. The explanation generator supplies it automatically.

```html
<body>
  <div data-tafelraum-surface>
    <main>…</main>
    <button>Start</button>
  </div>
</body>
```

Keep body unpadded. Put the complete visible UI inside the div, with
layout and spacing on its children. The host gives it a scrollable logical
viewport and handles zoom after movement. Never scale the surface again.
Use pixels or percentages for sizes inside the viewport. Never use viewport or
container units (vw, vh, dvh, cqw, etc.) there. Mac WebKit can resolve them
at half or double size under zoom. For viewport-relative lengths use
`calc(.04 * var(--tafelraum-height))` or `var(--tafelraum-width)`, with
fallbacks on the unscaled body for standalone preview:
`body { --tafelraum-width:100vw; --tafelraum-height:100dvh; }`.
Set logical sizes for inputs and buttons. Browser default widths can change
with density. Use stable font metrics. Check WebKit geometry and avoid
container units that count ancestor zoom twice.
Do not reset input, timers, media, animation or focus on a density change.
Keep controls outside passive paint layers. A canvas still needs its own
passive wrapper and redraw from the current model. The host compensates
nested paint automatically. Test hit targets and state at 1×, 2× and back.

## Paginated worksheets

For a new HTML sheet, identify details learners need to read at board zoom.
Use `"displayDensity":"v1"` for fixed A4 chart pages with labelled passive
SVG or canvas, including single HTML offers. Keep the chart inside a
fixed logical plot with a passive `data-tafelraum-paint` wrapper.
Reuse the full-page screen CSS and height tracking from the starter even
for SVG-only plots. Keep `data-tafelraum-page` on the scaled page itself. Canvas requires v1 and redraw from source.
The [chart starter](../../../docs/agent-examples/starter-chart/index.html)
draws a time series from the printable SVG path. A table exposes the values.
The print host removes scripts, so keep a static equivalent of canvas content
in the package. One passive layer contains
the unit, SVG axes and canvas. Use only the parts your activity needs.
A text or SVG layer alone needs no script or redraw callback.

Keep instructions, wrapping text, labels for fields and the fields themselves
in normal flow outside paint layers. Choose `"displayDensity":"native"`
when the content depends on reflow, automatic sizing or interactive SVG
and has no separate paint layer. Retain accessible text and reading order.
Keep the logical page and all hit targets unchanged.
Keep the document viewport, iframe and pointer coordinates unchanged.
For new fixed A4 chart sheets, use the complete chart starter including
its screen-only page scaling, inverse transform and height tracking.
Do not scale the passive plot twice. Keep fields outside passive layers.
Use `offsetHeight` for logical height. Transformed bounds can be halved in Mac WebKit.
Prefer unitless line heights on the scaled page. Inherited pixel line heights
can shrink in native WebKit. Compare actual field positions before and after zoom.
Choose stable font metrics at both densities and test actual wrapping.
The starter uses Arial with optical sizing off and integral screen geometry.
Check expanded textareas too. Dynamic layouts should keep selective
detail until the full-page checks below pass. Never send local resolution through Room state.

## Canvas

Always use a passive `data-tafelraum-paint` wrapper around a canvas.
Listen for pointers on the stable outer target and use its rectangle.
Keep CSS dimensions independent of the pixel buffer. Keep the scene,
including freehand paths, outside the bitmap. Integrate the following into
the existing renderer. Draw once at startup and repaint after edits and
Room state changes using the current factor. Avoid extra animation loops.

```html
<div id="target" data-tafelraum-interactive
     style="position:relative;width:360px;height:160px;overflow:clip">
  <div data-tafelraum-paint style="position:absolute;left:0;top:0;
       width:360px;height:160px;pointer-events:none">
    <canvas id="plot" width="360" height="160"
            style="display:block;width:360px;height:160px"></canvas>
  </div>
</div>
<script>
const plot = document.querySelector("#plot");
const ctx = plot.getContext("2d");
let density = 1;
window.tafelraumDisplay = {
  redraw(next) {
    density = next;
    plot.width = 360 * density;
    plot.height = 160 * density;
    ctx.setTransform(density, 0, 0, density, 0, 0);
    paintScene(); // redraw the current model in logical coordinates
  }
};
paintScene();
</script>
```

Supply the normal Room API for scripts. Mark only interactive drawing
surfaces. For responsive sizing, map pointer positions using the CSS rect
and logical dimensions. Bound large buffers and handle every canvas.
A resize clears pixels and context settings. Never reset answers or time.

## Passive text or graphic layer

For content that WebKit rasterizes during animation, isolate the visual
layer. The host applies screen-only zoom and inverse scale at 2×.
Set explicit width, font and line height on the layer itself. Keep
controls, pointer targets, transforms and geometry measurements outside.
Adapt the dimensions to the content and check clipping in print.

```html
<div style="position:relative;height:132px;overflow:clip">
  <div data-tafelraum-paint style="position:absolute;left:0;top:0;width:360px;
       pointer-events:none;font:600 30px/44px system-ui">2:30</div>
</div>
```

When a worksheet adds scripts, its `tafelraumLive` API owns all answer
fields. Share semantic answers only. Redrawing must leave them intact.
Compare 100%, 160%, 200% and back in teacher and Room. Check that the
drawing stays aligned with its axes and targets. Inspect a blank A4 print
after entering a test answer. Screen density styles must stay out of print. Verify
visible detail, scroll, values, click and drag coordinates. For canvas,
verify the buffer doubles, then returns to its initial size. The static
checker cannot establish redraw quality or detect every dynamic element.

## Worksheet zoom acceptance

For each new worksheet and solution, keep page geometry independent of
board zoom. Check the same material at 100%, above 100%, back below 100%
and again at the original scale (suggested range 50–200%). Compare at
the same logical page width after fonts and rendering have settled.
Verify line breaks, page count, table and field positions, scrolling and
hit targets. Type into a field before zooming and verify the value and
click position afterwards. Include the longest prompt and a page boundary
where applicable. Exercise teacher and Room separately when available.
Record missing target checks explicitly. A manifest check or a static
print preview alone cannot establish zoom stability.

If text reflows, check optical font sizing and table rounding before
changing layout. Never clip overflowing content to pass. Retain the A4
print checks. Do not force full-page rendering on legacy or unverified layouts.
