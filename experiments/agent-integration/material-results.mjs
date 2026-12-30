import {createReadStream} from 'node:fs';
import {createHash, randomUUID} from 'node:crypto';
import {mkdir, open, readFile, rename, rm, stat, writeFile} from 'node:fs/promises';
import {basename, dirname, extname, join} from 'node:path';
import {preserveWorksheetProofs, describeStoredProofs, viewWorksheetProof} from './worksheet-proofs.mjs';
import {viewVideo} from './video-context.mjs';
import {attachmentInput, attachmentMaxBytes, materialHeaderType, verifiedContext} from './lesson-files.mjs';
import {listenToAudio, mediaTypes, videoHasAudio, videoPoster} from './listen-audio.mjs';
import {workingCopy} from './working-copy.mjs';
import {browserSnapshot, inspectMaterial} from './material-browser.mjs';
import {worksheetPaths, archiveMaterialPath, withMaterialSnapshot, bindMaterialDirectory, checkDigitalPackage, copyMaterialSource, materialWriteProof, withMaterialStaging} from './workspace-material.mjs';

import {serverModule} from './host-layout.mjs';

const {linkPlacementHint} = await import(serverModule('archive-server.mjs'));
const idPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const versionPattern = /^h:[a-f0-9]{64}$/;
const previewLimit = 16 * 1024 * 1024;
const fileLimit = 128 * 1024 * 1024;
const fileTypes = new Map([
  ['.png', 'image/png'], ['.jpg', 'image/jpeg'], ['.jpeg', 'image/jpeg'], ['.webp', 'image/webp'],
  ['.pdf', 'application/pdf'], ...mediaTypes,
]);

function isPdf(artifact) {
  return artifact.kind === 'file' && artifact.type === 'application/pdf' && artifact.files?.length === 1
    && !artifact.files[0].packageFolder && /\.pdf$/i.test(artifact.files[0].name);
}

function fileType(name) {
  const type = fileTypes.get(extname(name).toLowerCase());
  if (!type) throw Error('Verwende ein unterstütztes Bild, PDF, Audio oder MP4.');
  if (!/^[\p{L}\p{N}][\p{L}\p{M}\p{N} ._·()–—-]{0,127}$/u.test(name)) {
    throw Error('Der Dateiname muss mit einem Buchstaben oder einer Ziffer beginnen und darf höchstens 128 Zeichen enthalten.');
  }
  return type;
}

function sourceName(path) {
  if (typeof path !== 'string' || path.length > 500 || path.includes('\\') || path.includes('\0')
    || path.split('/').some(part => !part || part === '.' || part === '..')) {
    throw Error('Verwende einen relativen Materialpfad im Arbeitsbereich.');
  }
  return basename(path);
}

// Hold the same protected bytes across confirmation and archive import.
export async function withWorkspaceFile(workspace, stagingRoot, {path, name}, signal, use) {
  const source = sourceName(path);
  const type = fileType(source);
  const extension = extname(source);
  if (name !== undefined && (typeof name !== 'string' || !name.trim() || name !== name.trim())) {
    throw Error('Wähle einen Dateinamen ohne Endung.');
  }
  const title = name === undefined ? source : name + extension;
  fileType(title);
  return withMaterialSnapshot({sourceRoot: workspace, sourcePath: path, stagingRoot,
    signal, maxBytes: fileLimit, timeout: 30_000}, async (snapshot, version) => {
    const file = await open(snapshot, 'r');
    try {
      const {buffer, bytesRead} = await file.read(Buffer.alloc(12));
      if (materialHeaderType(source, buffer.subarray(0, bytesRead)) !== type) {
        throw Error('Dateiinhalt und Dateiendung stimmen nicht überein.');
      }
    } finally {
      await file.close();
    }
    const destination = join(dirname(snapshot), title);
    if (source !== title) await rename(snapshot, destination);
    signal.throwIfAborted();
    return use(destination, {title, key: JSON.stringify([version, title])});
  });
}

