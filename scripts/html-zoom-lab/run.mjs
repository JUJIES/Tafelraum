// macOS-only isolated renderer experiment. No production archive or running app.
import { spawn, execFileSync } from "node:child_process";
import { summarize, summarizeLoad, verifySelective, verifyTeacherTrial, verifyCanvasPaint } from "./summary.mjs";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { localExcalidrawFonts } from "../../prototypes/surface-shell-a-b/excalidraw-fonts-plugin.ts";
import { createArchiveMiddleware } from "../../prototypes/surface-shell-a-b/archive-server.mjs";
import { initializeEmptyArchive } from "../../prototypes/surface-shell-a-b/desktop-server.mjs";

const cwd = import.meta.dirname;
const root = fileURLToPath(new URL("../../prototypes/surface-shell-a-b/", import.meta.url));
const require = createRequire(path.join(root, "package.json"));
const { createServer } = await import(require.resolve("vite"));
const { default: react } = await import(require.resolve("@vitejs/plugin-react"));
const side = Number(process.argv[3]);
const teacher = process.argv.includes("--teacher");
const hostDensity = process.argv.includes("--host-density");
const selective = hostDensity || process.argv.includes("--selective");
const settle = process.argv.includes("--settle");
const load = process.argv.includes("--load");
const control = process.argv.includes("--drawing")
  ? "drawing"
  : process.argv.includes("--html")
    ? "html"
    : "mixed";
const method = process.argv.includes("--direct")
  ? "direct"
  : process.argv.includes("--wheel")
    ? "wheel"
    : "gesture";
if (
  (!load && (control !== "mixed" || method !== "gesture")) ||
  (process.argv.includes("--direct") && process.argv.includes("--wheel")) ||
  (process.argv.includes("--drawing") && process.argv.includes("--html"))
)
  throw Error("Choose one load scene and one camera method");
if (settle && (!load || control === "html" || method !== "gesture"))
  throw Error("Use --settle with --load and drawing elements");
if (selective && (side !== 3 || !load || settle || control === "drawing" || (!teacher && process.argv[2] !== "1")))
  throw Error("Use 1 3 --load --selective [--room]");
const room = process.argv.includes("--room");
const clips = process.argv.includes("--clips");
if (clips && (!room || !load || settle || selective || side !== 3 || control === "html" || method !== "gesture"))
  throw Error("Use 1|2 3 --load --room --clips [--drawing]");
if (teacher && (!room || !load || clips)) throw Error("Use --teacher with --load --room without --clips");
const factor = process.argv[2] ?? "3";
if (load ? !["1", "2"].includes(factor) || ![2, 3].includes(side) : !["2", "3"].includes(factor))
  throw Error("Use 2 or 3, or 1|2 2|3 --load [--room]");
const input = process.argv.includes("--input");
const steady = process.argv.includes("--steady");
const framed = steady || input || process.argv.includes("--framed");
if ((room && !load) || (load && framed))
  throw Error("Use --room only with --load and omit gesture flags");
