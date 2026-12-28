import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { listInteractiveMaterialFiles, readInteractiveMaterialPackage } from "../prototypes/surface-shell-a-b/interactive-material.mjs";

const exec = promisify(execFile);

function usage() {
  return `Interaktives Tafelraum-HTML-Paket prüfen

Pflicht:
  --source-dir <Pfad>    Paketordner mit manifest.json und HTML-Einstiegspunkt

Optional:
  --require-density    Für neue Pakete: Anzeigevertrag für Lehrertafel und Room verlangen
  --require-print      Für Arbeitsblätter: gemeinsame A4-Seiten für neue Arbeitsblätter verlangen
  --list-files         Geprüfte Paketdateien im JSON-Bericht aufführen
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
    if (argument === "--require-density") { options.requireDensity = true; continue; }
    if (argument === "--require-print") { options.requirePrint = true; continue; }
    if (argument === "--list-files") { options.listFiles = true; continue; }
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

export async function checkInteractiveMaterial({ sourceDirectory, requirePrint = false, requireDensity = false }) {
  if (!sourceDirectory) throw new Error("--source-dir fehlt.");
  const packageRoot = path.resolve(sourceDirectory);
  return readInteractiveMaterialPackage(packageRoot, path.basename(packageRoot), { requirePrint, requireDensity, checkRoom: true });
}

export async function checkPrintedPdf(filename, expectedPages, orientation, { signal, env } = {}) {
  if (!Number.isSafeInteger(expectedPages) || expectedPages < 1) {
    throw new Error("--pages benötigt die geplante Seitenzahl.");
  }
  const dpi = 144;
  const command = { signal, env: { ...process.env, ...env, LC_ALL: "C" }, timeout: 15_000 };
  const { stdout } = await exec("pdfinfo", ["-f", "1", "-l", String(expectedPages), filename], command);
  const actualPages = Number(/^Pages:\s+(\d+)\s*$/m.exec(stdout)?.[1]);
  if (!Number.isSafeInteger(actualPages) || actualPages < 1) throw new Error("Druck-PDF: Seitenzahl konnte nicht gelesen werden.");
  if (actualPages !== expectedPages) throw new Error(`Druck-PDF: ${actualPages} statt ${expectedPages} Seiten. Prüfe Umbrüche, Feldhöhen und doppelte Ränder. Im Druck die Seitenhöhe dem Inhalt anpassen.`);
  const sizes = [...stdout.matchAll(/^Page\s+(\d+)\s+size:\s+(\S+) x (\S+) pts/mg)];
  if (sizes.length !== actualPages) throw new Error("Druck-PDF: Seitenabmessungen konnten nicht gelesen werden.");
  for (const [, number, width, height] of sizes) {
    const millimetres = [Number(width), Number(height)].sort((a, b) => a - b).map(points => points * 25.4 / 72);
    if (millimetres.some((size, index) => !Number.isFinite(size) || Math.abs(size - [210, 297][index]) > 1)) {
      throw new Error(`page-${number}: Papierformat weicht von A4 ab.`);
    }
  }
  const results = [];
  for (let number = 1; number <= actualPages; number++) {
    const page = `page-${number}`;
    const limit = String(number);
    const { stdout: raster } = await exec("pdftoppm", [
      "-f", limit, "-l", limit, "-gray", "-r", String(dpi), "-singlefile", filename,
    ], { ...command, encoding: "buffer", maxBuffer: 3 * 1024 * 1024 });
    const header = /^P5\s+(\d+)\s+(\d+)\s+255\r?\n/.exec(raster.toString("ascii", 0, 64));
    if (!header) throw new Error(`${page}: Ungültiges Druckraster.`);
    const width = Number(header[1]), height = Number(header[2]);
    if (raster.length !== header[0].length + width * height) throw new Error(`${page}: Unvollständiges Druckraster.`);
    const mm = pixels => pixels * 25.4 / dpi;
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
    const measured = Object.fromEntries(Object.entries(margins).map(([edge, value]) => [edge, Number(value.toFixed(1))]));
    // One millimetre allows for raster rounding and strokes centred on a border.
    if (Math.min(margins.left, margins.right) < 12 || Math.min(margins.top, margins.bottom) < 9) {
      throw new Error(`${page}: Inhalt reicht in den vorgesehenen A4-Rand. Plane links/rechts je 13 mm und oben/unten je 10 mm ein. Gemessen in mm: ${JSON.stringify(measured)}`);
    }
    results.push(measured);
  }
  return results;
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
  const files = options.listFiles ? await listInteractiveMaterialFiles(options.sourceDirectory) : undefined;
  process.stdout.write(`${JSON.stringify({
    ok: true,
    id: material.id,
    title: material.title,
    entry: material.entry,
    defaultViewport: material.defaultViewport,
    displayDensity: material.displayDensity,
    live: material.live,
    print: material.print,
    printedMarginsMm,
    files,
    fileCount: material.fileCount,
    size: material.size,
  }, null, 2)}\n`);
}

if (import.meta.main ?? (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url)) {
  await main();
}
