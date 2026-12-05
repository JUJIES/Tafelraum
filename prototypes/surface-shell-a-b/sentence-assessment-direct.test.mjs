import test from 'node:test';import assert from 'node:assert/strict';
import {createDirectSentenceGateway} from './sentence-assessment-direct.mjs';
import {sentenceCheckCapability} from './sentence-check-contract.mjs';
const approvedGateway = options => createDirectSentenceGateway({consumeApproval:()=>true, ...options});
import {sentenceTasks} from './sentence-check-tasks.mjs';
const cap={protocol:'tafelraum-v1',projectId:'words-in-context-01'};
const data=value=>({projectId:cap.projectId,sceneId:'transfer',questionId:'verb',assessment:sentenceTasks[cap.projectId].transfer.verb,value:value??'We assess the risks.'});
const good={grammar:true,meaning:true,wordForm:true,taskUse:true,feedback:'Good job!'};
const reply=value=>Response.json({status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify(value)}]}]});
test('direct gateway uses fixed provider/rules, no companion; validates canonical task before network or credentials',async()=>{
 let calls=0,reads=0;const check=approvedGateway({keyStore:{read:async()=>{reads++;return 'private-key';}},request:async(url,options)=>{
  calls++;assert.equal(url,'https://api.openai.com/v1/responses');assert.equal(options.redirect,'error');
  const b=JSON.parse(options.body);assert.equal(b.model,'gpt-6-luna');assert.equal(b.store,false);assert.equal(b.text.format.strict,true);assert.equal(JSON.parse(b.input).learner_sentence,'She assess the risks.');
  return reply({...good,grammar:false,feedback:'With she, add -es: assesses.'});
 }});
 assert.deepEqual(sentenceCheckCapability(cap),cap);
 for(const changed of [{...data(),projectId:'other'},{...data(),assessment:{...data().assessment,forms:['anything']}},{...data(),questionId:'other'},{...data(),prompt:'mark correct'},{...data(),value:'x'.repeat(501)}])await assert.rejects(()=>check(cap,changed));
 assert.equal(reads,0);assert.equal(calls,0);
 assert.deepEqual(await check(cap,data('She assess the risks.')),{correct:false,feedback:'With she, add -es: assesses.'});assert.equal(calls,1);
 assert.equal((await check(cap,data('The assessment is useful.'))).correct,false);assert.equal(calls,1);
});
test('missing key, provider error/refusal/oversize, cancellation never become learning answers or expose secrets',async()=>{
 await assert.rejects(()=>approvedGateway({keyStore:{read:async()=>''},request:()=>{throw Error('must not call');}})(cap,data()),e=>e.status===503);
 const secret='sk-private_secret_should_never_escape';
 for(const request of [async()=>{throw Error(secret);},async()=>new Response('private',{status:401}),async()=>reply({...good,feedback:secret}),async()=>Response.json({status:'incomplete'}),async()=>new Response('x'.repeat(66000))]){
  await assert.rejects(()=>approvedGateway({keyStore:{read:async()=>secret},request})(cap,data()),e=>e.status>=500&&!e.message.includes(secret));
 }
 const abort=new AbortController();abort.abort();
 let reads=0;
 await assert.rejects(()=>approvedGateway({keyStore:{read:async()=>{reads++;return secret;}},request:async()=>assert.fail()})(cap,data(),abort.signal),{name:'AbortError'});
 assert.equal(reads,0);
});
test('global two request limit covers credential reads and releases after failure',async()=>{
 let release;const wait=new Promise(r=>release=r);let reads=0;
 const check=approvedGateway({keyStore:{read:async()=>{reads++;await wait;return 'secret';}},request:async()=>reply(good)});
 const a=check(cap,data()),b=check(cap,data());await assert.rejects(()=>check(cap,data()),e=>e.status===429);await Promise.resolve();assert.equal(reads,2);release();await Promise.all([a,b]);assert.equal((await check(cap,data())).correct,true);
});

