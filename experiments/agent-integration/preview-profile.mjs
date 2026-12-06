import {mkdir, mkdtemp, readFile, realpath, rm, writeFile} from 'node:fs/promises';
import {join, dirname, basename} from 'node:path';

export async function previewProfile(root, resume, mode, port, fresh) {
  await mkdir(root, {recursive: true, mode: 0o700});
  const directory = await realpath(root);
  if (fresh && resume !== undefined) throw Error('Wähle --fresh oder --resume.');
  const last = join(directory, 'last-' + mode + '-' + port + '.txt');
  if (!fresh && resume === undefined) {
    resume = await readFile(last, 'utf8').catch(error => { if (error.code === 'ENOENT') return undefined; throw error; });
  }
  if (resume === '' || (resume && !/^profile-[a-zA-Z0-9]{6}$/.test(resume))) throw Error('Gib den Profilnamen des Experiments an.');
  const profile = resume ? await realpath(join(directory, resume)) : await mkdtemp(join(directory, 'profile-'));
  if (dirname(profile) !== directory || (resume && basename(profile) !== resume)) throw Error('Profil liegt außerhalb des Experiments.');
  const marker = join(profile, 'lesson-chat-profile.json');
  let seed;
  if (resume) {
    const stored = JSON.parse(await readFile(marker, 'utf8'));
    if (stored.mode !== mode || stored.schemaVersion !== 1) throw Error('Das Profil gehört zu einer anderen Vorschau.');
    seed = stored.seed;
    if (typeof seed?.targetID !== 'string' || typeof seed.previousID !== 'string'
      || await realpath(join(profile, 'synthetic-archive')) !== join(profile, 'synthetic-archive')) {
      throw Error('Synthetisches Profilarchiv fehlt oder liegt an einem unerwarteten Ort.');
    }
  }
  const lock = join(profile, 'lesson-chat.lock');
  const acquire = () => writeFile(lock, String(process.pid), {flag: 'wx', mode: 0o600});
  try { await acquire(); }
  catch (error) {
    if (error.code !== 'EEXIST') throw error;
    const owner = Number(await readFile(lock, 'utf8'));
    if (Number.isSafeInteger(owner) && owner > 0) {
      try { process.kill(owner, 0); }
      catch (reason) {
        if (reason.code !== 'ESRCH') throw reason;
        await rm(lock);
        await acquire();
      }
      if (Number(await readFile(lock, 'utf8')) !== process.pid) throw Error('Dieses Vorschauprofil ist bereits geöffnet.');
    } else throw Error('Profil ist gesperrt.');
  }
  return {profile, seed, async remember() {
    await writeFile(last, basename(profile), {mode: 0o600});
  }, release: () => rm(lock, {force: true}),
    saveSeed: seed => writeFile(marker, JSON.stringify({schemaVersion: 1, mode, seed}), {flag: 'wx', mode: 0o600})};
}
