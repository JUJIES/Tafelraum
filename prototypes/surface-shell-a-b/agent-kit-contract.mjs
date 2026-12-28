import {createHash} from 'node:crypto';
import {lstat, readFile, readdir, realpath} from 'node:fs/promises';
import path from 'node:path';

export const agentKitFormat='tafelraum-agent-kit-v1';
export const runtimePackage = 'prototypes/surface-shell-a-b/package.json';
const generatedFiles = ['README.md', 'AGENTS.md', runtimePackage];
const referenceIndex = 'docs/agent-references/files.json';
const chartStarter = ['manifest.json','index.html'].map(file=>'docs/agent-examples/starter-chart/'+file);
const displayGuide = '.agents/skills/tafelraum-interactive-html/display-density.md';
const templateReference = '.agents/skills/tafelraum-unterrichtsmaterial/references/vorlagen.md';
const realtimeSpeech = 'scripts/lesson-realtime.mjs';
const delegationGuide = 'docs/agent-examples/SUBAGENTS.md';
const dialogueGuide = 'docs/agent-examples/dialogue/GUIDE.md';
const dialogueExample = ['README.md','change-of-plans.mp3','ben-abc.mp3','mia-cde.mp3']
 .map(name => 'docs/agent-examples/dialogue/' + name);
export const videoExamples = [
 'examples/tauchgang.js','examples/diagramm.js',
 ...['wetter','lauf','flaeche','satz','faehre'].map(id=>'animationstechniken/'+id+'.js'),
].map(name=>'docs/agent-video/'+name);
const videoPreviews = videoExamples.map(name=>'docs/agent-video/previews/'+path.posix.basename(name,'.js')+'.png');
const maxFiles = 256;
const maxFileBytes = 2 * 1024 * 1024;
const sha256 = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
export const digest = bytes => createHash('sha256').update(bytes).digest('hex');
export const contentRevision = entries => digest(JSON.stringify(entries));

function validPath(name) {
 return typeof name === 'string' && /^[a-zA-Z0-9_./-]+$/.test(name)
  && name.split('/').every(part => part && part !== '.' && part !== '..');
}

// The same closed selection drives source collection and discovery in a standalone bundle.
export function agentKitFilesFor(referenceFiles) {
 if (!Array.isArray(referenceFiles) || !referenceFiles.length || referenceFiles.length > maxFiles ||
     !referenceFiles.every(validPath)) throw Error('Ungültige Agentenpaket-Referenzliste.');
 const files = [
  ...['README.md','LAYOUT.md','PROVENANCE.md','overview.png','files.json',...referenceFiles].map(name=>'docs/agent-references/'+name),
  'LICENSE',
  'scripts/create-explanation.mjs','scripts/lesson-audio.mjs','scripts/lesson-speech.mjs',realtimeSpeech,
  ...['README.md','FORMAT.md','FALLKARTEN.md','animationstechniken/README.md',
     'player/index.html','player/player.css','player/player.js'].map(name=>'docs/agent-video/'+name),
  ...videoExamples, ...videoPreviews,
  'scripts/tafelraum-unterricht.mjs','scripts/tafelraum-canvas-agent.mjs',
  'scripts/check-interactive-material.mjs','scripts/install-interactive-material.mjs',
  'scripts/create-archive-backup.mjs','scripts/verify-archive-backup.mjs','scripts/prune-archive-backups.mjs',
  'scripts/archive-tar.mjs',
  ...['teaching-agent-protocol.mjs','canvas-agent-protocol.mjs','archive-material-paths.mjs','interactive-material.mjs','sentence-check-contract.mjs','interactive-html-playback.mjs'].map(name=>'prototypes/surface-shell-a-b/'+name),
  ...['tafelraum-unterricht-organisieren','tafelraum-canvas-vorbereiten','tafelraum-unterrichtsmaterial','tafelraum-interactive-html'].map(name=>'.agents/skills/'+name+'/SKILL.md'),
  templateReference,
  '.agents/skills/tafelraum-canvas-vorbereiten/references/layout.md',
  '.agents/skills/tafelraum-interactive-html/shared-pages.css',
  displayGuide,
  'docs/design/00_UI_UX_STYLEGUIDE.md','docs/design/05_INTERACTIVE_HTML_MATERIAL_UI_BRIEF.md',
  'docs/implementation/02_VERTRAG_INTERAKTIVE_MATERIALPROJEKTION.md',
  'docs/implementation/04_INTERAKTIVE_HTML_MATERIALIEN.md',
  'docs/implementation/03_BACKUP_UND_WIEDERHERSTELLUNG_LOKAL.md',
  'docs/implementation/45_CANVAS_AGENT.md','docs/implementation/47_TEACHING_AGENT.md',
  'docs/unterricht/00_ARBEITSWEISE_UNTERRICHT.md',
  'docs/agent-examples/README.md','docs/agent-examples/MEDIEN.md',delegationGuide,dialogueGuide,...dialogueExample,
  ...chartStarter,
  ...['starter-worksheet','starter-interactive'].flatMap(name=>['manifest.json','index.html'].map(file=>'docs/agent-examples/'+name+'/'+file)),
 ];
 const targets = [...files, ...generatedFiles];
 if (targets.length > maxFiles || !targets.every(validPath) || new Set(targets).size !== targets.length)
  throw Error('Ungültige Agentenpaket-Auswahl.');
 return files;
}

