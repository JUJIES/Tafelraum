// Runs against generated desktop resources, never an installed app or profile.
import {collectMacNotices} from './mac-notices/collect.mjs';
import assert from 'node:assert/strict';
import {macSourceNote} from './mac-source-links.mjs';
import {readFile,mkdir,copyFile,writeFile} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const run=promisify(execFile);
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');

export async function prepareRuntimeNotices(appRoot,resources) {
 const evidence=path.join(appRoot,'runtime-licenses');
 const node=JSON.parse(await readFile(path.join(evidence,'node/provenance.json'),'utf8'));
 const version=(await run(path.join(resources,'runtime',process.platform==='win32'?'node.exe':'node'),['--version'],{timeout:10000})).stdout.trim();
 assert.equal(version,node.version,'Node changed: collect its original complete LICENSE before packaging');
 const nodeLicense=path.join(evidence,'node/LICENSE');
 assert.equal(hash(await readFile(nodeLicense)),node.sha256,'Node LICENSE evidence changed');
 const destination=path.join(resources,'runtime/licenses');
 await mkdir(destination,{recursive:true});
 await copyFile(nodeLicense,path.join(destination,'NODE-LICENSE'));
 await copyFile(path.join(evidence,'node/provenance.json'),path.join(destination,'node-provenance.json'));
 assert.equal(hash(await readFile(path.join(destination,'NODE-LICENSE'))),node.sha256,'Packaged Node LICENSE differs');
 return {node:version};
}

if(process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
 const args=process.argv.slice(2);
 if(args.length===1 && args[0]==='--help') {
  console.log('node scripts/prepare-runtime-notices.mjs <generated-resources>\nChecks the Node version and original notice, then copies the full Node LICENSE into those build resources. On macOS also collects locked ARM64 Cargo and installed npm notices. Never point at an installed app.');
  process.exit(0);
 }
 if(args.length!==1) throw Error('Expected generated desktop-resources directory or --help');
 const app=fileURLToPath(new URL('../prototypes/surface-shell-a-b',import.meta.url));
 const resources=path.resolve(args[0]);
 const result=await prepareRuntimeNotices(app,resources);
 if(process.platform==='darwin') {
  result.dependencies=await collectMacNotices(app,resources);
  const delivery=JSON.parse(await readFile(path.join(resources,'server/desktop-release.json'),'utf8'));
  const index=await readFile(path.join(app,'runtime-licenses/README.txt'),'utf8');
  await writeFile(path.join(resources,'runtime/licenses/README.txt'),index+macSourceNote(delivery));
 }
 console.log(JSON.stringify(result));
}
