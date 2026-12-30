import fragment from './timer-jade.frag?raw';

// Discrete buffers avoid reallocating on every zoom step. The rings use
// a 300 × 292 design grid even when the wheel displays it at a larger size.
export function jadeDensity(scale: number) {
  return Math.min(4, Math.max(2, Math.ceil(scale * window.devicePixelRatio)));
}

// Balance is a visual constant, never part of a lesson or a Room command.
export const balance = {
  duration: 860, spring: .36, inertia: .54, fluid: .65,
  halfWidth: 7, gloss: .72, shadow: .48, glow: .42,
};

const vertex = `#version 300 es
void main(){
  vec2 p=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.);
  gl_Position=vec4(p,0.,1.);
}`;

type Frame = {
  light: boolean; phase: number; motion: number; selection: number; remaining: number;
  time: number; drift: number; flash: number; intro: number; glint: number;
  x: number; y: number; intensity: number; warmth: number; beat: number;
};

// A single drawing buffer per document. Each visible dial keeps its last
// frame in a 2D canvas, so adding a widget never evicts another GL context.
function createPainter() {
  const surface = document.createElement('canvas');
  surface.width = 600;
  surface.height = 584;
  const gl = surface.getContext('webgl2', { antialias: false, premultipliedAlpha: false });
  if (!gl) return null;
  const program = gl.createProgram();
  if (!program) return null;
  for (const [kind, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const shader = gl.createShader(kind);
    if (!shader) return null;
    gl.shaderSource(shader, source.trim());
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.warn('Timer shader', gl.getProgramInfoLog(program));
    gl.deleteProgram(program);
    return null;
  }
  gl.useProgram(program);
  const location = (key: string) => gl.getUniformLocation(program, key);
  const scalars = ['time','selection','remaining','motion','flash','intro'] as const;
  const uniforms = scalars.map(key => [key, location(key)] as const);
  const light = location('light'), touch = location('touch'), cue = location('cue'), response = location('response');
  gl.uniform4f(location('material'), balance.halfWidth, balance.gloss, balance.shadow, balance.glow);
  const pixelDensity = location('density');
  return (ctx: CanvasRenderingContext2D, density: number, frame: Frame) => {
    if (gl.isContextLost()) return false;
    const width = 300 * density, height = 292 * density;
    // Keep the shared buffer large enough for mixed-size timers without
    // reallocating between draws. WebGL's origin is at the bottom left.
    if (surface.width < width) {
      surface.width = width;
      surface.height = height;
    }
    if (ctx.canvas.width !== width) {
      ctx.canvas.width = width;
      ctx.canvas.height = height;
    }
    gl.viewport(0, 0, width, height);
    gl.uniform1f(pixelDensity, density);
    gl.uniform1i(light, Number(frame.light));
    for (const [key, uniform] of uniforms) gl.uniform1f(uniform, frame[key]);
    gl.uniform4f(response, frame.phase, balance.spring, frame.drift, balance.fluid);
    gl.uniform3f(touch, frame.x, frame.y, frame.intensity);
    gl.uniform3f(cue, frame.warmth, frame.beat, frame.glint);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    ctx.globalCompositeOperation = 'copy';
    ctx.drawImage(surface, 0, surface.height - height, width, height, 0, 0, width, height);
    return true;
  };
}

let painter: ReturnType<typeof createPainter> | undefined;
export function paintJade(ctx: CanvasRenderingContext2D, density: number, frame: Frame) {
  if (painter === undefined) painter = createPainter();
  return painter?.(ctx, density, frame) ?? false;
}
