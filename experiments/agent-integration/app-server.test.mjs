import {EventEmitter} from 'node:events';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdir, mkdtemp, realpath, rm, symlink, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {createPoll} from './test-support/poll.mjs';
import {test} from 'node:test';
import {connectAppServer, nativeCatalogue, threadTools, nativeToolVersion, toolDiagnostic} from './app-server.mjs';
import {mediaRuntime} from './host-layout.mjs';
import {createLiveTurn} from './live-turn.mjs';

const server = `import assert from 'node:assert/strict';
import {createInterface} from 'node:readline';
assert.ok(process.argv.includes('agents.enabled=false'));
assert.ok(!process.argv.some(arg => arg.startsWith('features.multi_agent=')));
const threadId = 'synthetic-thread';
const turnId = 'native-turn';
let resumed = false;
const usage = n => ({inputTokens: n * 1000, cachedInputTokens: n * 100, outputTokens: n * 10,
  totalTokens: n * 1010, reasoningOutputTokens: n});
const report = (turnId, total, last) => event('thread/tokenUsage/updated',
  {turnId, tokenUsage: {total: usage(total), last: usage(last)}});
const send = packet => process.stdout.write(JSON.stringify(packet) + '\\n');
const event = (method, params) => send({method, params: {threadId, ...params}});
const question = {id: 'topic', question: 'Welches Thema?', isOther: true};
function ask(id, isBlocking) {
  send({id, method: 'item/tool/requestUserInput',
    params: {threadId, turnId, itemId: 'question-' + id, isBlocking,
      questions: [question, {id: 'secret', question: 'Keine Anzeige', isSecret: true}]}});
}
for await (const line of createInterface({input: process.stdin})) {
  const packet = JSON.parse(line);
  const {id, method, params} = packet;
  if (method === 'initialize') send({id, result: {}});
  if (method === 'thread/start' || method === 'thread/resume') {
    const sections = params.developerInstructions.split('## Kommunikation und Antwortverhalten');
    assert.equal(sections.length, 2);
    const communication = sections[1];
    assert.match(communication, /gewünschte Details haben Vorrang.*gewünschten Tiefe/);
    assert.match(communication, /Statuszeile.*ohne Ankündigung.*Entscheidung.*Hindernis/);
    assert.match(communication, /kurze, unterscheidbare Titel/);
    assert.match(communication, /Dateilisten.*routinemäßige Abschlussfragen/);
    assert.match(communication, /höchstens zwei kurzen Sätzen.*wesentliche Änderung/);
    assert.match(communication, /Quellen, Warnungen und offene Einschränkungen.*Melde Fehler.*tatsächliche Prüfungen und offene Abnahmen getrennt/);
  }
  if (method === 'thread/start') {
    assert.match(params.developerInstructions, /standardmäßig als digital ausfüllbares, druckbares HTML mit separater Lösung/);
    assert.match(params.developerInstructions, /ausdrücklich gewünschte andere Ausgabe hat Vorrang/);
    assert.match(params.developerInstructions, /autorisierten Ziel.*Quellenrechten und Revisionen/);
    assert.doesNotMatch(params.developerInstructions, /primärer Arbeitskontext|search_lesson_chats|undo_canvas/);
    send({id, result: {thread: {id: threadId}}});
  }
  if (method === 'thread/resume') {
    assert.equal(params.threadId, threadId);
    resumed = true;
    send({id, result: {thread: {id: threadId}}});
    report('old-turn', 3, 2);
  }
  if (method === 'turn/start') {
    send({id, result: {turn: {id: turnId}}});
    event('turn/started', {turn: {id: turnId}});
    if (resumed) {
      report('old-turn', 3, 2);
      report(turnId, 6, 3);
      report(turnId, 6, 3);
      report(turnId, 10, 4);
      event('turn/completed', {turn: {id: turnId, status: 'completed'}});
      continue;
    }
    event('item/completed', {turnId, item: {type: 'agentMessage', id: 'notice',
      delivery: 'async', questions: [{title: 'Nebenfrage zum Arbeitsblatt'}], text: ''}});
    ask('optional', false);
  }
  if (id === 'optional') {
    assert.deepEqual(packet.result, {answers: {}});
    ask('blocking', true);
  }
  if (method === 'turn/interrupt') {
    send({id, result: {}});
    event('turn/completed', {turn: {id: turnId, status: 'interrupted'}});
  }
  if (id === 'blocking') {
    assert.deepEqual(packet.result, {answers: {topic: {answers: ['Wasser']}}});
    event('item/completed', {turnId, item: {type: 'agentMessage', id: 'work', text: 'Bearbeitung läuft'}});
  }
  if (method === 'turn/steer') {
    assert.equal(params.threadId, threadId);
    assert.equal(params.expectedTurnId, turnId);
    assert.match(params.clientUserMessageId, /^[a-f0-9-]{36}$/);
    if (params.input[0].text === 'Ablehnen') {
      send({id, error: {code: -32600, message: 'native rejection'}});
      continue;
    }
    assert.deepEqual(params.input, [{type: 'text', text: 'Aufgabe kürzen'}]);
    send({id, result: {turnId}});
    event('item/completed', {turnId, item: {type: 'agentMessage', id: 'answer', text: 'Aufgabe gekürzt'}});
    event('item/completed', {turnId, item: {type: 'agentMessage', id: 'late',
      delivery: 'async', text: 'Späte Rückfrage'}});
    event('turn/completed', {turn: {id: turnId, status: 'completed'}});
  }
}`;

