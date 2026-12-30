import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { validateLegacyReleaseSet, validateReleaseSet } from './public-release-set.mjs';
import { execFile } from 'node:child_process';
import { lstat, mkdir, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const versionPattern = /^\d+\.\d+\.\d+$/;
const within = (root, file) => file === root || file.startsWith(root + path.sep);
const versionOrder = (a, b) => {
  const left = a.split('.').map(Number), right = b.split('.').map(Number);
  return left[0] - right[0] || left[1] - right[1] || left[2] - right[2];
};
async function info(file) {
  try { return await lstat(file); } catch (error) { if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') throw error; }
}
async function entries(directory) {
  try { return await readdir(directory, { withFileTypes: true }); }
  catch (error) { if (error.code !== 'ENOENT') throw error; return []; }
}

// Frozen sources live below output/. Always operate on their containing Git repo.
export async function findRepository(start) {
  for (let directory = path.resolve(start); ; directory = path.dirname(directory)) {
    if (await info(path.join(directory, '.git'))) return directory;
    if (directory === path.dirname(directory)) throw new Error('Kein Repository gefunden.');
  }
}

export async function inspectApp(directory) {
  const { stdout } = await run('/usr/bin/plutil', ['-convert', 'json', '-o', '-', path.join(directory, 'Contents/Info.plist')]);
  const plist = JSON.parse(stdout);
  if (!versionPattern.test(plist.CFBundleShortVersionString)) throw new Error(`Ungültige Appversion: ${directory}`);
  return { id: plist.CFBundleIdentifier, version: plist.CFBundleShortVersionString, executable: plist.CFBundleExecutable };
}
async function validateApp(directory) {
  await run('/usr/bin/codesign', ['--verify', '--deep', '--strict', directory], { maxBuffer: 1024 * 1024 });
}

export async function activePaths() {
  // cwd catches cargo/npm launched through relative paths; txt catches open apps.
  // Failure aborts cleanup instead of treating an unknown process state as idle.
  const { stdout } = await run('/usr/sbin/lsof', ['-n', '-d', 'cwd,txt', '-F', 'n'], { maxBuffer: 32 * 1024 * 1024 });
  const commands = await run('/bin/ps', ['-axo', 'command='], { maxBuffer: 8 * 1024 * 1024 });
  return [...stdout.split('\n').filter(line => line.startsWith('n/')).map(line => line.slice(1)), ...commands.stdout.split('\n')];
}

// Sweep only reproducible artifacts in the known output layouts, before starting
// a new job. Preview copies have their own switch/rollback policy in dev.mjs.
export async function pruneOldCopyResources(repository, destination, { getActivePaths = activePaths, now = Date.now() } = {}) {
  const output = path.join(repository, 'output');
  const currentJob = path.relative(output, destination).split(path.sep)[0];
  const candidates = [];
  const day = 24 * 60 * 60 * 1000;
  async function regular(file) {
    return (await info(file))?.isFile() && await realpath(file) === file;
  }
  async function metadata(file) {
    if (!await regular(file)) return null;
    try { return JSON.parse(await readFile(file, 'utf8')); }
    catch (error) { if (error instanceof SyntaxError) return null; throw error; }
  }
  async function consider(file, guard, verify) {
    const stat = await info(file);
    if (!stat?.isDirectory() || now - stat.mtimeMs < day || await realpath(file) !== file) return;
    if (await verify()) candidates.push({file, guard, stat});
  }
  async function dependencies(source, guard) {
    const app = path.join(source, 'prototypes/surface-shell-a-b');
    await consider(path.join(app, 'node_modules'), guard, async () => {
      const pkg = await metadata(path.join(app, 'package.json'));
      if (pkg?.name !== '@tafelraum/surface-shell-a-b') return false;
      const lock = await metadata(path.join(app, 'package-lock.json'));
      return lock?.name === pkg.name && Number.isInteger(lock.lockfileVersion);
    });
  }
  async function browserCopies(parent, guard) {
    if (!(await info(parent))?.isDirectory() || await realpath(parent) !== parent) return;
    for (const entry of await entries(parent)) {
      if (entry.isDirectory() && /^source-\d+$/.test(entry.name)) {
        const source = path.join(parent, entry.name);
        if (!within(source, destination)) await dependencies(source, guard ?? source);
      }
    }
  }
  for (const entry of await entries(output)) {
    if (!entry.isDirectory() || entry.name.startsWith('.') || entry.name.startsWith('dev-public-') || skipNames.has(entry.name) || /archiv|backup|cache/i.test(entry.name)) continue;
    const job = path.join(output, entry.name);
    if (entry.name === 'source-browser-start') {
      await browserCopies(job);
      continue;
    }
    if (entry.name === currentJob) continue;
    const source = path.join(job, 'source');
    await dependencies(source, job);
    await browserCopies(path.join(source, 'output/source-browser-start'), job);
    if (/^office-size-\d{4}-\d{2}-\d{2}$/.test(entry.name)) {
      await consider(path.join(job, 'final-selection/desktop-resources'), job, async () => {
        const receipt = await metadata(path.join(job, 'current.json'));
        return receipt?.installationOrPublication === false && receipt.size?.notAReleaseOrInstallCandidate === true
          && Date.parse(receipt.completedAt) <= now - day;
      });
    }
  }
  if (!candidates.length) return [];
  const state = path.join(output, '.build-storage');
  await mkdir(state, {recursive:true});
  if (await realpath(state) !== state) return [];
  const lock = path.join(state, 'lock');
  try { await mkdir(lock); } catch (error) { if (error.code === 'EEXIST') return []; throw error; }
  const removed = [];
  try {
    for (const {file, guard, stat} of candidates) {
      if ((await getActivePaths()).some(value => value === guard || value.includes(guard + path.sep))) continue;
      const latest = await info(file);
      if (!latest?.isDirectory() || latest.dev !== stat.dev || latest.ino !== stat.ino || latest.mtimeMs !== stat.mtimeMs || await realpath(file) !== file) continue;
      await rm(file, {recursive:true});
      removed.push(file);
    }
  } finally { await rm(lock, {recursive:true}); }
  return removed;
}

const skipNames = new Set(['.git', 'node_modules', 'local-data', 'data', 'material', 'archive', 'test-archive', 'test-materials', 'unterrichtsarchiv', 'unterrichtsarchiv-backups']);
const releaseFiles = version => new Set([
  `Tafelraum-${version}.zip`, `Tafelraum-MDM-${version}-macOS-arm64.zip`,
  'Tafelraum.app.tar.gz', 'Tafelraum.app.tar.gz.sig', 'latest.json', 'SHA256SUMS.txt',
  'download.json', 'INSTALLATIONSANLEITUNG.txt',
]);

async function readPublicPackage(directory) {
  const names = ['latest.json', 'download.json'];
  const legacy = await info(path.join(directory, 'windows-download.json'));
  if (legacy) names.push('windows-download.json');
  for (const name of names) {
    if (!(await info(path.join(directory, name)))?.isFile()) return;
  }
  try {
    const [latest, ...downloads] = await Promise.all(names.map(async name =>
      JSON.parse(await readFile(path.join(directory, name), 'utf8'))));
    const { version, sourceCommit } = latest;
    const validate = legacy ? validateLegacyReleaseSet : validateReleaseSet;
    validate({ latest, downloads }, { version, sourceCommit });
    const proofPath = path.join(directory, 'publication-proof.json');
    const proof = (await info(proofPath))?.isFile() && JSON.parse(await readFile(proofPath, 'utf8'));
    const published = proof?.published === true && proof.version === version && proof.sourceCommit === sourceCommit;
    const payloads = new Map(downloads.flatMap(d => [d, d.updater]).map(item => [item.filename, item]));
    return { directory, version, published, payloads };
  } catch {
    // Partial, mixed or unrecognized public releases are never removal candidates.
    return;
  }
}


export async function pruneBuildArtifacts({ repository, appBackups, installedApp, apply = false, protect = [],
  getActivePaths = activePaths, inspect = inspectApp, validate = validateApp } = {}) {
  repository = await realpath(repository);
  const output = path.join(repository, 'output');
  const config = path.join(repository, 'prototypes/surface-shell-a-b/distribution.json');
  const publicCheckout = (await info(config))?.isFile() && JSON.parse(await readFile(config, 'utf8')).profile === 'public';
  const appId = publicCheckout ? 'app.jujies.tafelraum.public' : 'app.jujies.tafelraum';
  const appName = publicCheckout ? 'Tafelraum Public.app' : 'Tafelraum.app';
  appBackups ??= path.join(os.homedir(), 'Library/Application Support', publicCheckout ? 'Tafelraum Public Release' : 'Tafelraum Release', 'app-backups');
  if (!installedApp) {
    for (const candidate of [path.join(os.homedir(), 'Desktop', appName), path.join(os.homedir(), 'Applications', appName), path.join('/Applications', appName)]) {
      if ((await info(path.join(candidate, 'Contents/Info.plist')))?.isFile()) { installedApp = candidate; break; }
    }
    // A fresh development checkout must still be able to build its first app.
    if (!installedApp) return { applied: false, kept: [], removed: [], skipped: [{ path: repository, reason: 'keine installierte App; Bereinigung ausgelassen' }] };
  }
  const stateDirectory = path.join(output, '.build-storage');
  await mkdir(stateDirectory, { recursive: true });
  const lock = path.join(stateDirectory, 'lock');
  await mkdir(lock);
  try {
    const installed = await inspect(installedApp);
    if (installed.id !== appId) throw new Error('Installierte App hat eine unbekannte Kennung.');
    const running = await getActivePaths();
    const protectedPaths = protect.map(value => path.resolve(value));
    // Windows command lines may use either slash spelling (and any case).
    const commandPath = value => process.platform === 'win32' ? value.replaceAll('\\', '/').toLowerCase() : value;
    const isBusy = (root, paths = running) => paths.some(file => commandPath(file) === commandPath(root) || commandPath(file).includes(commandPath(root) + '/'))
      || protectedPaths.some(file => within(root, file) || within(file, root));
    const candidates = [], kept = [], skipped = [], apps = [], releaseGroups = [];
    const publicPackages = [];
    const published = new Set();
    // Receipts are evidence of publication, not the version of a local build.
    for (const entry of await entries(output)) {
      if (!entry.isDirectory() || !/^release-\d+\.\d+\.\d+$/.test(entry.name)) continue;
      const receipt = path.join(output, entry.name, 'public-latest.json');
      if (!(await info(receipt))?.isFile()) continue;
      const manifest = JSON.parse(await readFile(receipt, 'utf8'));
      if (versionPattern.test(manifest.version)) published.add(manifest.version);
    }
    const latestPublished = [...published].sort(versionOrder).at(-1);
    const add = async (file, reason, guard = file, { regularFile = false } = {}) => {
      const stat = await info(file);
      if (regularFile ? !stat?.isFile() : !stat?.isDirectory()) return;
      if (isBusy(guard)) { skipped.push({ path: file, reason: 'laufend/geschützt' }); return; }
      candidates.push({ path: file, reason, guard, device: stat.dev, inode: stat.ino, modified: stat.mtimeMs });
    };
    const collectApp = async (directory, backup = false) => {
      try {
        const metadata = await inspect(directory);
        if (publicCheckout && metadata.id !== appId && !metadata.id.startsWith(appId + '.')) return;
        if (backup ? metadata.id !== appId : !/^app\.jujies\.tafelraum(?:\.|$)/.test(metadata.id)) return;
        apps.push({ path: directory, backup, ...metadata, modified: (await lstat(directory)).mtimeMs });
      } catch (error) { skipped.push({ path: directory, reason: `App nicht erkannt: ${error.message}` }); }
    };
    for (const entry of await entries(appBackups)) {
      if (entry.isDirectory() && /^Tafelraum-\d+\.\d+\.\d+.*\.app$/.test(entry.name)) {
        await collectApp(path.join(appBackups, entry.name), true);
      }
    }
    async function walk(directory, depth = 0) {
      if (depth > 10) return;
      for (const entry of await entries(directory)) {
        if (!entry.isDirectory() || entry.isSymbolicLink() || skipNames.has(entry.name) || entry.name.startsWith('.')) continue;
        const file = path.join(directory, entry.name);
        if (entry.name.endsWith('.app')) { await collectApp(file); continue; }
        if (entry.name === 'target' && path.basename(directory) === 'src-tauri' && (await info(path.join(directory, 'Cargo.toml')))?.isFile()) {
          await add(file, 'erzeugter nativer Test-/Snapshot-Build', path.dirname(directory)); continue;
        }
        if (entry.name === 'desktop-resources' && (await info(path.join(directory, 'src-tauri/Cargo.toml')))?.isFile()) {
          await add(file, 'erzeugte Snapshot-Ressourcen', directory); continue;
        }
        if (/^(?:(?:public(?:-windows)?-)?release(?:-\d+\.\d+\.\d+)?|distribution)$/.test(entry.name)) {
          const pkg = await readPublicPackage(file);
          if (pkg) { publicPackages.push(pkg); continue; }
        }
        if (entry.name === 'release-output') { releaseGroups.push(path.join(file, 'tafelraum')); continue; }
        await walk(file, depth + 1);
      }
    }
    await walk(output);
    releaseGroups.push(path.join(repository, 'prototypes/surface-shell-a-b/release-output/tafelraum'));
    const appGroups = new Map();
    for (const app of apps) {
      // QA output folders/IDs change per experiment. A per-folder quota would
      // still accumulate one full app for every historical experiment.
      const key = app.backup ? 'rollback-apps' : 'standalone-test-apps';
      if (!appGroups.has(key)) appGroups.set(key, []);
      appGroups.get(key).push(app);
    }
    const validators = new Set();
    for (const group of appGroups.values()) {
      group.sort((a, b) => versionOrder(b.version, a.version) || b.modified - a.modified || a.path.localeCompare(b.path));
      // Keep two distinct rollback versions; duplicate copies consume no slot.
      const versions = [...new Set(group.map(app => app.version))].slice(0, 2);
      const survivors = new Set();
      for (const version of versions) survivors.add(group.find(app => app.version === version).path);
      const hasOldCopies = group.some(app => !survivors.has(app.path));
      for (const app of group) {
        if (survivors.has(app.path)) { kept.push(app.path); if (hasOldCopies) validators.add(app.path); }
        else await add(app.path, app.backup ? 'alte App-Rückfallkopie' : 'alte native Test-App');
      }
    }
    const releases = new Map();
    for (const directory of publicCheckout ? [] : releaseGroups) {
      releases.set(directory, (await entries(directory)).filter(entry => entry.isDirectory() && versionPattern.test(entry.name)).map(entry => entry.name));
    }
    const newestVersions = [...new Set([...releases.values()].flat())].sort(versionOrder).reverse().slice(0, 2);
    const retained = new Set([...newestVersions, installed.version, latestPublished]);
    for (const [directory, versions] of releases) {
      // No publication evidence means the public rollback package is unknown.
      if (!latestPublished) { skipped.push({ path: directory, reason: 'kein Publikationsbeleg' }); continue; }
      for (const version of versions) {
        const file = path.join(directory, version);
        if (retained.has(version)) { kept.push(file); continue; }
        const children = await entries(file);
        if (!children.length || children.some(entry => !entry.isFile() || !releaseFiles(version).has(entry.name))) {
          skipped.push({ path: file, reason: 'unbekannter Releaseinhalt' }); continue;
        }
        if (!children.some(entry => entry.name === 'latest.json')) {
          skipped.push({ path: file, reason: 'fehlendes Updatemanifest' }); continue;
        }
        if (children.some(entry => entry.name === 'download.json' || entry.name.startsWith('Tafelraum-MDM-'))) {
          const descriptor = path.join(file, 'download.json');
          if (!(await info(descriptor))?.isFile()) { skipped.push({ path: file, reason: 'fehlendes Downloadmanifest' }); continue; }
          const raw = await readFile(descriptor, 'utf8');
          let download;
          try { download = JSON.parse(raw); } catch { /* malformed descriptor stays in place */ }
          if (download?.version !== version || download.profile !== 'personal' || download.channel !== 'mdm'
              || download.platform !== 'darwin-aarch64' || download.updateChannel !== 'colleagues'
              || download.filename !== `Tafelraum-MDM-${version}-macOS-arm64.zip`
              || !children.some(entry => entry.name === download.filename)) {
            skipped.push({ path: file, reason: 'inkonsistentes MDM-Paket' }); continue;
          }
        }
        const manifest = JSON.parse(await readFile(path.join(file, 'latest.json'), 'utf8'));
        if (manifest.version !== version) throw new Error(`Releaseversion widerspricht dem Ordner: ${file}`);
        await add(file, 'altes lokales Distributionspaket', directory.slice(0, -'/release-output/tafelraum'.length));
      }
    }
    // Public download sets have their own publication channel. Keep the two newest,
    // the installed version, and everything at or above the last confirmed publication.
    const publicVersions = [...new Set(publicPackages.map(pkg => pkg.version))].sort(versionOrder);
    const publicPublished = publicPackages.filter(pkg => pkg.published).map(pkg => pkg.version).sort(versionOrder).at(-1);
    const keepPublic = new Set([...publicVersions.slice(-2), installed.version]);
    if (publicPackages.length && !publicCheckout) {
      for (const parent of [path.join(os.homedir(), 'Desktop'), path.join(os.homedir(), 'Applications'), '/Applications']) {
        const bundle = path.join(parent, 'Tafelraum Public.app');
        if ((await info(path.join(bundle, 'Contents/Info.plist')))?.isFile()) {
          const metadata = await inspect(bundle);
          if (metadata.id !== 'app.jujies.tafelraum.public') throw new Error('Unbekannte installierte öffentliche App.');
          keepPublic.add(metadata.version);
        }
      }
    }
    for (const pkg of publicPackages) {
      if (!publicPublished || keepPublic.has(pkg.version) || versionOrder(pkg.version, publicPublished) >= 0) {
        kept.push(pkg.directory);
        continue;
      }
      for (const [filename, descriptor] of pkg.payloads) {
        const payload = path.join(pkg.directory, filename);
        const metadata = await info(payload);
        if (!metadata?.isFile()) continue;
        if (metadata.size !== descriptor.bytes) {
          skipped.push({ path: payload, reason: 'Paketgröße passt nicht zum Downloadmanifest' }); continue;
        }
        const hash = createHash('sha256');
        for await (const chunk of createReadStream(payload)) hash.update(chunk);
        if (hash.digest('hex') !== descriptor.sha256) {
          skipped.push({ path: payload, reason: 'Paketinhalt passt nicht zum Downloadmanifest' }); continue;
        }
        await add(payload, 'altes öffentliches Distributionspaket', path.dirname(pkg.directory), { regularFile: true });
      }
    }
    // A parent candidate already covers its children; never follow symlinks.
    const removed = candidates.filter(candidate => !candidates.some(parent => parent !== candidate && within(parent.path, candidate.path)));
    if (apply && removed.length) {
      await validate(installedApp);
      for (const file of validators) await validate(file);
      for (const candidate of removed) {
        const current = await lstat(candidate.path);
        if (current.isSymbolicLink() || current.dev !== candidate.device || current.ino !== candidate.inode || current.mtimeMs !== candidate.modified
          || await realpath(candidate.path) !== candidate.path) throw new Error(`Bereinigungsziel wurde verändert: ${candidate.path}`);
        if (isBusy(candidate.guard, await getActivePaths())) {
          candidate.skipped = true; skipped.push({ path: candidate.path, reason: 'inzwischen gestartet' }); continue;
        }
        await rm(candidate.path, { recursive: true });
      }
    }
    const report = { applied: apply, installedVersion: installed.version, latestPublished, kept, skipped,
      removed: removed.filter(candidate => !candidate.skipped).map(({ path, reason }) => ({ path, reason })) };
    if (apply) await writeFile(path.join(stateDirectory, `cleanup-${new Date().toISOString().replaceAll(':', '-')}.json`), JSON.stringify(report, null, 2) + '\n');
    return report;
  } finally { await rm(lock, { recursive: true }); }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.includes('--help')) {
    console.log('node scripts/prune-build-artifacts.mjs [--apply] [--protect PFAD] (sonst Vorschau; zwei App-/Releaseversionen, publizierten/installierten Stand schützen)');
  } else {
    const protect = [];
    for (let index = 0; index < args.length; index++) {
      if (args[index] === '--apply') continue;
      if (args[index] !== '--protect' || !args[index + 1] || args[index + 1].startsWith('--')) throw new Error('Unbekanntes Argument oder fehlender Schutzpfad.');
      protect.push(args[++index]);
    }
    const repository = await findRepository(path.dirname(fileURLToPath(import.meta.url)));
    console.log(JSON.stringify(await pruneBuildArtifacts({ repository, apply: args.includes('--apply'), protect }), null, 2));
  }
}
