import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createCanvasAgentBroker,createTeachingAgentBroker} from './canvas-agent-server.mjs';
import {readCanvasAgentCommand} from './canvas-agent-protocol.mjs';

test('commands reject invalid geometry, arbitrary engine payloads and ambiguous keys',()=>{
 assert.throws(()=>readCanvasAgentCommand({type:'apply',expectedRevision:'r',operations:[{type:'eval',key:'a',x:0,y:0}]}));
 assert.throws(()=>readCanvasAgentCommand({type:'apply',expectedRevision:'r',operations:[{type:'shape',key:'a',x:NaN,y:0,width:20,height:30}]}));
 assert.throws(()=>readCanvasAgentCommand({type:'apply',expectedRevision:'r',operations:[1,2].map(()=>({type:'text',key:'same',x:0,y:0,text:'hi'}))}));
 const command=readCanvasAgentCommand({type:'apply',expectedRevision:'r',operations:[{type:'shape',key:'a',x:0,y:0,width:20,height:30,customData:{evil:true}}]});
 assert.equal(command.operations[0].customData,undefined);
 assert.throws(()=>readCanvasAgentCommand({type:'clip',expectedRevision:'r',number:1,rect:{x:0,y:0,width:0,height:20}}));
 assert.deepEqual(readCanvasAgentCommand({type:'undo',expectedRevision:'r',undoId:'valid',elements:[{}]}),
  {type:'undo',expectedRevision:'r',undoId:'valid'});
 assert.throws(()=>readCanvasAgentCommand({type:'undo',expectedRevision:'r'}),/Bestätigter Canvas-Schritt/);
});

test('broker delivers once, preserves request identity, isolates sessions and rejects foreign origins',async t=>{
 let clock=Date.now();const broker=createCanvasAgentBroker({now:()=>clock,pollMs:5,leaseMs:1000});
 const server=createServer((req,res)=>void broker.middleware(req,res,()=>{res.writeHead(404);res.end();}));await new Promise(r=>server.listen(0,'127.0.0.1',r));
 t.after(()=>{broker.close();server.closeAllConnections();server.close();});
 const base=`http://127.0.0.1:${server.address().port}/api/canvas-agent`;
 const send=async(path,body,headers={},method=body===undefined?'GET':'POST')=>{const r=await fetch(base+path,{method,headers:{'X-Tafelraum-Agent':'1','Content-Type':'application/json',...headers},body:body===undefined?undefined:JSON.stringify(body)});return {status:r.status,body:await r.json()};};
 assert.equal((await send('/sessions',undefined,{'Origin':'https://evil.example'})).status,403);
 assert.equal((await send('/sessions',undefined,{'Origin':'null'})).status,403);
 assert.equal((await send('/sessions',undefined,{'Sec-Fetch-Site':'same-site'})).status,403);
 const host=(await send('/hosts',{lessonId:'lesson-test',title:'Test'})).body;
 const auth={Authorization:`Bearer ${host.token}`};
 assert.equal((await send('/sessions')).body.sessions.length,0,'registering alone is not a ready teacher');
 const b={requestId:'r1',lessonId:'lesson-test',command:{type:'inspect'}};
 assert.equal((await send(`/sessions/${host.id}/jobs`,{...b,lessonId:'wrong'})).status,400);
 assert.equal((await send(`/sessions/${host.id}/jobs`,b)).status,202);
 assert.equal((await send(`/sessions/${host.id}/poll`,{})).status,403);
 assert.equal((await send(`/sessions/${host.id}/poll`,{},auth)).body.job.id,'r1');
 assert.equal((await send(`/sessions/${host.id}/poll`,{},auth)).body.job,null);
 assert.equal((await send(`/sessions/${host.id}/jobs`,b)).body.status,'delivered');
 assert.equal((await send(`/sessions/${host.id}/jobs`,{...b,command:{type:'clip',expectedRevision:'r',number:1,rect:{x:0,y:0,width:50,height:50}}})).status,409);
 assert.equal((await send(`/sessions/${host.id}/jobs/r1`,{ok:true},auth,'PUT')).status,200);
 assert.equal((await send(`/sessions/${host.id}/jobs`,b)).body.status,'completed');
 assert.equal((await send(`/sessions/${host.id}/jobs/r1`)).body.result.ok,true);
 assert.equal((await send('/sessions')).body.sessions[0].token,undefined);
 clock+=1001;assert.equal((await send(`/sessions/${host.id}/jobs/r1`)).status,409);
});


