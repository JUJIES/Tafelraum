import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../prototypes/surface-shell-a-b/', import.meta.url));
const require = createRequire(join(root, 'package.json'));
const {createServer} = await import(require.resolve('vite'));
const {default: react} = await import(require.resolve('@vitejs/plugin-react'));
const engine = process.argv[2] ?? 'chromium';
const browserType = require('playwright')[engine];
const cacheDir = await mkdtemp(join(tmpdir(), 'tafelraum-app-mirror-'));
const token = '11111111-2222-4333-8444-555555555555';

let server, browser;
try {
  server = await createServer({
    root, configFile:false, cacheDir, plugins:[react(), {
      name:'synthetic-app-mirror',
      enforce:'pre',
      transform(code, id) {
        if (!id.endsWith('/src/embedded-apps.ts')) return;
        return code.replace(/^import distribution .*$/m, `const distribution = {embeddedApps:[{
          id:'synthetic', sourceUrl:location.origin + '/app-mirror-source', roomView:{protocol:'rrweb-2.2-v1'},
        }]};`);
      },
      configureServer(vite) {
        vite.middlewares.use(async (request, response, next) => {
          const path = request.url?.split('?')[0];
          if (path === '/app-mirror-source') {
            response.setHeader('Content-Type', 'text/html');
            return response.end(sourceHtml());
          }
          if (path !== '/app-mirror-fixture') return next();
          response.setHeader('Content-Type', 'text/html');
          const html = request.url.endsWith('?publisher') ? publisherHtml() : fixtureHtml();
          response.end(await vite.transformIndexHtml(request.url, html));
        });
      },
    }],
    server:{host:'127.0.0.1', port:0, hmr:false},
  });
  await server.listen();
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
  browser = await browserType.launch();
  const page = await browser.newPage({locale:'de-DE'});
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => new URL(route.request().url()).origin === origin
    ? route.continue() : route.abort());
  await page.clock.install({time:new Date('2026-01-01T10:00:00Z')});
  await page.clock.pauseAt(new Date('2026-01-01T10:00:01Z'));
  await page.goto(origin + '/app-mirror-fixture');
  await page.waitForFunction(() => window.mirror?.requests === 1, null, {polling:20});

  const status = page.locator('.app-mirror-status');
  const advance = ms => page.clock.runFor(ms);
  const send = (...packet) => page.evaluate(args => window.mirror.send(...args), packet);
  const connected = async message => assert.equal(await status.count(), 0, message);
  const disconnected = async () => assert.equal(await status.textContent({timeout:1500}), 'Verbindung unterbrochen');
  const rendered = async contents => assert.equal(await page.frameLocator('.app-mirror-surface iframe')
    .locator('body').textContent({timeout:1500}), contents);

  const initialSnapshot = [2, 1, 'Still image', await page.evaluate(() => Date.now())];
  await send('events', ...initialSnapshot);
  await advance(200);
  await rendered('Still image');
  await connected('initial full snapshot rendered');

  await advance(4500);
  await disconnected();
  await send('snapshot', ...initialSnapshot);
  await connected('equal cache snapshot must clear the timeout');
  assert.equal(await page.evaluate(() => window.mirror.ready), 1, 'matching cache does not rebuild the replay');

  await page.evaluate(packet => { window.mirror.cached = packet; }, initialSnapshot);
  await advance(3000);
  await page.waitForFunction(() => window.mirror.replies > 0, null, {polling:20, timeout:1500});
  await advance(1600);
  await connected('live cache keeps a still image connected across the timeout');
  await rendered('Still image');

  await page.evaluate(() => { window.mirror.cached = null; });
  await advance(6000);
  await disconnected();
  await send('snapshot', 1, 50, 'Old epoch');
  await send('snapshot', 2, 1);
  await disconnected();
  await send('events', 2, 2);
  await connected('next event packet restores a valid replay after silence');

  await send('events', 2, 4);
  await disconnected();
  await send('snapshot', 2, 2, 'Behind the gap');
  await disconnected();
  await send('snapshot', 2, 4);
  await disconnected();
  await send('snapshot', 2, 4, 'Recovered image');
  await advance(200);
  await rendered('Recovered image');
  await connected('a full cache snapshot can recover a sequence gap');

  await send('snapshot', 2, 5, 'Newer image');
  await advance(200);
  await rendered('Newer image');
  await connected('a newer cache snapshot replaces the replay');
  await advance(6000);
  await disconnected();
  await send('snapshot', 2, 4, 'Old sequence');
  await disconnected();
  await send('closed');
  await send('events', 3, 1);
  await disconnected();
  assert.equal(await page.locator('.app-mirror-surface iframe').count(), 0, 'closure removes the replay');
  await page.goto(origin + '/app-mirror-fixture?publisher');
  const sourceElement = page.locator('.interactive-html-canvas-frame__content');
  const source = await (await sourceElement.elementHandle()).contentFrame();
  const waitForCapture = (search, count) => source.waitForFunction(
    ({search, count}) => location.search === search && window.captureCount >= count,
    {search, count}, {polling:20, timeout:3000},
  );
  const publish = async (epoch, sequence, contents) => {
    const start = await page.evaluate(() => window.publisher.packets.length);
    await source.evaluate(args => window.publish(...args), [epoch, sequence, contents]);
    await page.waitForFunction(({start, epoch, sequence}) => window.publisher.packets
      .slice(start).some(packet => packet[0] === 'events' && packet[1] === epoch && packet[2] === sequence),
    {start, epoch, sequence}, {polling:20});
  };
  await source.waitForURL(origin + '/app-mirror-source', {waitUntil:'load'});
  await page.evaluate(() => window.publisher.openRoom());
  await waitForCapture('', 1);
  const channel = await page.evaluate(() => window.publisher.channel());
  await publish(5, 1, 'Before navigation');
  await publish(5, 2);
  await advance(200);
  await rendered('Before navigation');

  // Navigate the existing iframe. The production onLoad handler restarts capture on the same channel.
  await source.evaluate(() => { location.search = '?reloaded'; });
  await waitForCapture('?reloaded', 1);
  await publish(1, 1, 'After navigation');
  await advance(200);
  await rendered('After navigation');
  await connected('a reset accepts the new provider’s lower epoch and sequence');

  // The provider-ready bridge also restarts capture, even when the provider reuses its epoch.
  await publish(1, 2);
  const nextCapture = await source.evaluate(() => {
    window.announceReady();
    return window.captureCount + 1;
  });
  await waitForCapture('?reloaded', nextCapture);
  await disconnected();
  await publish(1, 1, 'After provider ready');
  await advance(200);
  await rendered('After provider ready');
  await connected('a reset accepts a restarted sequence within the same epoch');
  assert.equal(await page.evaluate(() => window.publisher.channel()), channel);
  assert.deepEqual(await page.evaluate(() => window.publisher.packets), [
    ['events', 5, 1], ['events', 5, 2], ['closed', undefined, undefined],
    ['events', 1, 1], ['events', 1, 2], ['closed', undefined, undefined], ['events', 1, 1],
  ]);
  assert.deepEqual(errors, []);
  console.log(`Room app mirror regression passed in ${engine}`);
} finally {
  await browser?.close();
  await server?.close();
  await rm(cacheDir, {recursive:true, force:true});
}