const until = createPoll({attempts: 200, intervalMs: 10});

async function fixture(t, resumeThread) {
  const root = await mkdtemp(join(tmpdir(), 'tafelraum-app-server-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  const binary = join(root, 'server.mjs');
  await writeFile(binary, '#!' + process.execPath + '\n' + server, {mode: 0o700});
  const agent = await connectAppServer({binary, home: root, workspace: root, kit: {root}, authoring: true, resumeThread});
  t.after(() => agent.close());
  return agent;
}

test('the first turn after resume excludes prior tokens and counts all current model responses', async t => {
  const agent = await fixture(t, 'synthetic-thread');
  const logged = [];
  await agent.turn({conversationId: 'conversation', text: 'Weiter', context: {},
    author: {evidence() {}, close() {}}, log: {usage(value) { logged.push(value); }}});
  assert.deepEqual(logged, [{inputTokens: 7000, cachedInputTokens: 700, outputTokens: 70,
    totalTokens: 7070, reasoningOutputTokens: 7}]);
});

test('native questions and steering stay in one turn, with the proper final answer', async t => {
  const agent = await fixture(t);
  const liveTurn = createLiveTurn('conversation', 'Anfang', []);
  const author = {evidence() {}, close() {}};
  const turn = agent.turn({conversationId: 'conversation', text: 'Anfang', author, liveTurn, context: {}});
  const pending = await until('native question', () => liveTurn.snapshot('conversation').pending);
  assert.deepEqual(pending.questions.map(item => item.id), ['topic']);
  assert.match(liveTurn.snapshot('conversation').answer, /Nebenfrage zum Arbeitsblatt.*Welches Thema/s);
  assert.doesNotMatch(liveTurn.snapshot('conversation').answer, /Keine Anzeige/);
  assert.equal(liveTurn.answer(pending.id, {}), false);
  assert.equal(liveTurn.snapshot('conversation').pending.id, pending.id);
  assert.equal(liveTurn.answer(pending.id, {topic: 'Wasser'}), true);
  assert.equal(liveTurn.answer(pending.id, 'Zu spät'), false);
  await until('progress after answering', () => liveTurn.snapshot('conversation').answer.includes('Bearbeitung läuft'));
  await assert.rejects(liveTurn.steer({id: randomUUID(), text: 'Ablehnen'}), {steeringUncertain: false});
  await liveTurn.steer({id: randomUUID(), text: 'Aufgabe kürzen'});
  assert.equal((await turn).text, 'Aufgabe gekürzt');
  assert.equal(liveTurn.snapshot('conversation').steerable, false);
  assert.throws(() => liveTurn.steer({id: randomUUID(), text: 'Zu spät'}), /keine Hinweise mehr/);
});

test('an unanswered native question pauses the turn deadline and interrupt sends no answer', async t => {
  const agent = await fixture(t);
  const liveTurn = createLiveTurn('conversation', 'Anfang', []);
  const author = {evidence() {}, close() {}};
  const shown = Promise.withResolvers();
  const ask = liveTurn.ask;
  liveTurn.ask = (...args) => {
    const waiting = ask(...args);
    shown.resolve(liveTurn.snapshot('conversation').pending);
    return waiting;
  };
  t.mock.timers.enable({apis: ['setTimeout']});
  const turn = agent.turn({conversationId: 'conversation', text: 'Anfang', author, liveTurn, context: {}});
  const pending = await shown.promise;
  t.mock.timers.tick(1_200_000);
  assert.equal(liveTurn.snapshot('conversation').pending.id, pending.id);
  liveTurn.stop();
  assert.equal((await turn).interrupted, true);
  assert.equal(liveTurn.snapshot('conversation').pending, undefined);
});

test('native question expiry and cleanup do not act on separate approvals', async () => {
  const liveTurn = createLiveTurn('conversation', 'Anfang', []);
  const question = {kind: 'questions', questions: [{id: 'topic', question: 'Welches Thema?'}]};
  const expiring = liveTurn.ask(question, {timeout: 1, nativeRequestId: 'expiry'});
  assert.equal(await expiring, null);
  const old = liveTurn.ask(question, {nativeRequestId: 'resolved'});
  assert.equal(liveTurn.snapshot('conversation').pending.kind, 'questions');
  liveTurn.dismissNativeQuestion('resolved');
  const approval = liveTurn.ask({kind: 'approval', text: 'Speichern?'});
  liveTurn.dismissNativeQuestion('resolved');
  assert.equal(await old, null);
  assert.equal(liveTurn.snapshot('conversation').pending.kind, 'approval');
  liveTurn.stop();
  assert.equal(await approval, null);
});


test('the turn deadline stops local waits and retains confirmed work as interrupted', async t => {
  const agent = await fixture(t);
  const liveTurn = createLiveTurn('conversation', 'Anfang', []);
  const ready = Promise.withResolvers();
  const setSteering = liveTurn.setSteering;
  liveTurn.setSteering = send => {
    setSteering(send);
    if (send) ready.resolve();
  };
  const applied = {statusNote: 'Tafel gespeichert.'};
  const author = {evidence: () => ({applied}), close() {}};
  t.mock.timers.enable({apis: ['setTimeout']});
  const turn = agent.turn({conversationId: 'conversation', text: 'Anfang', author, liveTurn, context: {}});
  await ready.promise;
  t.mock.timers.tick(360_000);
  const result = await turn;
  assert.equal(result.interrupted, true);
  assert.match(result.text, /Zeitgrenze des Auftrags erreicht/);
  assert.equal(result.applied, applied);
  assert.equal(agent.stopped, true);
  assert.equal(liveTurn.snapshot('conversation').pending, undefined);
});

test('teaching job receipts do not hide the diagnostic or expose CLI paths', () => {
  const receipt = JSON.stringify({sessionId: 'session', requestId: 'job'}) + '\n';
  const failure = error => toolDiagnostic({cmd: 'private command', stdout: 'private output',
    stderr: receipt + JSON.stringify({error}, null, 2)});
  assert.equal(failure('Sitzung nicht mehr aktiv.'), 'Sitzung nicht mehr aktiv.');
  assert.doesNotMatch(failure('Fehler in /tmp/example/lesson'), /example|private/);
  assert.doesNotMatch(toolDiagnostic({stderr: receipt + 'unstructured private data'}), /private|session/);
});

test('native stream retries survive local reads but stop after a potential effect', async () => {
  for (const {tools, args = {}, retry = false} of [
    {tools: ['read_kit', 'search_kit', 'lesson_status'], retry: true},
    {tools: ['read_qr_code'], args: {path: 'code.png'}, retry: true},
    {tools: ['read_qr_code'], args: {page: 'worksheet'}},
    {tools: ['view_proof'], args: {page: 'worksheet'}},
    {tools: ['synthesize_speech', 'read_kit']},
    {tools: ['edit_canvas']},
    {tools: ['unknown']},
  ]) {
    const events = new EventEmitter();
    const threadId = 'synthetic';
    const turnId = 'assignment';
    const model = 'test-model';
    const workspace = tmpdir();
    let interrupts = 0;
    const replies = [];
    const complete = status => events.emit('rpc:turn/completed', {threadId, turn: {id: turnId, status}});
    const rpc = {
      events, provider: 'openai', send({id}) { replies.push(id); },
      async request(method) {
        if (method === 'thread/start') return {model, modelProvider: 'openai', cwd: workspace,
          thread: {id: threadId}, activePermissionProfile: {id: 'tafelraum_lesson'},
          sandbox: {type: 'workspaceWrite', networkAccess: false}};
        if (method === 'turn/interrupt') { interrupts++; complete('interrupted'); return; }
        if (method === 'turn/start') {
          events.emit('rpc:turn/started', {threadId, turn: {id: turnId}});
          for (const tool of tools) await rpc.activeTurn({id: tool, method: 'item/tool/call',
            params: {threadId, turnId, tool, arguments: args}});
          await until('all native tool replies', () => replies.length === tools.length);
          assert.deepEqual(replies, tools);
          for (let i = 0; i < 3; i++) events.emit('rpc:error', {threadId, turnId, willRetry: true});
          if (!interrupts) {
            events.emit('rpc:item/completed', {threadId, turnId, item: {type: 'agentMessage', text: 'Recovered'}});
            complete('completed');
          }
          return {turn: {id: turnId}};
        }
        assert.equal(method, 'thread/unsubscribe');
      },
    };
    const agent = await connectAppServer({workspace, kit: {root: workspace}, chatgpt: {model, rpc, verifyAccount() {}}});
    const result = agent.turn({conversationId: 'test', context: {}, text: 'test',
      author: {call() { return []; }, evidence() {}, close() {}}});
    if (retry) assert.equal((await result).text, 'Recovered');
    else {
      await assert.rejects(result, /interrupted/);
      assert.equal(interrupts, 1);
    }
    await agent.close();
  }
});

test('image authoring only grants read access to bundled imagegen documents', {
  skip: process.platform !== 'darwin' || process.arch !== 'arm64',
}, async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'lesson-guides-')));
  t.after(() => rm(root, {recursive: true, force: true}));
  const profile = join(root, 'profile');
  const dir = join(profile, 'skills/.system/imagegen');
  const kit = {root: join(root, 'kit'), revision: 'test'};
  await mkdir(kit.root);
  await writeFile(join(kit.root, 'agent-kit.json'), JSON.stringify({revision: kit.revision, files: []}));
  const model = 'test-model';
  async function grants(mediaEnabled) {
    let settings;
    const rpc = {profile, provider: 'openai', events: new EventEmitter(), stopped: true,
      async request(method, params) {
        assert.equal(method, 'thread/start');
        settings = params.config.permissions.tafelraum_lesson;
        assert.doesNotMatch(params.developerInstructions, /imagegen|VideoToolbox|libmp3lame|MJPEG/);
        assert.equal(params.developerInstructions.includes('automation.media.enabled'), mediaEnabled);
        const generate = params.dynamicTools.find(group => group.name === 'media')?.tools.find(tool => tool.name === 'generate_image');
        assert.equal(Boolean(generate), mediaEnabled);
        if (generate) assert.match(generate.description, /imagegen.*No CLI or API fallback.*references/);
        assert.equal(settings.filesystem[kit.root], 'read');
        assert.ok(params.developerInstructions.includes(JSON.stringify(kit.root)));
        assert.doesNotMatch(params.developerInstructions, /overview=true/);
        const search = params.dynamicTools.find(group => group.name === 'kit').tools.find(tool => tool.name === 'search_kit');
        assert.match(search.description, /overview=true/);
        assert.equal(search.inputSchema.properties.paths.maxItems, 6);
        assert.equal(search.inputSchema.properties.previewPaths.maxItems, 4);
        assert.deepEqual(search.inputSchema.required, []);
        return {model, modelProvider: 'openai', cwd: params.cwd, thread: {id: 'demo'},
          activePermissionProfile: {id: 'tafelraum_lesson'}, sandbox: {type: 'workspaceWrite', networkAccess: false}};
      }};
    const agent = await connectAppServer({kit, workspace: join(root, 'scratch'), navigation: true, mediaEnabled,
      chatgpt: {model, rpc, verifyAccount: async () => {}}});
    await agent.close();
    assert.equal(settings.network.enabled, false);
    return Object.fromEntries(Object.entries(settings.filesystem).filter(([path]) => path.startsWith(profile)));
  }
  assert.deepEqual(await grants(true), {});
  await mkdir(join(dir, 'references'), {recursive: true});
  const files = ['SKILL.md', 'references/prompting.md', 'references/sample-prompts.md'].map(name => join(dir, name));
  for (const path of [...files, join(dir, 'references/cli.md')]) await writeFile(path, 'guide');
  assert.deepEqual(await grants(false), {});
  assert.deepEqual(await grants(true), Object.fromEntries(files.map(path => [path, 'read'])));
  await rm(files[0]);
  await symlink(join(dir, 'references/cli.md'), files[0]);
  assert.deepEqual(await grants(true), {[files[1]]: 'read', [files[2]]: 'read'});
});

