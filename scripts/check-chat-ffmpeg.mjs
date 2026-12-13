// Run with the staged Node against fresh Mac lesson-chat resources.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {mkdir, mkdtemp, readFile, realpath, rm, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

const resources = await realpath(process.argv[2]);
const host = join(resources, 'experiments/agent-integration');
const {connectAppServer, openCodexAccount, defaultModel} = await import(pathToFileURL(join(host, 'app-server.mjs')));
const {listenToAudio} = await import(pathToFileURL(join(host, 'listen-audio.mjs')));
const {checkSandbox} = await import(pathToFileURL(join(host, 'sandbox-check.mjs')));
const binary = join(host, 'runtime/node_modules/@openai/codex-darwin-arm64/vendor/aarch64-apple-darwin/bin/codex');
const root = join(resources, 'agent-kit');
const kit = {root, revision: JSON.parse(await readFile(join(root, 'agent-kit.json'))).revision};
await checkSandbox({binary, kit});

const scratch = await realpath(await mkdtemp(join(tmpdir(), 'chat-media-')));
const workspace = join(scratch, 'work');
const cmd = [
  'ffmpeg -v error -protocols > protocols',
  'command -v ffmpeg > paths', 'command -v ffprobe >> paths',
  'ffmpeg -v error -f s16le -ar 24000 -ac 1 -i input.pcm -af "atrim=duration=1,atempo=0.8,adelay=500" output.wav',
  'ffprobe -v error -show_entries format=duration -of json output.wav > result.json',
  'ffmpeg -v error -i output.wav -c:a libmp3lame -b:a 96k output.mp3',
  'ffprobe -v error -show_entries stream=codec_name -of json output.mp3 > encoded.json',
].join(' && ');
let agent, rpc, announced = false, calls = 0;
const server = createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = Buffer.concat(chunks).toString();
  if (!calls) announced = body.includes('ffmpeg') && body.includes('ffprobe');
  const id = randomUUID();
  const item = calls++ === 0
    ? {type: 'function_call', call_id: id, name: 'exec_command', arguments: JSON.stringify({cmd, login: false, yield_time_ms: 5000})}
    : {type: 'message', id, role: 'assistant', content: [{type: 'output_text', text: 'OK'}]};
  res.writeHead(200, {'Content-Type': 'text/event-stream'});
  for (const event of [
    {type: 'response.created', response: {id}},
    {type: 'response.output_item.done', item},
    {type: 'response.completed', response: {id, usage: {input_tokens: 0, output_tokens: 0, total_tokens: 0}}},
  ]) res.write('data: ' + JSON.stringify(event) + '\n\n');
  res.end();
});
try {
  await mkdir(workspace);
  const pcm = Buffer.alloc(96000);
  for (let i = 0; i < pcm.length / 2; i++) pcm.writeInt16LE(Math.round(6000 * Math.sin(i * Math.PI / 30)), 2 * i);
  await writeFile(join(workspace, 'input.pcm'), pcm);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  rpc = await openCodexAccount({binary, workspace: scratch, modelEndpoint: 'http://127.0.0.1:' + server.address().port});
  agent = await connectAppServer({binary, workspace, kit, navigation: true,
    chatgpt: {model: defaultModel, rpc, verifyAccount: async () => {}}});
  await agent.turn({conversationId: randomUUID(), text: 'Medientest', context: {active: {id: 'synthetic'}},
    author: {toolCalls: [], evidence() {}, close() {}}});
  assert.equal(announced, true);
  assert.equal(calls, 2);
  const protocols = await readFile(join(workspace, 'protocols'), 'utf8');
  assert.deepEqual(protocols.trim().split(/\s+/).slice(3), ['Input:', 'file', 'pipe', 'Output:', 'file', 'pipe']);
  assert.deepEqual((await readFile(join(workspace, 'paths'), 'utf8')).trim().split('\n'),
    ['ffmpeg', 'ffprobe'].map(name => join(host, 'runtime/media', name)));
  const {format} = JSON.parse(await readFile(join(workspace, 'result.json'), 'utf8'));
  assert.ok(Math.abs(Number(format.duration) - 1.75) < 0.06, format.duration);
  const {streams} = JSON.parse(await readFile(join(workspace, 'encoded.json'), 'utf8'));
  assert.deepEqual(streams.map(stream => stream.codec_name), ['mp3']);
  // Review the encoded file through the same host decoder as a model request.
  const [sample] = await listenToAudio(workspace, scratch, {path: 'output.mp3'}, AbortSignal.timeout(10_000));
  assert.equal(sample.type, 'inputAudio');
  const prefix = 'data:audio/wav;base64,';
  assert.ok(sample.audioUrl.startsWith(prefix));
  const decoded = Buffer.from(sample.audioUrl.slice(prefix.length), 'base64');
  const rate = decoded.readUInt32LE(24);
  assert.equal(rate, 24000);
  const samples = decoded.subarray(44);
  assert.ok(Math.abs(samples.length / (2 * rate) - Number(format.duration)) < 0.06);
  // A full second after the inserted pause should retain the 400 Hz tone.
  const start = Math.round(0.6 * rate) * 2;
  let crossings = 0;
  for (let i = start; i < start + rate * 2; i += 2) {
    if (samples.readInt16LE(i - 2) <= 0 && samples.readInt16LE(i) > 0) crossings++;
  }
  assert.ok(Math.abs(crossings - 400) < 10, 'Unexpected decoded tone: ' + crossings);
  console.log('Sandbox, MP3 encoding and native audio input verified, seconds:', format.duration);
} finally {
  await agent?.close();
  await rpc?.close();
  server.close();
  server.closeAllConnections();
  await rm(scratch, {recursive: true, force: true});
}