async function packageHasAudio(directory, inventory, signal) {
  if (inventory.some(item => item.size > 0 && item.mimeType.startsWith('audio/'))) return true;
  // Probe only the frozen, kit-checked MP4 assets. Share one timeout across
  // the package and leave the speech previews available if probing expires.
  const deadline = AbortSignal.timeout(10_000);
  const active = AbortSignal.any([signal, deadline]);
  try {
    for (const item of inventory) {
      if (!item.size || item.mimeType !== 'video/mp4') continue;
      active.throwIfAborted();
      if (await videoHasAudio(join(directory, item.path), active)) return true;
    }
  } catch (error) {
    signal.throwIfAborted();
    if (!deadline.aborted) throw error;
  }
  return false;
}

function safeLink(value) {
  const url = new URL(value);
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.href.length > 1800) {
    throw Error('Verwende einen öffentlichen HTTP- oder HTTPS-Link ohne Zugangsdaten.');
  }
  return url.href;
}

// A single frozen file or digital package has one verifiable archive counterpart.
export function recoverableMaterial(artifact) {
  return isPdf(artifact) || (['audio', 'image', 'video', 'interactive'].includes(artifact.kind) && artifact.files?.length === 1);
}

// Keep the last receipt readable by older hosts. A pending write must be
// resolved in its original lesson before another destination can be chosen.
export function materialAdoption({adoption, previousAdoptions}, lessonId) {
  if (!lessonId || adoption?.status !== 'confirmed' || adoption.lessonId === lessonId) return adoption;
  return previousAdoptions?.find(item => item.lessonId === lessonId);
}

export function recordMaterialAdoption(artifact, adoption) {
  const previousAdoptions = [artifact.adoption, ...(artifact.previousAdoptions ?? [])]
    .filter(item => item?.status === 'confirmed' && item.lessonId !== adoption.lessonId);
  return {...artifact, adoption, previousAdoptions};
}

export function projectMaterialResult(artifact, available, inProgress = false, lessonId) {
  const {id, kind, title} = artifact;
  const adoption = materialAdoption(artifact, lessonId);
  if (!available) return {id, kind, title: 'Materialergebnis', status: 'unavailable'};
  const status = adoption?.status === 'confirmed' ? 'confirmed' : inProgress ? 'pending' : adoption ? 'uncertain' : 'ready';
  return {id, title, kind, status,
    ...(kind === 'link' && linkPlacementHint(artifact.url)),
    ...(kind === 'worksheet' && artifact.files?.length === 1 && {withoutSolution: true}),
    ...(kind === 'worksheet' && artifact.orientation && {orientation: artifact.orientation}),
    ...(kind === 'interactive' && artifact.defaultViewport && {defaultViewport: artifact.defaultViewport}),
    ...(isPdf(artifact) && {pdf: true, preview: true}),
    ...(status === 'uncertain' && recoverableMaterial(artifact) && {recoverable: true}),
    ...(artifact.revisionOf && {revisionOf: artifact.revisionOf}),
    ...(artifact.hasAudio && {hasAudio: true}),
    ...(artifact.mediaEffectId && {mediaEffectId: artifact.mediaEffectId}),
    ...(adoption && {lessonId: adoption.lessonId}), ...(adoption?.references && {references: adoption.references}),
    ...((artifact.preview || artifact.type?.startsWith('image/') || artifact.type?.startsWith('audio/')) && {preview: true})};
}

