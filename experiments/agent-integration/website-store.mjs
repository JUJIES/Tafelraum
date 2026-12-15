import {createCipheriv, createDecipheriv, randomBytes, randomUUID} from 'node:crypto';
import {constants} from 'node:fs';
import {mkdir, open, readdir, realpath, rename, rm, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {webURL} from './browser-network.mjs';

const limit = 16 * 1024 * 1024;
function domain(origin) {
  const url = webURL(origin);
  if (!url || url.origin !== origin || url.hostname.length > 240) throw Error('Ungültige Website.');
  return url.hostname;
}

// Only the teacher host sees storage state. The key stays outside the filesystem,
// and the verified ChatGPT recipient and exact origin authenticate every record.
export function websiteStore(parent, recipient, native) {
  if (!/^[a-f0-9]{64}$/.test(recipient) || !native?.website) throw Error('Website-Speicher fehlt.');
  const root = join(parent, 'websites', recipient);
  async function folder() {
    for (const dir of [join(parent, 'websites'), root]) {
      await mkdir(dir, {mode: 0o700}).catch(e => { if (e.code !== 'EEXIST') throw e; });
      if (await realpath(dir) !== dir) throw Error('Ungültiger Website-Speicher.');
    }
  }
  const file = origin => join(root, domain(origin) + '.bin');
  const aad = origin => Buffer.from(JSON.stringify(['site-v1', recipient, origin]));
  async function keychain(origin, action) {
    const data = await native.website(recipient, domain(origin), action);
    if (!data || (action === 'key' && data.length !== 32)) throw Error('Schlüsselbund nicht verfügbar.');
    return data;
  }
  async function read(origin) {
    await folder();
    const handle = await open(file(origin), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
      .catch(error => { if (error.code !== 'ENOENT') throw error; });
    if (!handle) return {};
    try {
      const stat = await handle.stat();
      if (!stat.isFile() || stat.size > limit || stat.size < 29) throw Error('Ungültige Sitzung.');
      const bytes = await handle.readFile();
      const key = await keychain(origin, 'key');
      const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
      key.fill(0);
      decipher.setAAD(aad(origin));
      decipher.setAuthTag(bytes.subarray(12, 28));
      return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString());
    } finally { await handle.close(); }
  }
  async function save(origin, record) {
    await folder();
    const key = await keychain(origin, 'key');
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    key.fill(0);
    cipher.setAAD(aad(origin));
    const data = cipher.update(JSON.stringify(record));
    const end = cipher.final();
    const bytes = Buffer.concat([iv, cipher.getAuthTag(), data, end]);
    if (bytes.length > limit) throw Error('Sitzung zu groß.');
    const temp = join(root, randomUUID());
    try {
      await writeFile(temp, bytes, {mode: 0o600, flag: 'wx'});
      await rename(temp, file(origin));
    } finally { await rm(temp, {force: true}); }
  }
  return {read, save,
    async list() {
      await folder();
      return (await readdir(root)).filter(name => name.endsWith('.bin'))
        .map(name => 'https://' + name.slice(0, -4)).filter(origin => webURL(origin)?.origin === origin).sort();
    },
    async forget(origin) {
      await folder();
      await keychain(origin, 'forget');
      await keychain(origin, 'erase');
      await rm(file(origin), {force: true});
    },
    async discardPassword(origin) { await keychain(origin, 'forget'); },
    async manage(origin) { return Boolean(await native.website(recipient, domain(origin), 'save')); },
    async login(origin) {
      const data = await keychain(origin, 'read');
      try { return JSON.parse(data.toString()); } finally { data.fill(0); }
    },
  };
}

export async function savedSession(context, origin) {
  const state = await context.storageState({indexedDB: true});
  const host = domain(origin);
  return {
    cookies: state.cookies.filter(cookie => cookie.domain === host ||
      (cookie.domain.startsWith('.') && (host === cookie.domain.slice(1) || host.endsWith(cookie.domain)))),
    origins: state.origins.filter(entry => entry.origin === origin),
  };
}
