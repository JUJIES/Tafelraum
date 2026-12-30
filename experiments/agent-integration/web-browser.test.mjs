import test from 'node:test';
import {setTimeout as delay} from 'node:timers/promises';
import {randomUUID} from 'node:crypto';
import {createLiveTurn} from './live-turn.mjs';
import {createAutomationGrants} from './automation-grants.mjs';
import assert from 'node:assert/strict';
import {mkdtemp, readFile, realpath, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {chromium} from '../../prototypes/surface-shell-a-b/node_modules/playwright/index.mjs';
import {webURL, publicAddress} from './browser-network.mjs';
import {connectedApps, createWebBrowser, webBrowserTool} from './web-browser.mjs';
import {withStudioTools} from './studio.mjs';
import {nativeToolVersion} from './app-server.mjs';

const url = 'https://school.invalid/';
const ref = (result, label) => result.at(-1).text.split('\n').find(line => line.includes(label)).match(/\[ref=([a-z0-9]+)\]/)[1];

test('only clean app addresses and public HTTPS targets, with capability-bound threads', () => {
  for (const path of ['file:///tmp/test', 'http://school.invalid', 'https://localhost', 'https://intranet.local',
    'https://127.1', 'https://[::1]', 'https://user:pw@school.invalid', url.replace('.invalid', '.invalid:8443')]) {
    assert.equal(webURL(path), undefined);
  }
  for (const ip of ['0.0.0.0','127.0.0.1','169.254.169.254','10.2.3.4','192.168.9.9','172.31.0.1','100.64.10.1','::1']) {
    assert.equal(publicAddress(ip), false);
  }
  assert.equal(publicAddress('1.1.1.1'), true);
  assert.deepEqual(connectedApps([{name: 'Words', directUrl: url, other: 'private'}, {name: 'Other', directUrl: url + '?x'}]),
    [{name: 'Words', directUrl: url}]);
  assert.ok(!webBrowserTool(false).inputSchema.properties.mode.enum.includes('screenshot'));
  const opts = {authoring: true, navigation: true};
  assert.notEqual(nativeToolVersion(opts), nativeToolVersion({...opts, browserEnabled: true}));
});

async function fixture(t, retrieve, store) {
  const workspace = await mkdtemp(join(await realpath(tmpdir()), 'site-test-'));
  const state = {approved: true, access: true, requests: [], sources: new Map()};
  state.launches = 0;
  const service = createWebBrowser(async () => {
    state.launches++;
    const browser = await chromium.launch();
    const create = browser.newContext.bind(browser);
    browser.newContext = async options => {
      const context = await create(options);
      state.context = context;
      const newPage = context.newPage.bind(context);
      context.newPage = async () => {
        const page = await newPage();
        await page.route('**/*', route => {
          const path = route.request().url();
          if (path === state.failedURL) return route.abort('connectionfailed');
          const body = path === url ? '<label>Query <input></label><a href="/detail">Details</a>'
            : path === url + 'login' ? '<input type=password value="private-password"><p>Private account</p>'
            : '<h1>Test Sheet</h1><a href="/">Return</a><a href="/file" download>File</a>';
          return route.fulfill({contentType: 'text/html', body});
        });
        return page;
      };
      return context;
    };
    return browser;
  }, store, retrieve);
  t.after(async () => { await service.close(); await rm(workspace, {recursive: true, force: true}); });
  state.start = (draft = false, automation, turn) => {
    const controller = new AbortController();
    const liveTurn = turn ?? {signal: controller.signal, async ask({text}) {
      state.requests.push(text);
      if (state.onAsk) await state.onAsk(text);
      return state.approved;
    }};
    const webBrowser = service.turn({images: true, liveTurn, draft, automation, workspace, sources: state.sources, checkAccess: () => state.access});
    const author = withStudioTools({}, {}, {}, workspace, null, {webBrowser, checkAccess: () => true,
      async offerMaterial({title, files}) {
        assert.equal((await readFile(join(workspace, files[0].path))).subarray(1,4).toString(), 'PNG');
        return {id: 'image', kind: 'image', title};
      }});
    return {controller, author, run: args => author.call('web_browser', args, controller.signal), finish: webBrowser.finish};
  };
  return state;
}

test('a later document keeps working refs, screenshots stay private until offered with their source', async t => {
  const state = await fixture(t);
  const {run, author, controller, finish} = state.start();
  const home = await run({url});
  const detail = await run({actions: [{type: 'fill', ref: ref(home, 'textbox'), value: 'sample'},
    {type: 'click', ref: ref(home, 'Details')}]});
  const capture = await run({mode: 'screenshot', ref: ref(detail, 'Test Sheet')});
  assert.equal(capture.at(-1).type, 'inputImage');
  assert.equal(state.sources.size, 0);
  const {path} = JSON.parse(capture[1].text);
  const again = await run({actions: [{type: 'click', ref: ref(detail, 'Return')}]});
  assert.match(again.at(-1).text, /Query/);
  await author.call('offer_material', {kind: 'file', title: 'Preview', path}, controller.signal);
  assert.deepEqual([...state.sources.values()], [{title: 'Preview', url: url + 'detail', artifactId: 'image'}]);
  assert.ok(author.toolCalls.filter(x => x.name === 'web_browser').every(x => !Object.keys(x.args).length));
  await finish();
  assert.equal(state.context.pages().length, 0);
});

test('citing the page after offering a screenshot preserves its material source link', async t => {
  const state = await fixture(t);
  const {run, author, controller} = state.start();
  const detail = await run({url: url + 'detail'});
  const capture = await run({mode: 'screenshot', ref: ref(detail, 'Test Sheet')});
  const {path} = JSON.parse(capture[1].text);
  await author.call('offer_material', {kind: 'file', title: 'Preview', path}, controller.signal);
  const citation = await run({mode: 'cite'});
  assert.equal(JSON.parse(citation[0].text).url, url + 'detail');
  assert.deepEqual([...state.sources.values()], [{title: 'Preview', url: url + 'detail', artifactId: 'image'}]);
});

test('manual login never returns the sign-in form, handoff locks the session, denial stops retries', async t => {
  const state = await fixture(t);
  const {run, finish} = state.start();
  const result = await run({url: url + 'login', mode: 'screenshot'});
  assert.equal(state.requests.length, 2);
  assert.doesNotMatch(JSON.stringify(result), /private-password|Private account|inputImage/);
  await run({mode: 'handoff'});
  await finish();
  const next = state.start();
  assert.match((await next.run({url}))[0].text, /Lehrkraft/);
  await state.context.pages()[0].close();
  state.approved = false;
  await next.run({url});
  const count = state.requests.length;
  await next.run({url});
  assert.equal(state.requests.length, count);
});

test('draft, download links and a grant revoked during approval cannot click', async t => {
  const state = await fixture(t);
  const draft = state.start(true);
  const home = await draft.run({url});
  await draft.run({actions: [{type: 'click', ref: ref(home, 'Details')}]});
  assert.equal(state.context.pages()[0].url(), url);
  await draft.finish();
  const {run} = state.start();
  const detail = await run({url: url + 'detail'});
  const before = state.requests.length;
  const blocked = await run({actions: [{type: 'click', ref: ref(detail, 'File')}]});
  assert.match(blocked[0].text, /pdf oder download/);
  assert.equal(state.requests.length,before);
  await run({});
  state.onAsk = () => { state.access = false; };
  await run({actions: [{type: 'click', ref: ref(detail, 'Return')}]});
  assert.equal(state.context.pages()[0].url(), url + 'detail');
});

test('changed controls require fresh approval, abort closes pages, forget drops the site context', async t => {
  const state = await fixture(t);
  const first = state.start();
  const home = await first.run({url});
  const context = state.context;
  const page = context.pages()[0];
  await page.evaluate(() => localStorage.setItem('test', 'present'));
  state.onAsk = () => page.getByText('Details').evaluate(node => { node.textContent = 'Changed'; });
  const denied = await first.run({actions: [{type: 'click', ref: ref(home, 'Details')}]});
  assert.match(denied[0].text, /nicht bestätigt/);
  assert.equal(page.url(), url);
  state.onAsk = undefined;
  const closed = page.waitForEvent('close');
  first.controller.abort();
  await closed;
  await first.finish();
  assert.equal(context.browser().isConnected(), false);
  const second = state.start();
  await second.run({url});
  assert.notEqual(context, state.context);
  const reopened = state.context;
  assert.equal(await reopened.pages()[0].evaluate(() => localStorage.getItem('test')), null);
  assert.match((await second.run({mode: 'forget'}))[0].text, /verworfen/);
  await second.run({url});
  assert.notEqual(state.context, reopened);
  assert.equal(await state.context.pages()[0].evaluate(() => localStorage.getItem('test')), null);
});

test('citations use the observed page and exclude URLs with a query', async t => {
  const state = await fixture(t);
  const {run} = state.start();
  await run({url: url + 'detail?identifier=1', mode: 'cite'});
  assert.equal(state.sources.size, 0);
  await run({url: url + 'detail', mode: 'cite'});
  assert.equal(state.sources.get(url + 'detail').url, url + 'detail');
});

test('find and paging preserve earlier targets, navigation grants expire at turn boundaries', async t => {
  const state = await fixture(t);
  state.approved = {approved:true,navigation:true};
  const first = state.start();
  await first.run({url});
  const match = await first.run({find:'Details'});
  const target = ref(match,'Details');
  assert.doesNotMatch(match.at(-1).text,/textbox/);
  await first.run({find:'Details',offset:9}); // Start inside the first matching label.
  await first.run({offset:12000});
  const detail = await first.run({actions:[{type:'click',ref:target}]});
  assert.match(detail.at(-1).text,/Test Sheet/);
  assert.equal(state.requests.length,1);
  await first.finish();
  state.approved = true;
  const second = state.start();
  const home = await second.run({url});
  await second.run({actions:[{type:'click',ref:ref(home,'Details')}]});
  assert.equal(state.requests.length,3);
  assert.match(state.requests.at(-1),/Details/);
});

test('card overlays keep real targets, context, numbered map, readable text and changes', async t => {
  const state = await fixture(t);
  const {run} = state.start();
  await run({url});
  const page = state.context.pages()[0];
  await page.setContent(`<nav>Navigation</nav><main>
    <div style="position:relative"><img alt="Skin">
      <div style="cursor:pointer;position:absolute;inset:0" onclick="document.querySelector('p').textContent='New description'"></div>
      <h2>Skin</h2><p>Old description</p></div>
    <form><label>Private field<input value="secret"></label></form></main>`);
  const result = await run({find:'clickable', around:2});
  const target = ref(result,'clickable');
  assert.match(result.at(-1).text,/clickable .*Skin/);
  assert.match(result.at(-1).text,/heading/);
  const map = await run({mode:'map'});
  assert.match(map[1].text,/1 .*clickable/);
  assert.equal(map.at(-1).type,'inputImage');
  const read = await run({mode:'reader'});
  assert.match(read[1].text,/Old description/);
  assert.doesNotMatch(read[1].text,/Navigation|secret|Private field/);
  await page.locator('h2').evaluate(el => el.textContent = 'New heading');
  const changed = await run({mode:'changes'});
  assert.match(changed[1].text,/New heading/);
  assert.doesNotMatch(changed[1].text,/paragraph/);
  state.onAsk = () => page.locator('h2').evaluate(el => el.textContent = 'Other heading');
  assert.match((await run({actions:[{type:'click',ref:target}]}))[0].text,/nicht bestätigt/);
  state.onAsk = undefined;
  const current = await run({});
  const after = await run({actions:[{type:'click',ref:ref(current,'clickable')}]});
  assert.match(after.at(-1).text,/New description/);
  assert.match(state.requests.at(-1),/Other heading/);
});

test('switching to a closed tab preserves the current document and its refs', async t => {
  const state = await fixture(t);
  const {run} = state.start();
  const home = await run({url});
  const detail = await run({mode:'newTab', ref:ref(home, 'Details')});
  const back = ref(detail, 'Return');
  const tabs = JSON.parse((await run({mode:'tabs'}))[0].text);
  const closed = tabs.find(tab => !tab.current);
  await state.context.pages()[0].close();
  const failed = await run({mode:'switch', tab:closed.tab});
  const result = await run({actions:[{type:'click', ref:back}]});
  assert.match(result.at(-1).text, /Query/);
  assert.match(failed[0].text, /Tab nicht verfügbar/);
});

test('tabs stay selected and history returns to the original document', async t => {
  const state = await fixture(t);
  const {run} = state.start();
  const home = await run({url});
  const link = await run({mode:'link',ref:ref(home,'Details')});
  assert.deepEqual(JSON.parse(link[1].text),{destination:url+'detail', visited:false});
  assert.equal(state.sources.size,0);
  const detail = await run({mode:'newTab',ref:ref(home,'Details')});
  assert.match(detail.at(-1).text,/Test Sheet/);
  const tabs = JSON.parse((await run({mode:'tabs'}))[0].text);
  assert.equal(tabs.length,2);
  const first = await run({mode:'switch',tab:tabs.find(x => !x.current).tab});
  assert.match(first.at(-1).text,/Query/);
  await run({actions:[{type:'click',ref:ref(first,'Details')}]});
  assert.match((await run({mode:'back'})).at(-1).text,/Query/);
  assert.match((await run({mode:'forward'})).at(-1).text,/Test Sheet/);
  assert.match((await run({mode:'scroll',pixels:200})).at(-1).text,/Test Sheet/);
});

test('public files require explicit approval, stay in scratch and support PDF continuation', async t => {
  let transfers = 0;
  let bytes;
  const state = await fixture(t, async () => {
    transfers++;
    return {mime:'application/pdf',bytes};
  });
  const file = url + 'lesson.pdf';
  const draft = state.start(true);
  await draft.run({mode:'download',url:file});
  await draft.finish();
  const {run} = state.start();
  await run({mode:'download',url:file+'?secret=1'});
  await run({mode:'download',url:'http://localhost/test'});
  assert.equal(transfers,0);
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent('<p style="break-after:page">First sheet</p><p>Second sheet</p>');
    bytes = await page.pdf();
  } finally { await browser.close(); }
  const doc = await run({mode:'pdf',url:file});
  assert.match(doc[1].text,/First sheet/);
  assert.equal(doc[2].type,'inputImage');
  assert.match((await run({mode:'pdf',page:2}))[1].text,/Second sheet/);
  assert.equal(transfers,1);
  const download = await run({mode:'download'});
  assert.match(JSON.parse(download[1].text).path,/\.pdf$/);
  assert.equal(state.requests.length,1);
  assert.equal(transfers,1);
  assert.equal(state.sources.size,0);
  const opaque = 'https://files.invalid/download/' + 'a'.repeat(50) + '==/sheet';
  await run({url});
  const page = state.context.pages()[0];
  await page.setContent('<a download href="' + opaque + '">Original</a>');
  const original = ref(await run({}),'Original');
  assert.equal((await run({mode:'pdf',url:opaque})).length,1);
  assert.equal(transfers,1);
  const inspected = await run({mode:'link',ref:original});
  assert.match(inspected[1].text,/pdf oder download/);
  assert.ok(!JSON.stringify(inspected).includes(opaque));
  const fromLink = await run({mode:'pdf',ref:original});
  assert.equal(transfers,2);
  assert.equal(JSON.parse(fromLink[1].text).source,url);
  assert.ok(!JSON.stringify(fromLink).includes(opaque));
  bytes = Buffer.from('<html>Wrong type</html>');
  assert.equal((await run({mode:'download',url:file})).length,1);
  state.approved = false;
  await run({mode:'download',url:file});
  assert.equal(transfers,3);
});

