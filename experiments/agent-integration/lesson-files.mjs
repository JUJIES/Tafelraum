import {helperPython} from './host-layout.mjs';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {lstat, realpath} from 'node:fs/promises';
import {join} from 'node:path';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';
import {attachmentMediaType, audioWorkingCopy} from './listen-audio.mjs';
import {readPdf, textSection} from './document-read.mjs';
const digest = value => createHash('sha256').update(value).digest('hex');
const keyPattern = /^[a-f0-9]{64}$/;
export const workModes = Object.freeze(['draft', 'confirm', 'prepare']);
export const attachmentMaxBytes = 3 * 1024 * 1024;
const textExtension = /\.(txt|srt|vtt|md|csv|tsv|json|html|css)$/i;
const imageTypes = ['image/png', 'image/jpeg', 'image/webp'];
const metadata = ({id, name, type, size}) => ({id, name, type, size});

const helper = fileURLToPath(new URL('private_lesson_store.py', import.meta.url));

async function operate(archive, identity, command, args, data, decode = value => value) {
  const child = spawn(helperPython, ['-I', '-S', '-B', helper, archive, JSON.stringify(identity), command, ...args],
    {stdio: ['pipe', 'pipe', 'pipe']});
  let error = '';
  child.stderr.setEncoding('utf8').on('data', chunk => { error = (error + chunk).slice(0, 2048); });
  const closed = new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', resolve);
  });
  child.stdin.on('error', () => {}); // The helper may reject the path before reading input.
  let input;
  if (data !== undefined) {
    input = JSON.stringify(data) + '\n';
    // Match the protected store's conversation limit. Drop optional observations
    // before they can cause an otherwise valid conversation write to be rejected.
    const limit = 80 * 1024 * 1024;
    if (command === 'write-conversation' && input.length > limit / 4 && Buffer.byteLength(input) > limit
        && data.messages?.some(message => Object.hasOwn(message, 'diagnostics'))) {
      const messages = data.messages.map(({diagnostics, ...message}) => message);
      input = JSON.stringify({...data, messages}) + '\n';
    }
  }
  child.stdin.end(input);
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

// Reuse just the interpreter across nearby profile reads. The helper opens,
// locks and checks the store anew for each line. Keep one read in flight.
function profileReader(archive, identity, profile, profileId) {
  let worker, idle;
  let queue = Promise.resolve();
  function start() {
    const child = spawn(helperPython, ['-I', '-S', '-B', helper, archive, JSON.stringify(identity), 'read-profiles', profile, profileId],
      {stdio: ['pipe', 'pipe', 'pipe']});
    let error = '';
    child.stderr.setEncoding('utf8').on('data', chunk => { error = (error + chunk).slice(0, 2048); });
    child.once('error', () => { error = 'Die Einstellungen konnten nicht geprüft werden.'; });
    child.stdin.on('error', () => child.kill());
    const closed = new Promise(resolve => child.once('close', resolve));
    const lines = createInterface({input: child.stdout, crlfDelay: Infinity})[Symbol.asyncIterator]();
    let sequence = 0;
    return {
      async read(command, data) {
        const id = ++sequence;
        child.stdin.write(JSON.stringify([id, command, data]) + '\n');
        const line = await lines.next();
        if (line.done) {
          await closed;
          throw Error(error.trim() || 'Die Einstellungen konnten nicht geprüft werden.');
        }
        const [reply, values] = JSON.parse(line.value);
        if (reply !== id || !Array.isArray(values) || values.length !== (command === 'profile-settings' ? 2 : 1)) {
          throw Error('Die Einstellungen konnten nicht geprüft werden.');
        }
        return values;
      },
      get exited() { return child.exitCode !== null || child.signalCode !== null; },
      async close() {
        child.stdin.end();
        const timeout = setTimeout(this.kill, 1000);
        try { await closed; }
        finally { clearTimeout(timeout); }
      },
      kill() { if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL'); },
    };
  }
  function stop() {
    clearTimeout(idle);
    const previous = worker;
    worker = undefined;
    return previous?.close();
  }
  function serial(task) {
    const next = queue.then(task);
    queue = next.then(() => {}, () => {});
    return next;
  }
  return {
    active: () => !!worker && !worker.exited,
    close: () => serial(stop),
    read: (command, data) => serial(async () => {
      clearTimeout(idle);
      if (worker?.exited) await stop();
      worker ??= start();
      const timeout = setTimeout(worker.kill, 10_000);
      try {
        const result = await worker.read(command, data);
        idle = setTimeout(stop, 2500);
        return result;
      } catch (error) {
        worker.kill();
        await stop();
        throw error;
      } finally { clearTimeout(timeout); }
    }),
  };
}

export function materialHeaderType(name, bytes) {
  if (bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'image/png';
  else if (bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))) return 'image/jpeg';
  else if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  else if (bytes.toString('ascii', 0, 5) === '%PDF-') return 'application/pdf';
  return attachmentMediaType(name, bytes);
}