export async function createMaterialResults({archive, getKit, checkArchive}) {
  const parent = join(archive, '_private', 'lesson-agent');
  const checkParent = await bindMaterialDirectory(parent);
  const root = join(parent, 'material-results');

  async function folder(conversationId, id, create) {
    if (!idPattern.test(conversationId) || !idPattern.test(id)) throw Error('Unbekanntes Materialergebnis.');
    await checkArchive();
    await checkParent();
    if (create) await mkdir(root, {mode: 0o700}).catch(error => {
      if (error.code !== 'EEXIST') throw error;
    });
    const checkRoot = await bindMaterialDirectory(root);
    const conversation = join(root, conversationId);
    if (create) await mkdir(conversation, {mode: 0o700}).catch(error => {
      if (error.code !== 'EEXIST') throw error;
    });
    const checkConversation = await bindMaterialDirectory(conversation);
    const directory = join(conversation, id);
    if (create) await mkdir(directory, {mode: 0o700});
    const checkDirectory = await bindMaterialDirectory(directory);
    return {directory, async verify() {
      await checkArchive();
      await checkParent();
      await checkRoot();
      await checkConversation();
      await checkDirectory();
    }};
  }

  async function copy({sourceRoot, sourcePath, destinationRoot, packageFolder, signal, maxBytes = fileLimit}) {
    const name = sourceName(sourcePath);
    const version = await copyMaterialSource({sourceRoot, sourcePath, destinationRoot, packageFolder, signal,
      timeout: 30_000, ...(packageFolder ? {} : {maxBytes})});
    return {name, version, packageFolder};
  }

  async function offer(conversationId, request, signal, effects) {
    const title = request.title?.trim();
    if (!title || title.length > 100 || /[\u0000-\u001f]/.test(title) || title.startsWith('--')) throw Error('Gib dem Material einen kurzen Titel.');
    if (request.kind === 'worksheet' && (request.files?.length !== worksheetPaths(request.files?.[0]?.path ?? '').length
        || !request.files.every(file => file.packageFolder && versionPattern.test(file.version)))) {
      throw Error('Für ein Arbeitsblattangebot werden geprüfte Versionen von Blatt und Lösung benötigt.');
    }
    if (request.revisionOf !== undefined && !idPattern.test(request.revisionOf)) throw Error('Ungültige Ausgangsfassung.');
    const id = randomUUID();
    signal.throwIfAborted();
    if (request.kind === 'link') return {id, title, kind: 'link', url: safeLink(request.url)};
    const {directory, verify} = await folder(conversationId, id, true);
    try {
      const files = [];
      let verifyZoom = false;
      let hasAudio = false;
      let defaultViewport;
      let orientation;
      let kind = request.kind;
      let type;
      for (const source of request.files) {
        const name = sourceName(source.path);
        if (!source.packageFolder) {
          type = fileType(name);
          kind = type === 'application/pdf' ? 'file' : type.split('/')[0];
        }
        await verify();
        const file = await copy({sourceRoot: source.root, sourcePath: source.path, destinationRoot: directory,
          packageFolder: source.packageFolder, signal});
        if (source.version && source.version !== file.version) throw Error('Der geprüfte Materialstand wurde geändert.');
        if (kind === 'worksheet' && !files.length) {
          const manifest = JSON.parse(await readFile(join(directory, name, 'manifest.json'), {encoding: 'utf8', signal}));
          if (['portrait', 'landscape'].includes(manifest.print?.orientation)) orientation = manifest.print.orientation;
        }
        if (file.packageFolder && kind === 'interactive') {
          const folder = join(directory, name);
          const {files: inventory, defaultViewport: viewport, verifyZoom: required} = await checkDigitalPackage(getKit(), folder, signal);
          verifyZoom = !request.revisionOf || required;
          defaultViewport = viewport;
          hasAudio = await packageHasAudio(folder, inventory, signal);
        }
        if (kind === 'video') hasAudio = await videoHasAudio(join(directory, name), signal);
        files.push(file);
      }
      let preview;
      if (kind === 'interactive') {
        const {results} = await inspectMaterial({workspace: directory, directory: files[0].name,
          actions: [{type: 'screenshot'}], signal, verifyZoom}).catch(error => {
          if (verifyZoom) throw error;
          return {results: []};
        });
        const screenshot = results.find(item => item.type === 'screenshot');
        if (screenshot) preview = await copy({sourceRoot: directory, sourcePath: screenshot.path, destinationRoot: '',
          packageFolder: false, signal});
      }
      if (kind === 'worksheet' && versionPattern.test(request.preview?.version)) {
        const name = sourceName(request.preview.path);
        if (extname(name) === '.png' && !files.some(file => file.name === name)) {
          await verify();
          const candidate = await copy({sourceRoot: request.preview.root, sourcePath: request.preview.path,
            destinationRoot: directory, packageFolder: false, signal, maxBytes: previewLimit}).catch(() => {
            signal.throwIfAborted();
          });
          if (candidate?.version === request.preview.version) {
            preview = candidate;
          } else {
            // Preview bytes are optional. Keep the two verified packages.
            await verify();
            await rm(join(directory, name), {force: true});
          }
        }
      }
      signal.throwIfAborted();
      await verify();
      const proofs = kind === 'worksheet' && request.proofs
        ? await preserveWorksheetProofs({proofs: request.proofs, files, directory, signal})
        : undefined;
      await verify();
      signal.throwIfAborted();
      const result = {id, title, kind, files, ...(orientation && {orientation}), ...(defaultViewport && {defaultViewport}), ...(hasAudio && {hasAudio}), ...(proofs && {proofs}), ...(request.revisionOf && {revisionOf: request.revisionOf}), ...(type && {type}), ...(preview && {preview})};
      // A file can be edited in the workspace before it is offered. Only collapse
      // previews when the frozen copy matches this turn's generated bytes.
      const match = files.length === 1 && !preview && /^media-([a-f0-9-]{36})\.(png|wav)$/.exec(files[0].name);
      const effect = match && effects?.get(match[1]);
      if (effect?.status === 'confirmed' && effect.kind === (kind === 'image' ? 'media-image' : 'media-speech')) {
        await snapshot(conversationId, result, files, signal, async staging => {
          const path = join(staging, files[0].name);
          if ((await stat(path)).size > previewLimit) return;
          const bytes = await readFile(path, {signal});
          if (createHash('sha256').update(bytes).digest('hex') === effect.sha256) {
            result.mediaEffectId = effect.id;
          }
        });
      }
      return result;
    } catch (error) {
      if (await verify().then(() => true, () => false)) await rm(directory, {recursive: true, force: true});
      throw error;
    }
  }

  async function verifiedFiles(conversationId, artifact, files, signal, destinationRoot) {
    const {directory, verify} = await folder(conversationId, artifact.id);
    for (const file of files) {
      await verify();
      if (sourceName(file.name) !== file.name) throw Error('Ungültiger Materialeintrag.');
      const actual = await copy({sourceRoot: directory, sourcePath: file.name,
        destinationRoot, packageFolder: file.packageFolder, signal});
      if (actual.version !== file.version) throw Error('Das Ergebnis wurde verändert. Erstelle es erneut.');
    }
    await verify();
    signal?.throwIfAborted();
    return true;
  }

  async function snapshot(conversationId, artifact, files, signal, use) {
    return withMaterialStaging('tafelraum-material-result-', async staging => {
      await verifiedFiles(conversationId, artifact, files, signal, staging);
      return use(staging);
    });
  }

  // The version includes the filename. A collision or rename can change it
  // without changing the file. Package versions already exclude the outer folder.
  async function recoverMaterial(artifact, source, lessonId, basis, lessons, signal) {
    const listing = await lessons.archiveCommand('materials', {lesson: lessonId}, signal);
    if (listing.lessonId !== lessonId || listing.basis?.archivePath !== basis.archivePath) {
      throw Error('Die Materialzuordnung der Zielstunde wurde gewechselt.');
    }
    if (artifact.kind === 'interactive') {
      const [file] = artifact.files;
      // A folder can be renamed in scratch. The installer uses the manifest ID.
      const {id} = await checkDigitalPackage(getKit(), source, signal);
      const candidates = listing.materials.filter(item => item.kind === 'interactive' && item.id === id);
      if (candidates.length > 1) throw Error('Das Paket ist nicht eindeutig. Prüfe den Materialbestand.');
      if (candidates.length) {
        const [item] = candidates;
        await checkArchive();
        const version = await copyMaterialSource({sourceRoot: archive,
          sourcePath: archiveMaterialPath(basis.archivePath, item.path), destinationRoot: '',
          packageFolder: true, signal, timeout: 30_000});
        if (version === file.version) return {kind: 'material', lessonId, path: item.path, title: item.displayName ?? item.name};
        throw Error('Das vorhandene Paket wurde geändert. Prüfe den Materialbestand.');
      }
      return;
    }
    const digest = async path => {
      const hash = createHash('sha256');
      for await (const chunk of createReadStream(path, {signal})) hash.update(chunk);
      return hash.digest('hex');
    };
    const {size} = await stat(source);
    let expected;
    for (const item of listing.materials) {
      if (item.kind !== (isPdf(artifact) ? 'pdf' : artifact.kind) || item.size !== size) continue;
      expected ??= await digest(source);
      await checkArchive();
      const actual = await withMaterialSnapshot({sourceRoot: archive,
        sourcePath: archiveMaterialPath(basis.archivePath, item.path), packageFolder: false,
        signal, maxBytes: size, timeout: 30_000}, digest);
      if (actual === expected) return {kind: 'material', lessonId, path: item.path, title: item.displayName ?? item.name};
    }
  }

  function editableFiles(artifact) {
    if (artifact.kind === 'link' || !Array.isArray(artifact.files) || artifact.files.length !== (artifact.kind === 'worksheet' ? worksheetPaths(artifact.files[0]?.name ?? '').length : 1)
        || artifact.files.some(file => file.packageFolder !== ['worksheet', 'interactive'].includes(artifact.kind))) {
      throw Error('Keine vollständige Arbeitskopie verfügbar.');
    }
    return artifact.files;
  }

  return {
    offer,
    // A chat text source is read-only. Keep its original name as metadata.
    // Even HTML source never becomes a browser resource or importable offer.
    async preserveTextSource(conversationId, file, signal) {
      const {id, name, size, type, data} = verifiedContext(file, file.id);
      if (type !== 'text/plain') throw Error('Kein Textanhang.');
      const snapshotId = randomUUID();
      const {directory, verify} = await folder(conversationId, snapshotId, true);
      try {
        await withMaterialStaging('tafelraum-chat-text-', async root => {
          await writeFile(join(root, 'source.txt'), Buffer.from(data, 'base64'), {flag: 'wx', mode: 0o600, signal});
          await verify();
          await copy({sourceRoot: root, sourcePath: 'source.txt', destinationRoot: directory,
            packageFolder: false, signal, maxBytes: attachmentMaxBytes});
        });
        await verify();
        return {snapshotId, id, name, size, type};
      } catch (error) {
        if (await verify().then(() => true, () => false)) await rm(directory, {recursive: true, force: true});
        throw error;
      }
    },
    async readTextSource(conversationId, source, signal) {
      const {directory, verify} = await folder(conversationId, source.snapshotId);
      await verify();
      return withMaterialSnapshot({sourceRoot: directory, sourcePath: 'source.txt', packageFolder: false,
        maxBytes: attachmentMaxBytes, timeout: 30_000, signal}, async path => {
        const data = await readFile(path, {encoding: 'base64', signal});
        await verify();
        if (source.type !== 'text/plain') throw Error('Kein Textanhang.');
        return verifiedContext({...source, data}, source.id);
      });
    },
    // Teacher uploads use the same verified snapshot and deletion scope as
    // generated files, but are never listed as agent results or revisions.
    async preserveUpload(conversationId, file, signal) {
      const ext = extname(file.name).toLowerCase();
      if (fileTypes.get(ext) !== file.type) return;
      const stem = file.name.slice(0, -ext.length).normalize('NFC')
        .replace(/[^\p{L}\p{M}\p{N} ._·()–—-]/gu, '_').replace(/^[^\p{L}\p{N}]+/u, '');
      const name = (Array.from(stem).slice(0, 90).join('').trim() || 'Material') + ext;
      return withMaterialStaging('tafelraum-chat-upload-', async root => {
        await writeFile(join(root, name), Buffer.from(file.data, 'base64'), {flag: 'wx', mode: 0o600});
        return offer(conversationId, {title: name, kind: 'file', files: [{root, path: name, packageFolder: false}]}, signal);
      });
    },
    async checkWorkingCopy(conversationId, artifact, signal) {
      return verifiedFiles(conversationId, artifact, editableFiles(artifact), signal, '');
    },
    // Inspect an immutable snapshot. Never reopen in the author's scratch or
    // register an editable revision just to read an earlier result.
    async inspect(conversationId, artifact, args, signal, audioInput) {
      const files = editableFiles(artifact);
      const page = args.page ?? 1;
      if (!Number.isSafeInteger(page) || page < 1) throw Error('Ungültige Seite.');
      if (artifact.kind === 'worksheet' && artifact.proofs) {
        const roles = args.role ? [args.role] : artifact.proofs.members.map(member => member.role);
        const result = [];
        for (const role of roles) {
          if (!['worksheet','solution'].includes(role)) throw Error('Unbekannte Materialrolle.');
          const pages = artifact.proofs.members.find(member => member.role === role)?.actualPages;
          result.push({type:'inputText',text:JSON.stringify({role, page, pages})},
            ...await this.readProof(conversationId, artifact, {proofId:artifact.proofs.id, page:role+'-print', number:page}, signal));
        }
        return result;
      }
      const file = files[args.role === 'solution' ? 1 : 0];
      if (!file) throw Error('Unbekannte Materialrolle.');
      if (file.packageFolder) return snapshot(conversationId, artifact, files, signal, async workspace => {
        const report = await inspectMaterial({workspace, directory:file.name, actions:args.actions ?? [{type:'read'}], signal});
        return [{type:'inputText',text:JSON.stringify(report)}];
      });
      const type = fileType(file.name);
      if (type.startsWith('audio/') || type.startsWith('video/')) {
        return snapshot(conversationId, artifact, files, signal, workspace =>
          withMaterialStaging('tafelraum-review-', staging => {
            const clip = {path:file.name, startSeconds:args.startSeconds, durationSeconds:args.durationSeconds};
            if (type.startsWith('video/')) return viewVideo(workspace, staging, clip, signal, audioInput);
            if (!audioInput) throw Error('Das Modell unterstützt hier keinen Ton.');
            return listenToAudio(workspace, staging, clip, signal);
          }));
      }
      const preview = await this.preview(conversationId, artifact, signal);
      return attachmentInput({...preview, id:artifact.id, size:Buffer.byteLength(preview.data,'base64')},
        {page, offset:args.offset, signal, visual:true});
    },
    async workingCopy(conversationId, artifact, workspace, signal) {
      const copy = await snapshot(conversationId, artifact, editableFiles(artifact), signal,
        staging => workingCopy({staging, artifact, workspace, signal}));
      if (artifact.kind !== 'worksheet') return copy;
      return {...copy, staged: false,
        hint: 'Arbeitskopie. Vor der Platzierung die zurückgegebenen Pfade mit stage_worksheet_pair prüfen (Einzelblatt mit withoutSolution=true). Unveränderte Originale können vorhandene Belege nutzen.',
        ...(artifact.proofs ? describeStoredProofs(artifact.proofs) : {proofsAvailable: false})};
    },
    async restoreWorksheetProofs(conversationId, artifact, destination, signal) {
      const files = editableFiles(artifact);
      const {proofs} = artifact;
      if (artifact.kind !== 'worksheet' || !proofs || proofs.members.length !== files.length || proofs.members.some((member, index) =>
        member.source !== files[index]?.name || member.plannedPages !== member.actualPages)) return;
      await verifiedFiles(conversationId, artifact, files, signal, '');
      const {directory, verify} = await folder(conversationId, artifact.id);
      await verify();
      // Reuse the same all-or-nothing verification as offer creation, this
      // time with the protected snapshot of the editable pair as destination.
      const restored = await preserveWorksheetProofs({proofs: {...proofs, workspace: directory}, files,
        directory: destination, signal});
      await verify();
      if (restored) return {...restored, workspace: destination};
    },
    async readProof(conversationId, artifact, args, signal) {
      const {proofs} = artifact;
      const files = editableFiles(artifact);
      if (artifact.kind !== 'worksheet' || !proofs || proofs.id !== args.proofId || proofs.members.length !== files.length
          || proofs.members.some((member, index) => member.role !== ['worksheet', 'solution'][index]
            || member.source !== files[index].name || member.version !== files[index].version)) {
        throw Error('Die Prüfbilder gehören nicht zu dieser Fassung. Prüfe das Arbeitsblatt erneut.');
      }
      const {directory, verify} = await folder(conversationId, artifact.id);
      await verify();
      const result = await viewWorksheetProof({...proofs, workspace: directory}, args, signal);
      await verify();
      return result;
    },
    async discard(conversationId, artifact) {
      if (!artifact.files) return;
      const {directory, verify} = await folder(conversationId, artifact.id);
      await verify();
      await rm(directory, {recursive: true, force: true});
    },
    async purge(conversationId) {
      if (!idPattern.test(conversationId)) throw Error('Unbekanntes Gespräch.');
      await checkArchive();
      await checkParent();
      const conversation = join(root, conversationId);
      try {
        const verify = await bindMaterialDirectory(conversation);
        await verify();
        await rm(conversation, {recursive: true, force: true});
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
    },
    async open(conversationId, artifact, origin, role = 'worksheet', embedded = false) {
      if (role !== 'worksheet' && !(role === 'solution' && artifact.kind === 'worksheet')) throw Error('Unbekannte Materialrolle.');
      const file = artifact.files?.[role === 'solution' ? 1 : 0];
      const video = embedded && artifact.kind === 'video' && artifact.files?.length === 1
        && !file.packageFolder && fileType(file.name) === 'video/mp4';
      if (video || isPdf(artifact)) {
        return snapshot(conversationId, artifact, [file], undefined, async staging => {
          const bytes = await readFile(join(staging, file.name));
          const path = '/__chat_material/' + randomUUID() + (video ? '/video.mp4' : '/document.pdf');
          const headers = {'Content-Type': video ? 'video/mp4' : 'application/pdf',
            'Content-Disposition': video ? 'inline' : 'inline; filename="document.pdf"',
            'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
            'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'"};
          return {path, asset: pathname => pathname === path ? {bytes, headers} : undefined};
        });
      }
      if (!file?.packageFolder || !['interactive', 'worksheet'].includes(artifact.kind)) throw Error('Kein HTML-Material.');
      return snapshot(conversationId, artifact, [file], undefined, staging => browserSnapshot(join(staging, file.name), origin, embedded));
    },
    async preview(conversationId, artifact, signal) {
      const file = artifact.preview ?? artifact.files?.[0];
      if (!file || file.packageFolder) throw Error('Für dieses Ergebnis gibt es keine Vorschau.');
      const type = fileType(file.name);
      if (type === 'video/mp4' && artifact.kind === 'video') {
        return snapshot(conversationId, artifact, [file], signal, staging => videoPoster(join(staging, file.name), signal));
      }
      if (!type.startsWith('image/') && !type.startsWith('audio/') && !isPdf(artifact)) throw Error('Für dieses Ergebnis gibt es keine Vorschau.');
      return snapshot(conversationId, artifact, [file], signal, async staging => {
        const path = join(staging, file.name);
        if ((await stat(path)).size > previewLimit) throw Error('Die Datei überschreitet das Vorschau-Limit.');
        const bytes = await readFile(path, {signal});
        if (bytes.length > previewLimit) throw Error('Die Datei überschreitet das Vorschau-Limit.');
        return {name: file.name, type, data: bytes.toString('base64')};
      });
    },
    async adopt({conversationId, artifact, lessonId, lessons, signal, beforeWrite, verify, recoveryBasis}) {
      const reference = result => {
        const confirmed = materialWriteProof(result, lessonId);
        if (!confirmed) throw Error('Materialbestand konnte nicht bestätigt werden.');
        return confirmed;
      };
      if (artifact.kind === 'link') {
        await beforeWrite();
        await verify();
        // The offered title belongs to the card. Adoption only adds the link.
        return [reference(await lessons.archiveCommand('link', {lesson: lessonId, link: safeLink(artifact.url)}, signal))];
      }
      return snapshot(conversationId, artifact, artifact.files, signal, async staging => {
        await verify();
        const sources = artifact.files.map(file => join(staging, file.name));
        if (artifact.kind === 'worksheet') {
          const result = await lessons.place({authored: sources, versions: artifact.files.map(file => file.version),
            archiveOnly: true, expectedLesson: lessonId, signal, verify, beforeWrite});
          if (!result.persisted || result.lesson !== lessonId || result.installed.length !== sources.length) {
            throw Error('Das Arbeitsblattpaar konnte nicht vollständig bestätigt werden.');
          }
          return result.installed.map(({path, validation}) => ({kind: 'material', lessonId, path, title: validation.title}));
        }
        if (recoveryBasis && recoverableMaterial(artifact)) {
          const existing = await recoverMaterial(artifact, sources[0], lessonId, recoveryBasis, lessons, signal);
          await verify();
          if (existing) return [existing];
        }
        if (artifact.kind === 'interactive') {
          return [reference(await lessons.installDigitalPackage({lesson: lessonId, directory: sources[0], signal, verify, beforeWrite}))];
        }
        return [reference(await lessons.importMaterialFile(lessonId, sources[0], {signal, verify, beforeWrite}))];
      });
    },
  };
}
