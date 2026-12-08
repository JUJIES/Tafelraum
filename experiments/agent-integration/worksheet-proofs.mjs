import {randomUUID} from 'node:crypto';
import {open, readFile} from 'node:fs/promises';
import {isAbsolute, relative, sep} from 'node:path';
import {
  archiveMaterialPath, bindMaterialDirectory, copyMaterialSource, withMaterialSnapshot,
} from './workspace-material.mjs';

const roles = ['worksheet', 'solution'];
const kinds = ['screen', 'print', 'filled'];
const roleLabels = {worksheet: 'Arbeitsblatt', solution: 'Lösung'};
const kindLabels = {screen: 'Bildschirm', print: 'A4-Druck', filled: 'Bildschirm mit Testantworten'};
const versionPattern = /^h:[0-9a-f]{64}$/;
const pngSignature = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');

// Four automatic images cost at most 1.34 MiB of base64. The full page is
// available separately. Older tool images can still count toward the request.
const automaticImageBytes = 256 * 1024;
const automaticImageEdge = 1800;
const maxImageBytes = 8 * 1024 * 1024;

function sourcePath(workspace, path) {
  const local = isAbsolute(path) && relative(workspace, path);
  if (!local || isAbsolute(local) || local === '..' || local.startsWith('..' + sep)) {
    throw Error('Prüfbelege brauchen einen geschützten Materialordner.');
  }
  return local;
}

function imageSnapshot(workspace, path, signal, use) {
  return withMaterialSnapshot({
    sourceRoot: workspace, sourcePath: path, signal, timeout: 15_000, maxBytes: maxImageBytes,
  }, use);
}

async function verifySource(workspace, member, signal) {
  const version = await copyMaterialSource({
    sourceRoot: workspace, sourcePath: member.source, destinationRoot: '', packageFolder: true, signal, timeout: 30_000,
  });
  if (version !== member.version) {
    throw Error(`Die geprüfte Fassung für „${roleLabels[member.role]}“ wurde geändert. Prüfe das Paar erneut.`);
  }
}

async function bindImage(workspace, path, signal) {
  return imageSnapshot(workspace, path, signal, async (file, version) => {
    const handle = await open(file, 'r');
    try {
      const header = Buffer.alloc(24);
      const {bytesRead} = await handle.read(header);
      const width = header.readUInt32BE(16);
      const height = header.readUInt32BE(20);
      if (bytesRead !== header.length || !header.subarray(0, 16).equals(pngSignature)
          || !width || !height) {
        throw Error('Die Prüfung hat ein ungültiges PNG-Prüfbild erzeugt.');
      }
      const {size} = await handle.stat();
      return {path, version, automatic: size <= automaticImageBytes && Math.max(width, height) <= automaticImageEdge};
    } finally {
      await handle.close();
    }
  });
}

function positivePage(value) {
  return Number.isSafeInteger(value) && value >= 1;
}

// The checker owns the mapping from page and rendered state to a fresh file.
// Only the protected renderer's output and the source versions taken before
// rendering may establish this record. Later readers only verify it.
export async function bindWorksheetProofs({workspace, assets, sources, versions, reports, signal}) {
  signal?.throwIfAborted();
  const localSources = sources.map(path => sourcePath(workspace, path));
  if (new Set(localSources).size !== roles.length || sources.length !== roles.length
      || versions.length !== roles.length || !versions.every(version => versionPattern.test(version))
      || reports.length !== roles.length) {
    throw Error('Die Prüfung braucht Blatt und Lösung mit ihren ursprünglichen Quellversionen.');
  }
  const checkWorkspace = await bindMaterialDirectory(workspace);
  const assetFolder = sourcePath(workspace, assets);
  const files = new Set();
  const members = [];
  for (const [index, role] of roles.entries()) {
    const {plannedPages, actualPages, notes, images} = reports[index];
    const member = {role, source: localSources[index], version: versions[index],
      plannedPages, actualPages, notes: [...notes], images: []};
    if (!positivePage(plannedPages) || !positivePage(actualPages)) {
      throw Error(`Ungültiger Seitenumfang für „${roleLabels[role]}“.`);
    }
    const pages = new Map(kinds.map(kind => [kind, new Set()]));
    for (const {file, kind, page} of images) {
      const numbers = pages.get(kind);
      if (typeof file !== 'string' || !/^[^/\\:\0]+\.png$/i.test(file) || files.has(file.toLowerCase())
          || !numbers || !positivePage(page) || numbers.has(page)) {
        throw Error(`Mehrdeutige oder ungültige Bildzuordnung für „${roleLabels[role]}“.`);
      }
      files.add(file.toLowerCase());
      numbers.add(page);
      const output = await bindImage(workspace, archiveMaterialPath(assetFolder, file), signal);
      member.images.push({kind, page, ...output});
    }
    const print = pages.get('print');
    if (print.size !== actualPages || [...print].some(page => page > actualPages) || !pages.get('screen').has(1)) {
      throw Error(`Die Prüfung für „${roleLabels[role]}“ hat keine vollständigen Druckbelege oder keine Bildschirmansicht geliefert.`);
    }
    members.push(member);
  }
  for (const member of members) await verifySource(workspace, member, signal);
  await checkWorkspace();
  signal?.throwIfAborted();
  return {id: randomUUID(), workspace, members};
}

