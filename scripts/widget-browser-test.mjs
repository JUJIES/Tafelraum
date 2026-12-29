// Local teacher and Room with an empty synthetic lesson, no provider or external server.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { localExcalidrawFonts } from '../prototypes/surface-shell-a-b/excalidraw-fonts-plugin.ts';
import { createBrowserTestArchive, browserTestArchiveMiddleware } from './browser-test-archive.mjs';
import { initializeEmptyArchive } from '../prototypes/surface-shell-a-b/desktop-server.mjs';

const root = fileURLToPath(new URL('../prototypes/surface-shell-a-b/', import.meta.url));
const require = createRequire(root + 'package.json');
const { createServer } = await import(require.resolve('vite'));
const { default: react } = await import(require.resolve('@vitejs/plugin-react'));
const archive = await createBrowserTestArchive();
let server;
try {
  await initializeEmptyArchive(archive);
  server = await createServer({
    root,
    configFile: false,
    cacheDir: join(archive, 'vite'),
    define: { __TAFELRAUM_VERSION__: JSON.stringify('widget-check') },
    server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
    plugins: [
      react(),
      localExcalidrawFonts(),
      {
        name: 'room-archive',
        configureServer(vite) {
          vite.middlewares.use(browserTestArchiveMiddleware(archive));
        },
      },
    ],
  });
  await server.listen();
  const env = { ...process.env, LIVE_CANVAS_HOST_PORT: String(server.httpServer.address().port) };
  for (const test of ['selection-edges', 'timer-dial', 'wheel-widget']) {
    const script = fileURLToPath(new URL(`./${test}-browser-test.mjs`, import.meta.url));
    const { stdout } = await promisify(execFile)(process.execPath, [script, join(root, 'node_modules/playwright/index.mjs')], { env });
    process.stdout.write(stdout);
  }
} finally {
  await server?.close();
  await rm(archive, { recursive: true, force: true });
}
