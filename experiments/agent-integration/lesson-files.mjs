import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {lstat, realpath, stat} from 'node:fs/promises';
import {join} from 'node:path';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';
const digest = value => createHash('sha256').update(value).digest('hex');
const keyPattern = /^[a-f0-9]{64}$/;
export const workModes = Object.freeze(['draft', 'confirm', 'prepare']);
const maxBytes = 3 * 1024 * 1024;
const textExtension = /\.(txt|md|csv|tsv|json|html|css)$/i;
const imageTypes = ['image/png', 'image/jpeg', 'image/webp'];
const metadata = ({id, name, type, size}) => ({id, name, type, size});

const helper = fileURLToPath(new URL('private_lesson_store.py', import.meta.url));

async function operate(archive, identity, command, args, data, decode = value => value) {
  const child = spawn('/usr/bin/python3', ['-I', '-S', '-B', helper, archive, JSON.stringify(identity), command, ...args],
    {stdio: ['pipe', 'pipe', 'pipe']});
  let error = '';
  child.stderr.setEncoding('utf8').on('data', chunk => { error = (error + chunk).slice(0, 2048); });
  const closed = new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', resolve);
  });
  child.stdin.on('error', () => {}); // The helper may reject the path before reading input.
  child.stdin.end(data === undefined ? undefined : JSON.stringify(data) + '\n');
  const records = [];
  const output = createInterface({input: child.stdout, crlfDelay: Infinity});
  try {
    const read = async () => {
      for await (const line of output) records.push(decode(JSON.parse(line)));
    };
    const [code] = await Promise.all([closed, read()]);
    if (code !== 0) throw Error(error.trim() || 'Private Stundenchat-Datei konnte nicht sicher verarbeitet werden.');
    return records;
  } finally {
    output.close();
    if (child.exitCode === null && child.signalCode === null) child.kill();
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

function verifiedContext(file, id) {
  try {
    const verified = attachment(file);
    if (verified.id === id && file.id === id && file.type === verified.type && file.size === verified.size) return verified;
  } catch {
    // All invalid V1 contexts use the same error.
  }
  throw Error('Ungültige gespeicherte Kontextdatei.');
}

export async function openLessonFiles(archive, workspace) {
  // The host chooses the archive (which may have an OS-level alias). The
  // helper walks its canonical components without following links and pins
  // the identities of the archive and private directories across requests.
  const path = await realpath(archive);
  const [identity] = await operate(path, null, 'init', []);
  // The profile is outside the archive. A copied archive cannot grant itself access.
  const profile = workspace && await realpath(workspace);
  const info = profile && await stat(profile, {bigint: true});
  const profileId = info && `${info.dev}:${info.ino}`;
  function profileScope(kind, recipient) {
    if (profile && typeof recipient === 'string' && keyPattern.test(recipient)) {
      return digest(JSON.stringify([kind, path, identity, profile, profileId, recipient]));
    }
  }
  async function collection(recipient, granted) {
    const scope = profileScope('collection-read-v1', recipient);
    if (!scope) {
      if (granted === undefined) return false;
      throw Error('Für die Sammlung wird ein verifiziertes Konto benötigt.');
    }
    // Most profiles have no grant. Absence can only deny access. A positive
    // decision always goes through the descriptor-relative store.
    if (granted === undefined) {
      try { await lstat(join(profile, 'collection-' + scope + '.json')); }
      catch (error) {
        if (error.code === 'ENOENT') return false;
        throw error;
      }
    }
    const [active] = await run(granted === undefined ? 'collection' : 'set-collection',
      [profile, profileId], {scope, granted});
    return active === true;
  }
  async function workMode(recipient, mode, expectedMode) {
    const scope = profileScope('work-mode-v1', recipient);
    if (!scope) throw Error('Für den Arbeitsmodus wird ein verifiziertes Konto benötigt.');
    const [saved] = await run(mode === undefined ? 'work-mode' : 'set-work-mode',
      [profile, profileId], {scope, mode, expectedMode});
    if (mode !== undefined && saved === false) return false;
    if (!workModes.includes(saved)) throw Error('Der Arbeitsmodus konnte nicht geprüft werden.');
    return saved;
  }
  const run = (command, args = [], data, decode) => operate(path, identity, command, args, data, decode);
  const contextArgs = (lessonId, id) => {
    if (typeof id !== 'string' || !keyPattern.test(id)) throw Error('Unbekannte Kontextdatei.');
    return [digest(lessonId), id];
  };
  return {
    conversationStoreId: identity[3],
    collectionGranted: recipient => collection(recipient),
    setCollectionGranted: (recipient, granted) => collection(recipient, granted),
    getWorkMode: recipient => workMode(recipient),
    setWorkMode: (recipient, mode, expectedMode) => {
      if (!workModes.includes(mode) || !workModes.includes(expectedMode)) throw Error('Ungültiger Arbeitsmodus.');
      return workMode(recipient, mode, expectedMode);
    },
    async oauthRegistration() {
      const [registration] = await run('oauth-registration');
      return registration;
    },
    async saveOauthRegistration(registration) {
      await run('write-oauth-registration', [], registration);
    },
    legacyHistories() {
      return run('histories', [], undefined, ([key, record]) => {
        if (record?.schemaVersion !== 1 || typeof record.lessonId !== 'string' || digest(record.lessonId) !== key
            || !Array.isArray(record.messages)) return [key, null];
        return [key, record];
      });
    },
    conversations() {
      return run('conversations');
    },
    readConversations(ids) {
      return run('read-conversations', [], ids);
    },
    async conversationSelection() {
      const [selection] = await run('selection');
      return selection?.schemaVersion === 2 ? selection.id : undefined;
    },
    async selectConversation(id) {
      await run('select-conversation', [id]);
    },
    async writeConversation(record, previous, {initial = false} = {}) {
      const expected = initial ? 'initial' : previous ? [previous.revision, previous.draftVersion] : null;
      const [result] = await run('write-conversation', [record.id, JSON.stringify(expected)], record);
      return result;
    },
    async listContext(lessonId) {
      return run('list-context', [digest(lessonId)], undefined, ([id, file]) => metadata(verifiedContext(file, id)));
    },
    async readContext(lessonId, id) {
      const [file] = await run('read-context', contextArgs(lessonId, id), undefined, value => verifiedContext(value, id));
      if (!file) throw Error('Die Kontextdatei ist nicht in dieser Stunde gespeichert.');
      return file;
    },
    async saveContext(lessonId, file) {
      const args = contextArgs(lessonId, file?.id);
      const verified = verifiedContext(file, file.id);
      const [existing] = await run('save-context', args, verified, value => verifiedContext(value, verified.id));
      return metadata(existing ?? verified);
    },
    async removeContext(lessonId, id) {
      await run('remove-context', contextArgs(lessonId, id));
    },
  };
}
