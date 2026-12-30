import {execFile} from 'node:child_process';
import {readFile, readdir, stat} from 'node:fs/promises';
import {join} from 'node:path';

function poppler(command, args, bytes, signal, message, maxBuffer = 32 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const child = execFile(command, args, {signal, timeout: 12_000, encoding: 'buffer', maxBuffer, env: {...process.env, LC_ALL: 'C'}},
      (error, stdout) => {
        if (error) reject(Error(message, {cause: error}));
        else resolve(stdout);
      });
    child.stdin.on('error', () => {});
    child.stdin.end(bytes);
  });
}

export function textSection(text, offset = 0) {
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > text.length) throw Error('Ungültiger Textoffset.');
  let end = Math.min(offset + 12_000, text.length);
  if (end < text.length && /[\uDC00-\uDFFF]/.test(text[end])) end--;
  return {text: text.slice(offset, end), offset, end, totalCharacters: text.length,
    ...(end < text.length ? {nextOffset: end} : {})};
}

// Search only the text layer of a fixed snapshot. Form feeds preserve page numbers.
export async function pdfSearchText(file, signal) {
  const path = typeof file === 'string' ? file : '-';
  const bytes = await poppler('pdftotext', ['-layout', path, '-'], path === '-' ? file : undefined,
    signal, 'PDF-Text konnte nicht durchsucht werden.', 2 * 1024 * 1024);
  return bytes.toString('utf8');
}

export function htmlSource(html) {
  return html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '');
}

export function htmlSearchText(html) {
  const entities = {amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', shy: '',
    auml: 'ä', Auml: 'Ä', ouml: 'ö', Ouml: 'Ö', uuml: 'ü', Uuml: 'Ü', szlig: 'ß'};
  // Preserve comparisons such as x < 5 and y > 3. Inline markup can split
  // a single search term (H<sub>2</sub>O), while paragraphs separate words.
  return htmlSource(html).replace(/<!--[\s\S]*?-->|<![^<>]*>|<\/?([a-z][\w:-]*)\b[^<>]*>/gi,
    (_, tag) => /^(?:b|i|u|em|strong|span|sub|sup|mark)$/i.test(tag) ? '' : ' ')
    .replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (original, key) => {
      if (!key.startsWith('#')) return Object.hasOwn(entities, key) ? entities[key] : original;
      const code = /^#x/i.test(key) ? parseInt(key.slice(2), 16) : Number(key.slice(1));
      return code <= 0x10ffff ? String.fromCodePoint(code) : original;
    });
}

export async function readPdf(file, {page = 1, offset = 0, visual = false, signal} = {}) {
  const path = typeof file === 'string' ? file : '-';
  const bytes = typeof file === 'string' ? undefined : file;
  const info = await poppler('pdfinfo', [path], bytes, signal, 'Die PDF-Datei konnte lokal nicht geöffnet werden.');
  const pages = Number(/^Pages:\s+(\d+)/m.exec(info.toString('utf8'))?.[1]);
  if (!Number.isSafeInteger(pages) || pages < 1) throw Error('Die Seitenzahl der PDF-Datei konnte nicht ermittelt werden.');
  if (!Number.isSafeInteger(page) || page < 1 || page > pages) throw Error(`Das PDF hat ${pages} Seiten. Wähle eine Seite von 1 bis ${pages}.`);
  const range = ['-f', String(page), '-l', String(page)];
  const result = {page, pages};
  try {
    const text = await poppler('pdftotext', [...range, '-layout', path, '-'], bytes, signal, 'Der Text dieser PDF-Seite konnte lokal nicht gelesen werden.');
    Object.assign(result, textSection(text.toString('utf8').trim(), offset));
  } catch (error) {
    if (error.cause?.code !== 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') throw error;
    result.textUnavailable = 'Der Text dieser Seite überschreitet das Extraktionslimit. Nutze das Seitenbild.';
  }
  if (visual && offset === 0) {
    const image = await poppler('pdftoppm', [...range, '-scale-to', '1400', '-singlefile', '-png', path],
      bytes, signal, 'Diese PDF-Seite konnte nicht gerendert werden.', 8 * 1024 * 1024);
    if (!image.length) throw Error('Diese PDF-Seite konnte nicht gerendert werden.');
    result.imageUrl = 'data:image/png;base64,' + image.toString('base64');
  }
  return result;
}

// Extract from a fixed copy, never from a path supplied to Poppler by the model.
// Embedded images do not necessarily include vector annotations or page masks.
export async function pdfPictures(bytes, page, directory, signal, render) {
  if (!Number.isSafeInteger(page) || page<1) throw Error('PDF-Seite ab 1 wählen.');
  const range = ['-f',String(page),'-l',String(page)];
  if (render) {
    return [await poppler('pdftoppm',[...range,'-singlefile','-scale-to','3508','-png','-'],bytes,signal,
      'PDF-Seite konnte nicht gerendert werden.',16*1024*1024)];
  }
  const error='Keine eingebetteten Bilder verfügbar. Eine Seitenansicht ist über action=page möglich.';
  const list=await poppler('pdfimages',[...range,'-list','-'],bytes,signal,error,256*1024);
  const rows=list.toString().trim().split('\n').slice(2).map(row=>row.trim().split(/\s+/));
  const pixels=rows.reduce((sum,row)=>sum+Number(row[3])*Number(row[4]),0);
  if (!rows.length || rows.length>32 || !Number.isSafeInteger(pixels) || pixels<1 || pixels>24000000) throw Error(error);
  await poppler('pdfimages',[...range,'-png','-',join(directory,'asset')],bytes,signal,error);
  const names=(await readdir(directory)).filter(name=>/^asset-\d+\.png$/.test(name)).sort();
  if (names.length!==rows.length) throw Error(error);
  const images=[];
  for (const [i,name] of names.entries()) {
    if (rows[i][2]!=='image') continue;
    const file=join(directory,name);
    if ((await stat(file)).size>16777216) throw Error(error);
    images.push(await readFile(file,{signal}));
  }
  if (!images.length) throw Error(error);
  return images;
}
