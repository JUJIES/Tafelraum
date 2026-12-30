// Keep the reference checks scoped to this tutorial as the picker grows.
export const previewUrl = 'http://127.0.0.1:' + Number(process.env.PILOT_PORT ?? 51985) + '/';
export const chooseMaterials = (page) => page.getByRole('button', { name: /Materialien platzieren/ }).click();

export const chooseWelcome = (page) => page.getByRole('button', { name: /Willkommen im Tafelraum/ }).click();

export async function newPracticePage(browser, options) {
  const page = await browser.newPage(options);
  await page.addInitScript(() => {
    // Silence only the hardware output. Keep the lesson clock, mute control
    // and effects upstream of this test-only gain in each preview frame.
    const connect = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function (destination, ...ports) {
      if (destination !== this.context.destination) return connect.call(this, destination, ...ports);
      const silent = this.context.createGain();
      silent.gain.value = 0;
      connect.call(this, silent, ...ports);
      connect.call(silent, destination);
      window.lessonOutputMuted = silent.gain.value === 0;
      return destination;
    };
  });
  return page;
}

export async function waitForReplacement(page, previous) {
  await page.waitForFunction((old) => {
    const next = document.querySelector('.lesson-dialog.running iframe:not([inert])');
    return next && next.getAttribute('src') !== old;
  }, previous);
}

// Exercise the real Public selection, outside the source module tree.
async function stagePublic(root) {
  const { execFileSync } = await import('node:child_process');
  const { readFile, readdir } = await import('node:fs/promises');
  const { join } = await import('node:path');
  const { fileURLToPath, pathToFileURL } = await import('node:url');
  const { default: assert } = await import('node:assert/strict');
  const resources = join(root, 'resources');
  const config = await readFile(new URL('../src-tauri/tauri.public-release.conf.json', import.meta.url), 'utf8');
  const stage = fileURLToPath(new URL('../../../scripts/stage-desktop-common.mjs', import.meta.url));
  execFileSync(process.execPath, [stage, resources], { env: { ...process.env, TAURI_CONFIG: config } });
  const server = join(resources, 'server');
  assert.equal(JSON.parse(await readFile(join(server, 'desktop-release.json'), 'utf8')).channel, 'public');
  assert.deepEqual(await readdir(join(server, 'pilot', 'tutorials')), ['welcome']);
  return { entry: pathToFileURL(join(server, 'desktop-server.mjs')), webRoot: join(resources, 'web') };
}

// --desktop exercises the actual desktop HTTP entry with an empty teacher
// archive. Never accept a caller-supplied archive, user profile or server URL.
export async function withTeacher(engine, check) {
  if (!process.argv.includes('--desktop')) return check(engine, previewUrl, 'Meine Tafel');
  const { mkdtemp, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const root = await mkdtemp(join(tmpdir(), 'lesson-desktop-test-'));
  let server;
  try {
    const { entry, webRoot } = process.argv.includes('--public')
      ? await stagePublic(root)
      : { entry: new URL('../desktop-server.mjs', import.meta.url), webRoot: fileURLToPath(new URL('../dist/', import.meta.url)) };
    const { createDesktopServer } = await import(entry.href);
    server = await createDesktopServer({ archiveRoot: join(root, 'teacher'), webRoot });
    await check(engine, 'http://127.0.0.1:' + server.address().port + '/', 'Erster Unterricht');
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    await rm(root, { recursive: true, force: true });
  }
}
