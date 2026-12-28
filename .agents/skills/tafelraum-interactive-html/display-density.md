# Display density for newly authored HTML

Keep the native choice of format and layout. Once HTML is chosen, declare
`"displayDensity":"native"` for ordinary HTML, controls, images and SVG.
Use `"displayDensity":"v1"` for canvas or a separate rasterized display
layer. Both modes keep the logical page and all hit targets unchanged.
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

Check at 1×, zoomed in and back in both teacher and Room views. Verify
visible detail, scroll, values, click and drag coordinates. For canvas,
verify the buffer doubles, then returns to its initial size. The static
checker cannot establish redraw quality or detect every dynamic element.