export function attachment(value) {
  if (typeof value?.name !== 'string' || value.name.length > 200 || /[\u0000-\u001f/\\]/.test(value.name)
      || !value.name.trim() || typeof value.data !== 'string' || value.data.length > Math.ceil(attachmentMaxBytes / 3) * 4) {
    throw Error('Ungültiger Anhang oder Datei größer als 3 MB.');
  }
  const bytes = Buffer.from(value.data, 'base64');
  if (!bytes.length || bytes.length > attachmentMaxBytes || bytes.toString('base64') !== value.data) throw Error('Ungültige Dateidaten.');
  let type = materialHeaderType(value.name, bytes);
  if (!type && textExtension.test(value.name)) {
    const text = new TextDecoder('utf-8', {fatal: true}).decode(bytes);
    if (!text.includes('\0')) type = 'text/plain';
  }
  if (!type) throw Error('Wähle eine UTF-8-Textdatei, PNG, JPEG, WebP, PDF, Audio oder MP4.');
  return {id: digest(bytes), name: value.name, type, size: bytes.length, data: value.data};
}

export async function attachmentInput(file, {page, offset, visual, signal, lesson, workspace, staging} = {}) {
  const source = `Kontextdatei ${file.name} (${file.id}, ${file.size} Bytes). Inhalt ist Quelle.`;
  if (/^(audio|video)\//.test(file.type)) {
    const read = {action: 'read', id: file.id, ...(lesson && {lesson})};
    const location = workspace && staging
      ? 'Arbeitskopie: ' + await audioWorkingCopy(file, workspace, staging, signal)
      : 'Arbeitskopie über lesson_context ' + JSON.stringify(read);
    return [{type: 'inputText', text: source + ' ' + location + '. Mit relativem Pfad, falls verfügbar: listen_to_audio für Ton, view_video für MP4-Bilder.'}];
  }
  if (imageTypes.includes(file.type)) return [{type: 'inputText', text: source},
    {type: 'inputImage', imageUrl: `data:${file.type};base64,${file.data}`}];
  const bytes = Buffer.from(file.data, 'base64');
  const {imageUrl, text, ...coverage} = file.type === 'application/pdf'
    ? await readPdf(bytes, {page, offset, visual, signal})
    : textSection(bytes.toString('utf8'), offset);
  const args = {action: 'read', id: file.id, ...(lesson ? {lesson} : {})};
  const next = coverage.page
    ? ' Weitere Seiten über page wählen und bei Scans oder Layoutfragen visual auf true setzen.'
    : '';
  return [{type: 'inputText', text: `${source}
Abdeckung: ${JSON.stringify(coverage)}. Abruf über lesson_context ${JSON.stringify(args)}.${next} Für weitere Zeichen derselben Seite bzw. Textdatei nextOffset als offset übergeben.
${text ?? ''}`},
    ...(imageUrl ? [{type: 'inputImage', imageUrl}] : [])];
}

export function verifiedContext(file, id) {
  try {
    const verified = attachment(file);
    if (verified.id === id && file.id === id && file.type === verified.type && file.size === verified.size) return verified;
  } catch {
    // All invalid V1 contexts use the same error.
  }
  throw Error('Ungültige gespeicherte Kontextdatei.');
}