test('compact output keeps controls and full search still finds omitted text', async t => {
  const state = await fixture(t);
  const {run} = state.start();
  await run({url});
  await state.context.pages()[0].setContent('<main>' + '<p>Noise</p>'.repeat(260)
    + '<p>Needle</p>' + '<p>Tail</p>'.repeat(10) + '<button>Dismiss</button></main>');
  const compact = (await run({}))[1].text;
  assert.ok(compact.length <= 4800);
  assert.match(compact,/Dismiss/);
  assert.doesNotMatch(compact,/Needle/);
  assert.match((await run({find:'Needle'}))[1].text,/Needle/);
  assert.match((await run({full:true}))[1].text,/Needle/);
});

test('navigation grant reuses inspected links only in the same live document', async t => {
  const state = await fixture(t);
  state.approved = {approved:true,navigation:true};
  const {run} = state.start();
  const home = await run({url});
  await run({mode:'link',ref:ref(home,'Details')});
  const detail = await run({url:url+'detail'});
  assert.match(detail[1].text,/Test Sheet/);
  assert.equal(state.requests.length,1);
  await run({url:url+'detail'});
  assert.equal(state.requests.length,2);
});

test('a covered click requests no approval and does not invalidate the dialog controls', async t => {
  const state = await fixture(t);
  const {run} = state.start();
  await run({url});
  const page = state.context.pages()[0];
  await page.setContent('<button>Card</button><div style="position:fixed;inset:0"><button onclick="this.parentNode.remove()">Dismiss</button></div>');
  const snapshot = await run({});
  const click = label => ({type:'click',ref:ref(snapshot,label)});
  assert.match((await run({actions:[click('Card')]}))[0].text,/verdeckt/);
  assert.equal(state.requests.length,1);
  await run({actions:[click('Dismiss'),click('Card')]});
  assert.equal(state.requests.length,2);
  assert.equal(await page.getByText('Dismiss').count(),0);
});