async function readProofImage(workspace, image, signal) {
  return imageSnapshot(workspace, image.path, signal, async (file, version) => {
    if (version !== image.version) {
      throw Error('Das Prüfbild wurde seit der Prüfung verändert. Prüfe das Paar erneut.');
    }
    const bytes = await readFile(file, {signal});
    return {type: 'inputImage', imageUrl: 'data:image/png;base64,' + bytes.toString('base64')};
  });
}

function describePages(member, kind) {
  const pages = member.images.filter(image => image.kind === kind).map(image => image.page).sort((a, b) => a - b);
  return pages.length > 0
    ? `${kindLabels[kind]} ${pages.join(', ')} (page: "${member.role}-${kind}")`
    : undefined;
}

export async function worksheetProofReply(proofs, signal) {
  signal?.throwIfAborted();
  const {workspace, members} = proofs;
  const checkWorkspace = await bindMaterialDirectory(workspace);
  const summary = members.flatMap(member => [
    `${roleLabels[member.role]} – geplante A4-Seiten ${member.plannedPages}, gerenderte A4-Seiten ${member.actualPages}.`,
    ...kinds.map(kind => describePages(member, kind)).filter(Boolean),
    ...member.notes,
  ]);
  const images = [];
  const labels = [];
  for (const member of members) {
    for (const kind of ['screen', 'print']) {
      const image = member.images.find(image => image.kind === kind && image.page === 1);
      if (image?.automatic) {
        images.push(await readProofImage(workspace, image, signal));
        labels.push(`${roleLabels[member.role]} ${kindLabels[kind]} 1`);
      }
    }
    await verifySource(workspace, member, signal);
  }
  await checkWorkspace();
  signal?.throwIfAborted();
  return [{type: 'inputText', text: [
    'Technische Vorprüfung und verfügbare Renderbelege.',
    ...summary,
    `Beleg-ID ${proofs.id}. Öffne weitere oder hier nicht gezeigte Ansichten einzeln mit view_proof. Verwende page aus der Übersicht, number für die Seitennummer und proofId für diese Fassung.`,
    labels.length ? 'Beigefügte Bilder in Reihenfolge: ' + labels.join(', ') + '.' : 'Dieser Antwort sind keine Bilder beigefügt.',
    'Beurteile Lesbarkeit, Seitengestaltung, Schreibflächen, Aufgabenstruktur, Vollständigkeit und Übereinstimmung von Arbeitsblatt und Lösung an den relevanten Ansichten.',
  ].join('\n')}, ...images];
}

export async function viewWorksheetProof(proofs, args, signal) {
  signal?.throwIfAborted();
  const match = /^(worksheet|solution)-(screen|print|filled)$/.exec(args.page);
  const page = args.number === undefined ? 1 : args.number;
  if (!proofs || (args.proofId !== undefined && args.proofId !== proofs.id)) {
    throw Error('Diese Prüffassung ist nicht verfügbar. Verwende die Beleg-ID des aktuellen oder zuletzt gespeicherten Paars.');
  }
  if (!match || !positivePage(page)) throw Error('Wähle die Rolle, die Ansicht und eine Seitennummer ab 1.');
  const member = proofs.members.find(member => member.role === match[1]);
  const image = member?.images.find(image => image.kind === match[2] && image.page === page);
  if (!image) throw Error(`Für ${roleLabels[match[1]]}, ${kindLabels[match[2]]}, Seite ${page} gibt es kein Prüfbild.`);

  const checkWorkspace = await bindMaterialDirectory(proofs.workspace);
  await verifySource(proofs.workspace, member, signal);
  const block = await readProofImage(proofs.workspace, image, signal);
  await verifySource(proofs.workspace, member, signal);
  await checkWorkspace();
  signal?.throwIfAborted();
  return [block];
}

// Offer creation consumes the original expected version. The archive/chat
// copier compares it with its own snapshot before accepting any preview bytes.
export function worksheetPreview(proofs) {
  const worksheet = proofs?.members.find(member => member.role === 'worksheet');
  const cover = worksheet?.images.find(image => image.kind === 'print' && image.page === 1);
  if (cover) return {root: proofs.workspace, path: cover.path, version: cover.version};
}
