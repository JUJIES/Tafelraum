import {crc32, inflateSync} from 'node:zlib';

const model = 'gpt-image-2.6-flare';
const quality = 'low';
const sizes = new Set(['1024x1024', '1536x1024', '1024x1536']);
const timeoutMs = 150_000;
const maxPngBytes = 16 * 1024 * 1024;
const maxBase64Length = Math.ceil(maxPngBytes / 3) * 4;
const maxResponseBytes = maxBase64Length + 64 * 1024;
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const maxProvenanceBytes = 2 * 1024 * 1024;
const c2paStoreType = Buffer.from('6332706100110010800000aa00389b71', 'hex');

const colorTypes = new Map([
  [0, {channels: 1, bitDepths: [1, 2, 4, 8, 16]}],
  [2, {channels: 3, bitDepths: [8, 16]}],
  [3, {channels: 1, bitDepths: [1, 2, 4, 8]}],
  [4, {channels: 2, bitDepths: [8, 16]}],
  [6, {channels: 4, bitDepths: [8, 16]}],
]);
const adam7 = [
  [0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4],
  [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2],
];

function requirePng(condition) {
  if (!condition) throw new Error('Invalid PNG');
}

function paeth(left, above, diagonal) {
  const estimate = left + above - diagonal;
  const leftDistance = Math.abs(estimate - left);
  const aboveDistance = Math.abs(estimate - above);
  const diagonalDistance = Math.abs(estimate - diagonal);
  if (leftDistance <= aboveDistance && leftDistance <= diagonalDistance) return left;
  return aboveDistance <= diagonalDistance ? above : diagonal;
}

// Reconstruct packed samples once for palette validation and cutout checks.
function unfilter(row, previous, filter, stride) {
  for (let column = 0; column < row.length; column++) {
    const left = row[column - stride] ?? 0;
    const above = previous?.[column] ?? 0;
    const diagonal = previous?.[column - stride] ?? 0;
    switch (filter) {
      case 1: row[column] += left; break;
      case 2: row[column] += above; break;
      case 3: row[column] += (left + above) >>> 1; break;
      case 4: row[column] += paeth(left, above, diagonal); break;
    }
  }
}

function validateImageData(compressed, image, paletteSize, transparency, checkAlpha) {
  const {width, height, colorType, bitDepth, channels, interlace} = image;
  const passes = (interlace ? adam7 : [[0, 0, 1, 1]]).map(([x, y, dx, dy]) => {
    const pixels = Math.ceil((width - x) / dx);
    const rows = Math.ceil((height - y) / dy);
    const rowBytes = Math.ceil(pixels * channels * bitDepth / 8);
    return {pixels, rows, rowBytes};
  }).filter(({pixels, rows}) => pixels > 0 && rows > 0);
  const expectedBytes = passes.reduce((total, {rows, rowBytes}) => total + rows * (rowBytes + 1), 0);
  const {buffer: raw, engine} = inflateSync(compressed, {info: true, maxOutputLength: expectedBytes});
  requirePng(raw.length === expectedBytes && engine.bytesWritten === compressed.length);

  const stride = Math.ceil(channels * bitDepth / 8);
  const keyed = transparency && colorType !== 3;
  const inspect = checkAlpha && (transparency || colorType === 4 || colorType === 6);
  let clear = false;
  let visible = false;
  let offset = 0;
  for (const {pixels, rows, rowBytes} of passes) {
    let previous;
    for (let row = 0; row < rows; row++) {
      const filter = raw[offset++];
      requirePng(filter <= 4);
      if (colorType === 3 || (inspect && !(clear && visible))) {
        const samples = raw.subarray(offset, offset + rowBytes);
        unfilter(samples, previous, filter, stride);
        previous = samples;
        for (let pixel = 0; pixel < pixels; pixel++) {
          const start = pixel * stride;
          let alpha;
          if (colorType === 3 || bitDepth < 8) {
            const bit = pixel * bitDepth;
            const value = (samples[bit >>> 3] >>> (8 - bitDepth - (bit & 7))) & ((1 << bitDepth) - 1);
            if (colorType === 3) {
              requirePng(value < paletteSize);
              alpha = transparency?.[value] ?? 255;
            } else alpha = value === transparency.readUInt16BE() ? 0 : 255;
          } else if (keyed) {
            alpha = 0;
            for (let c = 0; c < channels; c++) {
              const value = samples.readUIntBE(start + c * bitDepth / 8, bitDepth / 8);
              if (value !== transparency.readUInt16BE(c * 2)) alpha = 255;
            }
          } else {
            alpha = samples.readUIntBE(start + stride - bitDepth / 8, bitDepth / 8);
          }
          clear ||= alpha === 0;
          visible ||= alpha > 0;
        }
      }
      offset += rowBytes;
    }
  }
  return clear && visible;
}

