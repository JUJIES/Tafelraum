import assert from "node:assert/strict";
import test from "node:test";
import { planWorkspaceChromeLayout } from "./workspace-chrome-layout.ts";

const base = {
  historyHeight: 48,
  historyWidth: 104,
  materialOpen: true,
  materialWidth: 324,
  toolbarRect: { x: 0, y: 18, width: 360, height: 64 },
  toolbarSide: "top" as const,
  workspaceHeight: 720,
  workspaceWidth: 900,
};

test("keeps history and material in the top row when the real toolbar leaves room", () => {
  assert.deepEqual(planWorkspaceChromeLayout(base), {
    historyLeft: 442,
    historyTop: 18,
    materialHeight: 584,
    materialRight: 18,
    materialTop: 59,
    materialWidth: 324,
  });
});

test("keeps history top-right when the compact drawer leaves that corner free", () => {
  const layout = planWorkspaceChromeLayout({
    ...base,
    toolbarRect: { x: 0, y: 18, width: 480, height: 64 },
  });
  assert.equal(layout.historyLeft, 778);
  assert.equal(layout.historyTop, 18);
  assert.equal(layout.materialTop, 78);
  assert.equal(layout.materialHeight, 584);
});

test("moves only the drawer below a centered top toolbar", () => {
  const layout = planWorkspaceChromeLayout({
    ...base,
    toolbarRect: { x: 350, y: 18, width: 360, height: 64 },
  });
  assert.equal(layout.historyLeft, 778);
  assert.equal(layout.historyTop, 18);
  assert.equal(layout.materialTop, 100);
  assert.equal(layout.materialHeight, 584);
});

test("uses a second row only when a narrow workspace cannot fit history beside material", () => {
  const layout = planWorkspaceChromeLayout({
    ...base,
    toolbarRect: { x: 100, y: 18, width: 300, height: 64 },
    workspaceWidth: 450,
  });
  assert.equal(layout.historyLeft, 328);
  assert.equal(layout.historyTop, 100);
  assert.equal(layout.materialTop, 160);
  assert.equal(layout.materialHeight, 542);
});

test("reserves only the occupied dock edge for bottom and right toolbars", () => {
  const bottom = planWorkspaceChromeLayout({
    ...base,
    toolbarSide: "bottom",
    toolbarRect: { x: 260, y: 638, width: 380, height: 64 },
  });
  assert.equal(bottom.materialTop, 59);
  assert.equal(bottom.materialHeight, 571);

  const bottomWithoutCollision = planWorkspaceChromeLayout({
    ...base,
    toolbarSide: "bottom",
    toolbarRect: { x: 40, y: 638, width: 380, height: 64 },
  });
  assert.equal(bottomWithoutCollision.materialTop, 59);
  assert.equal(bottomWithoutCollision.materialHeight, 584);

  const right = planWorkspaceChromeLayout({
    ...base,
    toolbarSide: "right",
    toolbarRect: { x: 810, y: 18, width: 72, height: 684 },
  });
  assert.equal(right.materialRight, 102);
  assert.equal(right.historyLeft, 358);
  assert.equal(right.historyTop, 18);
  assert.equal(right.materialTop, 59);
  assert.equal(right.materialHeight, 584);
});

test("chat rail centers one action row and clears the drawer and all toolbar docks", () => {
  const board = {...base, centerHistory: true, historyWidth: 306, historyHeight: 54, workspaceWidth: 776};
  const bottom = planWorkspaceChromeLayout({...board, toolbarSide: "bottom", toolbarRect: {x: 18, y: 630, width: 740, height: 72}});
  assert.equal(bottom.historyLeft, 235);
  assert.equal(bottom.historyTop, 18);
  assert.equal(bottom.materialTop, 84);
  assert.equal(bottom.materialTop + bottom.materialHeight, 622);
  const top = planWorkspaceChromeLayout({...board, toolbarRect: {x: 18, y: 18, width: 740, height: 72}});
  assert.equal(top.historyLeft, 235);
  assert.equal(top.historyTop, 108);
  assert.equal(top.materialTop, 174);
  for (const toolbarSide of ["left", "right"] as const) {
    const toolbarRect = {x: toolbarSide === "left" ? 18 : 254, y: 18, width: 72, height: 684};
    const compact = planWorkspaceChromeLayout({...board, toolbarSide, toolbarRect, historyWidth: 224, workspaceWidth: 344, materialWidth: 224});
    assert.equal(compact.historyLeft, toolbarSide === "left" ? 102 : 18);
    assert.equal(compact.materialTop, 84);
  }
});

test("temporarily moves a stored position clear of the centered history row", () => {
  const materialPosition = {x: 230, y: 70};
  const board = {...base, centerHistory: true, historyWidth: 306, historyHeight: 54, materialPosition};
  const closed = planWorkspaceChromeLayout({...board, workspaceWidth: 1008, workspaceHeight: 782,
    toolbarSide: "bottom", toolbarRect: {x: 135, y: 690, width: 740, height: 72}});
  assert.equal(closed.materialTop, 84);
  assert.equal(1008 - closed.materialWidth - closed.materialRight, materialPosition.x);

  const narrowed = planWorkspaceChromeLayout({...board, workspaceWidth: 358, workspaceHeight: 612,
    toolbarSide: "bottom", toolbarRect: {x: 18, y: 520, width: 322, height: 72}});
  assert.equal(narrowed.historyLeft, 26);
  assert.equal(narrowed.materialTop, 84);
  assert.equal(narrowed.materialRight, 8);
  assert.equal(narrowed.materialTop + narrowed.materialHeight, 512);

  const expanded = planWorkspaceChromeLayout({...board, workspaceWidth: 1500, workspaceHeight: 782,
    toolbarSide: "bottom", toolbarRect: {x: 700, y: 690, width: 740, height: 72}});
  assert.equal(expanded.materialTop, materialPosition.y);
  assert.equal(1500 - expanded.materialWidth - expanded.materialRight, materialPosition.x);
  assert.deepEqual(materialPosition, {x: 230, y: 70});
});

test("fits a moved material window between both vertical docks and below the top dock", () => {
  const board = {...base, centerHistory: true, historyWidth: 224, historyHeight: 54, workspaceWidth: 344,
    materialPosition: {x: 8, y: 8}};
  for (const toolbarSide of ["left", "right"] as const) {
    const toolbarRect = {x: toolbarSide === "left" ? 18 : 254, y: 18, width: 72, height: 684};
    const moved = planWorkspaceChromeLayout({...board, toolbarSide, toolbarRect});
    const left = board.workspaceWidth - moved.materialRight - moved.materialWidth;
    assert.equal(moved.materialTop, 84);
    if (toolbarSide === "left") assert.ok(left >= toolbarRect.x + toolbarRect.width + 8);
    else assert.ok(left + moved.materialWidth <= toolbarRect.x - 8);
  }
  const top = planWorkspaceChromeLayout({...board, toolbarRect: {x: 18, y: 18, width: 308, height: 72}});
  assert.equal(top.historyTop, 108);
  assert.equal(top.materialTop, 174);
});
