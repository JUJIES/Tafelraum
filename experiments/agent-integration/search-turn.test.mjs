import {createHash, randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createSearchTurn} from './search-turn.mjs';
import {createLiveTurn} from './live-turn.mjs';
import {createAutomationGrants, searchRequestLimit} from './automation-grants.mjs';
import {withStudioTools} from './studio.mjs';

const query = 'Wie lange dauert ein Mondphasenzyklus?';
const url = 'https://science.example.org/moon';
function fixture(automation, fetchFailure) {
  let access = true;
  const liveTurn = createLiveTurn('test', 'privater Kontext', ['private Datei']);
  const sent = [];
  const action = randomUUID();
  let digest;
  const approval = {confirm: (id, hash, signal, protocol) =>
    id === action && hash === digest && !signal.aborted && protocol === 'search-v1'};
  const web = createSearchTurn({liveTurn, approval, automation, chatgpt: {model: 'gpt-6.2-sol', accessToken: 'synthetic'},
    checkAccess: () => access,
    fetchRequest: async (_, options) => {
      sent.push(JSON.parse(options.body));
      if (fetchFailure) throw Error(fetchFailure);
      const output = [{type: 'web_search_call', status: 'completed', action: {type: 'search'}},
        {type: 'message', role: 'assistant', content: [{type: 'output_text', text: 'Rund 29,5 Tage.',
          annotations: [{type: 'url_citation', url, title: 'Mondphasen'}]}]}];
      return new Response('data: ' + JSON.stringify({type: 'response.completed', response: {output}}) + '\n\n');
    }});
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
  assert.deepEqual(sent[0].input.filter(item => item.role === 'user'), [{role:'user', content: query}]);
  assert.doesNotMatch(JSON.stringify(sent), /private/);
  assert.equal(web.sources.get(url).title, 'Mondphasen');
  assert.deepEqual(author.toolCalls[0].args, {});
  await assert.rejects(call());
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
    assert.equal(sent.length, 0);
  }
});

test('automatic search shares its own quota across conversations and sends only the public query', async () => {
  const automation = createAutomationGrants({connectionId: 'session',
    approval: {confirm: (_, __, ___, protocol) => protocol === 'search-v1'}});
  await automation.enable({kind: 'search', action: randomUUID()});
  const first = fixture(automation);
  await first.call();
  assert.equal(first.liveTurn.snapshot(first.liveTurn.conversationId).pending, undefined);
  assert.doesNotMatch(JSON.stringify(first.sent), /privater Kontext|private Datei/);
  assert.deepEqual(first.sent[0].input.filter(item => item.role === 'user'), [{role: 'user', content: query}]);
  const second = fixture(automation);
  await assert.rejects(second.call({query: '  WIE LANGE dauert ein Mondphasenzyklus? '}), /bereits/);
  for (let i = 1; i < searchRequestLimit; i++) await second.call({query: 'Öffentliche Frage Nummer ' + i});
  await assert.rejects(second.call({query: 'Noch eine öffentliche Frage'}), /Nutzungslimit/);
  assert.equal(second.sent.length, searchRequestLimit - 1);
  assert.equal(automation.status().media.enabled, false);
});

test('an uncertain automatic search prevents another request until an explicit decision', async () => {
  const automation = createAutomationGrants({connectionId: 'session', approval: {confirm: () => true}});
  await automation.enable({kind: 'search', action: randomUUID()});
  const first = fixture(automation, 'unavailable');
  await assert.rejects(first.call(), /Recherche-Dienst/);
  const second = fixture(automation);
  await assert.rejects(second.call({query: 'Neue Frage'}), /neue Entscheidung/);
  assert.equal(second.sent.length, 0);
  assert.deepEqual(automation.status().search, {enabled: true, remaining: searchRequestLimit - 1, needsDecision: true});
  automation.revoke('search');
  const manual = second.call();
  await second.consent('gesture');
  await manual;
  assert.equal(second.sent.length, 1);
});
