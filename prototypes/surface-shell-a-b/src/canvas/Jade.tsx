import { createRoller, rollerSurfaces } from "./roller-render";
import { recallImageCover } from "./image-cover";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { CoverSweepGeometry } from "./cover-sweep-geometry";
import type { ImageCoverEdge } from "./image-cover";
type Anchor = ReturnType<typeof jadeAnchor>;
import { jadeAnchor } from "./jade-anchor";
export { jadeAnchor };
import { useLayoutEffect, useRef } from "react";
import { sceneCoordsToViewportCoords } from "@excalidraw/excalidraw";
import { coverPolygonBounds, coverSweepPath } from "./cover-sweep-geometry";
import shader from "./jade.frag?raw";
import "./jade.css";

// One pair of lighting plates per window. Resizing changes the aperture only.
function plates() {
  const c = document.createElement("canvas");
  c.width = 640;
  c.height = 384;
  const gl = c.getContext("webgl2", { antialias: false, depth: false, preserveDrawingBuffer: true });
  if (!gl) return [];
  const program = gl.createProgram()!;
  for (const [type, src] of [
    [
      gl.VERTEX_SHADER,
      "#version 300 es\nvoid main(){gl_Position=vec4(float((gl_VertexID<<1)&2)*2.-1.,float(gl_VertexID&2)*2.-1.,0.,1.);}",
    ],
    [gl.FRAGMENT_SHADER, shader],
  ] as const) {
    const sh = gl.createShader(type)!;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    gl.attachShader(program, sh);
    gl.deleteShader(sh);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return [];
  gl.useProgram(program);
  gl.uniform2f(gl.getUniformLocation(program, "size"), c.width, c.height);
  gl.uniform1f(gl.getUniformLocation(program, "scale"), 1.5);
  const images = [0, 1].map((n) => {
    gl.uniform1f(gl.getUniformLocation(program, "drift"), n);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return "url(" + c.toDataURL("image/png") + ")";
  });
  gl.getExtension("WEBGL_lose_context")?.loseContext();
  return images;
}
let cached: string[] | undefined;
export function decorate(el: HTMLElement) {
  if (!cached) {
    cached = plates();
    if (cached.length) {
      const style = document.createElement("style");
      style.textContent = ".jade-pane{background-image:" + cached[0] + "}.jade-light{background-image:" + cached[1] + "}";
      document.head.append(style);
    }
  }
  const pane = document.createElement("div");
  pane.className = "jade-pane";
  const shine = document.createElement("div");
  shine.className = "jade-light";
  pane.append(shine);
  el.append(pane);
  return pane;
}
export function JadeSweep({
  geometry,
  direction,
  mode,
  anchor,
  scale,
}: {
  geometry: CoverSweepGeometry;
  direction: ImageCoverEdge;
  mode: "cover" | "reveal";
  anchor: Anchor;
  scale: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!,
      pane = decorate(el);
    if (anchor) position(pane, anchor);
    contour(el, geometry, anchor, scale);
    return () => pane.remove();
  }, [anchor, geometry, scale]);
  return (
    <div
      className={"cover-sweep is-" + mode + " from-" + direction}
      style={{ position: "relative", "--cover-sweep-pad-x": "0px", "--cover-sweep-pad-y": "0px" } as React.CSSProperties}
    >
      <div
        className="jade-mask"
        ref={ref}
        style={{
          width: geometry.width,
          height: geometry.height,
          clipPath: 'path("' + coverSweepPath(geometry) + '")',
          transformOrigin: "0 0",
          transform: "scale(" + scale + ")",
        }}
      />
    </div>
  );
}
const ns = "http://www.w3.org/2000/svg";
let serial = 0;
function finishEdge(el: HTMLElement, path: string, zoom: number, w: number, h: number) {
  let rim = el.querySelector("svg");
  if (!rim) {
    const id = "jade-edge-" + ++serial;
    rim = document.createElementNS(ns, "svg");
    rim.classList.add("jade-edge");
    rim.setAttribute("aria-hidden", "true");
    rim.innerHTML =
      '<defs><linearGradient id="' +
      id +
      '" x1="0%" y1="0%" x2="42%" y2="100%"><stop stop-color="#bfffe9"/><stop offset=".34" stop-color="#79e8c7"/><stop offset=".7" stop-color="#54d0ac"/><stop offset="1" stop-color="#8ef0d2"/></linearGradient></defs>';
    for (const [width, opacity] of [
      [10, 0.052],
      [6, 0.09],
      [3.6, 0.15],
      [2.25, 0.78],
    ]) {
      const line = document.createElementNS(ns, "path");
      line.setAttribute("fill", "none");
      line.setAttribute("stroke", "url(#" + id + ")");
      line.setAttribute("stroke-linejoin", "round");
      line.setAttribute("opacity", String(opacity));
      line.dataset.weight = String(width);
      rim.append(line);
    }
    el.append(rim);
  }
  const factor = Math.min(1.7, Math.max(0.7, 1 / Math.pow(zoom, 0.75))) * Math.min(1, 0.75 + Math.min(w, h) / 320);
  const key = path + "|" + factor;
  if (rim.dataset.version !== key) {
    rim.dataset.version = key;
    for (const line of rim.querySelectorAll("path")) {
      line.setAttribute("d", path);
      line.setAttribute("stroke-width", String(factor * Number(line.dataset.weight)));
    }
  }
}
// The native partial polygon includes both sampled arc vertices and straight
// aperture edges. Draw only the curved segments as arcs, keeping all cuts straight.
function ovalSection(geometry: Extract<CoverSweepGeometry, { type: "polygon" }>, a: Anchor) {
  const pts = geometry.points.slice(0, -1);
  const rx = a.width / 2 + 0.5,
    ry = a.height / 2 + 0.5;
  let path = "M " + pts[0].join(" ");
  for (let i = 0; i < pts.length; i++) {
    const [x, y] = pts[i],
      [u, v] = pts[(i + 1) % pts.length];
    if (Math.abs(x - u) < 0.00001 || Math.abs(y - v) < 0.00001) path += " L " + u + " " + v;
    else path += " A " + rx + " " + ry + " 0 0 1 " + u + " " + v;
  }
  return path + " Z";
}
function contour(el: HTMLElement, geometry: CoverSweepGeometry, a: Anchor, zoom: number) {
  const { width: w, height: h } = geometry;
  const shape = a?.shape;
  const curved = shape === "ellipse" || shape === "diamond";
  el.classList.toggle("shaped", curved);
  // Follow the true outer curve and keep the straight inner cut in object space.
  // A subpixel overdraw hides the independently antialiased edge of the native backup.
  const pad = Math.min(1.6, 0.72 / zoom);
  const path =
    !a?.full && shape === "ellipse" && geometry.type === "polygon"
      ? ovalSection(geometry, a)
      : coverSweepPath(a?.full && curved ? { ...geometry, type: shape, roundness: null } : geometry);
  const simple = !curved && geometry.type === "rectangle" && !geometry.roundness && (w < 120 || h < 130);
  el.classList.toggle("simple", simple);
  if (simple) {
    el.style.clipPath = "none";
    el.querySelector("svg")?.remove();
    const thickness = Math.min(1.7, Math.max(0.7, 1 / Math.pow(zoom, 0.75))) * Math.min(1, 0.75 + Math.min(w, h) / 320);
    el.style.setProperty("--rim", thickness + "px");
  } else {
    el.style.clipPath = 'path("' + path + '")';
    finishEdge(el, path, zoom, w, h);
  }
  const over =
    pad +
    (!a?.full && curved ? 0.65 : 0) +
    (a?.full && shape === "diamond" ? a.outset : 0) +
    (geometry.strokeWidth ?? 0) / 2;
  el.style.scale = "";
  if (over) {
    if (el.closest(".jade-layer")) el.style.transform += " scale(" + (1 + (2 * over) / w) + "," + (1 + (2 * over) / h) + ")";
    else
      el.style.transform =
        "translate(" +
        -over * zoom +
        "px," +
        -over * zoom +
        "px) scale(" +
        zoom * (1 + (2 * over) / w) +
        "," +
        zoom * (1 + (2 * over) / h) +
        ")";
  }
}
// Use a steady visual variant, independent of geometry, zoom and creation order.
// Both views get the same phase even when the room connects later.
function position(pane: HTMLElement, a: Anchor) {
  Object.assign(pane.style, { left: a.left + "px", top: a.top + "px", width: a.width + "px", height: a.height + "px" });
  const small = a.height < 130 || a.width < 120;
  const key = a.variant + "-" + small;
  if (pane.dataset.variant === key) return;
  pane.dataset.variant = key;
  pane.classList.toggle("compact", small);
  let step = a.variant ?? 1;
  const sample = () => {
    step = (Math.imul(step, 1664525) + 1013904223) >>> 0;
    return step / 4294967296;
  };
  const x = 8 + 84 * sample(),
    y = 9 + 82 * sample();
  const mirror = sample() > 0.5 ? -1 : 1;
  const size = small ? 187 : 188;
  pane.style.backgroundSize = size + sample() * 26 + "% " + (size + sample() * 21) + "%";
  pane.style.backgroundPosition = x + "% " + y + "%";
  pane.style.transform = small ? "none" : "scale(" + mirror + "," + (sample() > 0.5 ? -1 : 1) + ")";
  const light = pane.firstElementChild as HTMLElement;
  const seconds = (small ? 24 : 19) + sample() * 12;
  const offset = sample() * seconds;
  const now = (performance.timeOrigin + Number(document.timeline.currentTime ?? performance.now())) / 1000;
  light.style.animationDuration = seconds + "s";
  light.style.animationDelay = -((now + offset) % seconds) + "s";
  light.style.animationDirection = sample() > 0.5 ? "normal" : "reverse";
}
export function JadeLayer({
  api,
  projected,
  reveal,
}: {
  api: ExcalidrawImperativeAPI;
  projected?: Record<string, Anchor>;
  reveal?: boolean;
}) {
  const root = useRef<HTMLDivElement>(null);
  const model = useRef({ projected, reveal });
  const refresh = useRef<() => void>(() => {});
  useLayoutEffect(() => {
    model.current = { projected, reveal };
    refresh.current();
  }, [projected, reveal]);
  useLayoutEffect(() => {
    const layer = root.current!,
      nodes = new Map<string, HTMLElement>();
    if (!projected) rollerSurfaces.set(api,nodes);
    const rollers = new Map<string, ReturnType<typeof createRoller>>();
    const observer = new IntersectionObserver((entries) =>
      entries.forEach((e) => e.target.classList.toggle("offstage", !e.isIntersecting)),
    );
    const layout = new Map<string, { view: string; version: number; target?: number }>();
    function render() {
      const { projected, reveal } = model.current;
      const scene = api.getSceneElements();
      // Empty boards and ordinary ink need neither layout nor a scene index.
      // Keep the removal pass for the last cover (including its reveal).
      if (!nodes.size && !scene.some(e => !e.isDeleted && e.opacity !== 0
        && (projected ? projected[e.id] : e.customData?.role === "image-cover" || e.customData?.roller === 1 || recallImageCover(e)?.roller))) return;
      const state = api.getAppState(), z = state.zoom.value;
      const seen = new Set<string>();
      // Like CoverTool, the mask occupies the same inset as the engine.
      // During a slide the DOM can already describe a later animation frame.
      const view = [state.scrollX, state.scrollY, z].join("/");
      const indexed = projected ? null : new Map<string, ExcalidrawElement>();
      if (indexed) for (const e of scene) indexed.set(e.id, e);
      for (const e of scene) {
        if (e.isDeleted || e.opacity === 0) continue;
        let a = projected?.[e.id];
        const memory = !projected ? recallImageCover(e) : null;
        const tab = !projected && e.customData?.role === "free-tab" && e.customData.roller === 1;
        const open = !!memory?.roller || tab;
        const roller = projected ? a?.roller : e.customData?.roller === 1 && e.customData.role === "image-cover";
        if (roller || open) {
          const anchor = projected
            ? a
            : roller || tab
              ? jadeAnchor(e, scene, indexed?.get(e.customData?.imageId))
              : undefined;
          const edge = memory?.edge ?? anchor?.direction;
          const finish = memory?.finish ?? anchor?.finish;
          if (!edge || !finish) continue;
          const width = anchor?.width ?? e.width,
            height = anchor?.height ?? e.height;
          // A new projected anchor can arrive one paint before the matching
          // native rectangle. Derive the mount from the displayed edge.
          const clipped = anchor?.clippedLength !== undefined;
          const polygon = clipped && e.type === "line" ? coverPolygonBounds(e.points) : null;
          const dx =
            clipped || tab
              ? anchor!.left + (width - e.width) / 2
              : ((width - e.width) / 2) * (edge === "right" ? -1 : 1);
          const dy =
            clipped || tab
              ? anchor!.top + (height - e.height) / 2
              : ((height - e.height) / 2) * (edge === "bottom" ? -1 : 1);
          const centre = sceneCoordsToViewportCoords(
            {
              sceneX: e.x + (polygon?.x ?? 0) + e.width / 2 + dx * Math.cos(e.angle) - dy * Math.sin(e.angle),
              sceneY: e.y + (polygon?.y ?? 0) + e.height / 2 + dx * Math.sin(e.angle) + dy * Math.cos(e.angle),
            },
            state,
          );
          const id = "roller:" + (projected || open || anchor?.free ? e.id : e.customData?.imageId);
          seen.add(id);
          let node = nodes.get(id);
          if (!node) {
            node = document.createElement("div");
            nodes.set(id, node);
            rollers.set(id, createRoller(node));
            layer.append(node);
          }
          if (clipped) {
            // Clip the original moving sheet. The edge of the material is not a new axle.
            const corners = polygon?.points ?? [
              [0, 0],
              [e.width, 0],
              [e.width, e.height],
              [0, e.height],
            ];
            node.style.clipPath =
              "polygon(" + corners.map(([x, y]) => x - anchor!.left + "px " + (y - anchor!.top) + "px").join(",") + ")";
          } else node.style.clipPath = "";
          if (anchor?.free) node.style.zIndex = "2";
          const kind = open
            ? "roller-open"
            : "jade-mask roller-cloth" + (projected && anchor?.free ? " room-free-roller" : "");
          if (node.className !== kind) node.className = kind;
          if (node.dataset.direction !== edge) node.dataset.direction = edge;
          Object.assign(node.style, {
            position: "absolute",
            left: "0",
            top: "0",
            width: width + "px",
            height: height + "px",
            transform:
              "translate(" +
              (centre.x - state.offsetLeft) +
              "px," +
              (centre.y - state.offsetTop) +
              "px) translate(-50%,-50%) rotate(" +
              e.angle +
              "rad) scale(" +
              z +
              ")",
          });
          rollers.get(id)!(
            width,
            height,
            edge,
            open ? 0 : (anchor?.clippedLength ?? (edge === "left" || edge === "right" ? e.width : e.height)),
            finish,
          );
          continue;
        }
        if (!projected) {
          if (e.customData?.role !== "image-cover") continue;
          const target = indexed?.get(e.customData.imageId);
          const last = layout.get(e.id);
          if (last && last.view === view && last.version === e.versionNonce && last.target === target?.versionNonce) {
            seen.add(e.id);
            continue;
          }
          layout.set(e.id, { view, version: e.versionNonce, target: target?.versionNonce });
          a = jadeAnchor(e, scene, target);
        }
        if (!a) continue;
        seen.add(e.id);
        const poly = e.type === "line" ? coverPolygonBounds(e.points) : null;
        const geometry: CoverSweepGeometry = poly
          ? {
              type: "polygon",
              points: poly.points,
              width: e.width,
              height: e.height,
              strokeWidth: e.strokeWidth,
              roundness: null,
            }
          : {
              type: e.type === "diamond" || e.type === "ellipse" ? e.type : "rectangle",
              width: e.width,
              height: e.height,
              roundness: e.roundness,
              strokeWidth: e.strokeWidth,
            };
        const point = sceneCoordsToViewportCoords(
          { sceneX: e.x + (poly?.x ?? 0) + e.width / 2, sceneY: e.y + (poly?.y ?? 0) + e.height / 2 },
          state,
        );
        let el = nodes.get(e.id);
        if (!el) {
          el = document.createElement("div");
          el.className = "jade-mask";
          if (a.free) el.style.zIndex = "2";
          if (projected && a.free) el.style.pointerEvents = "auto";
          nodes.set(e.id, el);
          decorate(el);
          layer.append(el);
          observer.observe(el);
        }
        if (el.style.translate !== undefined) {
          const x = point.x - state.offsetLeft, y = point.y - state.offsetTop;
          const key = x + "," + y;
          if (el.dataset.xy !== key) {
            el.style.translate = x + "px " + y + "px";
            el.dataset.xy = key;
          }
        }
        const signature = [
          e.type === "line" ? (projected && a.free ? e.points.join(";") : e.version) : 0,
          e.width,
          e.height,
          e.angle,
          z,
          e.strokeWidth,
          e.roundness?.value,
          a.variant,
          a.shape,
          a.full,
          a.direction,
          a.left,
          a.top,
          a.width,
          a.height,
        ].join("/");
        if (el.dataset.geometry === signature) continue;
        el.dataset.geometry = signature;
        const transform = "translate(-50%,-50%) rotate(" + e.angle + "rad) scale(" + z + ")";
        Object.assign(el.style, { left: "0", top: "0", width: e.width + "px", height: e.height + "px", transform });
        contour(el, geometry, a, z);
        position(el.firstElementChild as HTMLElement, a);
        el.dataset.direction = a.direction;
      }
      for (const [id, el] of nodes)
        if (!seen.has(id)) {
          layout.delete(id);
          nodes.delete(id);
          rollers.delete(id);
          observer.unobserve(el);
          if (
            !el.classList.contains("roller-cloth") &&
            ((projected && reveal) ||
              (!projected && scene.some((item) => item.id === id && item.customData?.role === "free-tab"))) &&
            !matchMedia("(prefers-reduced-motion: reduce)").matches
          ) {
            const dir = el.dataset.direction ?? "right";
            const end =
              dir === "right" ? "0 0 0 100%" : dir === "left" ? "0 100% 0 0" : dir === "top" ? "0 0 100% 0" : "100% 0 0 0";
            const contents = document.createElement("div");
            contents.style.cssText = "position:absolute;inset:0;overflow:hidden";
            contents.append(...Array.from(el.children));
            el.append(contents);
            const anim = contents.animate([{ clipPath: "inset(0 0 0 0)" }, { clipPath: "inset(" + end + ")" }], {
              duration: 230,
              easing: "cubic-bezier(.3,.75,.25,1)",
              fill: "forwards",
            });
            el.style.background = "transparent";
            el.classList.add("leaving");
            anim.onfinish = () => el.remove();
          } else el.remove();
        }
    }
    refresh.current = render;
    const changed = api.onChange((_, __, ___, hint) => {
      if (hint !== "camera" || nodes.size) render();
    });
    render();
    return () => {
      changed();
      if (rollerSurfaces.get(api)===nodes) rollerSurfaces.delete(api);
      observer.disconnect();
      layer.replaceChildren();
    };
  }, [api]);
  return <div className="jade-layer" ref={root} aria-hidden="true" />;
}
