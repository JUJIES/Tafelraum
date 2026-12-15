import {get} from 'node:https';
import {lookup} from 'node:dns/promises';
import {publicAddress, webURL} from './browser-network.mjs';
import {cleanSource, fileAddress} from './website-page.mjs';
import {readPdf} from './document-read.mjs';
import {saveBrowserFile, saveScreenshot} from './material-browser.mjs';

const limit = 16 * 1024 * 1024;
const types = new Map([
  ['application/pdf', ['pdf', '255044462d']],
  ['image/png', ['png', '89504e470d0a1a0a']],
  ['image/jpeg', ['jpg', 'ffd8ff']],
  ['image/webp', ['webp', '52494646']],
]);

// Keep all browser cookies and credentials out of the public transfer.
// Connect to the checked IPv4 address, retaining TLS verification for the host.
export async function publicFile(url, signal) {
  const {address} = await lookup(url.hostname, {family: 4});
  signal.throwIfAborted();
  if (!publicAddress(address)) throw Error();
  return new Promise((resolve, reject) => {
    const req = get(url, {signal, agent: false, family: 4, lookup: (_, options, done) => done(null, address, 4)}, response => {
      const mime = response.headers['content-type']?.split(';')[0].trim().toLowerCase();
      const chunks = [];
      let size = 0;
      function stop() { response.destroy(); reject(Error()); }
      if (response.statusCode === 404 || response.statusCode === 410) {
        response.destroy();
        return reject(Object.assign(Error(), {code:'FILE_GONE', status:response.statusCode}));
      }
      if (response.statusCode !== 200 || !types.has(mime) || Number(response.headers['content-length']) > limit) return stop();
      response.on('error', reject);
      response.on('data', chunk => {
        size += chunk.length;
        if (size > limit) return stop();
        chunks.push(chunk);
      });
      response.on('end', () => resolve({mime, bytes: Buffer.concat(chunks)}));
    });
    req.on('error', reject);
  });
}

export function browserFiles(workspace, captures, retrieve = publicFile) {
  let pdf;
  return async ({url, observed, mode, page = 1, offset = 0, images, signal, approve, active}) => {
    if (url && pdf?.href !== url) {
      pdf = undefined;
      const target = webURL(url);
      if (!(observed ? fileAddress(target) : cleanSource(target))) throw Error();
      const source = cleanSource(target) ?? observed?.source;
      await approve('Öffentliche Datei für diesen Auftrag abrufen, temporär speichern und mit ChatGPT auswerten? '
        + target.href + ' · Ohne Anmeldung, bis 16 MiB.');
      const {mime, bytes} = await retrieve(target, AbortSignal.any([signal, AbortSignal.timeout(20000)]));
      await active();
      const [extension, magic] = types.get(mime) ?? [];
      if (!extension || bytes.length > limit || !bytes.subarray(0, magic.length / 2).equals(Buffer.from(magic, 'hex'))
        || (extension === 'webp' && bytes.toString('ascii', 8, 12) !== 'WEBP')) throw Error();
      if (extension === 'pdf') pdf = {bytes, source, href:target.href, mime};
      else if (mode === 'download') {
        const path = await saveBrowserFile(bytes, extension, workspace, signal);
        if (source) captures.set(path, source);
        return {path, source, mime, size:bytes.length};
      } else throw Error();
    }
    if (!pdf) throw Error();
    if (mode === 'download') {
      const path = await saveBrowserFile(pdf.bytes, 'pdf', workspace, signal);
      if (pdf.source) captures.set(path, pdf.source);
      return {path, source:pdf.source, mime:pdf.mime, size:pdf.bytes.length};
    }
    const result = await readPdf(pdf.bytes, {page, offset, visual: images, signal});
    await active();
    if (result.imageUrl) {
      const png = Buffer.from(result.imageUrl.split(',')[1], 'base64');
      result.path = (await saveScreenshot(png, workspace, signal)).path;
      if (pdf.source) captures.set(result.path, pdf.source);
    }
    return {...result, source: pdf.source};
  };
}
