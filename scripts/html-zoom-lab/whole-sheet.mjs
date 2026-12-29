import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { localExcalidrawFonts } from "../../prototypes/surface-shell-a-b/excalidraw-fonts-plugin.ts";
import { createArchiveMiddleware } from "../../prototypes/surface-shell-a-b/archive-server.mjs";
import { initializeEmptyArchive } from "../../prototypes/surface-shell-a-b/desktop-server.mjs";

const cwd = import.meta.dirname;
const root = fileURLToPath(
  new URL("../../prototypes/surface-shell-a-b/", import.meta.url),
);
const require = createRequire(path.join(root, "package.json"));
const { createServer } = await import(require.resolve("vite"));
const { default: react } = await import(
  require.resolve("@vitejs/plugin-react")
);
const temporary = await mkdtemp(path.join(tmpdir(), "tafelraum-full-sheet-"));
const archive = path.join(temporary, "archive");
const starter = path.join(cwd, "../../docs/agent-examples/starter-chart");
let server;
try {
  await initializeEmptyArchive(archive);
  const catalogPath = path.join(archive, "archive.json");
  const catalog = JSON.parse(await readFile(catalogPath, "utf8"));
  catalog.catalog.lessons[0].materialBasis = {
    scope: "lesson",
    archivePath: "material",
    archiveSeriesId: "series-start",
  };
  await writeFile(catalogPath, JSON.stringify(catalog));
  const pkg = path.join(archive, "material/interaktiv/starter-chart");
  await mkdir(pkg, { recursive: true });
  await writeFile(
    path.join(pkg, "manifest.json"),
    await readFile(path.join(starter, "manifest.json")),
  );
  const sheet = await readFile(path.join(starter, "index.html"), "utf8");
  const extra = await readFile(path.join(cwd, "whole-sheet.html"), "utf8");
  await writeFile(
    path.join(pkg, "index.html"),
    sheet + extra,
  );
  server = await createServer({
    configFile: false,
    root,
    cacheDir: path.join(temporary, "vite"),
    define: { __TAFELRAUM_VERSION__: JSON.stringify("zoom-test") },
    server: { host: "127.0.0.1", port: 0, hmr: false },
    plugins: [
      react(),
      localExcalidrawFonts(),
      {
        name: "test-archive",
        transform(code, id) {
          if (id.endsWith("/src/live/clip.browser.tsx"))
            return (
              code +
              '\nimport {applyCanvasZoom} from "../canvas/canvas-camera-commands";window.labZoom=applyCanvasZoom;window.resizeSheet=newElementWith;'
            );
        },
        configureServer(vite) {
          vite.middlewares.use((req, res, next) => {
            if (req.url != "/whole-sheet.js") return next();
            res.setHeader("Content-Type", "text/javascript");
            readFile(path.join(cwd, "whole-sheet.js"))
              .then((data) => res.end(data))
              .catch(next);
          });
          vite.middlewares.use(createArchiveMiddleware(archive));
        },
        transformIndexHtml(html, ctx) {
          if (ctx.path === "/src/live/clip.browser.html")
            return html
              .replace("Live Canvas · Clip-Test", "Tafelraum · Ganzblatt")
              .replace(
                "</html>",
                '<script type="module" src="/whole-sheet.js"></script></html>',
              );
        },
      },
    ],
  });
  await server.listen();
  console.log(
    server.resolvedUrls.local[0] +
      "src/live/clip.browser.html?lesson=lesson-start&shadows",
  );
  await new Promise((resolve) => {
    process.once("SIGTERM", resolve);
    process.once("SIGINT", resolve);
  });
} finally {
  await server?.close();
  await rm(temporary, { recursive: true, force: true });
}
