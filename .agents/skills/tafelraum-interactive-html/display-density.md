# Display and zoom

Use native HTML and SVG by default. Tafelraum keeps the logical viewport
independent of board zoom. Leave the manifest density unset for these
materials. The optional value `native` remains valid. Existing v1 materials
can retain their surface and redraw logic. Keep controls, scrollable fields
and labels in normal flow. Do not copy legacy whole-page scaling into new
materials.

## Canvas

For a bitmap canvas declare `"displayDensity":"v1"` and use a passive `data-tafelraum-paint` wrapper around a canvas.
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