async function researchGrant() {
  const grant = createAutomationGrants({approval:{confirm:async () => true},connectionId:randomUUID()});
  assert.equal(await grant.enable({kind:'search',action:randomUUID()}),true);
  return grant;
}

test('failed direct navigation leaves no error tab and a fresh open still works', async t => {
  const state = await fixture(t);
  const {run} = state.start(false, await researchGrant());
  state.failedURL = url + 'unreachable';
  await run({url:state.failedURL});
  assert.equal(state.context.pages().length, 0);
  const home = await run({url});
  assert.match(home.at(-1).text, /Query/);
  assert.equal(state.context.pages().length, 1);
});

test('five approved sites share one browser and all close when the turn ends', async t => {
  const state = await fixture(t);
  const turn = state.start();
  for (let i = 0; i < 5; i++) await turn.run({url: 'https://site' + i + '.invalid/'});
  const browser = state.context.browser();
  assert.equal(state.launches, 1);
  assert.equal(browser.contexts().length, 5);
  await turn.finish();
  assert.equal(browser.isConnected(), false);
});

test('a failed navigation leaves no browser after the turn', async t => {
  const state = await fixture(t);
  state.failedURL = url;
  const turn = state.start();
  await turn.run({url});
  const browser = state.context.browser();
  await turn.finish();
  assert.equal(browser.isConnected(), false);
});

