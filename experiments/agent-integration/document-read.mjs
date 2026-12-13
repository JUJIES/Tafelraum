import {execFile} from 'node:child_process';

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
