# Glücksrad · standalone study

The study now renders the shared product face from `src/widgets/wheel/`.
The comparison page remains separate. See the [widget brief](../../../docs/design/34_WHEEL_WIDGET_UI_BRIEF.md)
for persistence and Room behaviour in the app.

Can a teacher draw a name using only the centre button and identify
the exact result from a distance? Compare both instruments on the same board
with “Mit Timer”. Keep the real Balance shader, touch targets, type, button
row and sounds. Use fictitious entries only. Test short and long labels, light
and dark, WebGL fallback, reduced motion and a full round without repeats.
A classroom display still needs a physical test.

From the app folder run `node wheel-lab/build.mjs /absolute/path/wheel.html`.
The HTML file works offline. Entries and draws live in memory only. There
is no connection to class lists, the archive, Room or a release package.

Open the pencil control to edit one entry per line in place. Adding a name
keeps draws for unchanged names, matched by occurrence. Switching presets
begins a fresh round. When all slots are spent the centre button offers a
new round. Touching a segment or dragging the wheel never draws a name.

The V3 study keeps the uniform draw among eligible slots. The launch energy
is calculated for that slot before playback. The wheel coasts against bearing
friction and loads a spring at each stud. The last stud either
clears the tip or pushes the disk back. Positions are sampled from elapsed
time, including the tongue's damped return. Review both endings in video.
With sound enabled the wheel clicks on release and lands with a lower tap.

Run `node --experimental-strip-types wheel-lab/verify.mjs` with Node 22.18
to exercise both endings, final slot and tip clearance for 2–32 entries.

V4 subdivides sectors into odd numbers of equal intervals so that the
boundaries keep a brighter stud and the initial pointer sits between studs.
Eight entries yield 40 studs. Impacts use the audio clock with 75 ms of
lookahead, independent of the display frame rate.

V5 slows the last approach progressively, then releases the spring back
toward normal speed. The playback clock maps impact times and its inverse
maps animation frames. The free tongue vibrates in real time. The trajectory
check also verifies increasing final click intervals and release geometry.

V6 drives the existing Balance shader's drift from the middle layer of a
thin-gap viscous flow model. Both walls follow the unwrapped wheel position.
A 240 Hz step diffuses momentum across 12 intervals. Canvas highlights follow
local layer phases, while the glass lighting stays fixed. The model omits
secondary circulation and surface effects. The normal settle animation
completes the flow without an idle render loop. The check covers inertia,
frame independence and decay for both outcomes. No timer changes.

V7 reduces momentum diffusion from 0.52 to 0.095 in normalized gap units.
The winner appears on wheel stop. Liquid settles independently of the result
highlight until all layers drift below 0.005 rad/s. A new spin inherits flow.
Reset and reduced motion stop it. Verify the first half-second and repeat draws.

V8 replaces the rotating texture with a 768 × 25 periodic dye strip. A
semi-Lagrangian step at 60 Hz transports it relative to the mid-gap speed.
The wall slip drives a prescribed stream function with zero cross-wall flux.
The Balance shader lights the glass at a fixed angle. Canvas shades the
filtered dye inside the rim. This is a visual approximation, not a 3D solver.
Tests check internal changes in the co-moving frame and repeated draws.
References: [torus spin-up](https://www.cambridge.org/core/journals/journal-of-fluid-mechanics/article/abs/spinup-from-rest-of-a-fluidfilled-torus/7182BB8DD933076E7E1FD73B10A15B58)
and [GPU Gems, chapter 38](https://developer.nvidia.com/gpugems/gpugems/part-vi-beyond-triangles/chapter-38-fast-fluid-dynamics-simulation-gpu).

V9 uses WebGL2 R32F ping-pong targets with linear filtering for dye transport.
The 13 radial velocity samples and the clock stay on the CPU. The film shader
composites the field over the existing Balance shader. If float rendering
or filtering is unavailable, the V8 CPU field remains available. Without
WebGL2 the existing CSS ring is static. Inspect canvas[data-flow] and hidden.
After settling, only the film drifts (30 Hz GPU, 12 Hz CPU). Hide the
instrument or enable reduced motion to pause ambient updates.

Local V8/V9 comparison on Apple M4, headless Chrome with ANGLE Metal,
1280 × 840, eight synthetic slots, same selected slot and motion settings.
Two runs per version, 310 frames each, 60 fps. Mean animation callback
time was 5.27/0.24 ms. Separate EXT_disjoint_timer_query_webgl2 run,
summing time per WebGL draw, measured 0.32/0.91 ms per frame. GPU queries
exclude browser compositing and canvas copies, and carry per-query overhead.
Compare first six ring captures at 0, 24, 66, 136, 250 and 316 frames
at fixed 60 Hz. Do not expect matching pixels after ambient motion begins.

V10 presents the WebGL canvas directly. Rotate the static sector and peg
layer independently of the upright labels and latch. Attenuate repeated
peg highlights at high speeds to reduce temporal aliasing. SpinClock caps
simulation steps and spreads small frame delays over subsequent frames.
Timing tests inject missed frames and a 150 ms pause at 30–120 Hz.
The historical V10 measurement build reported callback intervals. The shared
product face has no instrumentation overlay.
V9 measurements above do not describe V10. Embedded browser review pending.

V11 caches the static Balance layer in a full-resolution RGBA8 target
(~1.34 MiB) until theme or glint changes. The film pass uses texelFetch and
source-over composition. Keep the cache key in sync if new material uniforms
become dynamic. The flow sampler now looks up only angle by binary search.
V10 comparison on M4, native offscreen GL 4.1 Metal with desktop GLSL
preamble, 48 ring frames, max difference 1/255 per channel. Six alternating
240-frame batches per version, synchronized after each frame, median 1.06 ms
vs 0.60 ms for static-light ring composition only. Excludes dye transport,
SVG, browser compositing and presentation. Embedded browser validation pending.

V12 targets motion continuity. SpinClock rejects one high and low interval
from the latest eight and uses a bounded timing correction. The dye stays
at 60 Hz. RG32F stores current and previous concentrations, sampled between
steps at display time only. The interpolated image never feeds back into the
next step. Cost over V11 is ~150 KiB for the two textures and up to one dye
step of visual latency. The winner glint now eases in for 110 ms and fades
for 600 ms. Test alternating frame intervals as well as occasional stalls.
M4 native offscreen check, 240 reference renders with fraction=1, max
channel error 1/255 against V11. This does not measure browser FPS.