test('automatic search uses only the native main thread and cites verified current results', {
  skip: process.platform !== 'darwin' || process.arch !== 'arm64',
}, async t => {
  const workspace = await mkdtemp(join(tmpdir(), 'native-search-'));
  t.after(() => rm(workspace, {recursive:true, force:true}));
  await writeFile(join(workspace, 'agent-kit.json'), JSON.stringify({revision:'test', files:[]}));
  const kit = {root:workspace, revision:'test'};
  const model = 'test-model';
  for (const nativeSearch of [false, true]) {
    const events = new EventEmitter();
    const url = 'https://example.org/exam.pdf';
    const rpc = {events, provider:'openai', async request(method, params) {
      if (method === 'thread/start') {
        assert.equal(params.config.web_search, nativeSearch ? 'live' : 'disabled');
        assert.equal(params.dynamicTools.some(tool => tool.name === 'search_web'), !nativeSearch);
        assert.equal(params.config.permissions.tafelraum_lesson.network.enabled, false);
        return {model, modelProvider:'openai', cwd:workspace, thread:{id:'main'},
          activePermissionProfile:{id:'tafelraum_lesson'}, sandbox:{type:'workspaceWrite', networkAccess:false}};
      }
      if (method === 'turn/start') {
        const turn = {id:'now', status:'completed'};
        const send = (item, turnId = turn.id) => events.emit('rpc:item/completed', {threadId:'main', turnId, item});
        events.emit('rpc:turn/started', {threadId:'main', turn});
        const source = {type:'text_result', title:'Exam', url};
        send({type:'webSearch', results:[{...source, url:url+'-old'}]}, 'old');
        send({type:'webSearch', results:[source, source, {...source, url:url+'-unused'}]});
        send({type:'agentMessage', text:'[Exam](' + url + ') [Other](' + url + '-old)'});
        events.emit('rpc:turn/completed', {threadId:'main', turn});
        return {turn};
      }
      assert.equal(method, 'thread/unsubscribe');
    }};
    const agent = await connectAppServer({workspace, kit, chatgpt:{model,rpc,verifyAccount(){}},
      personal:true, navigation:true, searchEnabled:true, nativeSearch});
    const result = await agent.turn({conversationId:'test', context:{}, text:'test', author:{evidence(){},close(){}}});
    assert.deepEqual(result.webSources, nativeSearch ? [{title:'Exam',url}] : undefined);
    await agent.close();
  }
});

