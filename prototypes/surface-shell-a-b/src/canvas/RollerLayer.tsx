import { createRoller, rollerSurfaces } from "./roller-render";
import { recallImageCover } from "./image-cover";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
type Anchor = ReturnType<typeof rollerAnchor>;
import { rollerAnchor } from "./roller-anchor";
export { rollerAnchor };
import { useLayoutEffect, useRef } from "react";
import { sceneCoordsToViewportCoords } from "@excalidraw/excalidraw";
import { coverPolygonBounds } from "./cover-polygon";
import { rollerFrame, rollerGroups } from "./roller-groups";
export function RollerLayer({ api, projected }: { api: ExcalidrawImperativeAPI; projected?: Record<string, Anchor> }) {
  const root = useRef<HTMLDivElement>(null);
  const model = useRef({ projected });
  const refresh = useRef<() => void>(() => {});
  useLayoutEffect(() => {
    model.current = { projected };
    refresh.current();
  }, [projected]);
  useLayoutEffect(() => {
    const layer = root.current!,
      nodes = new Map<string, HTMLElement>();
    if (!projected) rollerSurfaces.set(api, nodes);
    const rollers = new Map<string, ReturnType<typeof createRoller>>();
    function render() {
      const { projected } = model.current;
      const scene = api.getSceneElements();
      // Empty boards and ordinary ink need neither layout nor a scene index.
      // Keep the removal pass for the last cover (including its reveal).
      if (
        !nodes.size &&
        !scene.some(
          (e) =>
            !e.isDeleted &&
            e.opacity !== 0 &&
            (projected
              ? projected[e.id]
              : e.customData?.role === "image-cover" || e.customData?.roller === 1 || recallImageCover(e)?.roller),
        )
      )
        return;
      const state = api.getAppState(),
        z = state.zoom.value;
      const seen = new Set<string>();
      // Like CoverTool, the mask occupies the same inset as the engine.
      // During a slide the DOM can already describe a later animation frame.
      const indexed = projected ? null : new Map<string, ExcalidrawElement>();
      const groups = projected ? null : rollerGroups(scene);
      if (indexed) for (const e of scene) indexed.set(e.id, e);
      for (const e of scene) {
        if (e.isDeleted || e.opacity === 0) continue;
        const a = projected?.[e.id];
        const memory = !projected ? recallImageCover(e) : null;
        const tab = !projected && e.customData?.role === "free-tab" && e.customData.roller === 1;
        const open = !!memory?.roller || tab;
        const roller = projected ? a?.roller : e.customData?.roller === 1 && e.customData.role === "image-cover";
        if (roller || open) {
          const target = indexed?.get(e.customData?.imageId);
          const frame = groups ? rollerFrame(target ?? e, groups) : e;
          const anchor = projected ? a : roller || tab ? rollerAnchor(e, scene, target ? frame : undefined) : undefined;
          const edge = memory?.edge ?? anchor?.direction;
          const finish = memory?.finish ?? anchor?.finish;
          if (!edge || !finish) continue;
          const width = anchor?.width ?? frame.width,
            height = anchor?.height ?? frame.height;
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
          const base = memory?.roller ? frame : e;
          const centre = sceneCoordsToViewportCoords(
            {
              sceneX: base.x + (polygon?.x ?? 0) + base.width / 2 + dx * Math.cos(e.angle) - dy * Math.sin(e.angle),
              sceneY: base.y + (polygon?.y ?? 0) + base.height / 2 + dx * Math.sin(e.angle) + dy * Math.cos(e.angle),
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
          const kind = open ? "roller-open" : "roller-cloth" + (projected && anchor?.free ? " room-free-roller" : "");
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
              base.angle +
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
        }
      }
      for (const [id, node] of nodes)
        if (!seen.has(id)) {
          nodes.delete(id);
          rollers.delete(id);
          node.remove();
        }
    }
    refresh.current = render;
    const changed = api.onChange((_, __, ___, hint) => {
      if (hint !== "camera" || nodes.size) render();
    });
    render();
    return () => {
      changed();
      if (rollerSurfaces.get(api) === nodes) rollerSurfaces.delete(api);

      layer.replaceChildren();
    };
  }, [api]);
  return <div className="roller-layer" ref={root} aria-hidden="true" />;
}