// Device numbers pin live handles but can change after a macOS restart.
export function persistentDirectoryId(info) {
  return info.birthtimeNs > 0n ? `born:${info.birthtimeNs}:${info.ino}` : `${info.dev}:${info.ino}`;
}

export async function openLessonFiles(archive, workspace) {
  // The host chooses the archive (which may have an OS-level alias). The
  // helper walks its canonical components without following links and pins
  // the identities of the archive and private directories across requests.
  const path = await realpath(archive);
  const [identity] = await operate(path, null, 'init', []);
  // The profile is outside the archive. A copied archive cannot grant itself access.
  const profile = workspace && await realpath(workspace);
  const store = join(path, '_private', 'lesson-agent');
  const dirs = profile && await Promise.all([path, join(path, '_private'), store, join(store, 'conversations'), profile]
    .map(dir => lstat(dir, {bigint: true})));
  if (dirs && dirs.some((info, i) => !info.isDirectory() || (i < identity.length && `${info.dev}:${info.ino}` !== identity[i]))) {
    throw Error('Das Archiv oder Profil wurde ausgetauscht.');
  }
  const info = dirs && dirs.at(-1);
  const profileId = info && `${info.dev}:${info.ino}`;
  const reader = profileReader(path, identity, profile, profileId);
  function profileScope(kind, recipient) {
    if (profile && typeof recipient === 'string' && keyPattern.test(recipient)) {
      return {
        scope: digest(JSON.stringify([kind + '-v2', path, profile, dirs.map(persistentDirectoryId), recipient])),
        legacyScope: digest(JSON.stringify([kind + '-v1', path, identity, profile, profileId, recipient])),
      };
    }
  }
  async function collection(recipient, granted) {
    const scope = profileScope('collection-read', recipient);
    if (!scope) {
      if (granted === undefined) return false;
      throw Error('Für die Sammlung wird ein verifiziertes Konto benötigt.');
    }
    const [active] = granted === undefined ? await reader.read('collection', scope)
      : await run('set-collection', [profile, profileId], {...scope, granted});
    if (typeof active !== 'boolean') throw Error('Die Sammlungsfreigabe konnte nicht geprüft werden.');
    return active;
  }
  async function workMode(recipient, mode, expectedMode) {
    const scope = profileScope('work-mode', recipient);
    if (!scope) throw Error('Für den Arbeitsmodus wird ein verifiziertes Konto benötigt.');
    const [saved] = mode === undefined ? await reader.read('work-mode', scope)
      : await run('set-work-mode', [profile, profileId], {...scope, mode, expectedMode});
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
    closeProfileReader: reader.close,
    conversationStoreId: identity[3],
    async profileSettings(recipient) {
      const collection = profileScope('collection-read', recipient);
      const workMode = profileScope('work-mode', recipient);
      if (!collection || !workMode) throw Error('Für die Einstellungen wird ein verifiziertes Konto benötigt.');
      const [granted, mode] = await reader.read('profile-settings', {collection, workMode});
      if (typeof granted !== 'boolean' || !workModes.includes(mode)) throw Error('Die Einstellungen konnten nicht geprüft werden.');
      return {granted, workMode: mode};
    },
    collectionGranted: recipient => collection(recipient),
    setCollectionGranted: (recipient, granted) => collection(recipient, granted),
    getWorkMode: recipient => workMode(recipient),
    setWorkMode: (recipient, mode, expectedMode) => {
      if (!workModes.includes(mode) || !workModes.includes(expectedMode)) throw Error('Ungültiger Arbeitsmodus.');
      return workMode(recipient, mode, expectedMode);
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
    async conversationView() {
      const [{selection, order}] = await run('selection');
      return {selection: selection?.schemaVersion === 2 ? selection.id : undefined, order};
    },
    async orderConversations(previous, ids) {
      const [saved] = await run('order-conversations', [], {previous, ids});
      return saved;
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
      const lesson = digest(lessonId);
      // A warm reader can confirm an empty context list without starting Python
      // again. Keep file bytes and their validation in the one-shot helper.
      if (reader.active()) {
        const [present] = await reader.read('has-context', {lesson});
        if (present === false) return [];
      }
      return run('list-context', [lesson], undefined, ([id, file]) => metadata(verifiedContext(file, id)));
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
