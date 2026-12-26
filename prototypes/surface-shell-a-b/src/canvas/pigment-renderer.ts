import { common, surfaceVertex, surfaceFragment, particleVertex, particleFragment } from "./pigment-shaders";
import type { ImageCoverRect } from "./image-cover";

const limit = 1280;
export const pigmentDuration = { cover: 720, reveal: 1320 };

// All covers in a window share one WebGL context and two programs. Only the
// clipped output is copied to each visible surface, with no CPU pixel readback.
function createRenderer() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = limit;
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false });
  if (!gl) return null;
  function program(vertex: string, fragment: string) {
    if (!gl) throw new Error("WebGL2 unavailable");
    const handle = gl.createProgram()!;
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, common + source);
      gl.compileShader(shader);
      gl.attachShader(handle, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(handle);
    if (!gl.getProgramParameter(handle, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(handle) ?? "Pigment");
    const loc = (name: string) => gl.getUniformLocation(handle, name);
    return { handle, res: loc("res"), region: loc("region"), phase: loc("phase"),
      rasterScale: loc("rasterScale"), count: loc("count"), pointScale: loc("pointScale"), scale: loc("scale"), progress: loc("p"), amp: loc("amp") };
  }
  const base = program(surfaceVertex, surfaceFragment);
  const particles = program(particleVertex, particleFragment);
  function texture() {
    if (!gl) return null;
    const value = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, value);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    for (const axis of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, axis, gl.CLAMP_TO_EDGE);
    return value;
  }
  return {
    texture,
    release(tex: WebGLTexture) { gl.deleteTexture(tex); },
    render(out: CanvasRenderingContext2D, input: HTMLCanvasElement, tex: WebGLTexture, refresh: boolean,
      rect: ImageCoverRect, progress: number, phase: number, targetPixels: number) {
      if (gl.isContextLost()) return false;
      const {width:w, height:h} = input;
      gl.viewport(0,0,w,h);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      if (refresh) {
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,input);
        gl.generateMipmap(gl.TEXTURE_2D);
      }
      // Run the simulation in material coordinates. Only the sampling
      // resolution and the length of the particle sequence change with zoom.
      const rasterScale = Math.max(w,h) / limit;
      // Track the current view even while the source texture is cached.
      // Otherwise detail would pop in batches at each texture refresh.
      const count = Math.ceil(targetPixels / (1.6*1.6));
      function bind(pass: typeof base) {
        if (!gl) return;
        gl.useProgram(pass.handle);
        gl.uniform2f(pass.res,w/rasterScale,h/rasterScale);
        gl.uniform1f(pass.rasterScale,rasterScale);
        gl.uniform1f(pass.count,count);
        gl.uniform1f(pass.pointScale,Math.sqrt(w*h / targetPixels));
        gl.uniform1f(pass.progress,progress);
        gl.uniform1f(pass.phase,phase);
        gl.uniform1f(pass.scale,Math.max(.18,Math.min(w,h)/(854*rasterScale)));
        gl.uniform1f(pass.amp,.85);
        const pad = (gap: number) => Math.min(1,Math.max(0,1-gap*10))*.55;
        gl.uniform4f(pass.region,pad(rect.x),pad(rect.y),pad(1-rect.x-rect.width),pad(1-rect.y-rect.height));
      }
      gl.disable(gl.BLEND);
      bind(base);
      gl.drawArrays(gl.TRIANGLES,0,3);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
      bind(particles);
      gl.drawArrays(gl.POINTS,0,count);
      out.drawImage(canvas,0,limit-h,w,h,0,0,w,h);
      return true;
    },
  };
}

let shared: ReturnType<typeof createRenderer> | undefined;
export type PigmentSource = {
  angle: number;
  rect: ImageCoverRect;
  videoId?: string;
  sceneKey?: string;
};

// Full crops can follow camera motion. Bound reuse so async decoding
// and ink on the static layer are still picked up during a long gesture.
const idleRefreshMs = 240;
const movingRefreshMs = 750;
const sources = new WeakMap<HTMLCanvasElement, {
  input: HTMLCanvasElement; tex: WebGLTexture; sampled: number; key: string; complete: boolean; viewport: string;
}>();

export function releasePigment(canvas: HTMLCanvasElement) {
  const cached = sources.get(canvas);
  if (cached) shared?.release(cached.tex);
  sources.delete(canvas);
}