test('aborting public and account browsing drains both even when finish is called again', async t => {
  const state = await fixture(t);
  const turn = state.start(false, await researchGrant());
  await turn.run({url, mode:'account'});
  const browser = state.context.browser();
  await turn.run({url});
  assert.equal(browser.contexts().length, 2);
  turn.controller.abort();
  await turn.finish();
  assert.equal(browser.isConnected(), false);
});

test('only an explicit handoff survives finish, until the teacher closes the last tab', {timeout: 15000}, async t => {
  const state = await fixture(t);
  const turn = state.start(false, await researchGrant());
  await turn.run({url, mode:'account'});
  await turn.run({url:'https://library.invalid/'});
  const manual = state.context;
  const browser = manual.browser();
  await turn.run({mode:'handoff'});
  await turn.finish();
  assert.deepEqual(browser.contexts(), [manual]);
  const extra = await manual.newPage();
  await extra.close();
  assert.equal(browser.isConnected(), true);
  const disconnected = new Promise(resolve => browser.once('disconnected', resolve));
  await manual.pages()[0].close();
  await disconnected;
});

test('remembered state reopens in a fresh browser after finish', async t => {
  const saved = new Map();
  const state = await fixture(t, undefined, {
    list: () => [...saved.keys()], read: origin => saved.get(origin),
    save: (origin, data) => saved.set(origin, data),
  });
  state.approved = {approved:true, remember:true};
  const first = state.start();
  await first.run({url});
  const browser = state.context.browser();
  await state.context.pages()[0].evaluate(() => localStorage.setItem('test','saved'));
  await first.finish();
  assert.equal(browser.isConnected(), false);
  const second = state.start();
  await second.run({url});
  assert.equal(await state.context.pages()[0].evaluate(() => localStorage.getItem('test')), 'saved');
  await second.finish();
});

test('parallel readers and approved sites share one browser with independent lifetimes', async t => {
  const state = await fixture(t);
  const grant = await researchGrant();
  const turn = state.start(false, grant);
  await turn.run({mode:'reader', urls:[url, 'https://library.invalid/']});
  assert.equal(state.launches, 1);
  assert.equal(state.context.browser().isConnected(), false);
  await turn.run({url, mode:'account'});
  const account = state.context;
  const browser = account.browser();
  await turn.run({url});
  assert.notEqual(state.context, account);
  assert.equal(state.context.browser(), browser);
  await turn.run({url:'https://library.invalid/'});
  assert.equal(browser.contexts().length, 3);
  await turn.finish();
  assert.equal(browser.isConnected(), false);
  assert.equal(state.launches, 2);
});