// Only inspect the C2PA store envelope. Raster consumers do not open its manifests.
function validateProvenance(data) {
  requirePng(data.length >= 46 && data.length <= maxProvenanceBytes);
  requirePng(data.readUInt32BE(0) === data.length && data.toString('latin1', 4, 8) === 'jumb');
  const descriptionEnd = 8 + data.readUInt32BE(8);
  requirePng(descriptionEnd >= 38 && descriptionEnd + 8 <= data.length);
  requirePng(data.toString('latin1', 12, 16) === 'jumd' && data.subarray(16, 32).equals(c2paStoreType));
  requirePng(data.toString('latin1', 33, 38) === 'c2pa\0');
  let hasManifestBox = false;
  for (let offset = descriptionEnd; offset < data.length;) {
    requirePng(offset + 8 <= data.length);
    const length = data.readUInt32BE(offset);
    requirePng(length >= 8 && offset + length <= data.length);
    if (data.toString('latin1', offset + 4, offset + 8) === 'jumb') hasManifestBox = true;
    offset += length;
  }
  requirePng(hasManifestBox);
  // Do not decompress, inspect or rewrite the embedded manifests and signatures.
}

function validateMetadata(type, data, paletteSize) {
  switch (type) {
    case 'cHRM':
      requirePng(!paletteSize && data.length === 32);
      for (let offset = 0; offset < data.length; offset += 8) {
        const x = data.readUInt32BE(offset);
        const y = data.readUInt32BE(offset + 4);
        requirePng(x + y <= 100_000);
      }
      break;
    case 'gAMA':
      requirePng(!paletteSize && data.length === 4 && data.readUInt32BE(0) > 0);
      break;
    case 'pHYs':
      requirePng(data.length === 9 && data.readUInt32BE(0) > 0 && data.readUInt32BE(4) > 0 && data[8] <= 1);
      break;
    case 'sRGB':
      requirePng(!paletteSize && data.length === 1 && data[0] <= 3);
      break;
    case 'caBX':
      validateProvenance(data);
      break;
    default:
      // Reject compressed PNG metadata, animation and unrecognized payloads.
      requirePng(false);
  }
}

function validatePng(png, width, height, checkAlpha) {
  requirePng(png.subarray(0, pngSignature.length).equals(pngSignature));
  let compressed;
  let compressedLength = 0;
  let image;
  let paletteSize = 0;
  let transparency;
  const metadata = new Set();
  let imageDataEnded = false;
  for (let offset = pngSignature.length; offset + 12 <= png.length;) {
    const length = png.readUInt32BE(offset);
    const end = offset + 8 + length;
    requirePng(end + 4 <= png.length);
    // latin1 preserves high bits so non-ASCII chunk names fail the name check.
    const type = png.toString('latin1', offset + 4, offset + 8);
    requirePng(/^[A-Za-z]{2}[A-Z][A-Za-z]$/.test(type));
    requirePng(crc32(png.subarray(offset + 4, end)) === png.readUInt32BE(end));
    const data = png.subarray(offset + 8, end);
    if (!image) requirePng(type === 'IHDR');
    if (compressed && type !== 'IDAT') imageDataEnded = true;

    switch (type) {
      case 'IHDR': {
        requirePng(!image && length === 13);
        requirePng(data.readUInt32BE(0) === width && data.readUInt32BE(4) === height);
        const [bitDepth, colorType, compression, filter, interlace] = data.subarray(8);
        const color = colorTypes.get(colorType);
        requirePng(color?.bitDepths.includes(bitDepth) && compression === 0 && filter === 0 && interlace <= 1);
        image = {width, height, bitDepth, colorType, channels: color.channels, interlace};
        break;
      }
      case 'PLTE': {
        requirePng(!paletteSize && !transparency && !compressed);
        requirePng(image.colorType !== 0 && image.colorType !== 4 && length > 0 && length % 3 === 0);
        paletteSize = length / 3;
        requirePng(paletteSize <= (image.colorType === 3 ? 2 ** image.bitDepth : 256));
        break;
      }
      case 'tRNS': {
        requirePng(!transparency && !compressed);
        if (image.colorType === 3) {
          requirePng(length > 0 && length <= paletteSize);
        } else {
          const samples = image.colorType === 0 ? 1 : image.colorType === 2 ? 3 : 0;
          requirePng(samples > 0 && length === samples * 2);
          for (let sample = 0; sample < samples; sample++) {
            requirePng(data.readUInt16BE(sample * 2) < 2 ** image.bitDepth);
          }
        }
        transparency = data;
        break;
      }
      case 'IDAT':
        requirePng(!imageDataEnded && (image.colorType !== 3 || paletteSize > 0));
        // Many small IDAT chunks must stay within the same memory bound as a single chunk.
        compressed ??= Buffer.allocUnsafe(png.length);
        compressedLength += data.copy(compressed, compressedLength);
        break;
      case 'IEND':
        requirePng(length === 0 && compressedLength > 0 && end + 4 === png.length);
        return validateImageData(compressed.subarray(0, compressedLength), image, paletteSize, transparency, checkAlpha);
      default:
        requirePng(!compressed && !metadata.has(type));
        validateMetadata(type, data, paletteSize);
        metadata.add(type);
    }
    offset = end + 4;
  }
  requirePng(false);
}

