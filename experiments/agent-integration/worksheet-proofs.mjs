import {tmpdir} from 'node:os';
import {createHash, randomUUID} from 'node:crypto';
import {mkdtemp, open, readFile, realpath, rm, stat} from 'node:fs/promises';
import {basename, isAbsolute, join, relative, sep} from 'node:path';
import {
  worksheetPaths, archiveMaterialPath, bindMaterialDirectory, copyMaterialSource, withMaterialSnapshot,
} from './workspace-material.mjs';

const roles = ['worksheet', 'solution'];
const kinds = ['screen', 'print', 'filled'];
export const proofFields = {
  page: {type: 'string', enum: roles.flatMap(role => kinds.map(kind => role + '-' + kind))},
  number: {type: 'integer', minimum: 1},
  proofId: {type: 'string'},
};
const roleLabels = {worksheet: 'Arbeitsblatt', solution: 'Lösung'};
const kindLabels = {screen: 'Bildschirm', print: 'A4-Druck', filled: 'Bildschirm mit Testantworten'};
const versionPattern = /^h:[0-9a-f]{64}$/;
const pngSignature = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');

// Four automatic images cost at most 1.34 MiB of base64. The full page is
// available separately. Older tool images can still count toward the request.
const automaticImageBytes = 256 * 1024;
const automaticImageEdge = 1800;
const maxImageBytes = 8 * 1024 * 1024;
const maxStoredProofBytes = 32 * 1024 * 1024;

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
    throw Error(`Die geprüfte Fassung für „${roleLabels[member.role]}“ wurde geändert. Prüfe das Arbeitsblatt erneut.`);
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
  const expected = worksheetPaths(localSources[0] ?? '').length;
  if (new Set(localSources).size !== expected || sources.length !== expected
      || versions.length !== expected || !versions.every(version => versionPattern.test(version))
      || reports.length !== expected) {
    throw Error('Die Prüfung braucht Blatt und Lösung mit ihren ursprünglichen Quellversionen.');
  }
  const checkWorkspace = await bindMaterialDirectory(workspace);
  const assetFolder = sourcePath(workspace, assets);
  const files = new Set();
  const members = [];
  for (const [index, role] of roles.slice(0, expected).entries()) {
    const {plannedPages, actualPages, notes, images, exercised} = reports[index];
    const member = {role, source: localSources[index], version: versions[index],
      plannedPages, actualPages, notes: [...notes], images: []};
    if (!positivePage(plannedPages) || !positivePage(actualPages)) {
      throw Error(`Ungültiger Seitenumfang für „${roleLabels[role]}“.`);
    }
    if (exercised) member.notes.unshift('Im Prüfbrowser erfolgreich bediente Felder: ' + exercised + '.');
    const pages = new Map(kinds.map(kind => [kind, new Set()]));
    for (const {file, kind, page, attention} of images) {
      const numbers = pages.get(kind);
      if (typeof file !== 'string' || !/^[^/\\:\0]+\.png$/i.test(file) || files.has(file.toLowerCase())
          || !numbers || !positivePage(page) || numbers.has(page)) {
        throw Error(`Mehrdeutige oder ungültige Bildzuordnung für „${roleLabels[role]}“.`);
      }
      files.add(file.toLowerCase());
      numbers.add(page);
      const output = await bindImage(workspace, archiveMaterialPath(assetFolder, file), signal);
      member.images.push({kind, page, ...output, ...(attention && {attention:true})});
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
      throw Error('Das Prüfbild wurde seit der Prüfung verändert. Prüfe das Arbeitsblatt erneut.');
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

export async function verifyWorksheetProofs({workspace, members}, signal) {
  for (const member of members) {
    await verifySource(workspace, member, signal);
    for (const image of member.images) {
      if (!await matchingPreviewSize(workspace, image.path, image.version, maxImageBytes, signal)) {
        throw Error('Prüfbild fehlt oder wurde verändert. Prüfe das Arbeitsblatt erneut.');
      }
    }
  }
}

export async function worksheetProofReply(proofs, signal, previews = new Map(), previous) {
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
      // One screen slot per role. Prefer evidence of actual field use.
      // Keep the blank screen available on demand and the print cover intact.
      const preferred = kind === 'screen' ? 'filled' : 'print';
      const image = member.images.find(item => item.kind === preferred && item.attention && item.automatic)
        ?? member.images.find(item => item.kind === preferred && item.page === 1 && item.automatic)
        ?? member.images.find(item => item.kind === kind && item.page === 1);
      if (image?.automatic) {
        const block = await readProofImage(workspace, image, signal);
        const label = `${roleLabels[member.role]} ${kindLabels[image.kind]} ${image.page}`;
        // File versions include generated filenames. Compare the verified PNG itself.
        const digest = createHash('sha256').update(block.imageUrl).digest('hex');
        previews.set(label, digest);
        if (previous?.get(label) === digest) {
          summary.push(label + ' unverändert, vorige Ansicht gilt weiter.');
        } else {
          images.push(block);
          labels.push(label);
        }
      }
    }
    await verifySource(workspace, member, signal);
  }
  await checkWorkspace();
  signal?.throwIfAborted();
  return [{type: 'inputText', text: [
    'Technische Vorprüfung und verfügbare Renderbelege.',
    ...summary,
    `Beleg-ID ${proofs.id}. Beigefügte Bilder direkt prüfen. Für fehlende Details view_proof mit einer Hauptansicht und höchstens drei weiteren Ansichten nutzen.`,
    labels.length ? 'Beigefügte Bilder in Reihenfolge: ' + labels.join(', ') + '.' : 'Dieser Antwort sind keine Bilder beigefügt.',
    'Beurteile Lesbarkeit, Seitengestaltung, Schreibflächen, Aufgabenstruktur, Vollständigkeit und gegebenenfalls Übereinstimmung von Arbeitsblatt und Lösung an den relevanten Ansichten.',
  ].join('\n')}, ...images];
}

