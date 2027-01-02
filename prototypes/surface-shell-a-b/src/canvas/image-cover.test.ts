import assert from "node:assert/strict";
import test from "node:test";
import {
  constrainImageCoverRect,
  constrainImageCoverGeometry,
  forgetImageCover,
  freeCoverFrame,
  imageCoverRectToScene,
  imagePointToNormalized,
  indexImageCover,
  coverSceneElements,
  selectionAfterCoverChange,
  initialImageCoverEdge,
  initialImageCoverRect,
  isImageCoverFull,
  rollerEdge, rollerRect, nearestImageCoverEdge,
  recallImageCover,
  rememberImageCover,
  sceneCoverToImageRect,
  transformImageCoverRect,
  type ImageGeometry,
} from "./image-cover.ts";

const image: ImageGeometry = {
  angle: Math.PI / 2,
  height: 200,
  width: 400,
  x: 100,
  y: 50,
};

test("starts a first cover across the complete image from a stable edge", () => {
  assert.deepEqual(initialImageCoverRect, { x: 0, y: 0, width: 1, height: 1 });
  assert.equal(isImageCoverFull(initialImageCoverRect), true);
  assert.equal(nearestImageCoverEdge(initialImageCoverRect, initialImageCoverEdge), "right");
});

test("moves a cover only within the image", () => {
  assert.deepEqual(transformImageCoverRect(
    { x: 0.25, y: 0.25, width: 0.5, height: 0.5 },
    "move",
    0.8,
    -0.8,
    0.1,
    0.1,
  ), { x: 0.5, y: 0, width: 0.5, height: 0.5 });
});

test("repairs persisted cover geometry without changing its usable size", () => {
  assert.deepEqual(constrainImageCoverRect({ x: -0.3, y: 0.4, width: 0.7, height: 1.4 }), {
    x: 0,
    y: 0,
    width: 0.7,
    height: 1,
  });
});

test("repairs drifted scene geometry back into its image", () => {
  assert.deepEqual(constrainImageCoverGeometry(
    { x: 100, y: 100, width: 400, height: 600, angle: 0 },
    { x: -100, y: 150, width: 300, height: 800, angle: 0 },
  ), { x: 100, y: 100, width: 300, height: 600, angle: 0 });
});

test("routes only a complete cover to the whole material", () => {
  assert.equal(isImageCoverFull({ x: 0, y: 0, width: 1, height: 1 }), true);
  assert.equal(isImageCoverFull({ x: 0, y: 0, width: 0.9995, height: 1 }), true);
  assert.equal(isImageCoverFull({ x: 0, y: 0, width: 0.75, height: 1 }), false);
});

test("uses the nearest image edge and keeps a meaningful tie fallback", () => {
  assert.equal(nearestImageCoverEdge({ x: 0.6, y: 0.2, width: 0.3, height: 0.6 }), "right");
  assert.equal(nearestImageCoverEdge({ x: 0, y: 0.2, width: 0.3, height: 0.6 }), "left");
  assert.equal(nearestImageCoverEdge({ x: 0.2, y: 0, width: 0.6, height: 0.25 }), "top");
  assert.equal(nearestImageCoverEdge({ x: 0, y: 0, width: 1, height: 1 }, "left"), "left");
});

test("resizes all four sides without crossing the image or minimum size", () => {
  const start = { x: 0.25, y: 0.25, width: 0.5, height: 0.5 };
  assert.deepEqual(transformImageCoverRect(start, "north-west", -0.8, -0.8, 0.1, 0.1), {
    x: 0,
    y: 0,
    width: 0.75,
    height: 0.75,
  });
  assert.deepEqual(transformImageCoverRect(start, "south-east", 0.8, 0.8, 0.1, 0.1), {
    x: 0.25,
    y: 0.25,
    width: 0.75,
    height: 0.75,
  });
  const narrowed = transformImageCoverRect(start, "west", 0.48, 0, 0.1, 0.1);
  assert.equal(narrowed.x, 0.65);
  assert.equal(narrowed.y, 0.25);
  assert.ok(Math.abs(narrowed.width - 0.1) < 1e-12);
  assert.equal(narrowed.height, 0.5);
});

test("converts a normalized cover through rotated scene geometry without drift", () => {
  const normalized = { x: 0.5, y: 0, width: 0.5, height: 1 };
  const scene = imageCoverRectToScene(image, normalized);
  assert.deepEqual(scene, {
    angle: Math.PI / 2,
    height: 200,
    width: 200,
    x: 200,
    y: 150,
  });
  assert.deepEqual(sceneCoverToImageRect(image, scene), normalized);
});

test("maps scene points into the rotated image coordinate system", () => {
  assert.deepEqual(imagePointToNormalized(image, { x: 200, y: 250 }), { x: 0.75, y: 1 });
});

test("remembers a hidden cover as image-local geometry and docking edge", () => {
  const customData = rememberImageCover(
    { archiveMaterialPath: "materials/page.png" },
    { x: 0.2, y: 0.1, width: 0.8, height: 0.75 },
    "left",
  );

  const recalled = recallImageCover({ customData });
  assert.ok(recalled);
  assert.equal(recalled.edge, "left");
  assert.ok(Math.abs(recalled.rect.x - 0.2) < 1e-12);
  assert.deepEqual(
    { height: recalled.rect.height, width: recalled.rect.width, y: recalled.rect.y },
    { height: 0.75, width: 0.8, y: 0.1 },
  );
  assert.deepEqual(forgetImageCover(customData), {
    archiveMaterialPath: "materials/page.png",
  });
});