test('expired jobs release the queue without replay; delivered work requires inspection and accepts a late result',async t=>{
 let clock=Date.now();
 const broker=createCanvasAgentBroker({now:()=>clock,pollMs:1,leaseMs:120000});
 const server=createServer((req,res)=>void broker.middleware(req,res,()=>res.end()));
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>{broker.close();server.closeAllConnections();server.close();});
 const base='http://127.0.0.1:'+server.address().port+'/api/canvas-agent';
 async function send(route,body,token,method='POST'){
  const response=await fetch(base+route,{method,headers:{'X-Tafelraum-Agent':'1','Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:body===undefined?undefined:JSON.stringify(body)});
  return {status:response.status,value:await response.json()};
 }
 const host=(await send('/hosts',{lessonId:'test',title:'Test'})).value;
 const jobs='/sessions/'+host.id+'/jobs',poll='/sessions/'+host.id+'/poll';
 const command={type:'clip',expectedRevision:'revision',number:1,rect:{x:0,y:0,width:100,height:100}};
 const submit=(id,cmd=command)=>send(jobs,{lessonId:'test',requestId:id,command:cmd});
 await submit('never-delivered');
 clock+=30001;
 assert.equal((await send(jobs+'/never-delivered',undefined,undefined,'GET')).value.status,'expired');
 assert.equal((await submit('never-delivered')).value.status,'expired');
 assert.equal((await submit('lost-ack')).status,202);
 await send(poll,{},host.token);
 clock+=30001;
 assert.equal((await send(jobs+'/lost-ack',undefined,undefined,'GET')).value.status,'unconfirmed');
 assert.equal((await submit('unsafe-retry')).status,409);
 assert.equal((await submit('inspect',{type:'inspect'})).status,202);
 assert.equal((await send(poll,{},host.token)).value.job.id,'inspect');
 await send(jobs+'/inspect',{ok:true},host.token,'PUT');
 assert.equal((await submit('next')).status,202);
 assert.equal((await send(jobs+'/lost-ack',{ok:true,applied:true,persisted:true},host.token,'PUT')).status,200);
 const late=(await send(jobs+'/lost-ack',undefined,undefined,'GET')).value;
 assert.equal(late.status,'completed');assert.equal(late.result.persisted,true);
 assert.equal((await submit('lost-ack')).value.status,'completed');
});

test('selection is explicit and terminal, removal is bounded across the whole batch', async () => {
 const {isSelectionOnly}=await import('./canvas-agent-protocol.mjs');
 const apply=(operations,viewport)=>readCanvasAgentCommand({type:'apply',expectedRevision:'r',operations,viewport});
 const select=(...elementIds)=>({type:'select',elementIds});
 const erase=(...elementIds)=>({type:'remove',mode:'erase',elementIds});
 const ids=Array.from({length:500},(_,i)=>'ink_'+i);
 assert.ok(isSelectionOnly(apply([select()])));
 assert.ok(!isSelectionOnly(apply([erase(...ids),select('board')])));
 const text={type:'setText',elementId:'a',text:'x'};
 for(const ops of [[select(),text],[select(),select()],[erase()],[erase('*')],[erase('a','a')],
  [erase('a'),erase('a')],[erase(...ids),erase('b')],[select(...ids,'b')],[select(null)],
  [erase('a'),select('a')],[text,erase('a')],[erase('a'),text],[{...erase('a'),mode:'all'}]]) {
  assert.throws(()=>apply(ops));
 }
 assert.throws(()=>apply([select()],{scrollX:0,scrollY:0,zoom:1}));
});

test('undo requires a confirmed change from the same broker session',async t=>{
 const broker=createCanvasAgentBroker({pollMs:1});
 const server=createServer((req,res)=>void broker.middleware(req,res,()=>res.end()));
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>{broker.close();server.closeAllConnections();server.close();});
 const base='http://127.0.0.1:'+server.address().port+'/api/canvas-agent';
 const send=(path,body,{token,method='POST'}={})=>fetch(base+path,{
  method,headers:{'X-Tafelraum-Agent':'1','Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},
  body:JSON.stringify(body),
 });
 const lessonId='lesson-test';
 const register=async()=>await (await send('/hosts',{lessonId,title:'Test'})).json();
 const host=await register(),other=await register();
 const initial={type:'apply',expectedRevision:'r1',operations:[{type:'text',x:30,y:20,key:'example',text:'Probe'}]};
 const undo={type:'undo',expectedRevision:'r2',undoId:'recorded'};
 const path=teacher=>'/sessions/'+teacher.id;
 const submit=(teacher,requestId,command)=>send(path(teacher)+'/jobs',{lessonId,requestId,command});
 assert.equal((await submit(host,'undo',undo)).status,409);
 assert.equal((await submit(host,'edit',initial)).status,202);
 await send(path(host)+'/poll',{},{token:host.token});
 const done={ok:true,applied:true,persisted:true,undo:{id:'recorded',revision:'r2'}};
 const acknowledge=()=>send(path(host)+'/jobs/edit',done,{token:host.token,method:'PUT'});
 assert.equal((await acknowledge()).status,200);
 assert.equal((await submit(other,'undo',undo)).status,409);
 assert.equal((await submit(host,'undo',{...undo,expectedRevision:'r1'})).status,409);
 assert.equal((await submit(host,'undo',undo)).status,202);
});

test('canvas capture is only requested in process and the image never appears in job polling', async t => {
  const broker = createCanvasAgentBroker({pollMs:5});
  const server = createServer((req,res) => void broker.middleware(req,res,() => res.end()));
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  t.after(() => {broker.close(); server.closeAllConnections(); server.close();});
  const base = 'http://127.0.0.1:' + server.address().port + '/api/canvas-agent';
  const send = (path, method, data, token) => fetch(base+path,{
    method, headers:{'X-Tafelraum-Agent':'1','Content-Type':'application/json',...(token && {Authorization:'Bearer '+token})},
    body:data === undefined ? undefined : JSON.stringify(data),
  });
  const host = await (await send('/hosts','POST',{lessonId:'test',title:'Test',capture:true})).json();
  const session = '/sessions/' + host.id;
  await send(session+'/poll','POST',{},host.token);
  const external = await send(session+'/jobs','POST',{lessonId:'test',requestId:'external',command:{type:'capture'}});
  assert.equal(external.status,400);
  const pending = broker.capture('test','frame-1');
  const {job} = await (await send(session+'/poll','POST',{},host.token)).json();
  assert.deepEqual(job.command,{type:'capture',elementId:'frame-1'});
  const path = session+'/jobs/'+job.id;
  assert.equal((await send(path,'GET')).status,404);
  const result = {image:'data:image/jpeg;base64,AAAA',revision:'r1',persistent:true,materialPaths:['lesson/material/example.htmlpack']};
  assert.equal((await send(path,'PUT',{...result,ok:true})).status,403);
  assert.equal((await send(path,'PUT',{...result,ok:true},host.token)).status,200);
  assert.deepEqual(await pending,result);
  assert.equal((await send(path,'GET')).status,404);
});

for(const [name,create,read,write] of [
  ['teaching',createTeachingAgentBroker,{type:'context'},
    {type:'openLesson',lessonId:'next',expectedLessonId:'current',expectedRevision:'r'}],
  ['canvas',createCanvasAgentBroker,{type:'inspect'},
    {type:'clip',expectedRevision:'r',number:1,rect:{x:0,y:0,width:20,height:30}}],
]) test(name+' broker keeps working beyond 256 jobs without replaying retired IDs',async t=>{
  let clock=0;
  const broker=create({now:()=>clock,leaseMs:120000,pollMs:1});
  const server=createServer((req,res)=>void broker.middleware(req,res,()=>res.end()));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>{broker.close();server.closeAllConnections();server.close();});
  const base='http://127.0.0.1:'+server.address().port+'/api/'+name+'-agent';
  const lessonId='teacher';
  let token;
  async function send(path,body,method='POST'){
    const response=await fetch(base+path,{method,headers:{'X-Tafelraum-Agent':'1','Content-Type':'application/json',
      ...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body)});
    return {status:response.status,value:await response.json()};
  }
  const host=(await send('/hosts',{lessonId,title:'Test'})).value;
  token=host.token;
  const jobs='/sessions/'+host.id+'/jobs';
  const submit=(requestId,command)=>send(jobs,{lessonId,requestId,command});
  const deliver=async(id,command)=>{
    assert.equal((await submit(id,command)).status,202);
    assert.equal((await send('/sessions/'+host.id+'/poll',{})).value.job.id,id);
  };
  const ack=(id,result={ok:true})=>send(jobs+'/'+id,result,'PUT');
  const get=id=>send(jobs+'/'+id,undefined,'GET');
  const change={ok:true,applied:true,persisted:true,undo:{id:'saved',revision:'r2'}};
  await deliver('write',write);
  await ack('write',change);
  await deliver('old-read',read);
  clock+=30001;
  await deliver('check',read);
  await ack('check');
  await deliver('missing',write);
  clock+=30001;
  assert.equal((await ack('old-read')).status,200);
  assert.equal((await submit('unsafe',write)).value.code,'inspection_required');
  for(let i=0;i<260;i++){
    await deliver('read'+i,read);
    assert.equal((await ack('read'+i)).status,200);
  }
  assert.equal((await get('write')).value.code,'result_expired');
  assert.equal((await submit('write',write)).status,410);
  assert.equal((await submit('read0',write)).status,410);
  assert.equal((await submit('read259',read)).value.status,'completed');
  assert.equal((await get('missing')).value.status,'unconfirmed');
  assert.equal((await ack('missing',{ok:false})).status,200);
  assert.equal((await submit('missing',write)).value.status,'completed');
  await deliver('next',name==='canvas'?{type:'undo',undoId:'saved',expectedRevision:'r2'}:write);
  assert.equal((await ack('next')).status,200);
});

test('material swaps require an unambiguous placement and preserve normal additions', () => {
 const swap={type:'material',key:'new',path:'interaktiv/new',replaceElementId:'sheet'};
 const drop={type:'remove',mode:'placement',elementIds:['sheet']};
 const apply=(...operations)=>readCanvasAgentCommand({type:'apply',expectedRevision:'r',operations});
 const add={type:'material',key:'extra',path:swap.path,x:25,y:40};
 for(const size of [{width:400},{height:300},{width:400,height:300}]){
  const sized={...add,...size};
  assert.deepEqual(apply(sized).operations,[sized]);
  assert.throws(()=>apply({...swap,...size}));
 }
 for(const width of [null,0,-1,'480',Infinity,20001])assert.throws(()=>apply({...add,width}));
 const command=apply(swap,add);
 assert.deepEqual(command.operations,[{...swap,x:0,y:0},add]);
 assert.deepEqual(readCanvasAgentCommand(command),command);
 assert.deepEqual(apply(drop).operations,[drop]);
 for(const ops of [[drop,swap],[swap,drop],[swap,{...swap,key:'again'}],[{...swap,replaceElementId:''}],[{...swap,replaceElementId:'*'}]])assert.throws(()=>apply(...ops));
});

test('closed brokers reject new teacher connections during HTTP drain', async t => {
  for (const [name, create] of [['canvas', createCanvasAgentBroker], ['teaching', createTeachingAgentBroker]]) {
    const broker = create();
    const server = createServer((req, res) => void broker.middleware(req, res, () => res.writeHead(404).end()));
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => server.close());
    broker.close();
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/${name}-agent/hosts`, {
      method: 'POST', headers: {'x-tafelraum-agent': '1'},
      body: JSON.stringify({lessonId: 'lesson', title: 'Synthetic'}),
    });
    assert.equal(response.status, 503);
    assert.equal(response.headers.get('connection'), 'close');
    await response.body.cancel();
  }
});

test('native drawing commands are stable through host, broker and kit validation',()=>{
 const apply=operations=>readCanvasAgentCommand({type:'apply',expectedRevision:'r',operations});
 const card={type:'shape',key:'card',x:10,y:15,width:180,height:80,label:{text:'Wind'},strokeWidth:2};
 const line={type:'line',key:'axis',start:{x:0,y:20},end:{x:0,y:130},strokeStyle:'dotted'};
 const arrow={type:'arrow',key:'link',start:{key:'card'},end:{elementId:'existing'}};
 const style={type:'style',target:{key:'link'},color:'#223344'};
 const command=apply([card,line,arrow,style]);
 assert.deepEqual(readCanvasAgentCommand(command),command);
 assert.equal(command.operations[0].label.fontSize,28);
 assert.deepEqual(command.operations[2],arrow);
 for(const ops of [
   [arrow,card],[card,{...arrow,end:{key:'card'}}],[card,{...arrow,end:{elementId:'a',key:'card'}}],
   [card,{...arrow,start:{key:'card',x:0,y:10}}],[card,{...line,start:{key:'card'}}],
   [{...line,end:line.start}],[{...line,strokeWidth:0}],[{...line,strokeStyle:'unknown'}],
   [{...card,label:{text:' '}}],[{...card,label:{text:'a',fontSize:999}}],
   [card,arrow,{type:'remove',mode:'object',elementIds:['existing']}],
   [{type:'style',target:{elementId:'a'},locked:false}],[card,arrow,{...style,color:'red'}],
   Array.from({length:101},(_,i)=>({...line,key:'line'+i})),
 ])assert.throws(()=>apply(ops));
 const sanitized=apply([{...card,label:{text:'A',containerId:'evil'}},
   {...arrow,startBinding:{elementId:'evil'}},{...style,locked:false}]);
 assert.equal(sanitized.operations[0].label.containerId,undefined);
 assert.equal(sanitized.operations[1].startBinding,undefined);
 assert.equal(sanitized.operations[2].locked,undefined);
});

test('drawing sets resolve prior keys and reject partial request syntax',()=>{
 const apply=(...operations)=>readCanvasAgentCommand({type:'apply',expectedRevision:'r',operations});
 const a={type:'text',key:'a',text:'Hi',x:10,y:15};
 const targets=[{key:'a'},{elementId:'b'}];
 const group={type:'group',targets},move={type:'move',targets,dx:1,dy:-2};
 const result=apply(a,group,move,{type:'ungroup',targets});
 assert.deepEqual(readCanvasAgentCommand(result),result);
 assert.throws(()=>apply(group,a));
 assert.throws(()=>apply(a,{...move,dx:Infinity}));
 assert.throws(()=>apply(a,{...group,targets:targets.slice(1)}));
 assert.throws(()=>apply(a,{...group,targets:[targets[0],targets[0]]}));
 assert.throws(()=>apply(a,group,{type:'remove',mode:'object',elementIds:['b']}));
});

test('setText accepts an unambiguous target and canonicalizes before approval',()=>{
 const edit=fields=>readCanvasAgentCommand({type:'apply',expectedRevision:'r',operations:[{type:'setText',text:'Hi',...fields}]});
 assert.deepEqual(edit({target:{elementId:'title'}}),edit({elementId:'title'}));
 assert.throws(()=>edit({target:{elementId:'title'},elementId:'other'}));
 assert.throws(()=>edit({target:{key:'missing'}}));
});
