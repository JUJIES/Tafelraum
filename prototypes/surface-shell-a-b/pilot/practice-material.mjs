import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import {
  renderInteractiveMaterialHtml,
  setInteractiveMaterialHeaders,
  streamMaterialFile,
} from '../archive-server.mjs';
import {
  interactiveMaterialFolderName,
  interactiveMaterialManifestName,
  listInteractiveMaterialFiles,
  readInteractiveMaterialPackage,
  resolveInteractiveMaterialFile,
} from '../interactive-material.mjs';

// Index only packages under the run's private sample template. The host must
// keep this root immutable until all child servers close. Session writes go to
// separate copies. Store the validated inventory so large media stay on disk.
export async function snapshotPracticeMaterial(examples, lessonId, root, entryAdapter = '') {
  const relative = interactiveMaterialFolderName + '/' + basename(root);
  const manifest = await readInteractiveMaterialPackage(root, relative);
  const base =
    '/api/archive/lessons/' + encodeURIComponent(lessonId) + '/materials/interactive/' + manifest.id + '/';
  for (const { path, mimeType } of await listInteractiveMaterialFiles(root)) {
    if (path === interactiveMaterialManifestName) continue;
    const url = base + path.split('/').map(encodeURIComponent).join('/');
    examples.set(url, {
      base,
      path,
      mimeType,
      root,
      manifest,
      adapter: path === manifest.entry ? entryAdapter : '',
    });
  }
  return manifest;
}

export async function sendPracticeMaterial(req, res, example, url, origin, parent) {
  const { base, path, mimeType, root, manifest, adapter } = example;
  setInteractiveMaterialHeaders(res, mimeType, origin + base, parent);
  res.appendHeader('Content-Security-Policy', 'sandbox allow-scripts');
  if (req.headers.origin === 'null' && /^(font\/|text\/javascript)/.test(mimeType))
    res.setHeader('Access-Control-Allow-Origin', 'null');
  const file = await resolveInteractiveMaterialFile(root, path);
  if (!mimeType.startsWith('text/html')) return streamMaterialFile(req, res, file);
  const html = await readFile(file, 'utf8');
  const content = url.searchParams.has('chat-preview') ? html : html + adapter;
  const body = renderInteractiveMaterialHtml(res, content, manifest, path, url);
  res.writeHead(200, { 'Content-Length': body.length });
  res.end(body);
}