function fixtureHtml() {
  return `<!doctype html>
<html lang="de"><div id="root"></div>
<script type="module">
import {createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {AppMirrorSurface} from '/src/live/AppMirrorSurface.tsx';
const replayEvents = ${replayEvents.toString()};
const channelName = 'tafelraum-app-view:${token}';
const sender = new BroadcastChannel(channelName);
const mirror = window.mirror = {
  requests:0, ready:0, cached:null, replies:0,
  send(kind, epoch, sequence, contents, timestamp = Date.now()) {
    const events = replayEvents(kind, contents, timestamp);
    // Created after the Room receiver so this same-origin observer runs after it.
    const observer = new BroadcastChannel(channelName);
    return new Promise(resolve => {
      observer.onmessage = ({data}) => {
        if (data.kind !== kind || data.epoch !== epoch || data.sequence !== sequence) return;
        observer.close();
        resolve();
      };
      sender.postMessage({kind, epoch, sequence, events});
    });
  },
};
sender.onmessage = ({data}) => {
  if (data.kind !== 'request') return;
  mirror.requests++;
  if (mirror.cached) {
    void mirror.send('snapshot', ...mirror.cached).then(() => mirror.replies++);
  }
};
createRoot(document.getElementById('root')).render(createElement(AppMirrorSurface, {
  channel:'${token}', onReady:() => mirror.ready++,
}));
</script>`;
}