export async function viewWorksheetProof(proofs, args, signal) {
  signal?.throwIfAborted();
  if (!proofs || (args.proofId !== undefined && args.proofId !== proofs.id)) {
    throw Error('Diese Prüffassung ist nicht verfügbar. Verwende die Beleg-ID des aktuellen oder zuletzt gespeicherten Entwurfs.');
  }
  const {additional = [], crop} = args;
  if (!Array.isArray(additional) || additional.length > 3 || (crop !== undefined && (additional.length || !crop
      || !['x','y','width','height'].every(key => Number.isInteger(crop[key]) && crop[key] >= 0 && crop[key] <= 8192)
      || !crop.width || !crop.height))) throw Error('Wähle bis zu vier Ansichten oder einen Ausschnitt.');
  const selected = [args,...additional].map(view => {
    const match = /^(worksheet|solution)-(screen|print|filled)$/.exec(view?.page);
    const page = view?.number === undefined ? 1 : view.number;
    if (!match || !positivePage(page)) throw Error('Wähle die Rolle, die Ansicht und eine Seitennummer ab 1.');
    const member = proofs.members.find(member => member.role === match[1]);
    const image = member?.images.find(image => image.kind === match[2] && image.page === page);
    if (!image) throw Error(`Für ${roleLabels[match[1]]}, ${kindLabels[match[2]]}, Seite ${page} gibt es kein Prüfbild.`);
    return {member, image};
  });
  const checkWorkspace = await bindMaterialDirectory(proofs.workspace);
  const members = new Set(selected.map(item => item.member));
  for (const member of members) await verifySource(proofs.workspace, member, signal);
  const blocks = [];
  for (const {image} of selected) blocks.push(await readProofImage(proofs.workspace, image, signal));
  if (crop || additional.length) {
    // Only decode verified snapshots in the existing offline raster sandbox.
    const {raster} = await import('./image-raster.mjs');
    const work = await mkdtemp(join(await realpath(tmpdir()), 'tafelraum-proof-'));
    try {
      const options = crop ? {action:'edit', regions:[crop]}
        : {action:'sheet', columns:2, width:540, height:680, padding:4};
      const images = blocks.map(block => block.imageUrl.split(',')[1]);
      const {files} = await raster(images, options, signal ?? AbortSignal.timeout(30000), work, proofs.workspace);
      blocks.splice(0, blocks.length, {type:'inputImage', imageUrl:'data:image/png;base64,' + files[0].png});
    } finally {
      await rm(work, {recursive:true, force:true});
    }
  }
  for (const member of members) await verifySource(proofs.workspace, member, signal);
  await checkWorkspace();
  signal?.throwIfAborted();
  return blocks;
}

