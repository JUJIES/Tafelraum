import { rig } from "./roller-motion";
import { rollerColors, rollerFabrics, type RollerFinish } from "./roller-material";
import type { ImageCoverEdge } from "./image-cover";
import "./roller.css";

// Local elastic feedback belongs to the mounted visual, never the saved bounds.
export const rollerSurfaces = new WeakMap<object, Map<string, HTMLElement>>();

function weave(rgb: number[], pitch: number) {
  const c = document.createElement("canvas"),
    n = (c.width = c.height = 360),
    ctx = c.getContext("2d")!,
    im = ctx.createImageData(n, n);
  let seed = 812;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5;
  const threads = () => Array.from({ length: n / pitch }, () => rand() * 14),
    u = threads(),
    v = threads();
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const a = Math.floor(x / pitch),
        b = Math.floor(y / pitch),
        over = (a + b) % 2;
      const curve = (t: number) => Math.sin((Math.PI * ((t % pitch) + 0.5)) / pitch);
      const f =
        (over ? u[a] : v[b]) +
        rand() * 12 +
        26 * ((over ? curve(x) : curve(y)) - 0.64) +
        5 * (curve(x) + curve(y) - 1.28);
      let k = (y * n + x) * 4;
      for (let j = 0; j < 3; j++) im.data[k++] = rgb[j] + f;
      im.data[k] = 255;
    }
  ctx.putImageData(im, 0, 0);
  return c;
}

function makePattern({ color, fabric }: RollerFinish) {
  const { pitch, thickness } = rollerFabrics[fabric];
  const base = rollerColors[color];
  const rgb = base
    .slice(1)
    .match(/../g)!
    .map((x) => parseInt(x, 16));
  const tile = pitch ? weave(rgb, pitch) : null;
  return {
    tile,
    thickness,
    color: base,
    trim: "rgb(" + rgb.map((c) => Math.round(c * 0.6)).join(",") + ")",
    bg: tile ? "url(" + tile.toDataURL() + ")" : "none",
  };
}
const patterns = new Map<number, ReturnType<typeof makePattern>>();
export function pattern(finish: RollerFinish) {
  const key = finish.color * rollerFabrics.length + finish.fabric;
  if (!patterns.has(key)) patterns.set(key, makePattern(finish));
  return patterns.get(key)!;
}

const angles = Float64Array.from({ length: 72 }, (_, row) => Math.asin((2 * (row + 0.5)) / 72 - 1));

// The carrier moves a single woven sheet. Only the narrow cylinder needs repainting.
export function createRoller(parent: HTMLElement) {
  function child(container: HTMLElement, name: string) {
    const node = document.createElement("div");
    node.className = "roller-" + name;
    container.append(node);
    return node;
  }
  const body = child(parent, "body");
  const drape = child(child(body, "window"), "drape");
  const fabric = child(drape, "fabric");
  child(drape, "light");
  const rail = child(body, "hem");
  const rod = child(body, "rod"),
    winding = child(rod, "winding");
  const band = document.createElement("canvas");
  winding.append(band);
  rod.append(document.createElement("b"), document.createElement("b"));
  const ctx = band.getContext("2d");
  let idle: ReturnType<typeof setTimeout> | undefined;
  const rest = () => body.classList.remove("is-rolling");
  let signature = "",
    previous = -1;
  return (width: number, height: number, edge: ImageCoverEdge, length: number, finish: RollerFinish) => {
    const { across, span, hardware, radius, axle, turn } = rig(width, height, edge);
    const material = pattern(finish);
    const key = [width, height, edge, finish.color, finish.fabric].join("/");
    if (signature !== key) {
      signature = key;
      previous = -1;
      Object.assign(body.style, {
        width: across + "px",
        height: span + "px",
        transform: "translate(-50%,-50%) rotate(" + turn + "rad)",
      });
      body.style.setProperty("--hardware", String(hardware));
      body.style.setProperty("--axle", axle + "px");
      body.style.setProperty("--cloth", material.color);
      body.style.setProperty("--trim", material.trim);
      drape.style.backgroundColor = material.color;
      fabric.style.backgroundImage = material.bg;
      drape.classList.toggle("flat", !material.tile);
      band.width = Math.min(4096, Math.round((across + 4) * 2));
      band.height = angles.length;
    }
    if (length === previous) return;
    if (previous >= 0 || (length > 0 && length < span)) {
      body.classList.add("is-rolling");
      clearTimeout(idle);
      idle = setTimeout(rest, 180);
    }
    previous = length;
    drape.style.transform = "translateY(" + (length - span) + "px)";
    rail.style.transform = "translateY(" + length + "px)";
    drape.classList.toggle("short", length < span * 0.04);
    const r = radius(span - length, material.thickness);
    winding.style.transform = "translateY(-50%) scaleY(" + r / 10 + ")";
    if (!ctx) return;
    if (!material.tile) {
      ctx.clearRect(0, 0, band.width, band.height);
      return;
    }
    const strip = windingStrip(material.tile, band.width, finish);
    // Neighbouring cylinder rows often sample the same texel. Draw a
    // repeated row in one pass without blending into the adjacent thread.
    ctx.imageSmoothingEnabled = false;
    let first = 0;
    let source = Math.round(2 * (r * angles[0] - length));
    for (let row = 1; row <= angles.length; row++) {
      const next = row === angles.length ? NaN : Math.round(2 * (r * angles[row] - length));
      if (next === source) continue;
      ctx.drawImage(strip, 0, ((source % 360) + 360) % 360, band.width, 1, 0, first, band.width, row-first);
      source = next;
      first = row;
    }
  };
}

// Do not evict each other's textures when neighbouring rolls differ in width.
// Keep the least recently used strip first and cap RGBA source pixels per window.
const strips = new Map<string, HTMLCanvasElement>();
const pixelBudget = 4 * 1024 * 1024;
let stripPixels = 0;
function windingStrip(tile: HTMLCanvasElement, width: number, finish: RollerFinish) {
  const key = [finish.fabric, finish.color, width].join("/");
  const cached = strips.get(key);
  if (cached) {
    strips.delete(key);
    strips.set(key, cached);
    return cached;
  }
  const strip = document.createElement("canvas");
  strip.width = width;
  strip.height = 360;
  const paint = strip.getContext("2d")!;
  for (let x = ((width / 2 - 180) % 360) - 360; x < width; x += 360) paint.drawImage(tile, x, 0);
  for (const x of [13, width - 16]) {
    paint.fillStyle = "#160b0429";
    paint.fillRect(x - 2, 0, 5, 360);
    paint.fillStyle = "#fff4d9a8";
    for (let y = 0; y < 360; y += 18) paint.fillRect(x, y, 2, 11);
  }
  stripPixels += strip.width * strip.height;
  for (const [id, old] of strips) {
    if (stripPixels <= pixelBudget) break;
    strips.delete(id);
    stripPixels -= old.width * old.height;
  }
  strips.set(key, strip);
  return strip;
}
