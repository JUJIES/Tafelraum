import {crc32, deflateSync} from 'node:zlib';

export const signature = Buffer.from('89504e470d0a1a0a', 'hex');

export function chunk(type, data = Buffer.alloc(0)) {
  const part = Buffer.alloc(data.length + 12);
  part.writeUInt32BE(data.length);
  part.write(type, 4, 'ascii');
  data.copy(part, 8);
  part.writeUInt32BE(crc32(part.subarray(4, -4)), part.length - 4);
  return part;
}

export function header(width, height, {bitDepth = 8, colorType = 2, interlace = 0} = {}) {
  const bytes = Buffer.alloc(13);
  bytes.writeUInt32BE(width);
  bytes.writeUInt32BE(height, 4);
  bytes.set([bitDepth, colorType, 0, 0, interlace], 8);
  return chunk('IHDR', bytes);
}

export function png(width = 1024, height = 1024, change = {}) {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  change.raw?.(raw);
  const compressed = change.compressed?.(raw) ?? deflateSync(raw);
  return Buffer.concat([
    signature, header(width, height), ...(change.beforeImage ?? []), chunk('IDAT', compressed),
    ...(change.otherChunks ?? []), chunk('IEND'),
  ]);
}
