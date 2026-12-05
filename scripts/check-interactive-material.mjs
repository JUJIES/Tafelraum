import { execFile } from "node:child_process";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { promisify } from "node:util";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { readInteractiveMaterialPackage } from "../prototypes/surface-shell-a-b/interactive-material.mjs";

function usage() {
  return `Interaktives Tafelraum-HTML-Paket prüfen

Pflicht:
  --source-dir <Pfad>    Paketordner mit manifest.json und HTML-Einstiegspunkt

Optional:
  --require-print      Für Arbeitsblätter: gemeinsame A4-Seiten für neue Arbeitsblätter verlangen
  --print-pdf <PDF> --pages <Anzahl>   Finale A4-Druck-PDF mit Poppler auf Umfang, Ausrichtung und Ränder prüfen
  --help

Die Prüfung verwendet denselben Paketvertrag wie Tafelraum und verändert
weder Quellordner noch Unterrichtsarchiv.
`;
}

function parseArguments(argv) {
  const options = {};
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--help") return { help: true };
    if (argument === "--require-print") { options.requirePrint = true; continue; }
    const value = argv[index + 1];
    if (!value || value.startsWith("--")) throw new Error(`Wert für ${argument} fehlt.`);
    index += 1;
    if (argument === "--source-dir") options.sourceDirectory = path.resolve(value);
    else if (argument === "--print-pdf") options.pdf = path.resolve(value);
    else if (argument === "--pages") options.pages = Number(value);
    else throw new Error(`Unbekannte Option ${argument}.`);
  }
  return options;
}

export async function checkInteractiveMaterial({ sourceDirectory, requirePrint = false }) {
  if (!sourceDirectory) throw new Error("--source-dir fehlt.");
  const packageRoot = path.resolve(sourceDirectory);
  return readInteractiveMaterialPackage(packageRoot, path.basename(packageRoot), { requirePrint, checkRoom: true });
}

async function checkPrintedPdf(filename, expectedPages, orientation) {
  if (!Number.isSafeInteger(expectedPages) || expectedPages < 1) {
    throw new Error("--pages benötigt die geplante Seitenzahl.");
  }
  const dpi = 144;
  const temp = await mkdtemp(path.join(tmpdir(), "worksheet-print-"));
  try {
    await promisify(execFile)("pdftoppm", ["-gray", "-r", String(dpi), filename, path.join(temp, "page")]);
    const pages = (await readdir(temp)).filter(name => /^page-\d+\.pgm$/.test(name)).sort();
    if (pages.length !== expectedPages) throw new Error(`Druck-PDF: ${pages.length} statt ${expectedPages} Seiten.`);
    const results = [];
    for (const page of pages) {
      const raster = await readFile(path.join(temp, page));
      const header = /^P5\s+(\d+)\s+(\d+)\s+255\r?\n/.exec(raster.toString("ascii", 0, 64));
      if (!header) throw new Error(`${page}: Ungültiges Druckraster.`);
      const width = Number(header[1]), height = Number(header[2]);
      const mm = pixels => pixels * 25.4 / dpi;
      if (Math.abs(mm(Math.min(width, height)) - 210) > 1 || Math.abs(mm(Math.max(width, height)) - 297) > 1) {
        throw new Error(`${page}: Papierformat weicht von A4 ab.`);
      }
      if ((width > height ? "landscape" : "portrait") !== orientation) {
        throw new Error(`${page}: A4-Ausrichtung entspricht nicht der Druckvorlage (${orientation}).`);
      }
      let left = width, right = -1, top = height, bottom = -1;
      for (let y = 0; y < height; y++) {
        const start = header[0].length + y * width;
        for (let x = 0; x < width; x++) {
          if (raster[start + x] >= 225) continue;
          left = Math.min(left, x); right = Math.max(right, x);
          top = Math.min(top, y); bottom = y;
        }
      }
      if (right < 0) throw new Error(`${page}: Leere Seite.`);
      const margins = { left: mm(left), right: mm(width - 1 - right), top: mm(top), bottom: mm(height - 1 - bottom) };
      // One millimetre allows for raster rounding and strokes centred on a border.
      if (Math.min(margins.left, margins.right) < 12 || Math.min(margins.top, margins.bottom) < 9) {
        throw new Error(`${page}: Inhalt reicht in den vorgesehenen A4-Rand. ${JSON.stringify(margins)}`);
      }
      results.push(Object.fromEntries(Object.entries(margins).map(([edge, value]) => [edge, Number(value.toFixed(1))])));
    }
    return results;
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

async function main() {
  const options = parseArguments(process.argv.slice(2));
  if (options.help) {
    process.stdout.write(usage());
    return;
  }
  if (options.pages !== undefined && !options.pdf) throw new Error("--pages benötigt --print-pdf.");
  const material = await checkInteractiveMaterial({ ...options, requirePrint: options.requirePrint || Boolean(options.pdf) });
  const printedMarginsMm = options.pdf ? await checkPrintedPdf(options.pdf, options.pages, material.print.orientation) : undefined;
  process.stdout.write(`${JSON.stringify({
    ok: true,
    id: material.id,
    title: material.title,
    entry: material.entry,
    defaultViewport: material.defaultViewport,
    live: material.live,
    print: material.print,
    printedMarginsMm,
    fileCount: material.fileCount,
    size: material.size,
  }, null, 2)}\n`);
}

if (import.meta.main ?? (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url)) {
  await main();
}
