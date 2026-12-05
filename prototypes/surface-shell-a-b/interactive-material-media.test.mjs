import assert from 'node:assert/strict';
import {mkdtemp, writeFile, open, rm, mkdir, stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {interactiveMaterialMimeType, listInteractiveMaterialFiles, readInteractiveMaterialPackage,
  interactiveMaterialMaxBytes, interactiveMaterialMaxMediaBytes, interactiveMaterialMaxFiles} from './interactive-material.mjs';

test('local streamed media have a bounded budget separate from code and images', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'tafelraum-media-budget-'));
  const sparse = async (name, size) => {const file = await open(path.join(root, name), 'w'); try {await file.truncate(size);} finally {await file.close();}};
  try {
    await writeFile(path.join(root, 'manifest.json'), JSON.stringify({format:'tafelraum-interactive-html', schemaVersion:1,
      id:path.basename(root), title:'Media test', entry:'index.html'}));
    await writeFile(path.join(root, 'index.html'), '<video controls src="clip.mp4"></video>');
    await writeFile(path.join(root, 'NOTICE.txt'), 'Credits remain in the package.');
    await sparse('clip.mp4', interactiveMaterialMaxBytes + 1);
    assert.equal(interactiveMaterialMimeType('clip.mp4'), 'video/mp4');
    assert.equal(interactiveMaterialMimeType('capture.webm'), 'video/webm');
    assert.equal((await listInteractiveMaterialFiles(root)).length, 4);
    assert.ok((await readInteractiveMaterialPackage(root, path.basename(root))).size > interactiveMaterialMaxBytes);
    await sparse('clip.mp4', interactiveMaterialMaxMediaBytes);
    const content = (await listInteractiveMaterialFiles(root)).filter(file => file.path !== 'clip.mp4');
    await sparse('padding.txt', interactiveMaterialMaxBytes - content.reduce((sum, file) => sum + file.size, 0));
    const exact = await readInteractiveMaterialPackage(root, path.basename(root));
    assert.equal(exact.size, interactiveMaterialMaxBytes + interactiveMaterialMaxMediaBytes);
    assert.equal((await listInteractiveMaterialFiles(root)).length, exact.fileCount);
    await rm(path.join(root, 'padding.txt'));
    await sparse('clip.mp4', interactiveMaterialMaxMediaBytes + 1);
    await assert.rejects(listInteractiveMaterialFiles(root), /Medienbudget/);
    await assert.rejects(readInteractiveMaterialPackage(root, path.basename(root)), /Medienbudget/);
    await sparse('clip.mp4', 1);
    await sparse('oversized.js', interactiveMaterialMaxBytes + 1);
    await assert.rejects(listInteractiveMaterialFiles(root), /Inhalts-/);
    await assert.rejects(readInteractiveMaterialPackage(root, path.basename(root)), /Inhalts-/);
  } finally {await rm(root, {recursive:true, force:true});}
});

test('inventory preserves sorted relative paths, stats, file limits and hidden-file diagnostics', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'tafelraum-inventory-'));
  t.after(() => rm(root, {recursive:true, force:true}));
  const read = () => readInteractiveMaterialPackage(root, path.basename(root), {checkRoom:true});
  await writeFile(path.join(root, 'manifest.json'), JSON.stringify({format:'tafelraum-interactive-html',
    schemaVersion:1, id:path.basename(root), title:'Inventory', entry:'index.html'}));
  await writeFile(path.join(root, 'index.html'), '<p>Test</p>');
  await mkdir(path.join(root, 'assets'));
  await writeFile(path.join(root, 'assets/z.txt'), 'z');
  await writeFile(path.join(root, 'assets/a.txt'), 'a');
  const files = await listInteractiveMaterialFiles(root);
  assert.deepEqual(files.map(file => file.path), ['assets/a.txt','assets/z.txt','index.html','manifest.json']);
  assert.deepEqual(Object.keys(files[0]), ['path','mimeType','size']);
  const material = await read();
  assert.equal('files' in material, false);
  assert.equal(material.size, files.reduce((sum, file) => sum + file.size, 0));
  const stats = await Promise.all(files.map(file => stat(path.join(root, file.path))));
  assert.equal(material.modifiedAt, new Date(Math.max(...stats.map(file => file.mtimeMs))).toISOString());
  await writeFile(path.join(root, '.hidden'), '');
  await assert.rejects(read, /Versteckte Paketdateien/);
  await assert.rejects(listInteractiveMaterialFiles(root), /Ungültige Paketdatei/);
  await rm(path.join(root, '.hidden'));
  for (let i = files.length; i < interactiveMaterialMaxFiles; i++) await writeFile(path.join(root, i+'.txt'), '');
  assert.equal((await read()).fileCount, interactiveMaterialMaxFiles);
  assert.equal((await listInteractiveMaterialFiles(root)).length, interactiveMaterialMaxFiles);
  await writeFile(path.join(root, 'extra.txt'), '');
  await assert.rejects(read, /zu viele Dateien/);
  await assert.rejects(listInteractiveMaterialFiles(root), /zu viele Dateien/);
});
