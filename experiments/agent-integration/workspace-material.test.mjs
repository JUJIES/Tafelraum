import assert from 'node:assert/strict';
import {link, mkdir, mkdtemp, readFile, readdir, realpath, rm, stat, symlink, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {basename, isAbsolute, join, relative, sep} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {exportMaterial, importPackage} from './workspace-material.mjs';

const lesson = 'synthetic-lesson';
const kit = {root: fileURLToPath(new URL('../..', import.meta.url)), nodeBinary: process.execPath};
const html = '<!doctype html><main data-tafelraum-page>Synthetisches Material</main>';
const css = 'main { color: #234; }';

async function fixture(t) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'workspace-material-test-')));
  t.after(() => rm(root, {recursive: true, force: true}));
  const workspace = join(root, 'workspace');
  const archive = join(root, 'archive');
  await Promise.all([mkdir(workspace), mkdir(archive)]);
  return {workspace, archive};
}

async function makePackage(root, id, fields = {}) {
  const directory = join(root, id);
  await mkdir(join(directory, 'assets'), {recursive: true});
  await Promise.all([
    writeFile(join(directory, 'manifest.json'), JSON.stringify({
      format: 'tafelraum-interactive-html', schemaVersion: 1, title: 'Synthetisches Material',
      id: basename(id), entry: 'index.html', ...fields,
    })),
    writeFile(join(directory, 'index.html'), html),
    writeFile(join(directory, 'assets', 'page.css'), css),
  ]);
  return directory;
}

function listed(path, kind, location) {
  return {
    async locateMaterial(id, selectedPath) {
      assert.equal(id, lesson);
      if (selectedPath !== path) throw Error('Materialpfad fehlt in der Liste.');
      return {source: {lessonId: lesson, path, title: 'Synthetisches Material'}, material: {kind}, location};
    },
  };
}

test('exports complete listed packages to distinct folders and keeps their IDs and source bytes', async t => {
  const {workspace, archive} = await fixture(t);
  const path = 'interaktiv/digital';
  const original = await makePackage(archive, path);
  const lessons = listed(path, 'interactive', original);
  const request = {lessons, lesson, path, workspace};
  const [first, second] = await Promise.all([exportMaterial(request), exportMaterial(request)]);
  assert.notEqual(first.directory, second.directory);
  for (const result of [first, second]) {
    assert.equal(isAbsolute(result.directory), false);
    assert.equal(basename(result.directory), 'digital');
    assert.equal(result.source.path, path);
    for (const file of ['manifest.json', 'index.html', 'assets/page.css']) {
      assert.deepEqual(await readFile(join(workspace, result.directory, file)), await readFile(join(original, file)));
    }
  }
  await writeFile(join(workspace, first.directory, 'index.html'), 'Geänderte Kopie');
  assert.equal(await readFile(join(original, 'index.html'), 'utf8'), html);
});

test('exports complete single files and refuses unlisted files and external links', async t => {
  const {workspace, archive} = await fixture(t);
  const path = 'Infografik.png';
  const location = join(archive, path);
  const bytes = Buffer.from([0, 12, 255, 60]);
  await writeFile(location, bytes);
  const lessons = listed(path, 'image', location);
  const request = {lessons, lesson, path, workspace};
  const exported = await exportMaterial(request);
  assert.equal(exported.file, exported.directory + '/' + path);
  assert.deepEqual(await readFile(join(workspace, exported.file)), bytes);
  await assert.rejects(exportMaterial({...request, path: '../archive/Infografik.png'}), /fehlt in der Liste/);
  await assert.rejects(exportMaterial({...request, lessons: listed(path, 'link')}), /ohne lokale Datei/);
  assert.deepEqual(await readdir(workspace), [exported.directory]);
});

test('failed export removes partial directories after encountering linked package content', async t => {
  const {workspace, archive} = await fixture(t);
  const path = 'interaktiv/digital';
  const location = await makePackage(archive, path);
  const request = {lessons: listed(path, 'interactive', location), lesson, path, workspace};
  await symlink('index.html', join(location, 'zz.html'));
  await assert.rejects(exportMaterial(request), /Symbolische Links/);
  await rm(join(location, 'zz.html'));
  await link(join(location, 'index.html'), join(location, 'zz.html'));
  await assert.rejects(exportMaterial(request), /Hardlinks/);
  assert.deepEqual(await readdir(workspace), []);
});

