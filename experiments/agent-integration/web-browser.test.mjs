import test from 'node:test';
import {randomUUID} from 'node:crypto';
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
  const service = createWebBrowser(async () => {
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
  state.start = (draft = false, automation) => {
    const controller = new AbortController();
    const liveTurn = {signal: controller.signal, async ask({text}) {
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
  const second = state.start();
  await second.run({url});
  assert.equal(context, state.context);
  assert.equal(await context.pages()[0].evaluate(() => localStorage.getItem('test')), 'present');
  assert.match((await second.run({mode: 'forget'}))[0].text, /verworfen/);
  await second.run({url});
  assert.notEqual(state.context, context);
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