export function validateAgentKitManifest(manifest, referenceFiles, {replacement=false, peer=false}={}) {
 // Only replacement may read the original v1 selection, before the media tools
 // and material pin. Early v1 builds also predate the worksheet pin.
 const legacy = replacement && manifest?.materialRevision === undefined;
 if (manifest?.format !== agentKitFormat || manifest.entry !== 'README.md' ||
     typeof manifest.appVersion !== 'string' || !/^\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(manifest.appVersion) ||
     (!legacy && !sha256(manifest.materialRevision)) ||
     (!(legacy && manifest.worksheetRevision === undefined) && !sha256(manifest.worksheetRevision)) ||
     !sha256(manifest.revision) ||
     !Array.isArray(manifest.files) || manifest.files.length > maxFiles)
  throw Error('Ungültiges Agentenpaket-Manifest.');
 const required = new Set([...agentKitFilesFor(referenceFiles), ...generatedFiles]);
 if (replacement) {
  // Earlier v1 builds added these groups in sequence. Only a whole suffix
  // may be absent. The normal checks below still require every earlier file.
  const present = new Set(manifest.files.map(file => file?.path));
  const speech = ['docs/agent-examples/MEDIEN.md','scripts/lesson-speech.mjs'];
  const animations = [...required].filter(name => name.startsWith('docs/agent-video/animationstechniken/'));
  const archivePaths = 'prototypes/surface-shell-a-b/archive-material-paths.mjs';
  for (const group of [chartStarter, [displayGuide], videoPreviews, [delegationGuide], [templateReference], [dialogueGuide], dialogueExample, [realtimeSpeech], speech, animations, [archivePaths]]) {
   if (!legacy && group.some(name => present.has(name))) break;
   for (const name of group) required.delete(name);
  }
  if (legacy) {
   for (const name of required) {
    if (name.startsWith('docs/agent-video/') || name === 'scripts/create-explanation.mjs' ||
        name === 'scripts/lesson-audio.mjs') required.delete(name);
   }
  }
 }
 // The public Windows backup helper is the only profile-specific path.
 if (peer || legacy) {
  const helper = 'scripts/archive-tar.mjs';
  if (manifest.files.some(file => file?.path === helper)) required.add(helper);
  else required.delete(helper);
 }
 for (const file of manifest.files) {
  if (!validPath(file?.path) || !required.delete(file.path)) throw Error('Ungültiger oder doppelter Paketpfad.');
  if (!Number.isSafeInteger(file.bytes) || file.bytes <= 0 || file.bytes > maxFileBytes || !sha256(file.sha256))
   throw Error('Ungültige Agentenpaket-Dateiangaben: '+file.path);
 }
 if (required.size) throw Error('Unvollständiges Agentenpaket.');
 if (contentRevision(manifest.files) !== manifest.revision) throw Error('Ungültige Agentenpaket-Inhaltsrevision.');
}

// Inspect the directory tree before opening even the manifest or reference index.
// Directory links (including Windows junctions) must never redirect reads.
export async function verifyAgentKit(directory, expected, options) {
 if (!(await lstat(path.resolve(directory))).isDirectory()) throw Error('Ungültiger Agentenpaket-Ordner.');
 const root = await realpath(directory);
 const names = new Set();
 async function inventory(dir) {
  const entries = await readdir(path.join(root,dir), {withFileTypes:true});
  if (dir && !entries.length) throw Error('Unerwarteter leerer Paketordner: '+dir);
  for (const entry of entries) {
   const name = dir ? dir+'/'+entry.name : entry.name;
   if (!validPath(name)) throw Error('Ungültiger Paketpfad.');
   if (entry.isDirectory()) await inventory(name);
   else if (entry.isFile() && names.size <= maxFiles) names.add(name);
   else throw Error('Unerwartete Agentenpaket-Datei: '+name);
  }
 }
 await inventory('');
 async function read(name, size) {
  if (!names.delete(name)) throw Error('Fehlende Agentenpaket-Datei: '+name);
  const filename = path.join(root,name);
  if (!(await realpath(filename)).startsWith(root+path.sep)) throw Error('Paketpfad außerhalb des Pakets.');
  const stat = await lstat(filename);
  if (!stat.isFile() || stat.size > maxFileBytes || (size !== undefined && stat.size !== size))
   throw Error('Veraltete oder zu große Agentenpaket-Datei: '+name);
  const bytes = await readFile(filename);
  if (bytes.length !== stat.size || (expected && !bytes.equals(expected.get(name))))
   throw Error('Veraltete Agentenpaket-Datei: '+name);
  return bytes;
 }
 const manifestBytes = await read('agent-kit.json');
 const manifest = JSON.parse(manifestBytes);
 const index = await read(referenceIndex);
 validateAgentKitManifest(manifest, JSON.parse(index), options);
 for (const file of manifest.files) {
  const bytes = file.path === referenceIndex ? index : await read(file.path, file.bytes);
  if (file.bytes !== bytes.length || digest(bytes) !== file.sha256) throw Error('Veraltete Agentenpaket-Datei: '+file.path);
  if (file.path === runtimePackage && JSON.parse(bytes).version !== manifest.appVersion)
   throw Error('Abweichende Agentenpaket-Appversion.');
 }
 if (names.size) throw Error('Unerwartete Agentenpaket-Datei: '+names.values().next().value);
 return {root,manifest,manifestSha256:digest(manifestBytes)};
}