async function readJson(response, signal) {
  if (!response.ok || !response.body || Number(response.headers.get('content-length')) > maxResponseBytes) {
    void response.body?.cancel().catch(() => {});
    throw new Error('Invalid image response');
  }
  const reader = response.body.getReader();
  const chunks = [];
  let bytes = 0;
  try {
    for (;;) {
      signal.throwIfAborted();
      const {done, value} = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxResponseBytes) throw new Error('Image response too large');
      chunks.push(value);
    }
    return JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(Buffer.concat(chunks, bytes)));
  } finally {
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

function tokenCounts(source, fields) {
  return Object.fromEntries(fields.flatMap(field => {
    const value = source?.[field];
    return Number.isSafeInteger(value) && value >= 0 ? [[field, value]] : [];
  }));
}

function readUsage(source) {
  const usage = tokenCounts(source, ['input_tokens', 'output_tokens', 'total_tokens']);
  for (const field of ['input_tokens_details', 'output_tokens_details']) {
    const details = tokenCounts(source?.[field], ['text_tokens', 'image_tokens']);
    if (Object.keys(details).length) usage[field] = details;
  }
  return Object.keys(usage).length ? usage : null;
}

// Trusted host only. The caller owns consent, billing reservations and file publication.
export async function generateImage({apiKey, prompt, size, background, signal}) {
  if (typeof prompt !== 'string' || prompt.length > 1800 || !prompt.trim() || !prompt.isWellFormed() || !sizes.has(size)
    || (background !== undefined && background !== 'transparent')) {
    throw new Error('Invalid image generation request.');
  }
  if (typeof apiKey !== 'string' || !apiKey || /[^!-~]/.test(apiKey)) {
    throw new Error('Image generation credentials are unavailable.');
  }
  const deadline = AbortSignal.timeout(timeoutMs);
  const active = signal ? AbortSignal.any([signal, deadline]) : deadline;
  try {
    active.throwIfAborted();
    const response = await fetch('https://api.openai.com/v1/images/generations', {
      method: 'POST',
      headers: {Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json'},
      redirect: 'error',
      signal: active,
      body: JSON.stringify({model, prompt, size, background, quality, n: 1, output_format: 'png', stream: false}),
    });
    const output = await readJson(response, active);
    active.throwIfAborted();
    if (!Array.isArray(output?.data) || output.data.length !== 1 ||
        (output.size !== undefined && output.size !== size) ||
        (output.quality !== undefined && output.quality !== quality) ||
        (output.output_format !== undefined && output.output_format !== 'png')) {
      throw new Error('Unexpected image response');
    }
    const encoded = output.data[0]?.b64_json;
    if (typeof encoded !== 'string' || !encoded.length || encoded.length > maxBase64Length) {
      throw new Error('Invalid encoded image');
    }
    const png = Buffer.from(encoded, 'base64');
    if (png.length > maxPngBytes || png.toString('base64') !== encoded) {
      throw new Error('Invalid encoded image');
    }
    const [width, height] = size.split('x').map(Number);
    const hasTransparentPixels = validatePng(png, width, height, Boolean(background));
    return {png, width, height, ...(background && {hasTransparentPixels}), usage: readUsage(output.usage)};
  } catch {
    // A provider error, abort reason, response body or header can contain sensitive data.
    if (signal?.aborted) throw new Error('Image generation was cancelled.');
    if (deadline.aborted) throw new Error('Image generation timed out.');
    throw new Error('Image generation did not return a valid result.');
  }
}
