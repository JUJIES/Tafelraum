import {createHash, randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {test} from 'node:test';
import {createSearchTurn} from './search-turn.mjs';
import {createLiveTurn} from './live-turn.mjs';
import {createAutomationGrants} from './automation-grants.mjs';
import {withStudioTools} from './studio.mjs';

const query = 'Wie lange dauert ein Mondphasenzyklus?';
const url = 'https://science.example.org/moon';
function nativeSearch(onTurn) {
  const model = 'gpt-6.2-sol';
  return {model, openIsolated(signal) {
    const events = new EventEmitter();
    const cwd = '/empty';
    return {events, cwd, close() {}, async request(method, params) {
      if (method === 'thread/start') return {model, modelProvider: 'openai', cwd, instructionSources: [],
        thread: {id: 'web', ephemeral: true}, activePermissionProfile: {id: 'tafelraum_search'},
        sandbox: {type: 'readOnly', networkAccess: false}};
      onTurn(params, signal);
      const threadId = params.threadId;
      const turnId = 'question';
      const items = [{type: 'webSearch', action: {type: 'search'}, results: [{type: 'text_result', title: 'Mondphasen', url}]},
        {type: 'agentMessage', text: JSON.stringify({answer: 'Rund 29,5 Tage.', urls: [url]})}];
      for (const item of items) events.emit('rpc:item/completed', {threadId, turnId, item});
      events.emit('rpc:turn/completed', {threadId, turn: {id: turnId, status: 'completed'}});
      return {turn: {id: turnId}};
    }};
  }};
}

function fixture(automation, searchFailure) {
  let access = true;
  const liveTurn = createLiveTurn('test', 'privater Kontext', ['private Datei']);
  const sent = [];
  const action = randomUUID();
  let digest;
  const approval = {confirm: (id, hash, signal, protocol) =>
    id === action && hash === digest && !signal.aborted && protocol === 'search-v1'};
  const web = createSearchTurn({liveTurn, approval, automation, checkAccess: () => access,
    chatgpt: nativeSearch(params => {
      sent.push(params);
      if (searchFailure) throw Error(searchFailure);
    })});
  const author = withStudioTools({}, {}, {}, '.', undefined, {liveTurn, searchWeb: web.search, checkAccess: () => access});
  const call = (args = {query}) => author.call('search_web', args, liveTurn.signal);
  async function consent(answer) {
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(liveTurn.snapshot('other').pending, undefined);
    const {pending} = liveTurn.snapshot('test');
    assert.equal(pending.search.query, query);
    digest = createHash('sha256').update(JSON.stringify(['search-v1', liveTurn.id, pending.search])).digest('hex');
    assert.equal(liveTurn.answer(pending.id, answer === 'gesture' ? {searchAction: action} : answer), true);
  }
  return {web, sent, call, consent, author, liveTurn, revoke() {access = false;}};
}

test('approved question returns sources to the same turn without transcript or attachment', async () => {
  const {call, consent, sent, web, author} = fixture();
  const response = call();
  await consent('gesture');
  assert.equal(JSON.parse((await response)[0].text).sources[0].url, url);
  assert.deepEqual(sent[0].input, [{type: 'text', text: query}]);
  assert.doesNotMatch(JSON.stringify(sent), /private/);
  assert.equal(web.sources.get(url).title, 'Mondphasen');
  assert.deepEqual(author.toolCalls[0].args, {});
  await assert.rejects(call(), /vorhandene Ergebnis/);
  assert.equal(sent.length, 1);
});
test('refusal, forged answer, extra fields and revoked permission prevent search dispatch', async () => {
  for (const answer of [false, {approved:true}, true, {searchAction:randomUUID()}, 'gesture']) {
    const {call, sent, consent, revoke} = fixture();
    await assert.rejects(call({query, extra: 'ignored?'}));
    const rejected = assert.rejects(call());
    await consent(answer);
    if (answer === 'gesture') revoke();
    await rejected;
    if (answer !== 'gesture') await assert.rejects(call(), /nicht freigegeben/);
    assert.equal(sent.length, 0);
  }
});

test('automatic search stays on across conversations without a quota and sends only the public query', async () => {
  const automation = createAutomationGrants({connectionId: 'session',
    approval: {confirm: (_, __, ___, protocol) => protocol === 'search-v1'}});
  await automation.enable({kind: 'search', action: randomUUID()});
  const first = fixture(automation);
  await first.call();
  assert.equal(first.liveTurn.snapshot(first.liveTurn.conversationId).pending, undefined);
  assert.doesNotMatch(JSON.stringify(first.sent), /privater Kontext|private Datei/);
  assert.deepEqual(first.sent[0].input, [{type: 'text', text: query}]);
  const second = fixture(automation);
  for (let i = 1; i <= 16; i++) await second.call({query: 'Öffentliche Frage Nummer ' + i});
  await second.call();
  assert.equal(second.sent.length, 17);
  assert.equal(second.liveTurn.snapshot(second.liveTurn.conversationId).pending, undefined);
  assert.equal(automation.status().media.enabled, false);
});

test('a failed search does not turn off automatic search but revocation restores individual approval', async () => {
  const automation = createAutomationGrants({connectionId: 'session', approval: {confirm: () => true}});
  await automation.enable({kind: 'search', action: randomUUID()});
  const first = fixture(automation, 'unavailable');
  await assert.rejects(first.call(), /Recherche-Dienst/);
  const second = fixture(automation);
  await second.call({query: 'Neue Frage'});
  assert.equal(second.sent.length, 1);
  assert.deepEqual(automation.status().search, {enabled: true});
  automation.revoke('search');
  const manual = second.call();
  await second.consent('gesture');
  await manual;
  assert.equal(second.sent.length, 2);
});

test('cancelling an individual search releases its approval slot without ending the conversation', async () => {
  const {web, sent, liveTurn} = fixture();
  const request = new AbortController();
  const cancelled = assert.rejects(web.search({query}, request.signal), /nicht freigegeben/);
  await new Promise(resolve => setImmediate(resolve));
  const {pending} = liveTurn.snapshot('test');
  assert.equal(pending.search.query, query);
  request.abort();
  assert.equal(liveTurn.answer(pending.id, {searchAction: randomUUID()}), false);
  await cancelled;
  assert.equal(sent.length, 0);
  assert.equal(web.sources.size, 0);
  assert.equal(liveTurn.signal.aborted, false);
  assert.equal(liveTurn.snapshot('test').pending, undefined);
});

test('turning off automatic web search aborts a dispatched request', async () => {
  const automation = createAutomationGrants({connectionId: 'session', approval: {confirm: () => true}});
  assert.equal(await automation.enable({kind: 'search', action: randomUUID()}), true);
  const liveTurn = createLiveTurn('test', 'search', []);
  let observeSend;
  const sent = new Promise(resolve => { observeSend = resolve; });
  const web = createSearchTurn({automation, liveTurn, checkAccess: () => true,
    chatgpt: nativeSearch((_, signal) => observeSend(signal))});
  const result = assert.rejects(web.search({query}, liveTurn.signal), {code: 'search_aborted'});
  const request = await sent;
  automation.revoke('search');
  assert.equal(request.aborted, true);
  await result;
  assert.equal(web.sources.size, 0);
});

test('failed manual search does not claim a result or dispatch twice', async () => {
  const {call, consent, sent} = fixture(undefined, 'offline');
  const failure = assert.rejects(call());
  await consent('gesture');
  await failure;
  await assert.rejects(call(), /kein bestätigtes Ergebnis/);
  assert.equal(sent.length, 1);
});
