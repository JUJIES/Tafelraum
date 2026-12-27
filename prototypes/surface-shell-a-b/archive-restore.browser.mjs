// Run after the production web build. Reuse the origin and browser storage,
// while changing the archive and restarting the server as on desktop.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { PNG } from "pngjs";
import { chromium, webkit } from "playwright";
import { createDesktopServer, initializeEmptyArchive } from "./desktop-server.mjs";

const image = {
  id: "fixture", fileId: "shared", type: "image", status: "saved", scale: [1, 1], crop: null,
  x: 60, y: 70, width: 216, height: 144, angle: 0, strokeColor: "#253b51",
  backgroundColor: "transparent", fillStyle: "solid", strokeWidth: 1, strokeStyle: "solid",
  roughness: 0, opacity: 100, groupIds: [], frameId: null, roundness: null, seed: 3,
  version: 1, versionNonce: 7, isDeleted: false, boundElements: [], updated: 1, link: null, locked: false,
};

async function seed(url, color) {
  const png = new PNG({ width: 432, height: 288 });
  for (let i = 0; i < png.data.length; i += 4) png.data.set(color, i);
  // Keep the solid colour predictable but exercise the large-file opening path.
  const dataURL = "data:image/png;base64," + PNG.sync.write(png, { deflateLevel: 0 }).toString("base64");
  assert.ok(dataURL.length > 64 * 1024);
  const put = async (part, data, headers = {}) => {
    const response = await fetch(url + part, {
      method: "PUT", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(data),
    });
    assert.equal(response.status, 200);
  };
  await put("assets", { files: [{ id: image.fileId, dataURL, created: 1, mimeType: "image/png" }] });
  await put("board", { schemaVersion: 1, elements: [image], viewport: {
    scrollX: 0, scrollY: 0, zoom: { value: 1 },
  } }, { "If-None-Match": "*" });
}

for (const engine of [webkit, chromium]) {
  const root = await mkdtemp(join(tmpdir(), "archive-restore-"));
  const browser = await engine.launch();
  try {
    const context = await browser.newContext();
    let port = 0;
    for (const [name, color] of [["a", [208, 24, 28, 255]], ["b", [19, 208, 38, 255]]]) {
      const archiveRoot = join(root, name);
      await initializeEmptyArchive(archiveRoot);
      const server = await createDesktopServer({ archiveRoot, webRoot: resolve("dist"), port });
      try {
        port ||= server.address().port;
        assert.equal(server.address().port, port);
        const origin = "http://127.0.0.1:" + port;
        await seed(origin + "/api/archive/lessons/lesson-start/", color);
        const page = await context.newPage();
        await page.route("**/*", route => route.request().url().startsWith(origin + "/")
          ? route.continue() : route.abort());
        await page.addInitScript(() => {
          const decode = HTMLImageElement.prototype.decode;
          window.openingDecodes = 0;
          HTMLImageElement.prototype.decode = function () {
            if (this.src.startsWith("data:image/png;") && this.src.length > 64 * 1024) window.openingDecodes++;
            return decode.call(this);
          };
        });
        await page.goto(origin + "/?dev=1");
        await page.waitForFunction(expected => {
          const canvas = document.querySelector(".canvas-engine canvas.static");
          const pixel = canvas?.getContext("2d").getImageData(165, 141, 1, 1).data;
          return pixel && expected.every((value, i) => Math.abs(pixel[i] - value) < 5);
        }, color);
        assert.equal(await page.evaluate(() => window.openingDecodes), 1);
        await page.close();
      } finally {
        server.closeAllConnections();
        await new Promise(resolve => server.close(resolve));
      }
    }
    console.log(engine.name(), "restored image verified at the same origin");
  } finally {
    await browser.close();
    await rm(root, { recursive: true, force: true });
  }
}
