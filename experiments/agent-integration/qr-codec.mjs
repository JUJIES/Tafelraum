import {parentPort, workerData} from 'node:worker_threads';
import {appDependency} from './host-layout.mjs';

const {default: jsQR} = await import(appDependency('jsqr/dist/jsQR.js'));
const {PNG} = await import(appDependency('pngjs/lib/png.js'));

// Keep decompression bounded before pngjs allocates its bitmap. Interlaced
// images use an unbounded inflate path in the bundled pngjs version.
function bitmap(png) {
  if (png.length < 33 || !png.subarray(0, 16).equals(Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'))
      || png[28] !== 0 || png.readUInt32BE(16) * png.readUInt32BE(20) > 10_000_000) throw Error();
  for (let i = 33; i + 12 <= png.length; i += 12 + png.readUInt32BE(i)) {
    if (png.readUInt32BE(i + 4) === 0x49484452) throw Error();
  }
  const image = PNG.sync.read(png);
  const {data} = image;
  // jsQR ignores alpha. Composite onto paper white first.
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 255) continue;
    const alpha = data[i + 3] / 255;
    for (let c = i; c < i + 3; c++) data[c] = 255 - (255 - data[c]) * alpha;
  }
  return image;
}

function read(png) {
  const page = bitmap(png);
  const {data, width, height} = page;
  const codes = [];
  const limit = 8;
  function scan(x, y, w, h, depth) {
    // jsQR finds one code at a time. Mask its footprint so that two cards
    // with identical text still count as two physical codes.
    while (codes.length < limit) {
      const area = depth ? new PNG({width: w, height: h}) : page;
      if (depth) PNG.bitblt(page, area, x, y, w, h, 0, 0);
      const qr = jsQR(area.data, w, h);
      if (!qr) break;
      const {topLeftCorner, topRightCorner, bottomLeftCorner, bottomRightCorner} = qr.location;
      const corners = [topLeftCorner, topRightCorner, bottomLeftCorner, bottomRightCorner];
      const xs = corners.map(point => x + point.x);
      const ys = corners.map(point => y + point.y);
      const left = Math.max(0, Math.floor(Math.min(...xs)));
      const top = Math.max(0, Math.floor(Math.min(...ys)));
      const right = Math.min(width, Math.ceil(Math.max(...xs)));
      const bottom = Math.min(height, Math.ceil(Math.max(...ys)));
      if (!(left < right && top < bottom)) break;
      codes.push({text: qr.data, left, top, right, bottom});
      for (let row = top; row < bottom; row++) data.fill(255, 4 * (row * width + left), 4 * (row * width + right));
    }
    // Finder marks from different codes can confuse a full-page scan.
    // Retry overlapping halves, with a fixed maximum of eight leaf regions.
    if (depth === 3 || Math.max(w, h) < 280 || codes.length === limit) return;
    if (w >= h) {
      const size = Math.ceil(w * 0.56);
      scan(x, y, size, h, depth + 1);
      scan(x + w - size, y, size, h, depth + 1);
    } else {
      const size = Math.ceil(h * 0.56);
      scan(x, y, w, size, depth + 1);
      scan(x, y + h - size, w, size, depth + 1);
    }
  }
  scan(0, 0, width, height, 0);
  return {width, height, codes, limitReached: codes.length === limit};
}

if (workerData.text !== undefined) {
  const {default: qr} = await import(appDependency('qrcode/lib/index.js'));
  const png = await qr.toBuffer([{data: workerData.text, mode: 'byte'}], {margin: 4, scale: 8, errorCorrectionLevel: 'M'});
  const {data, width, height} = bitmap(png);
  parentPort.postMessage(jsQR(data, width, height)?.data === workerData.text ? {png, width, height}
    : {error: 'Der erzeugte QR-Code ließ sich nicht verifizieren. Kürze den Text.'});
} else {
  try {
    parentPort.postMessage(read(Buffer.from(workerData.png)));
  } catch {
    parentPort.postMessage({error: 'QR-Prüfung benötigt ein gültiges PNG ohne Interlacing mit höchstens 10 Megapixeln.'});
  }
}
