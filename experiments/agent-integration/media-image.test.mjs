import assert from 'node:assert/strict';
import test from 'node:test';
import {deflateSync} from 'node:zlib';
import {chunk, header, png, signature} from './media-png-fixture.mjs';
import {checkedImage, generateImage} from './media-image.mjs';

function uints(...values) {
  const data = Buffer.alloc(values.length * 4);
  values.forEach((value, index) => data.writeUInt32BE(value, index * 4));
  return data;
}

function box(type, ...contents) {
  const data = Buffer.concat(contents);
  return Buffer.concat([uints(data.length + 8), Buffer.from(type, 'ascii'), data]);
}

function provenance(payload = Buffer.from('synthetic manifest payload')) {
  const description = Buffer.from('6332706100110010800000aa00389b71036332706100', 'hex');
  return box('jumb', box('jumd', description), box('jumb', payload));
}

const square = png();
test('validates PNG structure and zlib scanlines through IEND', async t => {
  const badCrc = Buffer.from(square);
  badCrc[29] ^= 1;
  const filtered = png(1024, 1024, {raw: raw => { raw[0] = 5; }});
  const badFiles = new Map([
    ['wrong signature', Buffer.from('synthetic image')],
    ['header only', square.subarray(0, 33)],
    ['oversized dimensions', png(5000, 1)],
    ['invalid CRC', badCrc],
    ['missing IEND', square.subarray(0, -12)],
    ['trailing bytes', Buffer.concat([square, Buffer.from('trailing')])],
    ['animation control', png(1024, 1024, {otherChunks: [chunk('acTL', Buffer.alloc(8))]})],
    ['interrupted IDAT', png(1024, 1024, {otherChunks: [chunk('teSt'), chunk('IDAT')]})],
    ['unknown critical chunk', png(1024, 1024, {otherChunks: [chunk('TESt')]})],
    ['unexpected scanline filter', filtered],
    ['corrupt zlib', png(1024, 1024, {compressed: () => Buffer.from('invalid')})],
    ['truncated pixels', png(1024, 1024, {compressed: raw => deflateSync(raw.subarray(1))})],
    ['oversized inflate', png(1024, 1024, {compressed: raw => deflateSync(Buffer.concat([raw, Buffer.alloc(1)]))})],
    ['trailing zlib bytes', png(1024, 1024, {compressed: raw => Buffer.concat([deflateSync(raw), Buffer.alloc(1)])})],
  ]);
  for (const [label, invalid] of badFiles) {
    await t.test(label, async t => {
      assert.throws(() => checkedImage(invalid));
    });
  }
});

test('validates color palette and interlaced rows, preserving provenance and split IDAT', async t => {
  // An indexed Adam7 fixture with packed 1-bit samples and 1024x1024 pixels.
  const passes = [[128, 128], [128, 128], [256, 128], [256, 256], [512, 256], [512, 512], [1024, 512]];
  const length = passes.reduce((total, [width, height]) => total + (width / 8 + 1) * height, 0);
  const raw = Buffer.alloc(length);
  const makePng = () => {
    const idat = deflateSync(raw);
    return Buffer.concat([
      signature, header(1024, 1024, {bitDepth: 1, colorType: 3, interlace: 1}),
      chunk('caBX', provenance()),
      chunk('PLTE', Buffer.alloc(3)), chunk('tRNS', Buffer.from([255])),
      chunk('IDAT', idat.subarray(0, 4)), chunk('IDAT', idat.subarray(4)), chunk('IEND'),
    ]);
  };
  assert.deepEqual(checkedImage(makePng()), {png: makePng(), width: 1024, height: 1024});

  raw[0] = 1; // Sub filter: first byte is still reconstructed to a palette index of 1.
  raw[1] = 0x80;
  assert.throws(() => checkedImage(makePng()));
});

test('preserves checked PNG metadata and C2PA bytes without rewriting the image', async t => {
  const metadata = [
    chunk('sRGB', Buffer.from([1])),
    chunk('gAMA', uints(45_455)),
    chunk('cHRM', uints(31_270, 32_900, 64_000, 33_000, 30_000, 60_000, 15_000, 6_000)),
    chunk('pHYs', Buffer.concat([uints(3780, 3780), Buffer.from([1])])),
    chunk('caBX', provenance()),
  ];
  const image = png(1024, 1024, {beforeImage: metadata});
  const output = checkedImage(image);
  assert.deepEqual(output.png, image);
});

test('rejects compressed PNG metadata, unknown chunks and invalid provenance envelopes', async t => {
  const expansion = deflateSync(Buffer.alloc(4 * 1024 * 1024));
  const caBX = chunk('caBX', provenance());
  const invalidDescription = provenance();
  invalidDescription[16] ^= 1;
  const invalidBox = provenance();
  invalidBox.writeUInt32BE(0xffffffff, 38);
  const vectors = [
    ['iCCP expansion', [chunk('iCCP', Buffer.concat([Buffer.from('ICC\0\0'), expansion]))]],
    ['zTXt expansion', [chunk('zTXt', Buffer.concat([Buffer.from('Text\0\0'), expansion]))]],
    ['iTXt expansion', [chunk('iTXt', Buffer.concat([Buffer.from('Text\0\x01\0\0\0'), expansion]))]],
    ['unknown ancillary chunk', [chunk('teSt', Buffer.from('synthetic'))]],
    ['malformed sRGB', [chunk('sRGB', Buffer.from([4]))]],
    ['zero gamma', [chunk('gAMA', uints(0))]],
    ['malformed cHRM', [chunk('cHRM', uints(80_000, 80_000, 0, 0, 0, 0, 0, 0))]],
    ['malformed pHYs', [chunk('pHYs', Buffer.concat([uints(3780, 3780), Buffer.from([2])]))]],
    ['duplicate sRGB', [chunk('sRGB', Buffer.from([1])), chunk('sRGB', Buffer.from([1]))]],
    ['duplicate C2PA store', [caBX, caBX]],
    ['truncated C2PA store', [chunk('caBX', provenance().subarray(0, -1))]],
    ['wrong C2PA store type', [chunk('caBX', invalidDescription)]],
    ['invalid C2PA child box boundary', [chunk('caBX', invalidBox)]],
    ['oversized C2PA store', [chunk('caBX', provenance(Buffer.alloc(2 * 1024 * 1024)))]],
  ];
  for (const [label, beforeImage] of vectors) {
    await t.test(label, async t => {
      const image = png(1024, 1024, {beforeImage});
      assert.throws(() => checkedImage(image));
    });
  }
  await t.test('C2PA must precede IDAT', async t => {
    const image = png(1024, 1024, {otherChunks: [caBX]});
    assert.throws(() => checkedImage(image));
  });
});

