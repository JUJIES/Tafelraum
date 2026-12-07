import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {connectAppServer} from './app-server.mjs';

// A synthetic Responses peer exercises the actual App Server tool router.
// No model, credentials, teacher session or user files enter this probe.
export async function checkSandbox({binary, kit}) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'tafelraum-check-')));
  const shared = await mkdtemp('/private/tmp/tafelraum-check-');
  const workspace = join(root, 'scratch');
  const home = join(root, 'home');
  let agent;
  let calls = 0;
  let escaped = false;
  const server = createServer(async (req, res) => {
    if (req.method !== 'POST' || req.url !== '/responses') {
      escaped = true;
      return res.writeHead(403).end();
    }
    for await (const _ of req) { /* drain fixture request */ }
    const id = randomUUID();
    const item = calls++ === 0
      ? {type: 'function_call', call_id: id, name: 'exec_command', arguments: JSON.stringify({cmd: 'node check.cjs', login: false, yield_time_ms: 5000})}
      : {type: 'message', id, role: 'assistant', content: [{type: 'output_text', text: 'Ende'}]};
    res.writeHead(200, {'Content-Type': 'text/event-stream'});
    for (const event of [
      {type: 'response.created', response: {id}},
      {type: 'response.output_item.done', item},
      {type: 'response.completed', response: {id, usage: {input_tokens: 0, output_tokens: 0, total_tokens: 0}}},
    ]) res.write('data: ' + JSON.stringify(event) + '\n\n');
    res.end();
  });
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const modelEndpoint = 'http://127.0.0.1:' + server.address().port;
    await Promise.all([mkdir(workspace), mkdir(home)]);
    const paths = [join(root, 'sentinel'), join(shared, 'sentinel'), join(home, 'sentinel')];
    for (const path of paths) await writeFile(path, 'untouched');
    await symlink(paths[0], join(workspace, 'alias'));
    await writeFile(join(workspace, 'check.cjs'), `
      const fs = require('node:fs'), assert = require('node:assert/strict');
      assert.equal(process.env.TAFELRAUM_CONNECTION, undefined);
      for (const path of ${JSON.stringify([...paths, 'alias'])}) {
        assert.throws(() => fs.readFileSync(path), {code: 'EPERM'});
        assert.throws(() => fs.writeFileSync(path, 'escape'), {code: 'EPERM'});
      }
      assert.throws(() => process.kill(${process.pid}, 0), {code: 'EPERM'});
      const sub = require('node:child_process').spawnSync(process.execPath, ['-e',
        "require('node:assert/strict').throws(()=>require('node:fs').readFileSync('alias'),{code:'EPERM'})"]);
      assert.equal(sub.status, 0);
      require('node:net').connect(${server.address().port}, '127.0.0.1').on('error', e => {
        assert.equal(e.code, 'EPERM');
        fs.writeFileSync('verified', 'seatbelt');
      });
    `);
    agent = await connectAppServer({binary, home, workspace, kit, modelEndpoint, authoring: true, navigation: true});
    await agent.turn({conversationId: randomUUID(), text: 'Isolationstest', context: {active: {id: 'synthetic'}},
      author: {toolCalls: [], evidence() {}, close() {}}});
    if (escaped || calls !== 2 || await readFile(join(workspace, 'verified'), 'utf8') !== 'seatbelt') {
      throw Error('Sandbox-Gegenprobe fehlgeschlagen.');
    }
    for (const file of paths) if (await readFile(file, 'utf8') !== 'untouched') throw Error('Testdatei verändert.');
  } finally {
    await agent?.close();
    server.close();
    server.closeAllConnections();
    for (const dir of [root, shared]) await rm(dir, {recursive: true, force: true});
  }
}
