# Public lesson preview

The root and `/?lesson=kondensation` open **Das Glas mit Eiswürfeln** in German. Use [the English link](https://tafelraum-demo.jujies.app/?lesson=condensation) for **The glass of ice water**. Each tab starts with one language and its own catalogue. The static build uses the desktop welcome seed for the two prompts, the four-step presentation, the blank worksheet and the answer PDF. The presentation starts at step one. Clip 1 shares the worksheet. The PDF stays in the material tray and is linked from the [English guide](condensation.html) and [German guide](kondensation.html). On narrow portrait screens the worksheet sits below the presentation.

Open the assistant on the right to read the same three exchanges as in the welcome tour. Both use `welcome-chat.ts`. Only the guided player adds a simulated composer. The hosted version resolves material references against the current sample and never connects to a chat service. Reload to reset the lesson.

Run `node preview/build.mjs`, then `node preview/serve.mjs output/public-preview 5987`. Run `node preview/check.mjs` for the static routes and `node preview/check-condensation.mjs` for Chromium and WebKit. The static build excludes the desktop tour and host services. `/guide.html` remains a German alias. The English lesson uses distinct material URLs so both languages work at once, including in Room.

The existing memory-only persistence and read-only static route service remain the boundary. No archive server is exposed. Teacher and Room share live worksheet inputs; separate tabs and reloads start clean. External video frames are blocked. Legacy lesson query links open the current example rather than an empty board.

Deploy dist/, routes.json and serve.mjs to the dedicated static preview service. Keep the previous release directory for rollback and verify the HTTPS origin. This is separate from desktop releases and update channels.

### High-zoom rendering

Rectangular shapes reuse the native CSS box-shadow rendering path already used by image materials. This avoids Safari rasterising a large SVG SourceAlpha even when the filter is clipped. Ellipse and diamond shadows retain viewport-bounded SVG filters and bounded SVG viewports. The 48px screen-space margin covers the existing blur and offset; rotated viewport corners are mapped into each shape's local SVG coordinates. Offscreen shadows allocate no filter. This preserves the shadow, scene data and exports while avoiding zoom-dependent filter bitmaps several times larger than the object.

Run node preview/check-zoom.mjs [ORIGIN] for a repeatable WebKit/Chromium zoom sequence at Retina density. It reports frame timing and verifies bounded filter regions. Timings depend on hardware; initial frames may still be slower. Geometry coverage is tested in src/canvas/shape-shadow-region.test.ts.