if (framed && factor !== "2") throw Error("Input probe uses factor 2");
const temporary = await mkdtemp(path.join(tmpdir(), "html-zoom-"));
const archive = path.join(temporary, "archive");
const output = path.resolve(
  cwd,
  "../../output/html-zoom-lab",
  load
    ? `${teacher ? "teacher-" : ""}${hostDensity ? "host-" : selective ? "visible-" : ""}${clips ? "clips-" : settle ? "settle-" : ""}${method}-${control}-load-${side}-${room ? "room" : "solo"}-${factor}x`
    : factor + (input ? "x-input" : framed ? "x-framed" : "x") + (steady ? "-steady" : ""),
);
await mkdir(output, { recursive: true });
let server;
try {
  const meter = path.join(temporary, "meter");
  execFileSync("swiftc", ["-swift-version", "6", load ? "Load.swift" : "Meter.swift", "-o", meter], {
    cwd,
  });
  await initializeEmptyArchive(archive);
  const catalogPath = path.join(archive, "archive.json");
  const catalog = JSON.parse(await readFile(catalogPath, "utf8"));
  catalog.catalog.lessons[0].materialBasis = {
    scope: "lesson",
    archivePath: "material",
    archiveSeriesId: "series-start",
  };
  await writeFile(catalogPath, JSON.stringify(catalog));
  const pkg = path.join(archive, "material/interaktiv/points");
  await mkdir(pkg, { recursive: true });
  await writeFile(
    path.join(pkg, "manifest.json"),
    JSON.stringify({
      format: "tafelraum-interactive-html",
      schemaVersion: 1,
      ...(hostDensity ? {displayDensity:"v1"} : {}),
      id: "points",
      title: "Zoom",
      entry: "index.html",
      defaultViewport: { width: 360, height: 320 },
    }),
  );
  const sheet = await readFile(path.join(cwd, "sheet.html"), "utf8");
  const extra = selective ? await readFile(path.join(cwd, "selective.html"), "utf8") : "";
  await writeFile(path.join(pkg, "index.html"), sheet + extra);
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
          if (load && id.endsWith("/src/live/clip.browser.tsx"))
            return (
              code +
              `
              import {applyCanvasZoom} from "../canvas/canvas-camera-commands";
              window.labElements=convertToExcalidrawElements;
              window.labZoom=applyCanvasZoom;
              window.labNever=CaptureUpdateAction.NEVER;
            `
            );
        },
        configureServer(vite) {
          vite.middlewares.use((req, res, next) => {
            if (req.url?.split("?")[0] !== "/input-lab") return next();
            res.setHeader("Content-Type", "text/html");
            res.end(
              `<!doctype html><style>body{margin:0;overflow:hidden}iframe{position:fixed;left:0;top:0;display:block;border:none;transform-origin:0 0}</style><iframe width="1160" height="840" ${load ? "" : 'src="/src/live/clip.browser.html?lesson=lesson-start"'}></iframe>`,
            );
          });
          vite.middlewares.use(createArchiveMiddleware(archive));
        },
      },
    ],
  });
  await server.listen();
  const teacherPath = teacher && factor === "1" ? "/src/live/clip.browser.html?lesson=lesson-start&" : "/input-lab?";
  const url =
    "http://127.0.0.1:" +
    server.httpServer.address().port +
    (load
      ? `${teacherPath}teacher=${Number(teacher)}&clips=${Number(clips)}&selective=${Number(selective)}&density=${Number(hostDensity)}&settle=${Number(settle)}&method=${method}&control=${control}&side=${side}&live=${Number(room)}`
      : framed
        ? "/input-lab?" + new URLSearchParams({ gestures: String(input), steady: String(steady) })
        : "/src/live/clip.browser.html?lesson=lesson-start");
  const child = spawn(meter, [url, path.join(output, "board"), factor], {
    cwd,
    stdio: ["ignore", "pipe", "inherit"],
  });
  let log = "";
  child.stdout.on("data", (chunk) => {
    log += chunk;
  });
  const code = await new Promise((resolve, reject) => child.on("error", reject).on("close", resolve));
  await writeFile(path.join(output, "raw.log"), log);
  if (load) {
    if (code !== 0) throw Error("Native load probe failed. See raw.log in " + output);
    const results = summarizeLoad(log, room, settle, clips);
    if (teacher) results.views = verifyTeacherTrial(log, Number(factor));
    if (selective) {
      const { PNG } = require("pngjs");
      results.selective = verifySelective(log, room, hostDensity);
      for (const sample of results.selective) {
        const file = path.join(output, `board-${sample.role}-${sample.mode}.png`);
        verifyCanvasPaint(PNG.sync.read(await readFile(file)), sample);
      }
    }
    await writeFile(path.join(output, "summary.json"), JSON.stringify(results, null, 2));
    console.log(output, results);
  } else {
    const results = summarize(log);
    if (!input)
      console.log(
        output,
        results.improvementMs,
        results.liveMs,
        results.misalignedSamples,
        results.timings,
      );
    await writeFile(path.join(output, "summary.json"), JSON.stringify(results, null, 2));
    if (code !== 0) throw Error("Native measurement failed. See raw.log in " + output);
    const clicks = results.checks.filter((event) => event.lab === "click");
    const states = results.checks.filter((event) => event.lab === "state");
    if (
      states.length !== (input ? 4 : 10) ||
      !states.every(
        (s) => s.width === 360 && s.height === 320 && s.value === "XYZ" && s.scrollY === 100,
      ) ||
      clicks.length !== (input ? 3 : 6) ||
      !clicks.every((c) => c.target === "BUTTON" && c.x === clicks[0].x && c.y === clicks[0].y)
    ) {
      throw Error("Unexpected iframe layout, scroll, field value or click. Inspect summary.json");
    }
    if (input) {
      const geometry = results.checks.filter((event) => event.lab === "geometry");
      console.log(
        output,
        geometry.length,
        "geometry checks, max deviation (px)",
        Math.max(...geometry.map((event) => event.error)),
      );
    } else if (results.improvementMs.length !== 4)
      console.warn("Check screenshots and raw scanlines before interpreting latency.");
  }
} finally {
  await server?.close();
  await rm(temporary, { recursive: true, force: true });
}