export function paintPigment(out: CanvasRenderingContext2D, width: number, height: number,
  { angle, rect, videoId, sceneKey }: PigmentSource, progress: number, phase: number) {
  const el = out.canvas;
  // Keep the detail budget independent of neighbouring covers.
  const density = Math.max(1, Math.min(2, .5 + Math.max(width,height) / 640));
  const scale = Math.min(density,limit/Math.max(width,height),Math.sqrt(1093120/(width*height)));
  const w = Math.max(1,Math.round(width*scale)), h = Math.max(1,Math.round(height*scale));
  if (shared === undefined) shared = createRenderer();
  if (!shared) return false;
  let cached = sources.get(el);
  if (!cached) {
    const tex = shared.texture();
    if (!tex) return false;
    cached = {input:document.createElement("canvas"), tex, sampled:0, key:"", complete:false, viewport:""};
    sources.set(el,cached);
  }
  const {tex} = cached;
  let input = cached.input;
  const now = performance.now();
  // A complete crop can follow the camera without sampling the scene again.
  const key = [sceneKey,angle,rect.x,rect.y,rect.width,rect.height].join(",");
  const age = now-cached.sampled;
  const reusable = sceneKey && !videoId && cached.complete && cached.key === key;
  if (reusable && age < idleRefreshMs) {
    return shared.render(out,input,tex,false,rect,progress,phase,w*h);
  }
  const box = el.getBoundingClientRect();
  const root = el.closest(".canvas-engine, .live-view-canvas");
  if (!root || box.right < 0 || box.bottom < 0 || box.left > innerWidth || box.top > innerHeight) return false;
  const viewport = [box.left,box.top,box.width,box.height,innerWidth,innerHeight].join(",");
  const moving = cached.viewport !== viewport;
  if (!videoId && cached.key === key && !moving && age < idleRefreshMs) {
    return shared.render(out,input,tex,false,rect,progress,phase,w*h);
  }
  let ctx = input.getContext("2d")!;
  ctx.resetTransform();
  function resizeInput() {
    if (input.width!==w) input.width=w;
    if (input.height!==h) input.height=h;
    ctx.clearRect(0,0,w,h);
  }
  if (videoId) {
    resizeInput();
    cached.complete = false;
    const video = el.closest(".room-media")?.querySelector("video") ??
      root.querySelector<HTMLVideoElement>(`[data-canvas-element-id="${CSS.escape(videoId)}"] video`);
    if (!video?.videoWidth || video.readyState < 2) return false;
    const fullW=w/rect.width, fullH=h/rect.height;
    const fit=Math.min(fullW/video.videoWidth,fullH/video.videoHeight);
    const vw=fit*video.videoWidth, vh=fit*video.videoHeight;
    ctx.fillStyle="#090c11";
    ctx.fillRect(0,0,w,h);
    ctx.drawImage(video,(fullW-vw)/2-rect.x*fullW,(fullH-vh)/2-rect.y*fullH,vw,vh);
  } else {
    const source = root.querySelector<HTMLCanvasElement>("canvas.excalidraw__canvas.static");
    if (!source?.width || !source.height) return false;
    const bounds = source.getBoundingClientRect();
    const complete = box.left >= bounds.left && box.top >= bounds.top
      && box.right <= bounds.right && box.bottom <= bounds.bottom;
    // Keep pixels beyond the viewport for the diffusion kernel. While
    // clipped, composite only the visible area onto the last complete crop.
    if (reusable && moving && age < movingRefreshMs
      && (!complete || (w < input.width*1.6 && w > input.width*.65))) {
      cached.viewport = viewport;
      return shared.render(out,input,tex,false,rect,progress,phase,w*h);
    }
    if (complete || !reusable) {
      resizeInput();
      cached.complete = complete;
    } else if (!moving && (input.width !== w || input.height !== h)) {
      // Restore native detail after zoom settles, even if still clipped.
      const previous = input;
      input = cached.input = document.createElement("canvas");
      input.width = w;
      input.height = h;
      ctx = input.getContext("2d")!;
      ctx.drawImage(previous,0,0,w,h);
    }
    ctx.translate(input.width/2,input.height/2);
    ctx.scale(input.width/width,input.height/height);
    ctx.rotate(-angle);
    ctx.drawImage(source,bounds.left-box.left-box.width/2,bounds.top-box.top-box.height/2,bounds.width,bounds.height);
  }
  if (el.width!==input.width) el.width=input.width;
  if (el.height!==input.height) el.height=input.height;
  cached.viewport=viewport;
  cached.key=key;
  cached.sampled=now;
  return shared.render(out,input,tex,true,rect,progress,phase,w*h);
}
