// Local teacher and Room with an empty synthetic lesson, no provider or external server.
import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {localExcalidrawFonts} from '../prototypes/surface-shell-a-b/excalidraw-fonts-plugin.ts';
import {createArchiveMiddleware} from '../prototypes/surface-shell-a-b/archive-server.mjs';
import {initializeEmptyArchive} from '../prototypes/surface-shell-a-b/desktop-server.mjs';

const root = fileURLToPath(new URL('../prototypes/surface-shell-a-b/',import.meta.url));
const require = createRequire(root+'package.json');
const {createServer} = await import(require.resolve('vite'));
const {default:react} = await import(require.resolve('@vitejs/plugin-react'));
const {chromium} = require('playwright');
const temp = await mkdtemp(join(tmpdir(),'room-presentation-'));
let server, browser;
try {
  const archive = join(temp,'archive');
  await initializeEmptyArchive(archive);
  server = await createServer({
    root, configFile:false, cacheDir:join(temp,'vite'),
    define:{__TAFELRAUM_VERSION__:JSON.stringify('room-presentation-check')},
    server:{host:'127.0.0.1',port:0,hmr:false,watch:null},
    plugins:[react(),localExcalidrawFonts(),{name:'room-archive',configureServer(vite) {
      vite.middlewares.use(createArchiveMiddleware(archive));
    }}],
  });
  await server.listen();
  const origin = 'http://127.0.0.1:'+server.httpServer.address().port;
  browser = await chromium.launch();
  const context = await browser.newContext({viewport:{width:1440,height:1000},hasTouch:true});
  context.setDefaultTimeout(15000);
  const errors = [];
  context.on('page',page => page.on('pageerror',error => errors.push(error.message)));
  await context.route('**/*',route => {
    const url = new URL(route.request().url());
    if (url.origin === origin && !url.pathname.startsWith('/api/live/')) return route.continue();
    errors.push(url.pathname);
    return route.abort();
  });
  const host = await context.newPage();
  const button = (page,name) => page.getByRole('button',{name,exact:true});
  await host.goto(origin+'/src/live/clip.browser.html?lesson=lesson-start');
  await host.waitForFunction(() => window.clipFixture?.port && !window.clipFixture.api.getAppState().isLoading);
  await host.evaluate(() => window.clipFixture.port.placeTimer({clientX:550,clientY:420}));
  await button(host,'Clip aufnehmen').tap();
  const timer = await host.locator('.timer-widget').boundingBox();
  await host.touchscreen.tap(timer.x+timer.width/2,timer.y+timer.height/2);
  await button(host,'Materialclip 1 zeigen').waitFor();
  assert.equal(await host.locator('.timer-widget__editor').count(),0,'Clip capture must not open the timer editor');
  assert.ok(await host.evaluate(() => window.clipFixture.clipControls.addSelected.current(3)));
  const clip = button(host,'Materialclip 3 zeigen');
  await clip.click();
  assert.equal(await clip.getAttribute('aria-pressed'),'true');
  assert.equal(await host.evaluate(() => window.clipFixture.room.state.active),false);
  const opened = host.waitForEvent('popup');
  await button(host,'Raumansicht starten').click();
  const room = await opened;
  await host.waitForFunction(() => {
    const {ready,target} = window.clipFixture.room.state;
    return ready && target.kind === 'material' && target.number === 3;
  });
  // Exercise the actual Room tool grip. The bottom-centred toolbar overlaps the fitted timer.
  await button(room,'Werkzeugleiste einblenden').click();
  const grip = room.locator('.room-tools__drag');
  const box = await grip.boundingBox();
  await room.mouse.move(box.x+box.width/2,box.y+box.height/2);
  await room.mouse.down();
  await room.mouse.move(100,120,{steps:12});
  await room.mouse.up();
  await room.locator('.timer-widget__start').click();
  await button(host.locator('.timer-widget'),'Pause').click();
  await button(room.locator('.timer-widget'),'Weiter').waitFor();
  console.log('The preselected timer clip starts directly and both windows control one timer.');

  await button(host,'Inhalt ausblenden').click();
  await room.getByText('Gleich geht’s weiter',{exact:true}).waitFor();
  await button(host,/^Room Canvas,/).click();
  await button(host,'Tafelfläche live zeigen').click();
  await host.waitForFunction(() => window.clipFixture.room.state.ready && window.clipFixture.room.state.target.kind === 'canvas');
  await button(host,'Raumvorschau').click();
  const preview = host.locator('.student-preview.is-room');
  await preview.locator('.timer-widget').waitFor();
  const pointer = '.live-laser-overlay';
  await host.mouse.move(280,300);
  assert.equal(await room.locator(pointer).isVisible(),false);
  await host.keyboard.down('y');
  await host.mouse.move(310,320);
  await room.locator(pointer).waitFor();
  await preview.locator(pointer).waitFor();
  await host.keyboard.up('y');
  await room.locator(pointer).waitFor({state:'hidden'});
  await preview.locator(pointer).waitFor({state:'hidden'});
  assert.equal(await host.evaluate(() => window.clipFixture.api.getSceneElements().length),1);
  assert.deepEqual(errors,[]);
  console.log('Waiting, live board and preview follow Room. Only the held laser reaches both views.');
} finally {
  await browser?.close();
  await server?.close();
  await rm(temp,{recursive:true,force:true});
}