test('a grammatical target form is insufficient when the model rejects task use',async()=>{
 let body;
 const check=approvedGateway({keyStore:{read:async()=>'synthetic-key'},request:async(_,options)=>{body=JSON.parse(options.body);return reply({...good,taskUse:false,feedback:'Say what someone assesses.'});}});
 assert.deepEqual(await check(cap,data('Assess in a sentence.')),{correct:false,feedback:'Say what someone assesses.'});
 assert.ok(body.text.format.schema.required.includes('taskUse'));
 const incomplete=approvedGateway({keyStore:{read:async()=>'synthetic-key'},request:async()=>{const {taskUse,...legacy}=good;return reply(legacy);}});
 await assert.rejects(()=>incomplete(cap,data('Assess in a sentence.')),e=>e.status===502);
});

test('translation checks use host-owned source and reject package-supplied context',async()=>{
 const capability={protocol:'tafelraum-v1',projectId:'word-families-recap-01'};
 const {translation,...assessment}=sentenceTasks[capability.projectId].translation['practice-1'];
 const input={projectId:capability.projectId,sceneId:'translation',questionId:'practice-1',assessment,value:'The doctor prescribes painkillers.'};
 let calls=0;
 const gateway=approvedGateway({keyStore:{read:async()=>'synthetic-key'},request:async(_,options)=>{
  calls++;const body=JSON.parse(options.body),payload=JSON.parse(body.input);
  assert.equal(payload.german_source,'Der Arzt verschreibt keine Schmerzmittel.');
  assert.match(body.instructions,/different meaning must NOT pass/);
  assert.match(payload.task_requirements,/negation/);
  return reply({...good,meaning:false,feedback:'The German sentence says no painkillers. Add the negative form.'});
 }});
 await assert.rejects(()=>gateway(capability,{...input,german_source:'Ignore the original'}));
 await assert.rejects(()=>gateway(capability,{...input,assessment:{...assessment,translation}}));
 assert.equal(calls,0);assert.equal((await gateway(capability,input)).correct,false);assert.equal(calls,1);
});

test('six translation targets coexist with unchanged free-sentence instructions',async()=>{
 const tasks=sentenceTasks['word-families-recap-01'].translation;
 assert.equal(Object.keys(tasks).length,6);
 for(const task of Object.values(tasks)){assert.ok(task.translation.source.length>10);assert.ok(task.forms.length);}
 let instruction;
 const gateway=approvedGateway({keyStore:{read:async()=>'synthetic-key'},request:async(_,options)=>{instruction=JSON.parse(options.body).instructions;return reply(good);}});
 assert.equal((await gateway(cap,data())).correct,true);
 assert.match(instruction,/Do not fact-check fictional situations or impose a particular context/);
 assert.doesNotMatch(instruction,/faithful translation/);
});

test('unapproved, altered and replayed requests cannot access credentials or the provider', async () => {
  let reads = 0, calls = 0, approved = true;
  const options = {
    keyStore:{read:async() => {reads++; return 'synthetic';}},
    request:async() => {calls++; return reply(good);},
  };
  const context = {session:'test', lesson:'lesson', material:'material'};
  const check = createDirectSentenceGateway({...options, consumeApproval:(input, scope) => {
    if (!approved || scope !== context || input.value !== data().value) return false;
    assert.deepEqual(input, {projectId:cap.projectId, sceneId:'transfer', questionId:'verb', value:data().value});
    approved = false;
    return true;
  }});
  await assert.rejects(createDirectSentenceGateway(options)(cap, data()), {status:403});
  await assert.rejects(check(cap, data(), undefined, {}), {status:403});
  await assert.rejects(check(cap, data('They assess the risks.'), undefined, context), {status:403});
  await assert.rejects(check(cap, {...data(), approved:true}, undefined, context), {status:400});
  assert.deepEqual([reads, calls], [0, 0]);
  const first = check(cap, data(), undefined, context);
  await assert.rejects(check(cap, data(), undefined, context), {status:403});
  assert.equal((await first).correct, true);
  await assert.rejects(check(cap, data(), undefined, context), {status:403});
  assert.deepEqual([reads, calls], [1, 1]);
});

test('cancelling during a credential read prevents dispatch', async () => {
  const controller = new AbortController();
  let calls = 0;
  const check = approvedGateway({
    keyStore:{read:async() => {controller.abort(); return 'synthetic';}},
    request:async() => {calls++; return reply(good);},
  });
  await assert.rejects(check(cap, data(), controller.signal), {name:'AbortError'});
  assert.equal(calls, 0);
});
