// The worker owns the writer lease for this entire process. No detached writers.
import { createDesktopServer } from '../../prototypes/surface-shell-a-b/desktop-server.mjs';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { resolve, dirname, basename } from 'node:path';
import { readFile, realpath, stat } from 'node:fs/promises';
assert.equal(process.argv[2], process.cwd());
assert.equal(dirname(process.cwd()), await realpath(tmpdir()));
assert.ok(basename(process.cwd()).startsWith('tafelraum-backup-lab-'));
assert.equal(await readFile('synthetic', 'utf8'), 'lab-v1');
await stat('unterrichtsarchiv/archive.json');
const archiveRoot = resolve('unterrichtsarchiv');
const server = await createDesktopServer({ archiveRoot, webRoot: resolve('web') });
const generation = await readFile('generation', 'utf8');
const handlers = server.listeners('request');
server.removeAllListeners('request');
server.on('request', (request, response) => {
  if (request.headers['x-lab-generation'] !== generation) {
    response.writeHead(409).end();
    return;
  }
  for (const handler of handlers) handler.call(server, request, response);
});
console.log('port', server.address().port);
console.log('writer-ready');
process.stdin.resume().once('end', () => server.close());
