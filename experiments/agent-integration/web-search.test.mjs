import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {test} from 'node:test';
import {searchWeb, validWebQuery, webSearchTool} from './web-search.mjs';

const query = '  Wann fand die erste Mondlandung statt?  ';
const model = 'gpt-6.3-astra';
const url = 'https://science.example.org/Apollo?q=a%2FB&lang=de#timeline';
const answer = 'Apollo 11 landete am 20. Juli 1969.';
const source = {type: 'text_result', title: 'Apollo 11', url};
const searched = {type: 'webSearch', action: {type: 'search'}, results: [source]};
const message = (urls = [url], text = answer) => ({
  type: 'agentMessage', phase: 'final_answer', text: JSON.stringify({answer: text, urls}),
});

function fixture({model: selected = model, started = {}, items = [searched, message()], status = 'completed', onTurn} = {}) {
  const events = new EventEmitter();
  const threadId = 'search';
  const turnId = 'turn';
  const calls = [];
  let closed = 0;
  let aborted = false;
  const chatgpt = {model: selected, async openIsolated(signal) {
    return {
      events, cwd: '/empty', close() { closed++; aborted = signal.aborted; },
      async request(method, params) {
        calls.push({method, params});
        if (method === 'thread/start') {
          return {model: selected, modelProvider: 'openai', cwd: '/empty', instructionSources: [],
            thread: {id: threadId, ephemeral: true}, activePermissionProfile: {id: 'tafelraum_search'},
            sandbox: {type: 'readOnly', networkAccess: false}, ...started};
        }
        if (onTurn) onTurn({events, signal});
        else {
          // A fast server can send notifications before turn/start resolves.
          for (const item of items) events.emit('rpc:item/completed', {threadId, turnId, item});
          events.emit('rpc:turn/completed', {threadId, turn: {id: turnId, status}});
        }
        return {turn: {id: turnId}};
      },
    };
  }};
  return {calls, events, get closed() { return closed; }, get aborted() { return aborted; },
    run: options => searchWeb({query, chatgpt, checkAccess: () => true, ...options})};
}

test('sends only the approved query to an isolated live search and uses exact native result URLs', async () => {
  const f = fixture({items: [{...searched, results: [{...source, title: '  Apollo\n11 '}, source]},
    {...message(), phase: 'commentary', text: 'Ich suche…'}, message([url, url])]});
  assert.deepEqual(await f.run(), {answer, sources: [{url, title: 'Apollo 11'}]});
  assert.deepEqual(f.calls.map(call => call.method), ['thread/start', 'turn/start']);
  const [thread, turn] = f.calls.map(call => call.params);
  assert.equal(thread.cwd, '/empty');
  assert.equal(thread.model, model);
  assert.equal(thread.ephemeral, true);
  assert.equal(thread.permissions, 'tafelraum_search');
  assert.equal(thread.config.web_search, 'live');
  assert.equal(thread.useSearchMcp, false);
  assert.deepEqual(thread.dynamicTools, []);
  for (const disabled of ['shell_tool', 'image_generation', 'view_image', 'apps', 'plugins', 'memories']) {
    assert.equal(thread.config.features[disabled], false);
  }
  assert.match(thread.developerInstructions, /Primärquellen/);
  assert.deepEqual(turn.input, [{type: 'text', text: query}]);
  assert.deepEqual(turn.outputSchema.required, ['answer', 'urls']);
  assert.equal(f.closed, 1);
  assert.deepEqual(f.events.eventNames(), []);
  assert.equal(webSearchTool.name, 'search_web');
  assert.deepEqual(webSearchTool.inputSchema.required, ['query']);
  assert.equal(webSearchTool.inputSchema.additionalProperties, false);
});

test('denial, cancellation and revoked rights block dispatch or discard results', async () => {
  const f = fixture();
  assert.equal(validWebQuery(query), true);
  assert.equal(validWebQuery('a'.repeat(401)), true);
  for (const invalid of [undefined, ' ', 'a\nb', 'a\u200bb', '\ud800']) {
    assert.equal(validWebQuery(invalid), false);
    await assert.rejects(f.run({query: invalid}), {code: 'invalid_query'});
  }
  await assert.rejects(f.run({checkAccess: () => false}), {code: 'access_denied'});
  await assert.rejects(f.run({signal: AbortSignal.abort(new Error('private reason'))}), {code: 'search_aborted'});
  await assert.rejects(f.run({chatgpt: {model}}), {code: 'missing_grant'});
  assert.equal(f.calls.length, 0);
  let rightsChecks = 0;
  await assert.rejects(f.run({checkAccess: () => ++rightsChecks === 1}), {code: 'access_denied'});
  assert.equal(f.calls.length, 1);
  assert.equal(f.closed, 1);
  rightsChecks = 0;
  await assert.rejects(f.run({checkAccess: () => ++rightsChecks < 3}), {code: 'access_denied'});
  assert.equal(f.closed, 2);
});

