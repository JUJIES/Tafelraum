import {mkdtemp, readFile, rm, stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, extname} from 'node:path';
import {attachmentMediaType} from './listen-audio.mjs';
import {get} from 'node:https';
import {lookup} from 'node:dns/promises';
import {publicAddress, webURL} from './browser-network.mjs';
import {cleanSource, fileAddress} from './website-page.mjs';
import {readPdf} from './document-read.mjs';
import {saveBrowserFile, saveScreenshot} from './material-browser.mjs';

const limit = 16 * 1024 * 1024;
const types = new Map([
  ['audio/wav', ['wav']],
  ['audio/x-wav', ['wav']],
  ['audio/wave', ['wav']],
  ['audio/vnd.wave', ['wav']],
  ['audio/mpeg', ['mp3']],
  ['audio/mp3', ['mp3']],
  ['audio/ogg', ['ogg']],
  ['application/ogg', ['ogg']],
  ['application/pdf', ['pdf', '255044462d']],
  ['image/png', ['png', '89504e470d0a1a0a']],
  ['image/jpeg', ['jpg', 'ffd8ff']],
  ['image/webp', ['webp', '52494646']],
]);

function matchesFile(extension, magic, bytes) {
  if (extension === 'wav' || extension === 'mp3') {
    return bytes.length >= (extension === 'wav' ? 44 : 4) && Boolean(attachmentMediaType('download.' + extension, bytes));
  }
  if (extension === 'ogg') {
    // Ogg is also a video container. Inspect the first packet after the segment table.
    if (!attachmentMediaType('download.ogg', bytes) || bytes[4] !== 0 || !bytes[26]) return false;
    const start = 27 + bytes[26];
    const packet = bytes.toString('latin1', start, start + 8);
    return packet === 'OpusHead' || packet.startsWith('\x01vorbis');
  }
  return bytes.subarray(0, magic.length / 2).equals(Buffer.from(magic, 'hex'))
    && (extension !== 'webp' || bytes.toString('ascii', 8, 12) === 'WEBP');
}

