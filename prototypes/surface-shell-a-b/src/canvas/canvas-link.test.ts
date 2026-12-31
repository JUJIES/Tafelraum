import assert from "node:assert/strict";
import test from "node:test";
import { canvasLinkPresentation, isDefaultLinkStyle } from "./canvas-link.ts";

test("presents a canvas link as a compact labelled chip", () => {
  const presentation = canvasLinkPresentation("Material zur Vertiefung", "light");

  assert.equal(presentation.text, "↗  Material zur Vertiefung");
  assert.ok(presentation.width >= 168);
  assert.ok(presentation.width <= 520);
  assert.equal(presentation.height, 50);
  assert.notEqual(presentation.backgroundColor, presentation.textColor);
});

test("keeps long labels bounded and dark links readable", () => {
  const presentation = canvasLinkPresentation("Sehr lange Beschriftung ".repeat(20), "dark");

  assert.equal(presentation.width, 520);
  assert.equal(presentation.textColor, "#f3f3f2");
  assert.equal(presentation.strokeColor, "#46484a");
});

test("recognises current and historic links only when the full colour triple matches", () => {
  for (const theme of ["light", "dark"] as const) {
    const chip = canvasLinkPresentation("Quelle", theme);
    assert.ok(isDefaultLinkStyle(chip, chip.textColor));
  }
  for (const [backgroundColor, strokeColor, text] of [
    ["#f5f8fa", "#c4c9cd", "#1b2936"], ["#f2f6ef", "#c3c9c2", "#202e24"],
    ["#211e1d", "#484746", "#f4eee8"], ["#101e31", "#3a4859", "#edf4fa"],
    ["#dcebf3", "#3f82a6", "#244f66"], ["#263d4b", "#76b6d2", "#e0f1f8"],
  ]) {
    assert.ok(isDefaultLinkStyle({backgroundColor, strokeColor}, text));
    assert.ok(!isDefaultLinkStyle({backgroundColor, strokeColor}, "#ff0000"));
    assert.ok(!isDefaultLinkStyle({backgroundColor: "#ffff00", strokeColor}, text));
    assert.ok(!isDefaultLinkStyle({backgroundColor, strokeColor: "#0000ff"}, text));
  }
});