test('checks and installs a separate digital snapshot, preserving the original and the CLI acknowledgement', async t => {
  const {workspace} = await fixture(t);
  const directory = 'drafts/digital';
  const original = await makePackage(workspace, directory);
  const result = {lesson: {id: lesson}, persisted: true, verified: true, result: {created: true, material: {id: 'digital'}}};
  const controller = new AbortController();
  let calls = 0;
  let staged;
  const lessons = {
    kit,
    async context() {
      calls++;
      if (calls === 2) await writeFile(join(original, 'index.html'), 'Nach der Prüfung geändert');
      return {ready: true, id: lesson};
    },
    async installDigitalPackage({lesson: target, directory: packageDirectory, signal}) {
      assert.equal(target, lesson);
      assert.equal(signal, controller.signal);
      assert.equal(basename(packageDirectory), 'digital');
      assert.ok(relative(await realpath(workspace), packageDirectory).startsWith('..' + sep));
      assert.equal(await readFile(join(packageDirectory, 'index.html'), 'utf8'), html);
      assert.equal(await readFile(join(packageDirectory, 'assets/page.css'), 'utf8'), css);
      staged = packageDirectory;
      return result;
    },
  };
  assert.equal(await importPackage({lessons, lesson, directory, workspace, signal: controller.signal}), result);
  assert.equal(calls, 2);
  assert.equal(await readFile(join(original, 'index.html'), 'utf8'), 'Nach der Prüfung geändert');
  await assert.rejects(stat(staged), {code: 'ENOENT'});
});

test('rejects absolute paths, traversal, symlink ancestors and package members, and hardlinks before installation', async t => {
  const {workspace, archive} = await fixture(t);
  const outside = await makePackage(archive, 'outside');
  const source = await makePackage(workspace, 'draft/digital');
  await symlink(archive, join(workspace, 'alias'));
  await symlink(outside, join(workspace, 'linked-root'));
  await symlink('draft', join(workspace, 'internal-alias'));
  const lessons = {kit, context: async () => ({ready: true, id: lesson}), installDigitalPackage: () => assert.fail('Unexpected installation')};
  const request = {lessons, lesson, workspace};
  for (const directory of [outside, '../archive/outside', 'draft/../draft/digital', '.', '', 'draft\\digital', 'C:/digital']) {
    await assert.rejects(importPackage({...request, directory}), /relativen Paketunterordner/);
  }
  for (const directory of ['alias/outside', 'linked-root', 'internal-alias/digital']) {
    await assert.rejects(importPackage({...request, directory}), /Symbolische Links/);
  }
  await symlink(join(outside, 'index.html'), join(source, 'external.html'));
  await assert.rejects(importPackage({...request, directory: 'draft/digital'}), /Symbolische Links/);
  await rm(join(source, 'external.html'));
  await link(join(outside, 'index.html'), join(source, 'external.html'));
  await assert.rejects(importPackage({...request, directory: 'draft/digital'}), /Hardlinks/);
});

test('keeps strict package validation and directs printable packages to the worksheet workflow', async t => {
  const {workspace} = await fixture(t);
  await makePackage(workspace, 'broken', {entry: 'missing.html'});
  await makePackage(workspace, 'printable', {
    print: {entry: 'index.html', page: 'A4', orientation: 'portrait', mode: 'template', layout: 'shared-pages'},
  });
  const lessons = {kit, context: async () => ({ready: true, id: lesson}), installDigitalPackage: () => assert.fail('Unexpected installation')};
  const request = {lessons, lesson, workspace};
  await assert.rejects(importPackage({...request, directory: 'broken'}), /missing\.html/);
  await assert.rejects(importPackage({...request, directory: 'printable'}), /Arbeitsblatt-Workflow/);
});

test('rejects a changed lesson after validation and an aborted request before accessing the lesson', async t => {
  const {workspace} = await fixture(t);
  await makePackage(workspace, 'digital');
  let calls = 0;
  const lessons = {
    kit,
    context: async () => ({ready: true, id: calls++ === 0 ? lesson : 'other-lesson'}),
    installDigitalPackage: () => assert.fail('Unexpected installation'),
  };
  const request = {lessons, lesson, directory: 'digital', workspace};
  await assert.rejects(importPackage(request), /Zielstunde/);
  assert.equal(calls, 2);
  await assert.rejects(importPackage({...request, signal: AbortSignal.abort()}), {name: 'AbortError'});
  assert.equal(calls, 2);
  await assert.rejects(importPackage({...request, lessons: {
    ...lessons, targetId: 'original-lesson', context: async () => ({ready: true, id: lesson}),
  }}), /Zielstunde/);
});

test('requires a verified archive acknowledgement for the target and removes staging on failure', async t => {
  const {workspace} = await fixture(t);
  await makePackage(workspace, 'digital');
  let staged;
  const lessons = {
    kit,
    context: async () => ({ready: true, id: lesson}),
    async installDigitalPackage({directory}) {
      staged = directory;
      return {lesson: {id: lesson}, persisted: true, verified: false};
    },
  };
  await assert.rejects(importPackage({lessons, lesson, directory: 'digital', workspace}), /Materialbestand nicht bestätigt/);
  await assert.rejects(stat(staged), {code: 'ENOENT'});
});
