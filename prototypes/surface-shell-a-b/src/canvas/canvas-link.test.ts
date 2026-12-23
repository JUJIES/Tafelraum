import assert from "node:assert/strict";
import test from "node:test";
import { canvasBackgrounds } from "../theme-preferences.ts";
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
  assert.equal(presentation.textColor, "#f4eee8");
  assert.equal(presentation.strokeColor, "#484746");
});

test("matches each shell variant and recognises only unmodified default colours", () => {
  const surfaces = new Set<string>();
  for (const theme of ["light", "dark"] as const) {
    for (const background of Object.values(canvasBackgrounds[theme])) {
      const chip = canvasLinkPresentation("Quelle", theme, background);
      surfaces.add(chip.backgroundColor);
      assert.ok(isDefaultLinkStyle(chip, chip.textColor));
      assert.ok(!isDefaultLinkStyle(chip, "#ff0000"));
      assert.ok(!isDefaultLinkStyle({ ...chip, backgroundColor: "#ffff00" }, chip.textColor));
    }
  }
  assert.equal(surfaces.size, 6);
  assert.ok(isDefaultLinkStyle({ backgroundColor: "#263d4b", strokeColor: "#76b6d2" }, "#e0f1f8"));
});