function replayEvents(kind, contents, timestamp) {
  const events = contents === undefined ? [] : [
    {type:4, timestamp, data:{href:location.href, width:640, height:480}},
    {type:2, timestamp, data:{initialOffset:{left:0, top:0}, node:{
      type:0, id:1, childNodes:[{type:2, id:2, tagName:'html', attributes:{}, childNodes:[
        {type:2, id:3, tagName:'head', attributes:{}, childNodes:[]},
        {type:2, id:4, tagName:'body', attributes:{}, childNodes:[
          {type:3, id:5, textContent:contents},
        ]},
      ]}],
    }}},
  ];
  if (kind === 'events' && !events.length) {
    events.push({type:3, timestamp, data:{source:0, texts:[], attributes:[], removes:[], adds:[]}});
  }
  return events;
}

function publisherHtml() {
  return `<!doctype html>
<html lang="de"><div id="root"></div>
<script type="module">
import {createElement, useLayoutEffect, useState} from 'react';
import {createRoot} from 'react-dom/client';
import {AppMirrorSurface} from '/src/live/AppMirrorSurface.tsx';
import {InteractiveHtmlCanvasFrame} from '/src/canvas/InteractiveHtmlCanvasFrame.tsx';
import {appMirrorDescriptor, setAppMirrorRoomActive} from '/src/canvas/embedded-app-mirror.ts';

const sourceUrl = location.origin + '/app-mirror-source';
const frame = {
  sourceUrl, embeddedApp:{id:'synthetic', directUrl:sourceUrl, iconUrl:''}, elementId:'frame', title:'Synthetic app',
  width:640, height:480, viewportWidth:640, viewportHeight:480, sceneWidth:640, sceneHeight:480,
  centerX:320, centerY:240, angle:0, contentZoom:1, zoom:1, annotations:[], coverRect:null,
};
const channel = () => appMirrorDescriptor(frame.elementId)?.channel;
const packets = [];
window.publisher = {channel, packets};
setAppMirrorRoomActive(true);
function MirrorFixture() {
  const [token, setToken] = useState(null);
  useLayoutEffect(() => {
    const token = channel();
    const observer = new BroadcastChannel('tafelraum-app-view:' + token);
    observer.onmessage = ({data}) => {
      if (['events','snapshot','closed'].includes(data.kind)) packets.push([data.kind, data.epoch, data.sequence]);
    };
    window.publisher.openRoom = () => setToken(token);
    return () => observer.close();
  }, []);
  return [
    createElement(InteractiveHtmlCanvasFrame, {key:'teacher', frame, onScrollChange:() => {}}),
    token && createElement(AppMirrorSurface, {key:'room', channel:token, onReady:() => {}}),
  ];
}
createRoot(document.getElementById('root')).render(createElement(MirrorFixture));
</script>`;
}

function sourceHtml() {
  return `<!doctype html>
<html lang="de"><body>Synthetic provider
<script>
const replayEvents = ${replayEvents.toString()};
let capture;
window.captureCount = 0;
addEventListener('message', ({data}) => {
  if (data.type !== 'tafelraum:app-view-mode' || !data.enabled) return;
  capture = data;
  window.captureCount++;
});
window.publish = (epoch, sequence, contents) => {
  const {appId, token, protocol} = capture;
  const events = replayEvents('events', contents, Date.now());
  parent.postMessage({type:'tafelraum:app-view', appId, token, protocol, epoch, sequence, events}, location.origin);
};
window.announceReady = () =>
  parent.postMessage({type:'tafelraum:app-ready', appId:'synthetic'}, location.origin);
</script>`;
}