test('an unexpected provider, model, unsafe sandbox or injected instructions cannot receive a query', async () => {
  for (const started of [{model: 'other'}, {modelProvider: 'other'}, {cwd: '/private'},
    {activePermissionProfile: null}, {sandbox: {type: 'readOnly', networkAccess: true}},
    {sandbox: {type: 'workspaceWrite', networkAccess: false}}, {instructionSources: ['AGENTS.md']},
    {thread: {id: 'search', ephemeral: false}}]) {
    const f = fixture({started});
    await assert.rejects(f.run(), {code: 'unsafe_thread'});
    assert.equal(f.calls.length, 1);
    assert.equal(f.closed, 1);
  }
});

test('requires a completed search with results from this thread and turn, rejects fabricated or unsafe citations', async () => {
  for (const bad of ['http://invalid.example/', 'https://user:secret@example.org/', 'https://@example.org/',
    'https:///extra.example/', 'https://invalid.example/\nabc']) {
    const items = [{...searched, results: [{...source, url: bad}]}, message([bad])];
    await assert.rejects(fixture({items}).run(), {code: 'search_not_confirmed'});
  }
  for (const items of [[message()], [searched], [searched, message([url, 'https://unverified.example/'])],
    [{...searched, action: {type: 'openPage'}}, message()], [searched, {type: 'agentMessage', text: 'invalid'}],
    [searched, {...message(), phase: 'commentary'}], [searched, message([], '')]]) {
    await assert.rejects(fixture({items}).run(), {code: 'search_not_confirmed'});
  }
  const f = fixture({onTurn({events}) {
    events.emit('rpc:item/completed', {threadId: 'main', turnId: 'turn', item: searched});
    events.emit('rpc:item/completed', {threadId: 'search', turnId: 'old', item: searched});
    events.emit('rpc:item/completed', {threadId: 'search', turnId: 'turn', item: message()});
    events.emit('rpc:turn/completed', {threadId: 'search', turn: {id: 'turn', status: 'completed'}});
  }});
  await assert.rejects(f.run(), {code: 'search_not_confirmed'});
});

test('interrupted, oversized or failed searches leave no listeners, references or private errors', async () => {
  for (const [options, code] of [
    [{status: 'failed'}, 'search_incomplete'],
    [{onTurn: ({events}) => events.emit('closed')}, 'search_incomplete'],
    [{onTurn() { throw Error('private details'); }}, 'transport_error'],
    [{items: [{...searched, results: [{...source, snippet: 'x'.repeat(1024 * 1024)}]}]}, 'stream_limit'],
  ]) {
    const f = fixture(options);
    await assert.rejects(f.run(), error => error.code === code && !error.message.includes('private details'));
    assert.equal(f.closed, 1);
    if (code === 'stream_limit') assert.equal(f.aborted, true);
    assert.deepEqual(f.events.eventNames(), []);
  }
});

test('search passes the chosen native model through without a family allowlist', async () => {
  const f = fixture({model: 'future-text-v2'});
  await f.run();
  assert.equal(f.calls[0].params.model, 'future-text-v2');
  const unsupported = fixture({model: 'future-text-v2', items: [message()]});
  await assert.rejects(unsupported.run(), {code: 'search_not_confirmed'});
  assert.deepEqual(unsupported.calls.filter(call => call.method === 'thread/start').map(call => call.params.model), ['future-text-v2']);
  await assert.rejects(fixture({model: 'invalid/model'}).run(), {code: 'missing_grant'});
});

test('research accepts long answers and more than five verified sources without a query timer', async t => {
  const timer = t.mock.method(AbortSignal, 'timeout');
  const results = Array.from({length: 12}, (_, i) => ({...source, url: 'https://example.org/' + i}));
  const urls = results.map(item => item.url);
  const answer = 'x'.repeat(8001);
  const f = fixture({items: [{...searched, results}, message([...urls, urls[0]], answer)]});
  const result = await f.run({query: 'a'.repeat(401)});
  assert.equal(result.answer, answer);
  assert.deepEqual(result.sources.map(source => source.url), urls);
  assert.equal(timer.mock.callCount(), 0);
});
