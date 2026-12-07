import assert from 'node:assert/strict';
import {test} from 'node:test';
import {searchWeb, validWebQuery, webSearchTool} from './web-search.mjs';

const query = '  Wann fand die erste Mondlandung statt?  ';
const chatgpt = {model: 'gpt-6.2-sol', accessToken: 'fixture-secret'};
const url = 'https://science.example.org/Apollo?q=a%2FB&lang=de#timeline';
const searchItem = {id: 'search_1', type: 'web_search_call', status: 'completed', action: {type: 'search'}};
const cite = target => ({type: 'url_citation', title: 'Apollo 11', url: target});
const message = {id: 'msg_1', type: 'message', role: 'assistant', content: [{
  type: 'output_text', text: 'Apollo 11 landete am 20. Juli 1969.',
  annotations: [cite(url), cite(url), cite('http://invalid.example/'), cite('https://user:secret@example.org/'),
    cite('https://@example.org/'), cite('https:///extra.example/'), {type: 'url', title: 'Ungeprüft', url: 'https://other.example/'}],
}]};
const completed = (...output) => ({type: 'response.completed', response: {output}});

function sse(...events) {
  const encoder = new TextEncoder();
  const body = new ReadableStream({start(controller) {
    for (const event of events) {
      const bytes = encoder.encode('data: ' + JSON.stringify(event) + '\r\n\r\n');
      controller.enqueue(bytes.slice(0, 17));
      controller.enqueue(bytes.slice(17));
    }
    controller.close();
  }});
  return new Response(body);
}

function search(fetchRequest, options) {
  return searchWeb({query, chatgpt, checkAccess: () => true, fetchRequest, ...options});
}

test('sends only the approved query and fixed search configuration, then returns validated exact URLs from SSE without MIME', async () => {
  let checks = 0;
  let calls = 0;
  const result = await search(async (endpoint, request) => {
    calls++;
    assert.equal(checks, 1);
    assert.equal(endpoint, 'https://api.openai.com/v1/responses');
    assert.equal(request.redirect, 'error');
    assert.equal(request.headers.Authorization, 'Bearer fixture-secret');
    const body = JSON.parse(request.body);
    assert.deepEqual(Object.keys(body), ['model', 'store', 'stream', 'input', 'tools', 'tool_choice']);
    assert.equal(body.model, chatgpt.model);
    assert.equal(body.store, false);
    assert.equal(body.stream, true);
    assert.equal(body.input.length, 2);
    assert.equal(body.input[0].role, 'developer');
    assert.match(body.input[0].content, /Primärquellen/);
    assert.deepEqual(body.input[1], {role: 'user', content: query});
    assert.deepEqual(body.tools, [{type: 'web_search', external_web_access: false}]);
    assert.equal(body.tool_choice, 'required');
    const response = sse({type: 'response.output_item.done', item: searchItem},
      {type: 'response.output_item.done', item: message}, completed());
    assert.equal(response.headers.get('content-type'), null);
    return response;
  }, {checkAccess: () => { checks++; return true; }});
  assert.equal(checks, 2);
  assert.equal(calls, 1);
  assert.deepEqual(result, {answer: message.content[0].text, sources: [{title: 'Apollo 11', url}]});
  assert.equal(webSearchTool.name, 'search_web');
  assert.deepEqual(webSearchTool.inputSchema.required, ['query']);
  assert.equal(webSearchTool.inputSchema.additionalProperties, false);
});

test('denial, cancellation and invalid or revoked access discard the search safely', async () => {
  let sent = 0;
  const fetchRequest = async () => { sent++; return sse(completed(searchItem, message)); };
  assert.equal(validWebQuery(query), true);
  assert.equal(validWebQuery('a'.repeat(webSearchTool.inputSchema.properties.query.maxLength)), true);
  for (const invalid of [undefined, ' ', 'a'.repeat(401), 'a\nb', 'a\u200bb', '\ud800']) {
    assert.equal(validWebQuery(invalid), false);
    await assert.rejects(search(fetchRequest, {query: invalid}), {code: 'invalid_query'});
  }
  await assert.rejects(search(fetchRequest, {checkAccess: () => false}), {code: 'access_denied'});
  await assert.rejects(search(fetchRequest, {signal: AbortSignal.abort(new Error('private reason'))}), {code: 'search_aborted'});
  assert.equal(sent, 0);
  let rightsChecks = 0;
  await assert.rejects(search(fetchRequest, {checkAccess: () => ++rightsChecks === 1}), {code: 'access_denied'});
  assert.equal(sent, 1);
  await assert.rejects(search(async () => Response.json({message: 'private raw error'}, {status: 403})),
    {code: 'http_rejected', status: 403, message: 'OpenAI hat die Recherche abgelehnt (HTTP 403).'});
});

test('requires a completed search with citations and rejects incomplete, malformed or oversized streams', async () => {
  await assert.rejects(search(async () => sse(completed(message))), {code: 'search_not_confirmed', status: 200});
  await assert.rejects(search(async () => sse(completed(searchItem))), {code: 'search_not_confirmed'});
  await assert.rejects(search(async () => sse({type: 'response.failed', response: {error: {message: 'private'}}})),
    {code: 'search_rejected', status: 200, message: 'OpenAI hat die Recherche abgelehnt.'});
  await assert.rejects(search(async () => sse({type: 'response.incomplete'})), {code: 'search_incomplete'});
  await assert.rejects(search(async () => sse({type: 'response.created'})), {code: 'missing_completion'});
  await assert.rejects(search(async () => new Response('data: private\n\n')), {code: 'invalid_event'});
  await assert.rejects(search(async () => new Response('x'.repeat(1024 * 1024 + 1))), {code: 'stream_limit'});
});

test('rejects an oversized answer instead of cutting off the text carrying its only citation', async () => {
  const opening = 'a'.repeat(8_000);
  const passage = {type: 'output_text', text: 'Ein belegter Satz.', annotations: [
    {...cite(url), start_index: 0, end_index: 17},
  ]};
  const oversized = {...message, content: [{type: 'output_text', text: opening}, passage]};
  await assert.rejects(search(async () => sse(completed(searchItem, oversized))), {
    code: 'answer_too_long', status: 200,
    message: 'Die belegte Rechercheantwort ist zu lang und kann nicht vollständig übernommen werden.',
  });
});

test('accepts citations without offsets on text and discards citations detached from the returned answer', async () => {
  const relevant = {type: 'output_text', text: 'Belegter Satz.', annotations: [
    cite(url), {...cite('https://outside.example/'), start_index: 100, end_index: 110},
  ]};
  const blank = {type: 'output_text', text: '  ', annotations: [cite('https://blank.example/')]};
  const result = await search(async () => sse(completed(searchItem, {...message, content: [blank, relevant]})));
  assert.deepEqual(result, {answer: relevant.text, sources: [{title: 'Apollo 11', url}]});
});
