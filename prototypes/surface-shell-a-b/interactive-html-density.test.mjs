import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { renderInteractiveMaterialHtml } from "./archive-server.mjs";
import { readInteractiveMaterialPackage } from "./interactive-material.mjs";
import { installInteractiveHtmlDensityBridge } from "./interactive-html-state-bridge.mjs";

test("strict authoring, legacy loading and declared canvas contracts", async t => {
  const root = await mkdtemp(path.join(tmpdir(), "density-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const id = path.basename(root);
  const write = (name, value) => writeFile(path.join(root, name), value);
  const manifest = displayDensity => write("manifest.json", JSON.stringify({
    id, format: "tafelraum-interactive-html", schemaVersion: 1, title: "Test", entry: "index.html", displayDensity,
  }));
  const read = (requireDensity = true) => readInteractiveMaterialPackage(root, id, { requireDensity, checkRoom: true });
  await manifest();
  await write("index.html", "<canvas></canvas>");
  assert.equal(Object.hasOwn(await read(false), "displayDensity"), false);
  await assert.rejects(read(), /require-density/);
  await manifest("native");
  await assert.rejects(read(), /v1/);
  await write("index.html", '<svg></svg><!-- <canvas> --><input>');
  assert.equal((await read()).displayDensity, "native");
  await manifest("v1");
  await assert.rejects(read(), /data-tafelraum-paint/);
  await write("index.html", '<div data-tafelraum-paint>2:30</div>');
  assert.equal((await read()).displayDensity, "v1");
  await write("index.html", '<canvas></canvas><script src="draw.js"></script>');
  const live = "window.tafelraumLive={getState(){return {}},applyState(){}};";
  await write("draw.js", live + "// window.tafelraumDisplay={redraw(d){}}");
  await assert.rejects(read(false), /redraw/);
  await write("draw.js", live + "window.tafelraumDisplay={redraw(d){paint(d)}}");
  await assert.rejects(read(), /data-tafelraum-paint/);
  await write("index.html", '<div data-tafelraum-paint><canvas></canvas></div><script src="draw.js"></script>');
  assert.equal((await read()).displayDensity, "v1");
});

test("only v1 screen entries receive density support", () => {
  const render = (displayDensity, path = "index.html", query = "") =>
    renderInteractiveMaterialHtml({}, "<body></body>", {entry: "index.html", displayDensity}, path,
      new URL("https://example.invalid/" + path + query)).toString();
  for (const html of [render(), render("native"), render("v1", "other.html"), render("v1", "index.html", "?chat-preview=workspace")])
    assert.doesNotMatch(html, /tafelraum:density-ready/);
  assert.match(render("v1"), /media="screen"[\s\S]*tafelraum:density-ready/);
});

test("redraw only on a changed, valid density from the parent", () => {
  const events = {}, calls = [], dataset = {};
  const parent = { postMessage: message => calls.push(message.type) };
  const window = { parent, addEventListener: (type, fn) => events[type] = fn,
    tafelraumDisplay: { redraw: d => calls.push(d) } };
  vm.runInNewContext(`(${installInteractiveHtmlDensityBridge.toString()})()`, { window, document: {documentElement: {dataset}, querySelector: () => null} });
  events.load();
  const send = (density, source = parent) => events.message({source, data: {type: "tafelraum:display-density", density}});
  send(2, {}); send(3); send("2"); send(1);
  assert.deepEqual(calls, ["tafelraum:density-ready"]);
  send(2); send(2);
  assert.equal(dataset.tafelraumDensity, "2");
  send(1);
  assert.deepEqual(calls, ["tafelraum:density-ready", 2, 1]);
});
