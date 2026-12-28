import assert from "node:assert/strict";
import test from "node:test";
import { verifyTeacherTrial } from "./summary.mjs";

function view(role, factor, width = 1160, x = 0) {
  const viewport = [1160 / factor, 840 / factor, width, 840, x, 0, 1160 / factor, 840 / factor];
  return "viewport " + JSON.stringify({ role, factor, viewport }) + "\n";
}

test("only teacher density changes between trials", () => {
  for (const factor of [1, 2]) {
    const teacher = view("teacher", factor);
    const room = view("room", 2);
    assert.equal(verifyTeacherTrial(room + teacher, factor).length, 2);
    assert.throws(() => verifyTeacherTrial(teacher + view("room", 1), factor), /surface: room/);
    assert.throws(() => verifyTeacherTrial(teacher + teacher, factor), /surface: room/);
    assert.throws(() => verifyTeacherTrial(teacher, factor), /two teacher trial surfaces/);
    assert.throws(() => verifyTeacherTrial(view("teacher", factor, 580) + room, factor), /surface: teacher/);
    assert.throws(() => verifyTeacherTrial(view("teacher", factor, 1160, 1) + room, factor), /surface: teacher/);
  }
});
