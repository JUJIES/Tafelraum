import { rollerColors, rollerFinish } from "./roller-material";
import { convertToExcalidrawElements, newElementWith } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { coverRectForTarget, isShapedCoverTarget } from "./canvas-cover-geometry";
import { coverBundleGroupId, getImageCoverEdge, isCoverTarget, shapedCoverElement } from "./canvas-cover-scene";
import { canvasCoverShapeForTarget, canvasCoverStrokeWidth, canvasCoverTargetMembers, isPlainCanvasCoverTarget } from "./canvas-cover-target";
import {
  forgetImageCover, freeCoverFrame, getImageCover, imageCoverRectToScene, imageCoverRole,
  initialImageCoverEdge, initialImageCoverRect, recallImageCover, rememberImageCover,
  type ImageCoverRect,
} from "./image-cover";
import { isInteractiveHtmlMaterialElement } from "./interactive-html-embed";
import { isYouTubeMaterialElement } from "./youtube-embed";

type Scene = readonly ExcalidrawElement[];
export type CoverChange = (scene: Scene) => Scene;

export function prepareCoverReset(elements: Scene, cover: ExcalidrawElement): CoverChange | null {
  const data = cover.customData;
  if (!data) return null;
  const rect = data.freeFrame ? initialImageCoverRect : data.closedRect;
  const base = freeCoverFrame(cover) ?? elements.find((element) => element.id === data.imageId);
  if (!base || !rect) return null;
  return (scene) => scene.map((element) => {
    if (element.id !== cover.id) return element;
    if ("type" in base && !data.freeFrame && data.roller !== 1 && isShapedCoverTarget(base)) return shapedCoverElement(base, rect, element);
    return newElementWith(element, {
      ...imageCoverRectToScene(base, rect),
      customData: { ...data, coverRect: rect },
    });
  });
}

export function prepareFreeCover(
  cover: ExcalidrawElement,
  options: { discard: boolean; reset: boolean; snapStart?: ExcalidrawElement },
): CoverChange {
  const open = cover.customData?.role === "free-tab";
  return (scene) => scene.map((element) => {
    if (element.id !== cover.id || !element.customData?.freeFrame) return element;
    if (options.discard) return newElementWith(element, { isDeleted: true });
    const data = options.reset || (open && element.customData.roller === 1)
      ? { ...element.customData, coverRect: initialImageCoverRect }
      : (options.snapStart?.customData ?? element.customData);
    const geometry = open
      ? imageCoverRectToScene(data.freeFrame, data.coverRect)
      : { x: element.x + element.width - 2, y: element.y + element.height / 2 - 2, width: 4, height: 4, angle: 0 };
    const color = open ? (data.roller === 1 ? rollerColors[rollerFinish(data.finish).color] : "#255e54") : "transparent";
    return newElementWith(element, {
      ...geometry,
      backgroundColor: color,
      strokeColor: data.roller === 1 ? "transparent" : color,
      customData: { ...data, freeFrame:freeCoverFrame(element), role: open ? "image-cover" : "free-tab" },
    });
  });
}

function plainMembers(scene: Scene, target: ExcalidrawElement) {
  return isPlainCanvasCoverTarget(target)
    ? new Set(canvasCoverTargetMembers(scene, target.id).map((element) => element.id))
    : null;
}

export function prepareReveal(target: ExcalidrawElement, cover: ExcalidrawElement, discard: boolean, snapStart?: ExcalidrawElement) {
  const roller = cover.customData?.roller === 1 ? 1 : undefined;
  const rect = roller ? initialImageCoverRect : coverRectForTarget(target, snapStart ?? cover);
  const direction = getImageCoverEdge(cover, rect);
  const groupId = coverBundleGroupId(target);
  const apply: CoverChange = (scene) => {
    const members = plainMembers(scene, target);
    return scene.map((element) => {
      if (element.id === cover.id) return newElementWith(element, { isDeleted: true });
      if (element.id !== target.id && !members?.has(element.id)) return element;
      const detach = members || element.customData?.materialKind === "audio" || element.customData?.materialKind === "link" || isYouTubeMaterialElement(element) || isInteractiveHtmlMaterialElement(element);
      let customData = element.customData;
      if (element.id === target.id) {
        customData = discard
          ? forgetImageCover(customData)
          : rememberImageCover(customData, rect, direction, cover.customData?.closedRect, roller, cover.customData?.finish);
      }
      return newElementWith(element, {
        customData,
        groupIds: detach ? element.groupIds.filter((id) => id !== groupId) : element.groupIds,
      });
    });
  };
  return { preview: cover, direction, apply };
}

function createCover(target: ExcalidrawElement, rect: ImageCoverRect, roller?: 1) {
  if (!roller && isShapedCoverTarget(target)) return shapedCoverElement(target, rect);
  const shape = !roller && isPlainCanvasCoverTarget(target)
    ? canvasCoverShapeForTarget(target)
    : { roundness: null, type: "rectangle" as const };
  const [cover] = convertToExcalidrawElements([{
    type: shape.type,
    ...imageCoverRectToScene(target, rect),
    backgroundColor: "#3e4854",
    fillStyle: "solid",
    opacity: 100,
    roughness: 0,
    strokeColor: "#3e4854",
    strokeWidth: canvasCoverStrokeWidth(target, rect),
    customData: { imageId: target.id, role: imageCoverRole },
  }]);
  return newElementWith(cover, { roundness: shape.roundness ?? null });
}

export function prepareBoundCover(target: ExcalidrawElement, reset: boolean) {
  const memory = recallImageCover(target);
  const rect = (reset ? memory?.closedRect : undefined) ?? memory?.rect ?? initialImageCoverRect;
  const direction = memory?.edge ?? initialImageCoverEdge;
  const cover = createCover(target, rect, memory?.roller);
  const preview = newElementWith(cover, {
    groupIds: [coverBundleGroupId(target)],
    ...(memory?.roller ? { backgroundColor: rollerColors[memory.finish!.color], strokeColor: "transparent" } : {}),
    customData: { ...cover.customData, ...(memory?.roller ? { roller: 1, finish: memory.finish } : {}), coverEdge: direction, coverRect: rect, closedRect: memory?.closedRect ?? rect },
  });

  // The target may have moved or disappeared while the sweep was playing.
  const apply: CoverChange = (scene) => {
    const current = scene.find((element) => element.id === target.id);
    if (!current || !isCoverTarget(current) || getImageCover(scene, target.id)) return scene;
    const groupId = coverBundleGroupId(current);
    const members = plainMembers(scene, current);
    const restored = !memory?.roller && isShapedCoverTarget(current)
      ? shapedCoverElement(current, rect, preview)
      : newElementWith(preview, {
          ...imageCoverRectToScene(current, rect),
          strokeWidth: canvasCoverStrokeWidth(current, rect),
          groupIds: [groupId],
        });
    const grouped = scene.map((element) => {
      if (element.id !== current.id && !members?.has(element.id)) return element;
      return newElementWith(element, {
        customData: element.id === current.id && memory ? forgetImageCover(element.customData) : element.customData,
        groupIds: [...new Set([...element.groupIds, groupId])],
      });
    });
    return [...grouped, restored];
  };
  return { preview, direction, apply };
}
