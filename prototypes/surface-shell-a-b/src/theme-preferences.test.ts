import assert from "node:assert/strict";
import test from "node:test";
import { canvasBackgrounds, isTheme, roomTheme } from "./theme-preferences.ts";

test("only light and dark are valid teacher preferences", () => {
  assert.deepEqual(canvasBackgrounds, { light: "#efe8da", dark: "#27292c" });
  for (const name of ["light", "dark"]) assert.ok(isTheme(name));
  for (const name of [null, "", "calm", "clear", "tinted"]) assert.ok(!isTheme(name));
});

test("Room matches current and historical backgrounds without needing a variant", () => {
  for (const color of [canvasBackgrounds.dark, "#2b2726", "#162A42"]) assert.equal(roomTheme(color), "dark");
  for (const color of [canvasBackgrounds.light, "#edf2f6", "#e3ede1", undefined]) assert.equal(roomTheme(color), "light");
});
