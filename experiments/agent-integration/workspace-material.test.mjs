import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {link, mkdir, mkdtemp, readFile, readdir, realpath, rm, stat, symlink, truncate, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {basename, isAbsolute, join, relative, sep} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {interactiveMaterialMaxBytes, interactiveMaterialMaxMediaBytes} from '../../prototypes/surface-shell-a-b/interactive-material.mjs';
import {exportMaterial, importPackage, materialVersion, snapshotPackage} from './workspace-material.mjs';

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

test('byte proofs bind exports to their actual contents despite identical listing metadata', async t => {
  const {archive, workspace} = await fixture(t);
  const folder = await makePackage(archive, 'basis/demo');
  const item = {path: 'demo', kind: 'interactive', modifiedAt: 'unchanged', size: 123};
  const version = () => materialVersion(archive, 'basis', item, true);
  const exported = await exportMaterial({lessons: listed('basis/demo', item.kind, archive),
    lesson, path: 'basis/demo', workspace});
  assert.equal(await version(), exported.materialVersion);
  const style = join(folder, 'assets/page.css');
  await writeFile(style, css.replace('234', '345'));
  assert.notEqual(await version(), exported.materialVersion);
  await writeFile(style, css);
  assert.equal(await version(), exported.materialVersion);
  await symlink(style, join(folder, 'redirect'));
  await assert.rejects(version(), /Link/);
  const plain = {kind: 'pdf', path: 'one.pdf', size: 4, modifiedAt: 'unchanged'};
  const path = join(archive, 'basis', plain.path);
  await writeFile(path, 'AAAA');
  const before = await materialVersion(archive, 'basis', plain, true);
  await writeFile(path, 'BBBB');
  assert.notEqual(await materialVersion(archive, 'basis', plain, true), before);
  const link = {kind: 'link', path: '@links/test', url: 'https://example.org/a'};
  assert.notEqual(await materialVersion(archive, 'basis', link, true),
    await materialVersion(archive, 'basis', {...link, url: 'https://example.org/b'}, true));
});

function listed(path, kind, sourceRoot) {
  return {
    async locateMaterial(id, selectedPath) {
      assert.equal(id, lesson);
      if (selectedPath !== path) throw Error('Materialpfad fehlt in der Liste.');
      return {source: {lessonId: lesson, path, title: 'Synthetisches Material'}, material: {kind}, sourceRoot, sourcePath: path};
    },
  };
}

test('exports complete listed packages to distinct folders and keeps their IDs and source bytes', async t => {
  const {workspace, archive} = await fixture(t);
  const path = 'interaktiv/digital';
  const original = await makePackage(archive, path);
  const lessons = listed(path, 'interactive', archive);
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
  const lessons = listed(path, 'image', archive);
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
  const request = {lessons: listed(path, 'interactive', archive), lesson, path, workspace};
  await symlink('index.html', join(location, 'zz.html'));
  await assert.rejects(exportMaterial(request), /Symbolische Links/);
  await rm(join(location, 'zz.html'));
  await link(join(location, 'index.html'), join(location, 'zz.html'));
  await assert.rejects(exportMaterial(request), /Hardlinks/);
  assert.deepEqual(await readdir(workspace), []);
});

test('export anchors the material basis inside the archive and rejects an in-archive alias', async t => {
  const {workspace, archive} = await fixture(t);
  const original = join(archive, 'foreign-material');
  await mkdir(original);
  await writeFile(join(original, 'private.pdf'), 'Fremder synthetischer Inhalt');
  await symlink(original, join(archive, 'lesson-material'));
  const path = 'lesson-material/private.pdf';
  await assert.rejects(exportMaterial({lessons: listed(path, 'pdf', archive), lesson, path, workspace}), /Symbolische Links/);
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

test('snapshots into trusted staging, rejects a linked destination and enforces the copy budget', async t => {
  const {workspace, archive} = await fixture(t);
  const source = await makePackage(workspace, 'draft/digital');
  const staging = join(archive, 'staging');
  await mkdir(staging);
  const request = {workspace, directory: 'draft/digital', staging};
  const snapshot = await snapshotPackage(request);
  assert.equal(snapshot, join(staging, 'digital'));
  assert.equal(await readFile(join(snapshot, 'assets/page.css'), 'utf8'), css);

  const destinationAlias = join(archive, 'linked-stage');
  await symlink(staging, destinationAlias);
  await assert.rejects(snapshotPackage({...request, staging: destinationAlias}), /Symbolische Links/);
  await assert.rejects(snapshotPackage({...request, staging: workspace}), /geschützten Zielordner/);
  await rm(snapshot, {recursive: true});
  await truncate(join(source, 'index.html'), interactiveMaterialMaxBytes + interactiveMaterialMaxMediaBytes + 1);
  await assert.rejects(snapshotPackage(request), /Kopierbudget/);
  assert.deepEqual(await readdir(staging), []);
});

const execute = promisify(execFile);
const copyHelper = fileURLToPath(new URL('./workspace-copy.py', import.meta.url));
// Inject the rename just after the selected directory descriptor has been opened.
const swapParent = `
import os
import runpy
import sys

helper, source, source_path, destination, outer, trigger, parent, redirect = sys.argv[1:]
copy = runpy.run_path(helper)
open_directory = os.open
swapped = False

def swap(name, flags, mode=0o777, *, dir_fd=None):
    global swapped
    fd = open_directory(name, flags, mode, dir_fd=dir_fd)
    if name == trigger and flags & os.O_DIRECTORY and not swapped:
        swapped = True
        os.rename(parent, parent + '-moved')
        os.symlink(redirect, parent)
    return fd

os.open = swap
copy['copy'](source, source_path, destination, outer, 'package', copy['Budget'](16, 1048576))
assert swapped
`;

test('keeps the original source directory pinned during an intervening parent swap', async t => {
  const {workspace, archive} = await fixture(t);
  await makePackage(workspace, 'draft/digital');
  const redirected = await makePackage(archive, 'outside/digital');
  await writeFile(join(redirected, 'index.html'), 'Externe Datei');
  const staging = join(archive, 'staging');
  await mkdir(staging);
  await execute('/usr/bin/python3', [
    '-I', '-S', '-c', swapParent, copyHelper, workspace, 'draft/digital', staging, '',
    'digital', join(workspace, 'draft'), join(archive, 'outside'),
  ]);
  assert.equal(await readFile(join(staging, 'digital', 'index.html'), 'utf8'), html);
});

test('rejects a replaced export parent and avoids writing to its redirect target', async t => {
  const {workspace, archive} = await fixture(t);
  await makePackage(archive, 'digital');
  const redirected = join(archive, 'outside');
  await mkdir(redirected);
  await writeFile(join(redirected, 'sentinel.txt'), 'Externe Datei');
  await assert.rejects(execute('/usr/bin/python3', [
    '-I', '-S', '-c', swapParent, copyHelper, archive, 'digital', workspace, 'material-export-race',
    'workspace', workspace, redirected,
  ]));
  assert.deepEqual(await readdir(redirected), ['sentinel.txt']);
  assert.deepEqual(await readdir(workspace + '-moved'), []);
});

test('rejects a regular file substituted between metadata and opening the file', async t => {
  const {workspace, archive} = await fixture(t);
  const original = join(archive, 'lesson.pdf');
  const foreign = join(archive, 'replacement.pdf');
  await writeFile(original, 'Erlaubte Testdatei');
  await writeFile(foreign, 'Fremde Testdatei');
  const replaceBeforeOpen = `
import os
import runpy
import sys

helper, source, destination, foreign = sys.argv[1:]
copy = runpy.run_path(helper)
open_file = os.open

def swap(name, flags, mode=0o777, *, dir_fd=None):
    if name == 'lesson.pdf' and flags & os.O_NONBLOCK:
        os.replace(foreign, os.path.join(source, name))
    return open_file(name, flags, mode, dir_fd=dir_fd)

os.open = swap
copy['copy'](source, 'lesson.pdf', destination, 'export', 'file', copy['Budget'](1, 100))
`;
  await assert.rejects(execute('/usr/bin/python3', [
    '-I', '-S', '-c', replaceBeforeOpen, copyHelper, archive, workspace, foreign,
  ]), /Quelldatei wurde vor der Kopie geändert/);
  assert.deepEqual(await readdir(workspace), []);
});

test('direct import checks a dynamically created canvas before installation', {skip: process.platform !== 'darwin'}, async t => {
  const {workspace} = await fixture(t);
  const directory = 'dynamic';
  const location = await makePackage(workspace, directory);
  await writeFile(join(location, 'index.html'), `<!doctype html><body><script>
    document.body.append(document.createElement('canvas'));
    window.tafelraumLive={getState(){return {}},applyState(){}};
  </script>`);
  const lessons = {kit, async context() { return {ready:true, id: lesson}; },
    async installDigitalPackage() { assert.fail('Unexpected installation'); }};
  await assert.rejects(importPackage({workspace, directory, lessons, lesson}), /Zoomprüfung.*v1/);
});