test('native image tool is scoped to the image-capable personal thread and completes before the next tool', {
  skip: process.platform !== 'darwin' || process.arch !== 'arm64',
}, async t=>{
  const workspace=await mkdtemp(join(tmpdir(),'native-image-'));
  t.after(()=>rm(workspace,{recursive:true,force:true}));
  await writeFile(join(workspace,'agent-kit.json'),JSON.stringify({revision:'test',files:[]}));
  for (const [personal,imageInput,imageApproval] of [[true,true,true],[false,true,true],[true,false,true],[true,true,false]]) {
    const enabled=personal && imageInput && imageApproval;
    const liveTurn=createLiveTurn('test','test',[]);
    const events=new EventEmitter();
    const seen=[];
    const turn={id:'turn',status:'completed'};
    const rpc={events,provider:'openai',send(){},async request(method,params){
      if (method==='thread/start') {
        assert.equal(params.config.features?.image_generation,enabled || undefined);
        assert.equal(params.dynamicTools.some(group=>group.tools?.some(tool=>tool.name==='image_assets')),imageInput);
        return {model:'test',modelProvider:'openai',cwd:workspace,thread:{id:'main'},
          activePermissionProfile:{id:'tafelraum_lesson'},sandbox:{type:'workspaceWrite',networkAccess:false}};
      }
      if (method==='turn/start') {
        events.emit('rpc:turn/started',{threadId:'main',turn});
        const item={type:'imageGeneration',id:'generated',status:'completed',result:'generated-bytes'};
        events.emit('rpc:item/started',{threadId:'main',turnId:'old',item});
        assert.equal(liveTurn.snapshot('test').activities,undefined);
        events.emit('rpc:item/started',{threadId:'main',turnId:'turn',item});
        assert.deepEqual(liveTurn.snapshot('test').activities,enabled ? [{kind:'image',status:'running'}] : undefined);
        assert.equal(liveTurn.snapshot('test').previewKinds?.[0], enabled ? 'image' : undefined);
        for (const turnId of ['old','turn','turn']) events.emit('rpc:item/completed',{threadId:'main',turnId,item});
        await rpc.activeTurn({id:42,method:'item/tool/call',params:{threadId:'main',turnId:'turn',tool:'image_assets',arguments:{}}});
        events.emit('rpc:item/completed',{threadId:'main',turnId:'turn',item:{type:'agentMessage',text:'Fertig'}});
        events.emit('rpc:turn/completed',{threadId:'main',turn});
        return {turn};
      }
      assert.equal(method,'thread/unsubscribe');
    }};
    const agent=await connectAppServer({workspace,kit:{root:workspace,revision:'test'},chatgpt:{model:'test',rpc,verifyAccount(){}},
      personal,navigation:true,imageInput,imageApproval});
    const author={evidence(){},close(){},async receiveNativeImage(item){await delay(5);seen.push(item.result)},
      async call(){seen.push('call');return []},async offerNativeImages(){seen.push('offer');return 1}};
    await agent.turn({conversationId:'test',context:{},text:'test',author,liveTurn});
    assert.deepEqual(liveTurn.snapshot('test').activities,enabled ? [{kind:'image',status:'ended'}] : undefined);
    assert.deepEqual(seen,enabled ? ['generated-bytes','call','offer'] : ['call']);
    await agent.close();
  }
});

