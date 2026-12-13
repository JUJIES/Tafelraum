import assert from 'node:assert/strict';
import test from 'node:test';
import {deflateSync} from 'node:zlib';
import {chunk, header, png, signature} from './media-png-fixture.mjs';
import {generateImage} from './media-image.mjs';

const request = {apiKey: 'synthetic-key', prompt: '  Synthetisches Motiv  ', size: '1024x1024'};
const invalidResult = /^Error: Image generation did not return a valid result\.$/;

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
function result(bytes = square, extra = {}) {
  return {data: [{b64_json: bytes.toString('base64')}], ...extra};
}

test('sends one exact low-quality PNG request for each allowed size', async t => {
  for (const size of ['1024x1024', '1536x1024', '1024x1536']) {
    await t.test(size, async t => {
      const [width, height] = size.split('x').map(Number);
      const bytes = png(width, height);
      const usage = {
        input_tokens: 14, output_tokens: 824, total_tokens: 838,
        input_tokens_details: {text_tokens: 14, image_tokens: 0},
      };
      const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({
        ...result(bytes),
        size, output_format: 'png', quality: 'low',
        usage: {...usage, output_tokens_details: {image_tokens: 'synthetic-key', text_tokens: -1}, secret: 'raw metadata'},
      }));
      assert.deepEqual(await generateImage({...request, size}), {png: bytes, width, height, usage});
      assert.equal(fetch.mock.callCount(), 1);
      const [url, options] = fetch.mock.calls[0].arguments;
      assert.equal(url, 'https://api.openai.com/v1/images/generations');
      assert.equal(options.method, 'POST');
      assert.equal(options.redirect, 'error');
      assert.equal(options.headers.Authorization, 'Bearer synthetic-key');
      assert.deepEqual(JSON.parse(options.body), {
        model: 'gpt-image-2.6-flare', prompt: request.prompt, size, quality: 'low',
        n: 1, output_format: 'png', stream: false,
      });
    });
  }
});

test('rejects invalid input and a pre-cancelled call before sending', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => assert.fail('Unexpected network request'));
  for (const change of [{size: 'auto'}, {size: '2048x2048'}, {prompt: ' '}, {prompt: 'a'.repeat(1801)}, {prompt: null}]) {
    await assert.rejects(generateImage({...request, ...change}), /Invalid image generation request/);
  }
  await assert.rejects(generateImage({...request, apiKey: 'synthetic\r\nsecret'}), /credentials are unavailable/);
  await assert.rejects(generateImage({...request, signal: AbortSignal.abort(request.apiKey)}), /^Error: Image generation was cancelled\.$/);
  assert.equal(fetch.mock.callCount(), 0);
});

test('sanitizes a transport failure and HTTP rejection without retry or reading the error body', async t => {
  let cancelled = false;
  const response = new Response(new ReadableStream({
    cancel() { cancelled = true; },
  }), {status: 429, headers: {'x-request-id': request.apiKey}});
  const fetch = t.mock.method(globalThis, 'fetch', async () => {
    if (fetch.mock.callCount() === 0) throw new Error(request.apiKey, {cause: request});
    return response;
  });
  await assert.rejects(generateImage(request), invalidResult);
  assert.equal(fetch.mock.callCount(), 1);
  await assert.rejects(generateImage(request), invalidResult);
  assert.equal(fetch.mock.callCount(), 2);
  assert.equal(cancelled, true);
});

test('passes cancellation to the transport and hides the caller reason', async t => {
  const controller = new AbortController();
  const fetch = t.mock.method(globalThis, 'fetch', async (_url, options) => {
    controller.abort(new Error(request.apiKey));
    options.signal.throwIfAborted();
  });
  await assert.rejects(generateImage({...request, signal: controller.signal}), /^Error: Image generation was cancelled\.$/);
  assert.equal(fetch.mock.callCount(), 1);
});

