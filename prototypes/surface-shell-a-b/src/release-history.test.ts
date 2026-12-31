import assert from "node:assert/strict";
import test from "node:test";
import { releaseHistory } from "./release-history.ts";

test("show unified releases through this build, newest first", () => {
  const notes = Object.fromEntries(["0.2.14", "1.0.2", "1.0.11", "1.0.10", "1.0.3-beta", "1.0.0"]
    .map(version => [version, [version]]));
  assert.deepEqual(releaseHistory(notes, "1.0.10").map(([v]) => v), ["1.0.10", "1.0.2", "1.0.0"]);
});