test('review toggle gates the tool and a failed review cannot retry or lose the parent reply', {
  skip: process.platform !== 'darwin' || process.arch !== 'arm64',
}, async t => {
  const workspace = await mkdtemp(join(tmpdir(), 'lesson-review-'));
  t.after(() => rm(workspace, {recursive:true, force:true}));
  const kit = {root:workspace, revision:'test'};
  await writeFile(join(workspace, 'agent-kit.json'), JSON.stringify({revision:'test', files:[]}));
  for (const [review, requested] of [[false,false], [true,false], [true,true]]) {
    const events = new EventEmitter();
    let attempts = 0;
    const turn = {id:'turn', status:'completed'};
    const threadId = 'main';
    const ask = id => rpc.activeTurn({id, method:'item/tool/call', params:{threadId, turnId:turn.id,
      tool:'review_material', arguments:{question:'Test'}}});
    const rpc = {events, provider:'openai', async request(method, p) {
      if (method === 'thread/start') {
        assert.equal(p.dynamicTools.some(tool => tool.name === 'review_material'), review);
        return {model:'test', modelProvider:'openai', cwd:workspace, thread:{id:threadId},
          activePermissionProfile:{id:'tafelraum_lesson'}, sandbox:{type:'workspaceWrite', networkAccess:false}};
      }
      if (method === 'turn/start') {
        events.emit('rpc:turn/started', {threadId, turn});
        void ask(1);
        return {turn};
      }
      assert.equal(method,'thread/unsubscribe');
    }, send({id, result}) {
      assert.equal(result.success,false);
      setImmediate(() => {
        if (id === 1) return void ask(2);
        events.emit('rpc:item/completed', {threadId, turnId:turn.id, item:{type:'agentMessage', text:'Entwurf'}});
        events.emit('rpc:turn/completed', {threadId, turn});
      });
    }};
    const chatgpt = {model:'test', rpc, verifyAccount(){}, async openIsolated() { attempts++; throw Error('offline'); }};
    const agent = await connectAppServer({workspace, kit, chatgpt, review, personal:true, navigation:true, checkAccess:async () => true});
    const result = await agent.turn({reviewRequested: requested, conversationId:'test', context:{}, text:'test', author:{evidence(){},close(){}}});
    assert.equal(attempts, Number(requested));
    assert.match(result.text, /^Entwurf/);
    assert.equal(result.text.includes('nicht verfügbar'), requested);
    await agent.close();
  }
});