// Offer creation consumes the original expected version. The archive/chat
// copier compares it with its own snapshot before accepting any preview bytes.
export function worksheetPreview(proofs) {
  const worksheet = proofs?.members.find(member => member.role === 'worksheet');
  const cover = worksheet?.images.find(image => image.kind === 'print' && image.page === 1);
  if (cover) return {root: proofs.workspace, path: cover.path, version: cover.version};
}

function completeProofImages({actualPages, images}) {
  if (!positivePage(actualPages) || !Array.isArray(images)) return false;
  return kinds.every(kind => {
    const pages = images.filter(image => image.kind === kind).map(image => image.page);
    if (kind === 'filled' && pages.length === 0) return true;
    return pages.length === actualPages && new Set(pages).size === actualPages
      && pages.every(page => positivePage(page) && page <= actualPages);
  }) && images.every(image => kinds.includes(image.kind) && versionPattern.test(image.version));
}

async function matchingPreviewSize(directory, name, version, maxBytes, signal) {
  try {
    return await withMaterialSnapshot({
      sourceRoot: directory, sourcePath: name, maxBytes, signal, timeout: 15_000,
    }, async (file, observed) => observed === version ? (await stat(file)).size : undefined);
  } catch {
    signal?.throwIfAborted();
  }
}

// The offer has already frozen its HTML packages. Proofs are optional and
// become available together only after every page has been verified.
export async function preserveWorksheetProofs({proofs, files, directory, signal}) {
  signal?.throwIfAborted();
  const expected = worksheetPaths(files?.[0]?.name ?? '').length;
  if (!proofs || proofs.members.length !== expected || files?.length !== expected) return;
  const members = [];
  for (const [index, role] of roles.slice(0, expected).entries()) {
    const member = proofs.members[index];
    const {name, version, packageFolder} = files[index];
    if (member.role !== role || !packageFolder || member.version !== version || typeof name !== 'string'
        || !/^[^/\\:\0]+$/.test(name) || name === '.' || name === '..' || !completeProofImages(member)) return;
    members.push({role, source: name, version, plannedPages: member.plannedPages,
      actualPages: member.actualPages, images: []});
  }

  let staging;
  let checkDirectory;
  let checkStaging;
  let complete = false;
  try {
    checkDirectory = await bindMaterialDirectory(directory);
    const checkWorkspace = await bindMaterialDirectory(proofs.workspace);
    for (const member of members) await verifySource(directory, member, signal);
    await checkDirectory();
    staging = await mkdtemp(join(directory, 'worksheet-proofs-'));
    checkStaging = await bindMaterialDirectory(staging);
    let remaining = maxStoredProofBytes;
    for (const [index, member] of members.entries()) {
      for (const {kind, page, path, version} of proofs.members[index].images) {
        signal?.throwIfAborted();
        const name = basename(path);
        const maxBytes = Math.min(remaining, maxImageBytes);
        if (member.role === 'worksheet' && kind === 'print' && page === 1) {
          const size = await matchingPreviewSize(directory, name, version, maxBytes, signal);
          if (size !== undefined) {
            remaining -= size;
            member.images.push({kind, page, path: name, version});
            continue;
          }
        }
        await checkStaging();
        const copied = await copyMaterialSource({
          sourceRoot: proofs.workspace, sourcePath: path, destinationRoot: staging, maxBytes, signal, timeout: 15_000,
        });
        if (copied !== version) return;
        remaining -= (await stat(join(staging, name))).size;
        member.images.push({kind, page, path: join(basename(staging), name), version});
      }
    }
    await checkWorkspace();
    await checkStaging();
    await checkDirectory();
    signal?.throwIfAborted();
    complete = true;
    return {id: proofs.id, members};
  } catch {
    signal?.throwIfAborted();
  } finally {
    if (!complete && staging && checkStaging) {
      await checkDirectory().then(checkStaging).then(() => rm(staging, {recursive: true, force: true})).catch(() => {});
    }
    signal?.throwIfAborted();
  }
}

export function describeStoredProofs(stored) {
  if (!stored) return;
  return {proofId: stored.id, pages: stored.members.flatMap(member => member.images.map(
    ({kind, page}) => ({page: `${member.role}-${kind}`, number: page}),
  ))};
}