test('automatic search covers public research and downloads in draft, with fresh contexts and no credentials', async t => {
  const grant = await researchGrant();
  let reads = 0;
  const state = await fixture(t, async () => ({mime:'image/png',
    bytes:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAF/gL+X2NDWQAAAABJRU5ErkJggg==','base64')}),
    {list(){ reads++; return []; }});
  const first = state.start(true,grant);
  const home = await first.run({url});
  const initial = state.context;
  await initial.pages()[0].evaluate(() => localStorage.setItem('test','private'));
  const detail = await first.run({actions:[{type:'fill',ref:ref(home,'textbox'),value:'school'},
    {type:'click',ref:ref(home,'Details')}]});
  assert.match(detail[1].text,/Test Sheet/);
  const file = await first.run({mode:'download',ref:ref(detail,'File')});
  assert.match(file[1].text,/\.png/);
  assert.match((await first.run({mode:'back'}))[1].text,/Query/);
  await initial.pages()[0].setContent('<a href="https://library.invalid/book">Library</a>');
  const book = await first.run({actions:[{type:'click',ref:ref(await first.run({}),'Library')}]});
  assert.match(book[0].text,/library.invalid/);
  const protectedResult = await first.run({url:url+'login'});
  assert.doesNotMatch(JSON.stringify(protectedResult),/Private account|private-password/);
  assert.equal(state.requests.length,0);
  assert.equal(reads,0);
  await first.finish();
  assert.equal(initial.pages().length,0);
  const second = state.start(false,grant);
  await second.run({url});
  assert.equal(await state.context.pages()[0].evaluate(() => localStorage.getItem('test')),null);
  assert.equal(reads,0);
  await second.run({url,mode:'account'});
  assert.equal(reads,1);
  assert.equal(state.requests.length,1);
  await second.finish();
});

test('turning off research closes public pages, aborts transfers and restores approval', async t => {
  const grant = await researchGrant();
  const started = Promise.withResolvers();
  const state = await fixture(t, async (_, signal) => {
    started.resolve();
    return new Promise((resolve,reject) => signal.addEventListener('abort', () => reject(signal.reason), {once:true}));
  });
  const turn = state.start(false,grant);
  await turn.run({url});
  const closed = state.context.pages()[0].waitForEvent('close');
  const transfer = turn.run({mode:'download',url:url+'sheet.pdf'});
  await started.promise;
  grant.revoke('search');
  assert.equal((await transfer).length,1);
  await closed;
  assert.equal(state.requests.length,0);
  await turn.run({url});
  assert.equal(state.requests.length,1);
  await turn.finish();
});

test('parallel public reading needs automation and leaves active page references intact', async t => {
  const state = await fixture(t);
  const request = {mode:'reader', urls:[url + 'detail', url + 'other']};
  const manual = state.start();
  assert.match((await manual.run(request))[0].text, /automatische Websuche/);
  const grant = await researchGrant();
  const turn = state.start(false, grant);
  const home = await turn.run({url});
  const pages = await turn.run(request);
  assert.equal(pages.length, 4);
  for (const i of [1,3]) assert.match(pages[i].text, /Test Sheet/);
  assert.equal(state.requests.length, 0);
  assert.match((await turn.run({actions:[{type:'click',ref:ref(home,'Details')}]}))[1].text, /Test Sheet/);
  grant.revoke('search');
  assert.match((await turn.run(request))[0].text, /automatische Websuche/);
});

test('account research needs both grants and leaves unknown and sensitive actions gated', async t => {
  const state = await fixture(t);
  state.approved = {approved:true,navigation:true};
  const grant = await researchGrant();
  const turn = state.start(false, grant);
  await turn.run({mode:'account',url});
  const page = state.context.pages()[0];
  await page.setContent(`<input role="combobox" aria-label="Suchen">
    <dialog open><button>Schließen</button><button>Delete account</button></dialog>
    <aside id="cookie-notice"><button>Alle ablehnen</button></aside>
    <div aria-label="Filter"><select aria-label="Filter"><option>All</option><option>PDF</option></select></div>
    <button>Other</button><form method="post"><input type="search" aria-label="Search"></form>`);
  const refs = await turn.run({full:true});
  const search = ref(refs, 'Suchen');
  await turn.run({actions:[{type:'fill',ref:search,value:'biology'},{type:'enter',ref:search}]});
  assert.equal(await page.locator('input').first().inputValue(), 'biology');
  for (const name of ['Schließen','Alle ablehnen']) await turn.run({actions:[{type:'click',ref:ref(refs,name)}]});
  await turn.run({actions:[{type:'select',ref:ref(refs,'combobox "Filter"'),value:'PDF'}]});
  assert.equal(await page.locator('select').inputValue(), 'PDF');
  assert.equal(state.requests.length,1);
  state.approved = true;
  for (const name of ['Other','Delete account']) await turn.run({actions:[{type:'click',ref:ref(refs,name)}]});
  await turn.run({actions:[{type:'fill',ref:ref(refs,'searchbox'),value:'abc'}]});
  assert.equal(state.requests.length,4);
  grant.revoke('search');
  await turn.run({actions:[{type:'click',ref:ref(refs,'Schließen')}]});
  assert.equal(state.requests.length,5);
  await turn.finish();
  state.approved = true;
  const limited = state.start(false,await researchGrant());
  await limited.run({mode:'account',url});
  await state.context.pages()[0].setContent('<input type="search">');
  await limited.run({actions:[{type:'fill',ref:ref(await limited.run({}),'searchbox'),value:'test'}]});
  assert.equal(state.requests.length,7);
});

for (const batch of [false, true]) {
  test(`failed newTab navigation keeps the source selected and closes the failed tab (batch=${batch})`, async t => {
    const state = await fixture(t);
    state.approved = {approved:true,navigation:true};
    const {run} = state.start(false,await researchGrant());
    const home = await run({mode:'account',url});
    const open = {mode:'newTab',ref:ref(home,'Details')};
    state.failedURL = url + 'detail';
    const result = await run(batch ? {batch:[open]} : open);
    assert.match(result[0].text,batch ? /nicht verfügbar/ : /nicht im neuen Tab/);
    assert.equal(state.context.pages().length,1);
    assert.match((await run({mode:'link',ref:open.ref}))[1].text,/detail/);
  });
}

test('parallel tab reads preserve references across switches and reject stale or protected targets', async t => {
  const state = await fixture(t);
  state.approved = {approved:true,navigation:true};
  const {run} = state.start(false,await researchGrant());
  const home = await run({mode:'account',url});
  const open = {mode:'newTab',ref:ref(home,'Details'),waitFor:'Test Sheet'};
  const pages = await run({batch:[open,open]});
  assert.equal(pages.length,4);
  const tabs = JSON.parse((await run({mode:'tabs'}))[0].text);
  const current = tabs.find(tab => tab.current).tab;
  const found = JSON.parse((await run({mode:'tabs',find:['Query','Test Sheet']}))[0].text);
  assert.match(found.find(row => row.current).matches,/Query/);
  assert.equal(found.filter(row => row.matches.includes('Test Sheet')).length,2);
  assert.match((await run({mode:'tabs',find:['Query',{}]}))[0].text,/Ungültig/);
  const ids = pages.filter((_,i) => i % 2 === 0).map(row => Number(row.text.match(/^Tab (\d+)/)[1]));
  assert.equal(new Set([current,...ids]).size,3);
  assert.match((await run({tab:ids[1],find:'Test Sheet'}))[1].text,/Test Sheet/);
  assert.match((await run({batch:[{mode:'download',url}]}))[0].text,/Ungültig/);
  const shots = ids.map((tab,i) => ({mode:'screenshot',tab,ref:ref([pages[i*2+1]],'Test Sheet')}));
  assert.equal((await run({batch:shots})).filter(row => row.type === 'inputImage').length,2);
  await run({mode:'switch',tab:ids[1]});
  await run({mode:'switch',tab:current,find:'Query'});
  assert.match((await run({mode:'link',ref:open.ref}))[1].text,/detail/);
  const page = state.context.pages()[0];
  await page.evaluate(() => setTimeout(() => document.body.append('Ready now'), 120));
  assert.match((await run({waitFor:'Ready now',full:true}))[1].text,/Ready now/);
  await state.context.pages()[1].goto(url+'login');
  const batch = await run({batch:ids.map(tab => ({tab,mode:'read'}))});
  assert.doesNotMatch(JSON.stringify(batch), /Private account|private-password/);
  assert.match(JSON.stringify(batch), /nicht verfügbar/);
  assert.equal(state.requests.length,1);
});

test('account research combines allowed controls and verified links without extra prompts', async t => {
  const state = await fixture(t);
  state.approved = {approved:true,navigation:true};
  const turn = state.start(false, await researchGrant());
  await turn.run({mode:'account',url});
  state.approved = false;
  const page = state.context.pages()[0];
  await page.setContent(`<aside id="cookie-notice"><button>Ablehnen</button></aside>
    <input role="combobox" aria-label="Suchen"><a href="/detail">Details</a>
    <div aria-label="Filter"><select aria-label="Filter"><option>All</option><option>PDF</option></select></div>`);
  await page.evaluate(() => {
    document.querySelector('button').addEventListener('click', e => e.target.remove());
    document.querySelector('input').addEventListener('keydown', e => {
      if (e.key === 'Enter') document.body.dataset.query = e.target.value;
    });
  });
  const refs = await turn.run({full:true});
  const search = ref(refs,'Suchen');
  await turn.run({actions:[{type:'click',ref:ref(refs,'Ablehnen')},
    {type:'fill',ref:search,value:'Nervensystem'},{type:'enter',ref:search}]});
  assert.equal(state.requests.length,1);
  assert.equal(await page.locator('button').count(),0);
  assert.equal(await page.locator('body').getAttribute('data-query'),'Nervensystem');
  await turn.run({actions:[{type:'select',ref:ref(refs,'combobox "Filter"'),value:'PDF'},
    {type:'click',ref:ref(refs,'Details')}]});
  assert.equal(state.requests.length,1);
  assert.equal(page.url(),url + 'detail');
});

test('one unknown action prompts for the entire account request before edits', async t => {
  const state = await fixture(t);
  state.approved = {approved:true,navigation:true};
  const turn = state.start(false, await researchGrant());
  await turn.run({mode:'account',url});
  const page = state.context.pages()[0];
  await page.setContent('<input type="search"><button>Save</button>');
  const refs = await turn.run({full:true});
  let observed;
  state.onAsk = async () => { observed = await page.locator('input').inputValue(); };
  state.approved = false;
  await turn.run({actions:[{type:'fill',ref:ref(refs,'searchbox'),value:'biology'},
    {type:'click',ref:ref(refs,'Save')}]});
  assert.equal(state.requests.length,2);
  assert.equal(observed,'');
});

test('account research rechecks the form after an earlier action changes it', async t => {
  const state = await fixture(t);
  state.approved = {approved:true,navigation:true};
  const turn = state.start(false, await researchGrant());
  await turn.run({mode:'account',url});
  const page = state.context.pages()[0];
  await page.setContent('<aside id="cookie-notice"><button>Ablehnen</button></aside><form><input type="search"></form>');
  await page.evaluate(() => document.querySelector('button').addEventListener('click', () => {
    document.querySelector('form').method = 'post';
  }));
  const refs = await turn.run({full:true});
  await turn.run({actions:[{type:'click',ref:ref(refs,'Ablehnen')},
    {type:'fill',ref:ref(refs,'searchbox'),value:'biology'}]});
  assert.equal(state.requests.length,1);
  assert.equal(await page.locator('form').getAttribute('method'),'post');
  assert.equal(await page.locator('input').inputValue(),'');
});

test('automatic research downloads MP3, WAV and Ogg audio, rejecting mismatched MIME and video', async t => {
  const ogg = packet => {
    const header = Buffer.alloc(28);
    header.write('OggS');
    header[5] = 2;
    header[26] = 1;
    header[27] = packet.length;
    return Buffer.concat([header, Buffer.from(packet)]);
  };
  const mp3 = Buffer.from('fffb9064', 'hex');
  const wav = Buffer.alloc(46);
  wav.write('RIFF');
  wav.write('WAVE', 8);
  let file;
  const state = await fixture(t, async () => file);
  const turn = state.start(false, await researchGrant());
  const download = (mime, bytes) => {
    file = {mime, bytes};
    return turn.run({mode:'download',url:url+'recording'});
  };
  for (const [mime, bytes, extension] of [
    ['audio/mpeg', mp3, 'mp3'], ['audio/mp3', Buffer.from('ID3\x04\0\0\0\0\0\0'), 'mp3'],
    ['audio/wav', wav, 'wav'], ['audio/x-wav', wav, 'wav'],
    ['application/ogg', ogg('\x01vorbis'), 'ogg'], ['audio/ogg', ogg('OpusHead'), 'ogg'],
  ]) {
    const result = await download(mime, bytes);
    const saved = JSON.parse(result[1].text);
    assert.ok(saved.path.endsWith('.' + extension));
    assert.equal(saved.size, bytes.length);
    assert.equal(saved.source, url+'recording');
  }
  for (const [mime, bytes] of [
    ['application/ogg', ogg('\x80theora')], ['audio/ogg', mp3], ['audio/wav', Buffer.from('RIFFxxxxWEBP'.padEnd(50))],
    ['audio/mpeg', Buffer.from('<html>')], ['application/octet-stream', mp3],
  ]) assert.match((await download(mime, bytes))[0].text, /nicht verfügbar/);
  assert.deepEqual(state.requests, []);
});

test('audio links lose only tracking tags before approval and public transfer', async t => {
  const transfers = [];
  const state = await fixture(t, async target => {
    transfers.push(target.href);
    return {mime:'audio/mpeg', bytes:Buffer.from('fffb9064', 'hex')};
  });
  const {run} = state.start();
  const file = 'https://files.invalid/song.mp3';
  const tagged = file + '?utm_source=library&utm_campaign=index&utm_content=original';
  await run({url});
  await state.context.pages()[0].setContent('<a href="' + tagged + '">Song</a>');
  const song = ref(await run({}), 'Song');
  const result = await run({mode:'download', ref:song});
  assert.equal(JSON.parse(result[1].text).source, file);
  assert.equal(state.requests.length, 2);
  assert.ok(state.requests[1].includes(file));
  assert.ok(!state.requests[1].includes('utm_'));
  for (const suffix of ['&key=secret', '&utm_token=private', '#fragment']) {
    await run({mode:'download', url:tagged + suffix});
  }
  assert.deepEqual(transfers, [file]);
  assert.equal(state.requests.length, 2);
});

test('downloadClick captures only a requested browser file and cites the page, not a blob', async t => {
  const state = await fixture(t);
  const {run} = state.start(false, await researchGrant());
  await run({url});
  const page = state.context.pages()[0];
  await page.setContent(`<button onclick="save('track.mp3','ID3test')">Free download</button>
    <button onclick="save('fake.mp3','&lt;html&gt;')">Download fake</button>
    <button onclick="save('bad.exe','ID3test')">Download executable</button>
    <button onclick="document.title='wrong'">Delete download</button>
    <script>
      function save(name, value) {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([value], {type:'audio/mpeg'}));
        a.download = name;
        a.click();
      }
    </script>`);
  const result = await run({});
  const click = label => run({mode:'downloadClick',ref:ref(result,label)});
  const saved = await click('Free download');
  assert.equal(saved.length,2,JSON.stringify(saved));
  assert.equal(JSON.parse(saved[1].text).source,url);
  assert.match(saved[1].text,/material-preview-.*\.mp3/);
  for (const name of ['Download fake','Download executable','Delete download']) {
    assert.equal((await click(name)).length,1);
  }
  assert.notEqual(await page.title(),'wrong');
  assert.deepEqual(state.requests,[]);
});

test('downloadClick checks account consent and revalidates the visible control before clicking', async t => {
  const state = await fixture(t);
  const {run} = state.start(false, await researchGrant());
  await run({mode:'account',url});
  const page = state.context.pages()[0];
  await page.setContent('<button onclick="document.title=1">Download</button>');
  const button = ref(await run({}), 'Download');
  state.onAsk = () => page.locator('button').evaluate(el => {el.textContent = 'Changed';});
  await run({mode:'downloadClick',ref:button});
  assert.match(state.requests.at(-1), /Downloadkontingent/);
  assert.notEqual(await page.title(),'1');
});

test('revoking automatic search cancels a pending download click', async t => {
  const state = await fixture(t);
  const grant = await researchGrant();
  const {run} = state.start(false, grant);
  await run({url});
  const page = state.context.pages()[0];
  await page.setContent('<button onclick="document.title=1">Download</button>');
  const pending = run({mode:'downloadClick',ref:ref(await run({}), 'Download')});
  await page.waitForFunction(() => document.title === '1', null, {timeout:3000});
  grant.revoke('search');
  assert.equal((await pending).length, 1);
  assert.deepEqual(state.requests, []);
});

test('a session download uses the approved button and keeps temporary addresses and filenames private', async t => {
  const state = await fixture(t);
  const {run} = state.start(false, await researchGrant());
  await run({mode:'account',url});
  const page = state.context.pages()[0];
  await page.route('**/export?*', route => route.fulfill({
    headers:{'Content-Disposition':'attachment; filename="private-lesson.pdf"'},
    contentType:'application/pdf', body:'%PDF-1.7\n%%EOF',
  }));
  await page.setContent('<button onclick="location.href=\'/export?token=private-value\'">Download PDF</button>');
  const button = ref(await run({}), 'Download PDF');
  const result = await run({mode:'downloadClick',ref:button});
  assert.equal(state.requests.length,2);
  assert.match(state.requests[1],/Downloadkontingent/);
  const saved = JSON.parse(result[1].text);
  assert.equal(saved.source,url);
  assert.match(saved.path,/\.pdf$/);
  assert.doesNotMatch(JSON.stringify(result),/private-value|private-lesson/);
});

test('downloadClick receives a public file from another host without changing the source tab', async t => {
  const transfers = [];
  const state = await fixture(t, async target => {
    transfers.push(target.href);
    return {mime:'audio/mpeg',bytes:Buffer.from('fffb9064','hex')};
  });
  const {run} = state.start(false, await researchGrant());
  await run({url});
  const page = state.context.pages()[0];
  await page.unroute('**/*');
  await page.setContent(`<button onclick="location.href='https://files.invalid/sound.mp3?utm_source=school'">Download sound</button>`);
  const result = await run({mode:'downloadClick',ref:ref(await run({}),'Download sound')});
  assert.equal(page.url(),url);
  assert.deepEqual(transfers,['https://files.invalid/sound.mp3']);
  const file = JSON.parse(result[1].text);
  assert.equal(file.source,url);
  assert.match(file.path,/\.mp3$/);
  assert.doesNotMatch(JSON.stringify(result),/files\.invalid/);
  assert.deepEqual(state.requests,[]);
});

test('external button never opens HTML or passes signed query parameters to public retrieval', async t => {
  const transfers = [];
  const state = await fixture(t, async target => {
    transfers.push(target.href);
    return {mime:'text/html',bytes:Buffer.from('<html>')};
  });
  const {run} = state.start(false, await researchGrant());
  await run({url});
  const page = state.context.pages()[0];
  await page.unroute('**/*');
  for (const address of ['https://files.invalid/song?token=private','https://files.invalid/page']) {
    await page.setContent(`<button onclick="this.textContent='Hinweis anzeigen';location.href='${address}'">Download</button>`);
    const result = await run({mode:'downloadClick',ref:ref(await run({}),'Download')});
    assert.match(result[0].text,address.includes('?') ? /Parameter/ : /Externer Dateiserver/);
    assert.match(result.at(-1).text,/Hinweis anzeigen/);
    assert.doesNotMatch(result[0].text,/private/);
    assert.equal(page.url(),url);
  }
  assert.deepEqual(transfers,['https://files.invalid/page']);
});

test('temporary verification pauses control and resumes on the same tab with fresh references', async t => {
  const state = await fixture(t);
  const {run} = state.start(false, await researchGrant());
  const home = await run({url});
  const tab = state.context.pages()[0];
  let parallel;
  state.onAsk = async () => {
    parallel = run({});
    await tab.setContent('<button>Continue lesson</button>');
  };
  const result = await run({mode:'verify'});
  assert.match((await parallel).at(-1).text,/Continue lesson/);
  assert.match(result.at(-1).text,/Continue lesson/);
  assert.equal(state.context.pages()[0],tab);
  assert.match((await run({mode:'link',ref:ref(home,'Details')}))[0].text,/veraltet/);
  assert.equal(state.requests.length,1);
});

test('manual download waits for the teacher and keeps the file and refreshed tab', async t => {
  const state = await fixture(t);
  const {run} = state.start(false, await researchGrant());
  await run({url});
  const tab = state.context.pages()[0];
  state.onAsk = async () => {
    const started = tab.waitForEvent('download',{timeout:3000});
    await tab.evaluate(() => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob(['ID3test'],{type:'audio/mpeg'}));
      a.download = 'sample.mp3';
      a.click();
    });
    await started;
    await tab.setContent('<h1>Verified</h1>');
  };
  const result = await run({mode:'verifyDownload'});
  assert.match(result[1].text,/material-preview-.*\.mp3/);
  assert.match(result.at(-1).text,/Verified/);
  assert.equal(state.requests.length,1);
});