test('one writing thread handles review gates, clarification and a missed concept review', {
  skip: process.platform !== 'darwin' || process.arch !== 'arm64',
}, async t => {
  const workspace = await mkdtemp(join(tmpdir(), 'lesson-review-switch-'));
  t.after(() => rm(workspace, {recursive:true, force:true}));
  const kit = {root:workspace, revision:'test'};
  await writeFile(join(workspace, 'agent-kit.json'), JSON.stringify({revision:'test', files:[]}));
  const events = new EventEmitter();
  let starts = 0, workers = 0, writes = 0, turn;
  const threadId = 'main';
  const ask = (id, tool, args) => rpc.activeTurn({id, method:'item/tool/call',
    params:{threadId, turnId:turn.id, tool, arguments:args}});
  const handoff = 'Die Klasse vergleicht zwei Gläser, um Kondensation zu erklären. Die Lösung enthält die Auswertung.\n\nDie Druckansicht wurde geprüft. Der Ausdruck vor Ort steht noch aus.';
  function finish() {
    events.emit('rpc:item/completed', {threadId, turnId:turn.id, item:{type:'agentMessage', text:turn.id === 'material' ? handoff : 'Antwort'}});
    events.emit('rpc:turn/completed', {threadId, turn});
  }
  const rpc = {events, provider:'openai', async request(method, p) {
    if (method === 'thread/start') {
      starts++;
      assert.ok(p.dynamicTools.some(tool => tool.name === 'review_material'));
      assert.match(p.developerInstructions, /Fortschrittsanzeige meldet die Zusatzprüfung/);
      return {model:'test', modelProvider:'openai', cwd:workspace, thread:{id:threadId},
        activePermissionProfile:{id:'tafelraum_lesson'}, sandbox:{type:'workspaceWrite', networkAccess:false}};
    }
    if (method === 'turn/start') {
      const mode = p.input.at(-1).text;
      turn = {id:mode, status:'completed'};
      events.emit('rpc:turn/started', {threadId, turn});
      if (mode === 'off') void ask(7,'browser',{target:'kit'});
      else if (mode === 'package') void ask(8,'browser',{target:'workspace'});
      else if (mode === 'material') void ask(1,'offer_material',{});
      else if (mode === 'clarify') void ask(4,'review_material',{noSubject:true});
      else if (mode === 'mixed') void ask(6,'review_material',{noSubject:true,question:'Wie viele Minuten?'});
      else finish();
      return {turn};
    }
    assert.equal(method,'thread/unsubscribe');
  }, send({id, result}) {
    setImmediate(() => {
      if (id === 7) return void ask(5,'review_material',{question:'Test'});
      if (id === 1) {
        assert.equal(result.success,false);
        assert.equal(writes,0);
        // An attempted handoff must still get its review even with contradictory arguments.
        return void ask(2,'review_material',{noSubject:true,question:'Test'});
      }
      if (id === 2) {
        assert.equal(result.contentItems[0].text,'Fachhinweis');
        return void ask(3,'offer_material',{});
      }
      assert.equal(result.success,id !== 5);
      finish();
    });
  }};
  const chatgpt = {model:'test', rpc, verifyAccount(){}, async openIsolated() {
    workers++;
    if (turn.id === 'failure') throw Error('unavailable');
    return {events, cwd:'/empty', provider:'openai', close(){}, async request(method) {
      if (method === 'thread/start') return {model:'test', modelProvider:'openai', cwd:this.cwd,
        thread:{id:'worker', ephemeral:true}, activePermissionProfile:{id:'tafelraum_search'},
        sandbox:{type:'readOnly',networkAccess:false}, instructionSources:[]};
      const review = {id:'check',status:'completed'};
      events.emit('rpc:turn/started',{threadId:'worker',turn:review});
      events.emit('rpc:item/completed',{threadId:'worker',turnId:review.id,item:{type:'agentMessage',text:'Fachhinweis'}});
      events.emit('rpc:turn/completed',{threadId:'worker',turn:review});
      return {turn:review};
    }};
  }};
  const agent = await connectAppServer({workspace, kit, chatgpt, review:true, personal:true, navigation:true, checkAccess:async () => true});
  t.after(() => agent.close());
  for (const [text, expected] of [['off',0],['material',1],['clarify',1],['mixed',1],['concept',2],['failure',3],['off',3],['package',3]]) {
    const liveTurn = createLiveTurn('same', text, []);
    const reply = await agent.turn({liveTurn, conversationId:'same', reviewRequested:!['off','package'].includes(text), context:{},text,
      author:{evidence(){},close(){},async call(tool) {if (tool !== 'browser') writes++;return [];}}});
    assert.equal(workers,expected);
    const steps = liveTurn.snapshot('same').activities;
    if (text === 'material') assert.deepEqual(steps, [{kind:'review', status:'ended'}, {kind:'offer', status:'ended'}]);
    if (text === 'failure') assert.deepEqual(steps, [{kind:'review', status:'failed'}]);
    if (text === 'off') assert.equal(steps, undefined);
    if (text === 'off' || text === 'package') {
      assert.equal(liveTurn.snapshot('same').previewKinds?.[0], text === 'package' ? 'interactive' : undefined);
    }
    if (text === 'concept') assert.equal(reply.text, 'Antwort\n\n**Zusatzprüfung im Nachgang · noch nicht eingearbeitet**\n\nFachhinweis');
    else if (text === 'failure') assert.match(reply.text, /Zusatzprüfung war nicht verfügbar/);
    else assert.equal(reply.text, text === 'material' ? handoff : 'Antwort');
  }
  assert.equal(starts,1);
  assert.equal(writes,1);
});

