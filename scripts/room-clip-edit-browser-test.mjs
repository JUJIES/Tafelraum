// Verify live clip editing against the local Room window and teacher preview.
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
const temp = await mkdtemp(join(tmpdir(),'room-clip-edit-'));
let server, browser;
try {
  const archive = join(temp,'archive');
  await initializeEmptyArchive(archive);
  server = await createServer({
    root, configFile:false, cacheDir:join(temp,'vite'),
    define:{__TAFELRAUM_VERSION__:JSON.stringify('room-clip-edit-check')},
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
  const button = name => host.getByRole('button',{name,exact:true});
  await host.goto(origin+'/src/live/clip.browser.html?lesson=lesson-start');
  await host.waitForFunction(() => window.clipFixture?.port && !window.clipFixture.api.getAppState().isLoading);
  await button('Testinhalt').click();
  await button('Clip aufnehmen').click();
  await host.mouse.move(90,160);
  await host.mouse.down();
  await host.mouse.move(445,660,{steps:10});
  await host.mouse.up();
  const first = button('Clip 1 zeigen');
  await first.waitFor();
  const history = direction => host.evaluate(direction => window.clipFixture.port[direction](), direction);
  const sceneSize = count => host.waitForFunction(count =>
    window.clipFixture.api.getSceneElements().length === count, count);
  // One chronological history: scene -> clip -> scene. Redo both directions,
  // then branch from a clip edit and ensure the old future is gone.
  await button('Testbild').click();
  await sceneSize(7);
  await history('undo');
  await sceneSize(6);
  assert.ok(await first.isVisible());
  await history('undo');
  await first.waitFor({state:'detached'});
  await history('undo');
  await sceneSize(0);
  await history('redo');
  await sceneSize(6);
  await history('redo');
  await first.waitFor();
  await host.keyboard.press('ControlOrMeta+Shift+z');
  await sceneSize(7);
  await history('undo');
  await sceneSize(6);
  await first.click({button:'right'});
  await host.getByRole('menuitem',{name:'Nummer ändern'}).click();
  await host.getByLabel('Neue Nummer').fill('3');
  await button('Übernehmen').click();
  await button('Clip 3 zeigen').waitFor();
  await history('redo');
  await history('undo');
  await first.waitFor();
  await sceneSize(6);
  await first.click();

  const opened = host.waitForEvent('popup');
  await button('Raumansicht starten').click();
  const room = await opened;
  await host.waitForFunction(() => window.clipFixture.room.state.ready);
  await button(/^Room Canvas,/).click();
  await button('Raumvorschau').click();
  const canvas = '.live-view-canvas.is-ready canvas.static';
  const roomCanvas = await room.locator(canvas).elementHandle();
  const previewCanvas = await host.locator('.student-preview '+canvas).elementHandle();
  const confirmedClip = () => host.evaluate(() => window.clipFixture.room.getPreviewSnapshot().scene.presentation.clip);
  const initial = await confirmedClip();
  const waitForClip = expected => host.waitForFunction(expected => {
    const clip = window.clipFixture.room.getPreviewSnapshot()?.scene.presentation?.clip;
    return clip && Object.entries(expected).every(([key,value]) => Math.abs(clip[key]-value)<.1);
  },expected);

  async function dragHandle(name, dx, dy) {
    const {x,y,width,height} = await button(name).boundingBox();
    await host.mouse.move(x+width/2,y+height/2);
    await host.mouse.down();
    await host.mouse.move(x+width/2+dx,y+height/2+dy,{steps:8});
  }

  await dragHandle('Clip 1 verschieben',30,20);
  await waitForClip({x:initial.x+30,y:initial.y+20});
  await host.mouse.up();
  assert.equal(await host.locator('.clip-undo').count(),0);
  await host.evaluate(() => window.clipFixture.port.undo());
  await waitForClip({x:initial.x,y:initial.y});
  await host.evaluate(() => window.clipFixture.port.redo());
  await waitForClip({x:initial.x+30,y:initial.y+20});
  await host.keyboard.press('ControlOrMeta+z');
  await waitForClip({x:initial.x,y:initial.y});
  await dragHandle('Clip 1 Größe ändern',40,30);
  await waitForClip({width:initial.width+40,height:initial.height+30});
  await host.keyboard.press('Escape');
  await host.mouse.up();
  await waitForClip({width:initial.width,height:initial.height});
  assert.equal(await roomCanvas.evaluate(element => element.isConnected),true,'clip editing keeps the Room canvas mounted');
  assert.equal(await previewCanvas.evaluate(element => element.isConnected),true,'clip editing keeps the preview canvas mounted');
  assert.deepEqual(errors,[]);
  console.log('Room and preview follow an active clip during drag, undo and resize cancellation.');
} finally {
  await browser?.close();
  await server?.close();
  await rm(temp,{recursive:true,force:true});
}