test('transparent requests check decoded alpha, including filtered rows, without retrying or rewriting', async t => {
  const rgba = (alpha, hole) => {
    const stride = 1024 * 4 + 1;
    const raw = Buffer.alloc(stride * 1024);
    // Sub on the first row and Up thereafter. Zero residuals can be opaque.
    raw[0] = 1;
    raw[4] = alpha;
    for (let row = 1; row < 1024; row++) raw[row * stride] = 2;
    if (hole) raw[stride + 4] = 1;
    return Buffer.concat([signature, header(1024, 1024, {colorType: 6}), chunk('IDAT', deflateSync(raw)), chunk('IEND')]);
  };
  const keyed = png(1024, 1024, {beforeImage: [chunk('tRNS', Buffer.alloc(6))], raw: raw => { raw[1] = 100; }});
  const cases = [[square, false], [rgba(255, false), false], [rgba(0, false), false],
    [rgba(255, true), true], [keyed, true]];
  for (const [file, expected] of cases) {
    const output = checkedImage(file, true);
    assert.equal(output.hasTransparentPixels, expected);
    assert.deepEqual(output.png, file);
  }
});

test('native image worker accepts only one matching checked PNG and cleans up', async t => {
  const {EventEmitter} = await import('node:events');
  const {mkdir, mkdtemp, writeFile, rm, realpath, symlink, stat} = await import('node:fs/promises');
  const {tmpdir} = await import('node:os');
  const {join} = await import('node:path');
  const {randomUUID} = await import('node:crypto');
  const profile = await realpath(await mkdtemp(join(tmpdir(), 'image-worker-')));
  t.after(() => rm(profile, {recursive: true, force: true}));
  const external = join(profile, 'unrelated.png');
  await writeFile(external, square);
  for (const mode of ['ok', 'wrong-turn', 'outside', 'symlink', 'duplicate', 'quota', 'retry', 'revoked', 'text-only']) {
    await t.test(mode, async () => {
      const threadId = randomUUID();
      const turnId = randomUUID();
      const directory = join(profile, 'generated_images', threadId);
      const path = join(directory, 'exec-synthetic.png');
      const events = new EventEmitter();
      let closed = false, calls = 0, allowed = true;
      const model = 'gpt-6.3-astra';
      const references = [{type: 'image', url: 'data:image/png;base64,' + square.toString('base64')}];
      const chatgpt = {model, openIsolated: async () => ({
        profile, cwd: profile, events, close() { closed = true; },
        async request(method, params) {
          if (method === 'thread/start') {
            assert.equal(params.config.features.image_generation, true);
            assert.equal(params.config.features.shell_tool, false);
            assert.equal(params.ephemeral, true);
            assert.deepEqual(params.dynamicTools, []);
            return {model, cwd: profile, instructionSources: [], thread: {ephemeral: true, id: threadId},
              modelProvider: 'openai', activePermissionProfile: {id: 'tafelraum_search'}, sandbox: {type: 'readOnly', networkAccess: false}};
          }
          assert.equal(method, 'turn/start');
          assert.deepEqual(params.input.slice(1), references);
          calls++;
          await mkdir(directory, {recursive: true});
          if (mode === 'symlink') await symlink(external, path);
          else await writeFile(path, square);
          if (mode === 'retry') events.emit('rpc:error', {threadId, willRetry: true});
          if (mode === 'revoked') allowed = false;
          const item = {type: 'imageGeneration', status: 'completed', savedPath: mode === 'outside' ? external : path,
            ...(mode === 'quota' && {failure: {type: 'usageLimitExceeded'}})};
          if (mode !== 'text-only') events.emit('rpc:item/completed', {threadId, turnId: mode === 'wrong-turn' ? randomUUID() : turnId, item});
          if (mode === 'duplicate') events.emit('rpc:item/completed', {threadId, turnId, item});
          events.emit('rpc:turn/completed', {threadId, turn: {id: turnId, status: 'completed'}});
          return {turn: {id: turnId}};
        },
      })};
      const response = generateImage({chatgpt, request: {prompt: 'Test', size: '1024x1024'}, references,
        signal: new AbortController().signal, checkAccess: async () => allowed});
      if (mode === 'ok') assert.deepEqual((await response).png, square);
      else await assert.rejects(response);
      assert.equal(calls, 1);
      assert.equal(closed, true);
      assert.deepEqual(events.eventNames(), []);
      assert.ok(await stat(external));
      await assert.rejects(stat(directory), {code: 'ENOENT'});
    });
  }
});