// Keep all browser cookies and credentials out of the public transfer.
// Connect to the checked IPv4 address, retaining TLS verification for the host.
export async function publicFile(url, signal) {
  const {address} = await lookup(url.hostname, {family: 4});
  signal.throwIfAborted();
  if (!publicAddress(address)) throw Error();
  return new Promise((resolve, reject) => {
    const req = get(url, {
      headers: {'User-Agent': 'Tafelraum (https://github.com/JUJIES/Tafelraum)'},
      signal, agent: false, family: 4, lookup: (_, options, done) => done(null, address, 4),
    }, response => {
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
  async function save({bytes, source, mime}, signal) {
    const path = await saveBrowserFile(bytes, validateFile(mime, bytes), workspace, signal);
    if (source) captures.set(path, source);
    return {path, source, mime, size:bytes.length};
  }
  return async ({url, observed, button, mode, page = 1, offset = 0, images, signal, approve, active}) => {
    if (button) {
      pdf = undefined;
      const file = await receiveDownload(button, signal, retrieve);
      await active();
      if (!file) return;
      return save({...file, source:observed.source}, signal);
    }
    // Compare the same checked address that was approved and fetched, including UTM removal.
    const address = url && fileAddress(webURL(url), Boolean(observed));
    if (url && (!address || pdf?.href !== address)) {
      pdf = undefined;
      if (!address) throw Error();
      const target = new URL(address);
      const source = cleanSource(target) ?? observed?.source;
      await approve('Öffentliche Datei für diesen Auftrag abrufen, temporär speichern und mit ChatGPT auswerten? '
        + target.href + ' · Ohne Anmeldung, bis 16 MiB.');
      const {mime, bytes} = await retrieve(target, AbortSignal.any([signal, AbortSignal.timeout(20000)]));
      await active();
      if (mime === 'application/pdf') {
        validateFile(mime, bytes);
        pdf = {bytes, source, href:target.href, mime};
      } else if (mode === 'download') return save({bytes, source, mime}, signal);
      else throw Error();
    }
    if (!pdf) throw Error();
    if (mode === 'download') return save(pdf, signal);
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

function validateFile(mime, bytes) {
  const [extension, magic] = types.get(mime) ?? [];
  if (!extension || bytes.length > limit || !matchesFile(extension, magic, bytes)) throw Error();
  return extension;
}

// Chromium has no response MIME on its download event. Require the suggested
// extension to match the bytes. Never use a website filename as a local path.
const byExtension = new Map([...types].reverse().map(([mime, [ext]]) => [ext, mime]));
byExtension.set('jpeg', 'image/jpeg');
byExtension.set('oga', 'audio/ogg');
byExtension.set('opus', 'audio/ogg');

// Keep Playwright's default deny outside one requested click. Each site owns
// its own Chromium process. The browser session survives a closing page.
async function receiveDownload(button, signal, retrieve) {
  const {page, click} = button;
  const context = page.context();
  const origin = new URL(page.url()).origin;
  const client = await context.newCDPSession(page);
  let browserContextId, frame;
  try {
    browserContextId = (await client.send('Target.getTargetInfo')).targetInfo.browserContextId;
    frame = (await client.send('Page.getFrameTree')).frameTree.frame.id;
  } finally { await client.detach(); }
  if (!browserContextId || !frame) throw Error();
  const directory = await mkdtemp(join(tmpdir(), 'tafelraum-download-'));
  // The host times the teacher pause separately. Bound any transfer
  // still in flight after the teacher returns control.
  const timeout = new AbortController();
  const deadline = AbortSignal.any([signal, timeout.signal]);
  const startTimer = () => setTimeout(() => timeout.abort(), 20000);
  let timer = button.manual ? undefined : startTimer();
  let session, transfer, done, armed = false, external = false;
  const result = new Promise(resolve => { done = resolve; });
  const abort = () => done(false);
  const cancel = guid => session.send('Browser.cancelDownload', {browserContextId, guid}).catch(() => {});
  try {
    session = await context.browser().newBrowserCDPSession();
    session.on('Browser.downloadWillBegin', event => {
      const {guid, frameId, suggestedFilename, url} = event;
      const mime = byExtension.get(extname(suggestedFilename).slice(1).toLowerCase());
      if (!armed || external || transfer || frameId !== frame || !mime || !/^[a-f0-9-]{36}$/i.test(guid)
          || !(webURL(url) || url.startsWith('blob:' + origin + '/'))) {
        void cancel(guid);
        if (!transfer && frameId === frame) abort();
        return;
      }
      transfer = {guid, mime};
    });
    session.on('Browser.downloadProgress', ({guid, state, totalBytes, receivedBytes}) => {
      if (guid !== transfer?.guid) return;
      if (totalBytes > limit || receivedBytes > limit || state === 'canceled') abort();
      else if (state === 'completed') done(true);
    });
    page.once('close', abort);
    deadline.addEventListener('abort', abort, {once:true});
    await session.send('Browser.setDownloadBehavior', {browserContextId, behavior:'allowAndName',
      downloadPath:directory, eventsEnabled:true});
    deadline.throwIfAborted();
    await click(() => {
      deadline.throwIfAborted();
      armed = true;
      // A download can navigate the selected frame to a separate file host.
      // Keep that document out of the tab. Only the public file reader gets
      // the URL, without browser cookies, referrer or other session headers.
      button.external = async (route, target) => {
        try { await route.abort('aborted'); } catch { return abort(); }
        if (external || transfer || deadline.aborted) return;
        external = true;
        const address = fileAddress(target);
        if (!address) return done('blocked');
        try {
          const file = await retrieve(new URL(address), deadline);
          validateFile(file.mime, file.bytes);
          done(file);
        } catch { done('unavailable'); }
      };
    });
    if (button.manual) {
      if (!transfer && !external) return;
      timer = startTimer();
    }
    const outcome = await result;
    if (button.manual && outcome !== true && !outcome?.bytes) return;
    if (deadline.aborted && !signal.aborted) throw Object.assign(Error(), {code:'DOWNLOAD_TIMEOUT'});
    if (outcome === 'blocked') throw Object.assign(Error(), {code:'DOWNLOAD_QUERY'});
    if (outcome === 'unavailable') throw Object.assign(Error(), {code:'DOWNLOAD_EXTERNAL'});
    if (!outcome || page.isClosed() || webURL(page.url())?.origin !== origin) throw Error();
    if (outcome !== true) return outcome;
    const path = join(directory, transfer.guid);
    if ((await stat(path)).size > limit) throw Error();
    return {mime:transfer.mime, bytes:await readFile(path, {signal:deadline})};
  } finally {
    clearTimeout(timer);
    timeout.abort();
    delete button.external;
    page.off('close', abort);
    deadline.removeEventListener('abort', abort);
    if (session) {
      await session.send('Browser.setDownloadBehavior', {browserContextId, behavior:'deny'})
        .catch(() => context.close().catch(() => {}));
      if (transfer) await cancel(transfer.guid);
      await session.detach().catch(() => {});
    }
    await rm(directory, {recursive:true, force:true});
  }
}
