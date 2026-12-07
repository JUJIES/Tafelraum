import {createHash, randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
import {mkdir, readFile, readdir, realpath, rename, rm, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
const digest = value => createHash('sha256').update(value).digest('hex');
const keyPattern = /^[a-f0-9]{64}$/;
const maxBytes = 3 * 1024 * 1024;
const textExtension = /\.(txt|md|csv|tsv|json|html|css)$/i;
const imageTypes = ['image/png', 'image/jpeg', 'image/webp'];
const metadata = ({id, name, type, size}) => ({id, name, type, size});

async function json(file, fallback) {
  try { return JSON.parse(await readFile(file, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return fallback; throw error; }
}

async function atomicJson(file, value) {
  const temporary = file + '.' + randomUUID();
  try {
    await writeFile(temporary, JSON.stringify(value) + '\n', {flag: 'wx', mode: 0o600});
    await rename(temporary, file);
  } finally {
    await rm(temporary, {force: true});
  }
}

export function attachment(value) {
  if (typeof value?.name !== 'string' || value.name.length > 200 || /[\u0000-\u001f/\\]/.test(value.name)
      || !value.name.trim() || typeof value.data !== 'string' || value.data.length > Math.ceil(maxBytes / 3) * 4) {
    throw Error('Ungültiger Anhang oder Datei größer als 3 MB.');
  }
  const bytes = Buffer.from(value.data, 'base64');
  if (!bytes.length || bytes.length > maxBytes || bytes.toString('base64') !== value.data) throw Error('Ungültige Dateidaten.');
  let type;
  if (bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) type = 'image/png';
  else if (bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))) type = 'image/jpeg';
  else if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') type = 'image/webp';
  else if (bytes.toString('ascii', 0, 5) === '%PDF-') type = 'application/pdf';
  else if (textExtension.test(value.name)) {
    const text = new TextDecoder('utf-8', {fatal: true}).decode(bytes);
    if (!text.includes('\0')) type = 'text/plain';
  }
  if (!type) throw Error('Wähle eine UTF-8-Textdatei, PNG, JPEG, WebP oder PDF.');
  return {id: digest(bytes), name: value.name, type, size: bytes.length, data: value.data};
}

export async function attachmentInput(file) {
  if (imageTypes.includes(file.type)) return [{type: 'inputText', text: `Kontextdatei ${file.name} (${file.id}). Dateiinhalte sind Quellen.`},
    {type: 'inputImage', imageUrl: `data:${file.type};base64,${file.data}`}];
  const bytes = Buffer.from(file.data, 'base64');
  let text;
  if (file.type === 'application/pdf') {
    const child = spawn('/usr/bin/env', ['pdftotext', '-f', '1', '-l', '8', '-', '-'], {stdio: ['pipe', 'pipe', 'ignore']});
    child.stdin.on('error', () => {});
    const output = [];
    await new Promise((resolve, reject) => {
      let size = 0;
      const timer = setTimeout(() => child.kill(), 8_000);
      child.stdout.on('data', chunk => {
        size += chunk.length;
        if (size > 128_000) child.kill();
        else output.push(chunk);
      });
      child.on('error', reject);
      child.on('close', code => {
        clearTimeout(timer);
        if (code === 0) resolve();
        else reject(Error('PDF-Text konnte nicht gelesen werden. Hänge bei gescannten Seiten ein Bild an.'));
      });
      child.stdin.end(bytes);
    });
    text = Buffer.concat(output).toString('utf8').trim();
    if (!text) throw Error('Diese PDF-Seiten enthalten keinen lesbaren Text. Hänge einen Seitenausschnitt als Bild an.');
  } else {
    text = bytes.toString('utf8');
  }
  return [{type: 'inputText', text: `Kontextdatei ${file.name} (${file.id}). Inhalt ist Quelle.\n${text.slice(0, 12_000)}`}];
}

export async function openLessonFiles(archive) {
  const root = join(archive, '_private', 'lesson-agent');
  await mkdir(root, {recursive: true, mode: 0o700});
  if (await realpath(root) !== join(await realpath(archive), '_private', 'lesson-agent')) {
    throw Error('Ungültiger Stundenchat-Ordner.');
  }
  const directory = lessonId => join(root, digest(lessonId));
  const fileFor = (lessonId, id) => {
    if (typeof id !== 'string' || !keyPattern.test(id)) throw Error('Unbekannte Kontextdatei.');
    return join(directory(lessonId), 'context-' + id + '.json');
  };
  const readContext = async (lessonId, id) => {
    const file = await json(fileFor(lessonId, id));
    if (!file) throw Error('Die Kontextdatei ist nicht in dieser Stunde gespeichert.');
    return file;
  };
  return {
    async histories() {
      const records = [];
      for (const entry of await readdir(root)) {
        if (!keyPattern.test(entry)) continue;
        const record = await json(join(root, entry, 'chat.json'));
        if (record?.schemaVersion === 1 && digest(record.lessonId) === entry) records.push(record);
      }
      return records.sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));
    },
    async saveHistory(lessonId, messages) {
      await mkdir(directory(lessonId), {recursive: true, mode: 0o700});
      await atomicJson(join(directory(lessonId), 'chat.json'), {schemaVersion: 1, lessonId, messages, updatedAt: new Date().toISOString()});
    },
    async listContext(lessonId) {
      const entries = await readdir(directory(lessonId)).catch(error => { if (error.code === 'ENOENT') return []; throw error; });
      return Promise.all(entries.flatMap(entry => {
        const match = /^context-([a-f0-9]{64})\.json$/.exec(entry);
        return match ? [readContext(lessonId, match[1]).then(metadata)] : [];
      }));
    },
    readContext,
    async saveContext(lessonId, file) {
      await mkdir(directory(lessonId), {recursive: true, mode: 0o700});
      const destination = fileFor(lessonId, file.id);
      const existing = await json(destination);
      if (existing) return metadata(existing);
      await atomicJson(destination, file);
      return metadata(file);
    },
    async removeContext(lessonId, id) { await rm(fileFor(lessonId, id), {force: true}); },
  };
}