test('sets a transport deadline and reports timeout without retry', async t => {
  const controller = new AbortController();
  const timeout = t.mock.method(AbortSignal, 'timeout', () => controller.signal);
  const fetch = t.mock.method(globalThis, 'fetch', async (_url, options) => {
    controller.abort(new Error(request.apiKey));
    options.signal.throwIfAborted();
  });
  await assert.rejects(generateImage(request), /^Error: Image generation timed out\.$/);
  assert.deepEqual(timeout.mock.calls[0].arguments, [150_000]);
  assert.equal(fetch.mock.callCount(), 1);
});

test('bounds streamed bytes even without Content-Length and cancels oversized bodies', async t => {
  let cancelled = false;
  const block = new Uint8Array(1024 * 1024);
  const body = new ReadableStream({
    pull(controller) { controller.enqueue(block); },
    cancel() { cancelled = true; },
  });
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(body));
  await assert.rejects(generateImage(request), invalidResult);
  assert.equal(cancelled, true);
  assert.equal(fetch.mock.callCount(), 1);
});

test('rejects malformed or contradictory response envelopes', async t => {
  const bytes = square.toString('base64');
  const invalid = [
    null, {data: []}, {data: [{url: 'https://example.invalid/synthetic.png'}]},
    {data: [result().data[0], result().data[0]]},
    {data: [{b64_json: bytes + '!'}]},
    {data: [{b64_json: Buffer.alloc(16 * 1024 * 1024 + 1).toString('base64')}]},
    result(square, {output_format: 'jpeg'}), result(square, {size: '1536x1024'}),
    result(square, {quality: 'high'}),
  ];
  let output;
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json(output));
  for (output of invalid) await assert.rejects(generateImage(request), invalidResult);
  assert.equal(fetch.mock.callCount(), invalid.length);
});

test('validates PNG structure and zlib scanlines through IEND', async t => {
  const badCrc = Buffer.from(square);
  badCrc[29] ^= 1;
  const filtered = png(1024, 1024, {raw: raw => { raw[0] = 5; }});
  const badFiles = new Map([
    ['wrong signature', Buffer.from('synthetic image')],
    ['header only', square.subarray(0, 33)],
    ['wrong dimensions', png(1024, 1536)],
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
      t.mock.method(globalThis, 'fetch', async () => Response.json(result(invalid)));
      await assert.rejects(generateImage(request), invalidResult);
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
  t.mock.method(globalThis, 'fetch', async () => Response.json(result(makePng())));
  assert.deepEqual(await generateImage(request), {png: makePng(), width: 1024, height: 1024, usage: null});

  raw[0] = 1; // Sub filter: first byte is still reconstructed to a palette index of 1.
  raw[1] = 0x80;
  await assert.rejects(generateImage(request), invalidResult);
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
  t.mock.method(globalThis, 'fetch', async () => Response.json(result(image)));
  const output = await generateImage(request);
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
      t.mock.method(globalThis, 'fetch', async () => Response.json(result(image)));
      await assert.rejects(generateImage(request), invalidResult);
    });
  }
  await t.test('C2PA must precede IDAT', async t => {
    const image = png(1024, 1024, {otherChunks: [caBX]});
    t.mock.method(globalThis, 'fetch', async () => Response.json(result(image)));
    await assert.rejects(generateImage(request), invalidResult);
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
  let bytes;
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json(result(bytes)));
  const keyed = png(1024, 1024, {beforeImage: [chunk('tRNS', Buffer.alloc(6))], raw: raw => { raw[1] = 100; }});
  const cases = [[square, false], [rgba(255, false), false], [rgba(0, false), false],
    [rgba(255, true), true], [keyed, true]];
  for (const [file, expected] of cases) {
    bytes = file;
    const output = await generateImage({...request, background: 'transparent'});
    assert.equal(JSON.parse(fetch.mock.calls.at(-1).arguments[1].body).background, 'transparent');
    assert.equal(output.hasTransparentPixels, expected);
    assert.deepEqual(output.png, file);
  }
  await assert.rejects(generateImage({...request, background: 'green'}), /Invalid image generation request/);
  assert.equal(fetch.mock.callCount(), cases.length);
});
