import test from "node:test";
import assert from "node:assert/strict";
import { initialImageCoverRect, rememberImageCover } from "./image-cover.ts";
import { withoutRetiredCovers } from "./retired-covers.ts";

test("opening removes old closed, free and retracted sheets without deleting owners, ink or live rollers", () => {
  const geometry = initialImageCoverRect;
  const members = ["drawing", "tafelraum-canvas-cover:a", "tafelraum-image-annotations:a"];
  const old = [
    { id: "a", groupIds: members, customData: rememberImageCover({ keep: true }, geometry, "top") },
    { id: "ink", groupIds: members, customData: { role: "marker-ribbon" } },
    { id: "old", groupIds: [], customData: { role: "image-cover", imageId: "a" } },
    { id: "area", groupIds: [], customData: { role: "image-cover", freeFrame: geometry } },
    { id: "tab", groupIds: [], customData: { role: "free-tab", freeFrame: geometry } },
  ];
  const live = [
    { id: "b", groupIds: [], customData: rememberImageCover({}, geometry, "left", geometry, 1) },
    { id: "free", groupIds: [], customData: { role: "free-tab", roller: 1, freeFrame: geometry } },
    { id: "cloth", groupIds: [], customData: { role: "image-cover", roller: 1, imageId: "c" } },
  ];
  const scene = withoutRetiredCovers([...old, ...live]);
  assert.deepEqual(
    scene.map((e) => e.id),
    ["a", "ink", "b", "free", "cloth"],
  );
  assert.deepEqual(scene[0].customData, { keep: true });
  assert.deepEqual(scene[1].groupIds, ["drawing", "tafelraum-image-annotations:a"]);
  assert.deepEqual(scene.slice(2), live);
  assert.deepEqual(withoutRetiredCovers(scene), scene);
  assert.equal(old[0].groupIds.length, 3);
});

test("old retracted rollers keep their mount instead of the last partial endpoint", () => {
  const tab = {groupIds:[], x:123, y:234, customData:{role:"free-tab", roller:1, coverRect:initialImageCoverRect,
    freeFrame:{x:50,y:60,width:200,height:100,angle:0}}};
  const [restored] = withoutRetiredCovers([tab]);
  assert.deepEqual([restored.x,restored.y],[248,108]);
  assert.ok(!("coverRect" in restored.customData));
  assert.deepEqual(withoutRetiredCovers([restored]),[restored]);
});
