import { rollerFrame, rollerGroups } from "./roller-groups";
import { rollerColors, rollerFinish, type RollerFinish } from "./roller-material";
import { convertToExcalidrawElements, newElementWith } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";

import { coverBundleGroupId, getImageCoverEdge, isCoverTarget } from "./canvas-cover-scene";
import { canvasCoverStrokeWidth, canvasCoverTargetMembers, isPlainCanvasCoverTarget } from "./canvas-cover-target";
import {
  forgetImageCover,
  freeCoverFrame,
  getImageCover,
  imageCoverRectToScene,
  imageCoverRole,
  initialImageCoverRect,
  recallImageCover,
  rememberImageCover,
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
  const owner = elements.find((e) => e.id === data.imageId);
  const base = freeCoverFrame(cover) ?? (owner && rollerFrame(owner, rollerGroups(elements)));
  if (!base || !rect) return null;
  return (scene) =>
    scene.map((element) => {
      if (element.id !== cover.id) return element;
      return newElementWith(element, {
        ...imageCoverRectToScene(base, rect),
        customData: { ...data, coverRect: rect },
      });
    });
}

export function prepareFreeCover(cover: ExcalidrawElement, options: { discard: boolean; reset: boolean }): CoverChange {
  const open = cover.customData?.role === "free-tab";
  return (scene) =>
    scene.map((element) => {
      if (element.id !== cover.id || !element.customData?.freeFrame) return element;
      if (options.discard) return newElementWith(element, { isDeleted: true });
      const data =
        options.reset || open ? { ...element.customData, coverRect: initialImageCoverRect } : element.customData;
      const geometry = open
        ? imageCoverRectToScene(data.freeFrame, data.coverRect)
        : { x: element.x + element.width - 2, y: element.y + element.height / 2 - 2, width: 4, height: 4, angle: 0 };
      const color = open ? rollerColors[rollerFinish(data.finish).color] : "transparent";
      return newElementWith(element, {
        ...geometry,
        backgroundColor: color,
        strokeColor: "transparent",
        customData: { ...data, freeFrame: freeCoverFrame(element), role: open ? "image-cover" : "free-tab" },
      });
    });
}

function plainMembers(scene: Scene, target: ExcalidrawElement) {
  return isPlainCanvasCoverTarget(target)
    ? new Set(canvasCoverTargetMembers(scene, target.id).map((element) => element.id))
    : null;
}

export function prepareReveal(target: ExcalidrawElement, cover: ExcalidrawElement, discard: boolean) {
  const rect = initialImageCoverRect;
  const direction = getImageCoverEdge(cover);
  const groupId = coverBundleGroupId(target);
  const apply: CoverChange = (scene) => {
    const members = plainMembers(scene, target);
    return scene.map((element) => {
      if (element.id === cover.id) return newElementWith(element, { isDeleted: true });
      if (element.id !== target.id && !members?.has(element.id)) return element;
      const detach =
        members ||
        element.customData?.materialKind === "audio" ||
        element.customData?.materialKind === "link" ||
        isYouTubeMaterialElement(element) ||
        isInteractiveHtmlMaterialElement(element);
      let customData = element.customData;
      if (element.id === target.id) {
        customData = discard
          ? forgetImageCover(customData)
          : rememberImageCover(customData, rect, direction, cover.customData?.closedRect, 1, cover.customData?.finish);
      }
      return newElementWith(element, {
        customData,
        groupIds: detach ? element.groupIds.filter((id) => id !== groupId) : element.groupIds,
      });
    });
  };
  return apply;
}

function createCover(target: ExcalidrawElement, rect: ImageCoverRect, finish: RollerFinish) {
  const [cover] = convertToExcalidrawElements([
    {
      type: "rectangle",
      ...imageCoverRectToScene(target, rect),
      backgroundColor: rollerColors[finish.color],
      fillStyle: "solid",
      opacity: 100,
      roughness: 0,
      strokeColor: "transparent",
      strokeWidth: canvasCoverStrokeWidth(target, rect),
      customData: { imageId: target.id, role: imageCoverRole },
    },
  ]);
  return newElementWith(cover, { roundness: null });
}

export function prepareBoundCover(target: ExcalidrawElement, reset: boolean, style?: RollerFinish) {
  const memory = recallImageCover(target);
  const rect = (reset ? memory?.closedRect : undefined) ?? memory?.rect ?? initialImageCoverRect;
  const direction = memory?.edge ?? "top";
  const finish = rollerFinish(memory?.finish ?? style);
  const cover = createCover(target, rect, finish);
  const preview = newElementWith(cover, {
    groupIds: [coverBundleGroupId(target)],
    customData: {
      ...cover.customData,
      roller: 1,
      finish,
      coverEdge: direction,
      coverRect: rect,
      closedRect: memory?.closedRect ?? rect,
    },
  });

  const apply: CoverChange = (scene) => {
    const current = scene.find((element) => element.id === target.id);
    if (!current || !isCoverTarget(current) || getImageCover(scene, target.id)) return scene;
    const groupId = coverBundleGroupId(current);
    const members = plainMembers(scene, current);
    const frame = rollerFrame(current, rollerGroups(scene));
    const restored = newElementWith(preview, {
      ...imageCoverRectToScene(frame, rect),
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
  return apply;
}