test("restores remembered cover proportions after the image moved and resized", () => {
  const memory = recallImageCover({
    customData: rememberImageCover(undefined, { x: 0, y: 0, width: 0.8, height: 1 }, "left"),
  });
  assert.ok(memory);
  assert.deepEqual(imageCoverRectToScene(
    { x: 300, y: 200, width: 200, height: 500, angle: 0 },
    memory.rect,
  ), {
    x: 300,
    y: 200,
    width: 160,
    height: 500,
    angle: 0,
  });
});

test("ignores malformed remembered cover data", () => {
  assert.equal(recallImageCover({
    customData: {
      tafelraumImageCoverMemory: {
        edge: "diagonal",
        rect: { x: 0, y: 0, width: 0.8, height: 1 },
        version: 1,
      },
    },
  }), null);
});

test("a fresh cover index retains the first live matching cover in scene order", () => {
  const first = {customData: {role: "image-cover", imageId: "a"}, isDeleted: false};
  const second = {...first};
  const other = {customData: {...first.customData, imageId: "b"}, isDeleted: false};
  const scene = [{...first, isDeleted: true}, {customData: {imageId: "a"}}, first, second, other];
  const scan = () => {
    const covers = new Map<string, typeof scene[number]>();
    for (const element of scene) indexImageCover(covers, element);
    return covers;
  };
  assert.equal(scan().get("a"), first);
  first.isDeleted = true;
  assert.equal(scan().get("a"), second);
  assert.equal(scan().get("b"), other);
});

test("cover previews preserve target order, duplicate and orphan covers, excluding unrelated or deleted elements", () => {
  const cover = (id: string, imageId: string) => ({ id, customData: { role: "image-cover", imageId } });
  const scene = [
    cover("front", "target"), { id: "ink" }, { id: "target" }, cover("back", "target"),
    { ...cover("removed", "ink"), isDeleted: true }, cover("orphan", "gone"), { id: "gone", isDeleted: true },
  ];
  const covers = new Map<string, typeof scene[number]>();
  for (const element of scene) indexImageCover(covers, element);
  assert.deepEqual(coverSceneElements(scene, covers).map(item => item.id), ["front", "target", "back", "orphan"]);
  assert.equal(covers.get("target"), scene[0]);
});

test("legacy metadata stays readable before retired covers are filtered from a board", () => {
  const rect = { x: 0.25, y: 0, width: 0.75, height: 1 };
  for (const finish of [undefined, "glass", "opaque", "pigment"]) {
    const memory = { version: 1, edge: "right", rect, finish };
    const customData = { tafelraumImageCoverMemory: memory };
    assert.deepEqual(recallImageCover({ customData }), { edge: "right", rect });
    assert.equal(memory.finish, finish);
  }
});

test("batch cover changes retain live selection and attach only covers of selected targets", () => {
  const elements = [
    { id: "sheet" }, { id: "note" }, { id: "other" },
    { id: "sheetMask", customData: { role: "image-cover", imageId: "sheet" } },
    { id: "otherMask", customData: { role: "image-cover", imageId: "other" } },
    { id: "removed", isDeleted: true, customData: { role: "image-cover", imageId: "sheet" } },
  ];
  const selected = { sheet: true, note: true, removed: true };
  assert.deepEqual(selectionAfterCoverChange(elements, selected, ["sheet"], false),
    { sheet: true, note: true, sheetMask: true });
  assert.deepEqual(selectionAfterCoverChange(elements, selected, ["sheet"], true), {});
  assert.deepEqual(selectionAfterCoverChange(elements, selected, "sheet", false), {});
  assert.deepEqual(selectionAfterCoverChange(elements, { other: true }, ["sheet"], false), {});
});

test("rollers keep their mounted edge on rotated images and when reopened from JSON", () => {
  for (const edge of ["top", "bottom", "left", "right"] as const) {
    const rect = rollerRect(edge, .25);
    const frame = imageCoverRectToScene(image, rect);
    assert.equal(rollerEdge(image, { x: frame.x + frame.width/2, y: frame.y + frame.height/2 }), edge);
    assert.deepEqual(rollerRect(edge, 2), initialImageCoverRect);
    const customData = rememberImageCover({}, initialImageCoverRect, edge, initialImageCoverRect, 1);
    const saved = JSON.parse(JSON.stringify({ customData }));
    assert.equal(recallImageCover(saved)?.roller, 1);
    assert.equal(recallImageCover(saved)?.edge, edge);
    saved.customData.tafelraumImageCoverMemory.roller = 2;
    assert.equal(recallImageCover(saved)?.roller, undefined);
  }
});

test("native selection moves and scales a partly rolled free sheet without losing its mounting edge", () => {
  for (const edge of ["left","right","top","bottom"] as const) {
    const frame = { x: 804, y: -11, width: 312, height: 118, angle: -0.65 };
    const rect = rollerRect(edge, 0.35);
    const mask = imageCoverRectToScene(frame, rect);
    const actual = freeCoverFrame({...mask, customData: {
      role: "image-cover", roller: 1, coverRect: rect, freeFrame: image,
    }});
    assert.ok(actual);
    for(const key of Object.keys(frame) as (keyof ImageGeometry)[]) {
      assert.ok(Math.abs(frame[key] - actual[key]) < 1e-8, edge+" "+key);
    }
  }
});

test("native moves, undo and reload of a retracted free roller use the tab centre", () => {
  const frame = {x: 675, y: 280, width: 240, height: 165, angle: 0};
  const tab = {x:913, y:360.5, width:4, height:4, angle:0,
    customData:{role:"free-tab", roller:1, freeFrame:frame}};
  const moved = JSON.parse(JSON.stringify({...tab,x:953,y:385.5}));
  assert.deepEqual(freeCoverFrame(moved), {...frame,x:715,y:305});
  assert.deepEqual(freeCoverFrame(tab),frame);
});
