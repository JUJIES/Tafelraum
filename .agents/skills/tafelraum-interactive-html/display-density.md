# Display density for newly authored HTML

For a new HTML sheet, identify details learners need to read at board zoom.
Prefer `"displayDensity":"v1"` for self-contained, passive diagram labels,
SVG paths and fixed-size readouts. Canvas requires v1 and redraw from source.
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
Do not zoom the document, iframe, paper, interactive elements or pointer
coordinates. Never send local resolution through Room state.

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
