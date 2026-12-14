import assert from "node:assert/strict";
import test from "node:test";
import { planWorkspaceChromeLayout } from "./workspace-chrome-layout.ts";

const base = {workspaceHeight: 720, workspaceWidth: 900, obstacles: []};

test("uses the available canvas without deducting a dock twice", () => {
  assert.deepEqual(planWorkspaceChromeLayout(base), {
    materialHeight: 584, materialRight: 18, materialTop: 59, materialWidth: 324,
  });
  assert.deepEqual(planWorkspaceChromeLayout({...base, workspaceHeight: 490, workspaceWidth: 300}), {
    materialHeight: 430, materialRight: 18, materialTop: 42, materialWidth: 264,
  });
});

test("clamps a moved drawer only while the available canvas is small", () => {
  const materialPosition = {x: 230, y: 120};
  const moved = {...base, materialPosition};
  const before = planWorkspaceChromeLayout(moved);
  assert.equal(base.workspaceWidth - before.materialRight - before.materialWidth, 230);
  assert.equal(before.materialTop, 120);
  assert.deepEqual(planWorkspaceChromeLayout({...moved, workspaceWidth: 280, workspaceHeight: 460}), {
    materialWidth: 264, materialRight: 8, materialTop: 42, materialHeight: 410,
  });
  assert.deepEqual(planWorkspaceChromeLayout(moved), before);
  assert.deepEqual(materialPosition, {x: 230, y: 120});
});

test("clears temporary agent feedback and the recall button only on the occupied side", () => {
  const obstacles = [{x: 620, y: 18, width: 256, height: 44}, {x: 630, y: 640, width: 54, height: 54}];
  const layout = planWorkspaceChromeLayout({...base, obstacles});
  assert.equal(layout.materialTop, 70);
  assert.equal(layout.materialHeight, 562);
  const moved = {...base, materialPosition: {x: 20, y: 50}};
  assert.deepEqual(planWorkspaceChromeLayout({...moved, obstacles}), planWorkspaceChromeLayout(moved));
});