test('native namespaces preserve the authorized catalogue and version the exact tool surface', () => {
  const options = {navigation:true, authoring:true, mediaEnabled:true, imageInput:true, audioInput:true, canvasCapture:true};
  const tools = threadTools(options);
  const registered = nativeCatalogue(tools);
  assert.ok(!registered.some(t => t.name === 'websites'));
  const browser = nativeCatalogue(threadTools({...options, browserEnabled:true})).find(t => t.name === 'websites');
  assert.deepEqual(browser.tools.map(t => [t.name, t.deferLoading]), [['web_browser', true]]);
  const edit = registered.find(t => t.name === 'canvas').tools.find(t => t.name === 'edit_canvas');
  const operations = edit.inputSchema.properties.command.properties.operations;
  assert.equal(operations.maxItems, 100);
  for (const type of ['shape','arrow','line','style']) assert.ok(operations.items.properties.type.enum.includes(type));
  assert.equal(edit.outputSchema.properties.created.additionalProperties.items.type, 'string');
  assert.equal(edit.inputSchema.properties.command.type, 'object');
  const state = edit.outputSchema.properties.state.properties;
  assert.equal(edit.outputSchema.properties.replaced.additionalProperties.type, 'string');
  assert.equal(edit.outputSchema.properties.selectionOnly.type, 'boolean');
  assert.equal(state.selectedIds.items.type, 'string');
  assert.ok(state.revision && state.clips.items.properties.number && state.objects.items.properties.materialPath);
  const sources = registered.find(group => group.name === 'sources').tools;
  const archive = sources.find(tool => tool.name === 'archive_request').outputSchema.properties;
  assert.ok(archive.context.properties.lessonId && archive.lessons.items.properties.breadcrumb);
  assert.ok(sources.find(tool => tool.name === 'lesson_status').outputSchema.properties.active.properties.ready);
  const flat = registered.flatMap(group => group.tools ?? [group]);
  assert.ok(!flat.some(t => t.name === 'begin_worksheet'));
  assert.ok(!threadTools({authoring:true}).some(t => t.name === 'begin_worksheet'));
  const visual = [...flat, ...browser.tools].filter(t => t.outputSchema?.properties.images);
  assert.deepEqual(visual.map(t => t.name).sort(), ['image_assets', 'inspect_canvas', 'lesson_context', 'read_material',
    'revise_worksheet', 'search_kit', 'stage_worksheet', 'stage_worksheet_pair', 'view_canvas', 'view_proof', 'web_browser']);
  assert.ok(visual.every(t => t.outputSchema.required.includes('images')));
  assert.deepEqual(flat.map(t => t.name).sort(), tools.map(t => t.name).sort());
  assert.ok(flat.every(t => t.type === 'function'));
  for (const [group, names] of Object.entries({
    sources: ['lesson_status', 'archive_request', 'export_material', 'search_lesson_chats', 'lesson_context'],
    kit: ['search_kit', 'read_kit'],
    materials: ['inspect_canvas', 'view_canvas'],
    canvas: ['edit_canvas','undo_canvas'],
  })) {
    const members = registered.find(t => t.name === group).tools;
    for (const name of names) assert.ok(members.some(t => t.name === name), name);
  }
  for (const name of ['search_materials', 'read_material']) {
    assert.ok(registered.some(t => t.name === name && !t.deferLoading), name);
  }
  for (const group of registered.filter(t => t.type === 'namespace')) {
    assert.ok(group.tools.length && group.tools.every(t => t.deferLoading));
  }
  const media = registered.find(t => t.name === 'media').tools;
  for (const name of ['generate_image', 'synthesize_speech', 'listen_to_audio']) assert.ok(media.some(t => t.name === name));
  const localMedia = nativeCatalogue(threadTools({...options, mediaEnabled:false}))
    .find(t => t.name === 'media').tools;
  for (const name of ['listen_to_audio', ...(mediaRuntime ? ['edit_speech'] : [])]) {
    const tool = localMedia.find(t => t.name === name);
    assert.ok(tool?.deferLoading && tool.description.includes('tools.media__' + name));
  }
  assert.equal(media.some(t => t.name === 'edit_speech'), Boolean(mediaRuntime));
  assert.equal(localMedia.some(t => t.name === 'edit_speech'), Boolean(mediaRuntime));
  const restricted = {...options, mediaEnabled:false, audioInput:false};
  const subset = nativeCatalogue(threadTools(restricted)).find(t => t.name === 'media').tools;
  assert.ok(!subset.some(t => ['generate_image', 'synthesize_speech', 'listen_to_audio'].includes(t.name)));
  assert.notEqual(nativeToolVersion(options), nativeToolVersion(restricted));
  assert.notEqual(nativeToolVersion(options), nativeToolVersion({...options, review:true}));
  assert.deepEqual(nativeCatalogue([]), []);
});
