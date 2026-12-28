import {excalidrawRendererPlugin} from "./excalidraw-renderer-plugin.ts";
import { pdfJsWasmDirectory } from "./src/pdfjs-assets.ts";
import {agentKitPlugin} from './agent-kit-plugin.mjs';
import {localExcalidrawFonts} from "./excalidraw-fonts-plugin.ts";
import {canvasAgentPlugin,teachingAgentPlugin} from './canvas-agent-server.mjs';
import {aiSettingsPlugins} from './ai-settings-extension.mjs';
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";
import { createArchivePlugin } from "./archive-server.mjs";
import { mobileCapturePlugin } from "./mobile-capture-plugin.mjs";
import { documentImagePlugin } from "./document-image-server.mjs";
import { fileURLToPath } from "node:url";

const pdfJsWasmAssetNames = [
  "jbig2.wasm",
  "jbig2_nowasm_fallback.js",
  "openjpeg.wasm",
  "openjpeg_nowasm_fallback.js",
  "qcms_bg.wasm",
] as const;
const pdfJsWasmRoot = new URL("./node_modules/pdfjs-dist/wasm/", import.meta.url);
const packageVersion = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")).version as string;

function pdfJsWasmAssetsPlugin() {
  const assetForRequest = (requestUrl: string | undefined) => {
    if (!requestUrl) return null;
    const pathname = new URL(requestUrl, "http://tafelraum.local").pathname;
    const prefix = "/" + pdfJsWasmDirectory;
    if (!pathname.startsWith(prefix)) return null;
    const name = decodeURIComponent(pathname.slice(prefix.length));
    return pdfJsWasmAssetNames.find((candidate) => candidate === name) ?? null;
  };
  const serveAsset = (request: { url?: string }, response: { end(body: Buffer): void; statusCode: number; setHeader(name: string, value: string): void }, next: () => void) => {
    // A PDF module worker runs outside the window. Serve its pinned bytes before Vite adds its development client.
    if (request.url?.split("?")[0] === "/pdfjs-worker/pdf.worker.min.mjs") {
      response.statusCode = 200;
      response.setHeader("Content-Type", "text/javascript; charset=utf-8");
      response.setHeader("Cache-Control", "no-cache");
      response.end(readFileSync(new URL("./node_modules/pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url)));
      return;
    }
    const name = assetForRequest(request.url);
    if (!name) {
      next();
      return;
    }
    response.statusCode = 200;
    response.setHeader("Content-Type", name.endsWith(".wasm") ? "application/wasm" : "text/javascript; charset=utf-8");
    response.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    response.end(readFileSync(new URL(name, pdfJsWasmRoot)));
  };

  return {
    name: "tafelraum-pdfjs-wasm-assets",
    configureServer(server: { middlewares: { use(handler: typeof serveAsset): void } }) {
      server.middlewares.use(serveAsset);
    },
    generateBundle(this: { emitFile(asset: { fileName: string; source: Buffer; type: "asset" }): void }) {
      for (const name of pdfJsWasmAssetNames) {
        this.emitFile({
          type: "asset",
          fileName: pdfJsWasmDirectory + name,
          source: readFileSync(new URL(name, pdfJsWasmRoot)),
        });
      }
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, ".", "");
  const archiveRootUrl = env.TAFELRAUM_ARCHIVE_ROOT_URL
    ? new URL(env.TAFELRAUM_ARCHIVE_ROOT_URL)
    : new URL("../../data/unterrichtsarchiv/", import.meta.url);
  return {
    // Build the three entries together so the teacher and practice share UI chunks.
    appType: "mpa",
    build: { rolldownOptions: { input: {
      main: fileURLToPath(new URL('./index.html', import.meta.url)),
      room: fileURLToPath(new URL('./room.html', import.meta.url)),
      practice: fileURLToPath(new URL('./pilot/index.html', import.meta.url)),
    } } },
    // Surface Lab supersamples Excalidraw at a minimum of 2x.
    define: {
      "window.devicePixelRatio": "Math.max(window.devicePixelRatio, 2)",
      __TAFELRAUM_VERSION__: JSON.stringify(packageVersion),
    },
    plugins: [
      react(),
      localExcalidrawFonts(),
      excalidrawRendererPlugin(),
      agentKitPlugin(),
      canvasAgentPlugin(),
      teachingAgentPlugin(),
      ...aiSettingsPlugins(),
      pdfJsWasmAssetsPlugin(),
      documentImagePlugin({configPath: env.TAFELRAUM_DOCUMENT_IMAGE_CONFIG_PATH || fileURLToPath(new URL('../../local-data/document-image.json',import.meta.url))}),
      createArchivePlugin({ archiveRootUrl }),
      mobileCapturePlugin({configPath: env.TAFELRAUM_CAPTURE_CONFIG_PATH || fileURLToPath(new URL('../../local-data/mobile-capture.json',import.meta.url))}),
    ],
  };
});
