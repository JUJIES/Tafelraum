import test from 'node:test';
import assert from 'node:assert/strict';
import {PassThrough} from 'node:stream';
import {mkdtemp, readFile, realpath, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {webURL} from './browser-network.mjs';
import {createTeacherApprovalPipe} from '../../prototypes/surface-shell-a-b/ai-settings-extension.mjs';
import {chromium} from '../../prototypes/surface-shell-a-b/node_modules/playwright/index.mjs';
import {websiteStore} from './website-store.mjs';
import {createWebBrowser} from './web-browser.mjs';
import {pageSource} from './website-page.mjs';

const origin = 'https://school.invalid';
const scope = 'a'.repeat(64);

test('the site key uses a dedicated reply and never crosses media or search responses', async t => {
  const input = new PassThrough();
  const output = new PassThrough();
  const pipe = createTeacherApprovalPipe(input, output);
  t.after(() => pipe.close());
  const pending = pipe.website(scope, 'school.invalid', 'key');
  const request = output.read().toString().trim();
  const id = request.split(' ')[1];
  assert.equal(request, 'TAFELRAUM_AI_CHECK ' + id + ' ' + scope + ' school.invalid key website-v1');
  input.write('TAFELRAUM_AI_REPLY ' + id + ' yes\n');
  const key = randomBytes(32);
  input.write('TAFELRAUM_SITE_REPLY ' + id + ' ' + key.toString('base64') + '\n');
  assert.deepEqual(await pending, key);
  assert.equal(pipe.website(scope,'school.invalid\n','key'), undefined);
});

async function fixture(t) {
  const root = await mkdtemp(join(await realpath(tmpdir()), 'site-store-'));
  t.after(() => rm(root, {force:true,recursive:true}));
  const keys = new Map(), calls = [];
  const native = {async website(user, host, operation) {
    calls.push(operation);
    if (operation === 'key') {
      if (!keys.has(user + host)) keys.set(user + host, randomBytes(32));
      return Buffer.from(keys.get(user + host));
    }
    if (operation === 'erase') keys.delete(user + host);
    if (operation === 'read') return Buffer.from(JSON.stringify(['sample','synthetic-password']));
    return Buffer.of(1);
  }};
  return {root, calls, native, store: websiteStore(root,scope,native)};
}

test('encrypted state survives reopening, is bound to the account and host and detects tampering', async t => {
  const {root, native, store} = await fixture(t);
  const state = {state: {cookies: [{value:'private-session'}]}};
  await store.save(origin,state);
  const file = join(root,'websites',scope,'school.invalid.bin');
  const bytes = await readFile(file);
  assert.ok(!bytes.includes('private-session'));
  assert.deepEqual(await websiteStore(root,scope,native).read(origin),state);
  assert.deepEqual(await websiteStore(root,'b'.repeat(64),native).list(),[]);
  await writeFile(join(root,'websites',scope,'other.invalid.bin'),bytes);
  await assert.rejects(store.read('https://other.invalid'));
  bytes[31] ^= 1;
  await writeFile(file,bytes);
  await assert.rejects(store.read(origin));
  await store.forget(origin);
  assert.deepEqual(await store.read(origin),{});
  await assert.rejects(store.save('https://unrelated.invalid/../../path',state));
});

test('same document links drop query state, sensitive paths and foreign canonicals stay out', async () => {
  const page = {locator: () => ({first:()=>({evaluateAll:async()=> 'https://other.invalid/link'})})};
  assert.equal(await pageSource(page,webURL(origin+'/document/123?view=1#slide')),origin+'/document/123');
  for(const path of ['/document/123?token=test','/document/123?signature=q','/reset/abc','/search?q=abc']) {
    assert.equal(await pageSource(page,webURL(origin+path)),undefined);
  }
});

test('a saved form logs in once after a browser restart with no credential in tool output', async t => {
  const {store,calls} = await fixture(t);
  let page;
  const launch = async () => {
    const browser = await chromium.launch();
    const create = browser.newContext.bind(browser);
    browser.newContext = async options => {
      const context = await create(options);
      const open = context.newPage.bind(context);
      context.newPage = async () => {
        page = await open();
        await page.route('**/*', route => route.fulfill({contentType:'text/html',body:
          route.request().method()==='POST' ? '<h1>Signed in</h1>' :
            '<form method="post" action="/home"><input name="user"><input type="password" name="p"><button type="submit">Sign in</button></form>'}));
        return page;
      };
      return context;
    };
    return browser;
  };
  for (const first of [true,false]) {
    const service = createWebBrowser(launch,store);
    let prompts = 0;
    const signal = new AbortController().signal;
    const turn = service.turn({checkAccess:()=>true,liveTurn:{signal,async ask({website}){
      if (website.kind === 'open') return true;
      prompts++;
      assert.equal(website.password,true);
      if (!first) return false;
      await page.getByRole('button').click();
      return {approved:true,password:true};
    }}});
    try {
      const response = await turn.run({url:origin+'/'},signal);
      assert.match(JSON.stringify(response),/Signed in/);
      assert.doesNotMatch(JSON.stringify(response),/synthetic-password/);
      assert.equal(prompts,first?1:0);
    } finally { await turn.finish();await service.close(); }
  }
  assert.equal(calls.filter(action=>action==='read').length,1);
  assert.equal((await store.read(origin)).state,undefined);
});
