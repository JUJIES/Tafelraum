// Keep the reference checks scoped to this tutorial as the picker grows.
export const previewUrl = 'http://127.0.0.1:' + Number(process.env.PILOT_PORT ?? 51985) + '/';
export const chooseMaterials = (page) => page.getByRole('button', { name: /Materialien platzieren/ }).click();

export const chooseWelcome = (page) => page.getByRole('button', { name: /Willkommen im Tafelraum/ }).click();

export async function waitForReplacement(page, previous) {
  await page.waitForFunction((old) => {
    const next = document.querySelector('.lesson-dialog.running iframe:not([inert])');
    return next && next.getAttribute('src') !== old;
  }, previous);
}

// --desktop exercises the actual desktop HTTP entry with an empty teacher
// archive. Never accept a caller-supplied archive, user profile or server URL.
export async function withTeacher(engine, check) {
  if (!process.argv.includes('--desktop')) return check(engine, previewUrl, 'Meine Tafel');
  const { mkdtemp, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const { createDesktopServer } = await import('../desktop-server.mjs');
  const root = await mkdtemp(join(tmpdir(), 'lesson-desktop-test-'));
  let server;
  try {
    server = await createDesktopServer({
      archiveRoot: join(root, 'teacher'),
      webRoot: fileURLToPath(new URL('../dist/', import.meta.url)),
    });
    await check(engine, 'http://127.0.0.1:' + server.address().port + '/', 'Erster Unterricht');
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    await rm(root, { recursive: true, force: true });
  }
}