test('manual verification never exposes protected content or resumes after a refusal', async t => {
  const state = await fixture(t);
  const {run} = state.start(false, await researchGrant());
  await run({url});
  state.onAsk = () => state.context.pages()[0].setContent('<input type=password><p>secret</p>');
  const response = await run({mode:'verify'});
  assert.match(response[0].text,/geschützt/);
  assert.doesNotMatch(JSON.stringify(response),/secret/);
  state.onAsk = undefined;
  state.approved = false;
  await run({url});
  assert.match((await run({mode:'verify'}))[0].text,/Abgelehnt/);
  assert.match((await run({}))[0].text,/Abgelehnt/);
});

test('returning without a download reports no file and never clicks the button', async t => {
  const state = await fixture(t);
  const {run} = state.start(false, await researchGrant());
  await run({url});
  const tab = state.context.pages()[0];
  await tab.setContent('<button onclick="document.title=1">Download</button>');
  const response = await run({mode:'verifyDownload'});
  assert.match(response[1].text,/Keine Datei/);
  assert.match(response.at(-1).text,/Download/);
  assert.notEqual(await tab.title(),'1');
  assert.equal(state.requests.length,1);
});

test('closing the verification tab dismisses the live request and rejects a late response', {timeout:8000}, async t => {
  const state = await fixture(t);
  const turn = createLiveTurn('chat', 'check', []);
  const {run} = state.start(false, await researchGrant(), turn);
  await run({url});
  const pending = run({mode:'verifyDownload'});
  // Stop polling when the test times out, even if verification never opens.
  while (!turn.snapshot('chat').pending) await delay(10, undefined, {signal: t.signal});
  const request = turn.snapshot('chat').pending;
  assert.equal(request.website.kind, 'verifyDownload');
  await state.context.pages()[0].close();
  assert.match((await pending)[0].text,/Abgelehnt/);
  assert.equal(turn.snapshot('chat').pending, undefined);
  assert.equal(turn.answer(request.id, true), false);
});

test('reading and saving the same tracked PDF link uses the originally approved bytes', async t => {
  const transfers = [];
  const file = url + 'lesson.pdf';
  const state = await fixture(t, async target => {
    transfers.push(target.href);
    return {mime:'application/pdf', bytes:await readFile('scripts/fixtures/agent-media/two-pages.pdf')};
  });
  const {run} = state.start();
  await run({url});
  await state.context.pages()[0].setContent('<a href="' + file + '?utm_source=school">Worksheet</a>');
  const worksheet = ref(await run({}), 'Worksheet');
  const first = await run({mode:'pdf',ref:worksheet});
  assert.equal(JSON.parse(first[1].text).source, file);
  const saved = await run({mode:'download',ref:worksheet});
  assert.equal(JSON.parse(saved[1].text).source, file);
  const blocked = await run({mode:'download',url:file + '?version=2'});
  assert.equal(blocked.length, 1);
  assert.deepEqual(transfers, [file]);
  assert.equal(state.requests.length, 2); // One page approval and one file approval.
});
