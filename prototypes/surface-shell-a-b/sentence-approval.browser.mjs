// Run explicitly with Node. Fresh synthetic desktop server and real opaque frames.
// Only Tauri window events, the native callback, credentials and provider are simulated.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {PassThrough} from 'node:stream';
import {fileURLToPath} from 'node:url';
import {build} from 'vite';
import {chromium,webkit} from 'playwright';
import {createDesktopServer} from './desktop-server.mjs';
import {createTeacherApprovalPipe} from './ai-settings-extension.mjs';
import {sentenceTasks} from './sentence-check-tasks.mjs';

const app=fileURLToPath(new URL('./',import.meta.url));
const root=await mkdtemp(path.join(tmpdir(),'sentence-approval-browser-'));
const webRoot=path.join(root,'web'),archiveRoot=path.join(root,'archive');
const projectId='words-in-context-01';
const task={projectId,sceneId:'transfer',questionId:'verb',assessment:sentenceTasks[projectId].transfer.verb};
const channel=randomUUID();
const input=new PassThrough(),output=new PassThrough();
const approval=createTeacherApprovalPipe(input,output);
const nativeRelease={schemaVersion:1,channel:'public',identifier:'app.jujies.tafelraum.public',port:49318};
let teacher,room,browser,server,reads=0,checks=0,configured=false,alter=false,repeat=false,late=false;
const errors=[];
output.on('data',async bytes=>{
  const [,challenge,id,digest]=bytes.toString().trim().split(' ');
  if(late)await new Promise(resolve=>setTimeout(resolve,3200));
  const result=await teacher.evaluate(({id,digest})=>{
    if(!document.hasFocus()||!navigator.userActivation.isActive)return false;
    const consume=window.tafelraumConsumeTeacherAiAction;
    const accepted=consume?.(id,digest)===true;
    if(consume?.(id,digest)===true)throw Error('Replayed challenge');
    return accepted;
  },{id,digest:alter?'0'.repeat(64):digest}).catch(error=>{errors.push(String(error));return false;});
  input.write('TAFELRAUM_AI_REPLY '+challenge+(result?' yes':' no')+'\n');
  if(repeat)input.write('TAFELRAUM_AI_REPLY '+challenge+' yes\n');
});

async function start(){
  await build({root:app,configFile:false,logLevel:'error',cacheDir:path.join(root,'cache'),
    plugins:[{name:'teacher-test',resolveId(id){if(id==='teacher-test')return path.join(app,'teacher-test.js');},
      load(id){if(id===path.join(app,'teacher-test.js'))return `
        import React from 'react';
        import {createRoot} from 'react-dom/client';
        import {DistributionSettings} from './src/DistributionSettings';
        import {bindSentenceCheckFrame} from './src/canvas/interactive-html-sentence-check';
        import './src/styles.css';
        if(location.pathname==='/')createRoot(document.querySelector('#settings')).render(React.createElement(DistributionSettings));
        const frame=document.querySelector('#material');
        window.disposeFrame=bindSentenceCheckFrame(frame,frame.getAttribute('src'));
        window.loaded=true;
      `;}}],
    build:{outDir:webRoot,write:true,rollupOptions:{input:'teacher-test',output:{entryFileNames:'test.js',assetFileNames:'test.[ext]'}}}});
  for(const name of ['index','room']){
    const isRoom=name==='room';
    const url='/api/archive/lessons/lesson-start/materials/interactive/bite/index.html';
    await writeFile(path.join(webRoot,name+'.html'),`<!doctype html><html lang="de"><head><link rel="stylesheet" href="/test.css"></head>
      <body><div class="app-shell"><div id="settings" style="width:280px"></div>
      <div ${isRoom?'data-room-material-id':'data-canvas-element-id'}="board-1">
        <iframe id="material" width="480" height="220" sandbox="allow-scripts" src="${url}${isRoom?'?tafelraum-playback=passive':''}"></iframe>
        <iframe id="preview" sandbox="allow-scripts" src="${url}"></iframe>
      </div></div><script type="module" src="/test.js"></script></body></html>`);
  }
  const status=()=>({configured,supported:true});
  const aiKeyStore={status,read:()=>{reads++;return 'synthetic';},save:()=>{configured=true;return status();},remove:()=>{configured=false;return status();}};
  server=await createDesktopServer({archiveRoot,webRoot,aiKeyStore,nativeSession:{nativeRelease,approval},sentenceRequest:async(url,options)=>{
    assert.equal(url,'https://api.openai.com/v1/responses');
    assert.equal(JSON.parse(JSON.parse(options.body).input).learner_sentence,'We assess the risks.');
    checks++;
    return Response.json({status:'completed',output:[{type:'message',content:[{type:'output_text',
      text:JSON.stringify({grammar:true,meaning:true,wordForm:true,taskUse:true,feedback:'Good job!'})}]}]});
  }});
  const lesson=JSON.parse(await readFile(path.join(archiveRoot,'archive.json'),'utf8')).catalog.lessons[0];
  const dir=path.join(archiveRoot,lesson.materialBasis.archivePath,'interaktiv','bite');
  await mkdir(dir,{recursive:true});
  await writeFile(path.join(dir,'manifest.json'),JSON.stringify({format:'tafelraum-interactive-html',schemaVersion:1,
    id:'bite',title:'Word families',entry:'index.html',sentenceCheck:{protocol:'tafelraum-v1',projectId}}));
  await writeFile(path.join(dir,'index.html'),`<!DOCTYPE html><html><body><input aria-label="Sentence"><button>Check</button><output></output>
    <script>let ac;const field=document.querySelector('input'),out=document.querySelector('output');
    field.oninput=()=>ac?.abort();document.querySelector('button').onclick=async()=>{
      out.textContent='Waiting';ac=new AbortController();
      try{out.textContent=(await window.tafelraumSentenceCheck.check({...${JSON.stringify(task)},value:field.value},{signal:ac.signal})).feedback;}
      catch{out.textContent='Unavailable';}
    };</script></body></html>`);
  return 'http://127.0.0.1:'+server.address().port;
}

async function exercise(engine,origin){
  browser=await engine.launch({headless:true});
  const context=await browser.newContext({viewport:{width:1200,height:760}});
  await context.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
  teacher=await context.newPage();room=await context.newPage();
  const initial=checks;
  for(const [page,label] of [[teacher,'main'],[room,'room-canvas']]){
    page.setDefaultTimeout(4000);
    page.on('pageerror',e=>errors.push(String(e)));
    await page.exposeFunction('relay',async (target,event,payload)=>{
      const destination=target==='main'?teacher:room;
      await destination.evaluate(({event,payload})=>window.deliver(event,payload),{event,payload});
    });
    await page.addInitScript(({label,channel})=>{
      if(top!==window)return;
      const callbacks=new Map(),listeners=new Map();
      window.isTauri=true;
      window.deliver=(event,payload)=>{for(const [key,id] of listeners)if(key===event)callbacks.get(id)?.({payload});};
      window.__TAURI_EVENT_PLUGIN_INTERNALS__={unregisterListener:event=>listeners.delete(event)};
      window.__TAURI_INTERNALS__={metadata:{currentWindow:{label}},
        transformCallback(cb){callbacks.set(callbacks.size+1,cb);return callbacks.size;},
        async invoke(cmd,args){
          if(cmd==='desktop_update_overview')return {updateChannel:'public'};
          if(cmd==='room_display_transition')return !window.rejectedChannel&&args.channel===channel&&args.action==='isOpen';
          if(cmd==='plugin:event|listen'){listeners.set(args.event,args.handler);return args.handler;}
          if(cmd==='plugin:event|unlisten')return;
          if(cmd==='plugin:event|emit_to')return window.relay(args.target.label,args.event,args.payload);
          throw Error(cmd);
        }};
    },{label,channel});
    await page.goto(origin+(page===teacher?'/':'/room.html?channel='+channel));
    await page.waitForFunction(()=>window.loaded);
  }
  await teacher.bringToFront();
  if(engine===webkit)await teacher.evaluate(()=>document.documentElement.dataset.theme='dark');
  await teacher.getByRole('button',{name:'KI-Anschluss',exact:true}).click();
  const dialog=teacher.getByRole('dialog');
  await dialog.getByText('Nicht hinterlegt',{exact:true}).waitFor();
  if(process.env.TAFELRAUM_AI_SCREENSHOT)await dialog.screenshot({path:process.env.TAFELRAUM_AI_SCREENSHOT+'.settings.png'});
  await dialog.locator('input').fill('sk-synthetic_not_a_real_credential');
  await dialog.getByText('Speichern',{exact:true}).click();
  await dialog.getByText('Hinterlegt',{exact:true}).waitFor();
  assert.equal(await dialog.locator('input').inputValue(),'');
  await dialog.getByText('Entfernen',{exact:true}).click();
  await dialog.getByText('Nicht hinterlegt',{exact:true}).waitFor();
  await dialog.getByLabel('KI-Anschluss schließen').click();
  const panel=teacher.locator('.sentence-approval');
  const send=panel.getByText('Einmal senden',{exact:true});
  const frame=page=>page.frameLocator('#material');
  async function ask(page,selector='#material'){
    await page.bringToFront();
    const f=page.frameLocator(selector);
    await f.locator('input').fill('We assess the risks.');
    await f.locator('button').click();
  }
  // Loading and scripted activation without a trusted gesture cannot prompt.
  await frame(teacher).locator('button').evaluate(button=>button.click());
  await frame(teacher).getByText('Unavailable',{exact:true}).waitFor();
  assert.equal(await panel.count(),0);
  await ask(teacher,'#preview');
  await teacher.waitForTimeout(150);
  assert.equal(await panel.count(),0);
  await ask(teacher);
  await send.waitFor();
  assert.equal(await panel.locator('blockquote').innerText(),'We assess the risks.');
  assert.equal(reads,initial);
  if(process.env.TAFELRAUM_AI_SCREENSHOT)await panel.screenshot({path:process.env.TAFELRAUM_AI_SCREENSHOT});
  await frame(teacher).locator('button').evaluate(button=>{
    for(let i=0;i<8;i++)button.click();
  });
  assert.equal(await panel.count(),1);
  await send.evaluate(button=>button.click());
  assert.equal(checks,initial);
  repeat=true;
  await send.click();
  await frame(teacher).getByText('Good job!',{exact:true}).waitFor();
  assert.equal(checks,initial+1);
  await teacher.waitForTimeout(950);
  await teacher.evaluate(()=>window.rejectedChannel=true);
  await ask(room);
  await frame(room).getByText('Unavailable',{exact:true}).waitFor();
  assert.equal(await panel.count(),0);
  await teacher.evaluate(()=>window.rejectedChannel=false);
  await teacher.waitForTimeout(950);
  await ask(room);
  await send.waitFor();
  assert.equal(await room.locator('.sentence-approval').count(),0);
  await teacher.bringToFront();
  await send.click();
  await frame(room).getByText('Good job!',{exact:true}).waitFor();
  assert.equal(checks,initial+2);
  await teacher.waitForTimeout(950);
  alter=true;
  await ask(teacher);await send.click();
  await frame(teacher).getByText('Unavailable',{exact:true}).waitFor();
  alter=false;
  assert.equal(checks,initial+2);
  await teacher.waitForTimeout(950);
  await ask(teacher);await send.waitFor();
  await frame(teacher).locator('input').fill('Changed.');
  await panel.waitFor({state:'hidden'});
  await teacher.waitForTimeout(950);
  await ask(room);await send.waitFor();
  await room.evaluate(()=>{window.disposeFrame();document.querySelector('#material').remove();});
  await panel.waitFor({state:'hidden'});
  await teacher.waitForTimeout(950);
  await ask(teacher);await send.waitFor();
  await teacher.evaluate(()=>document.querySelector('#material').inert=true);
  await panel.waitFor({state:'hidden'});
  await teacher.evaluate(()=>document.querySelector('#material').inert=false);
  await teacher.waitForTimeout(950);
  await ask(teacher);await send.waitFor();
  await teacher.evaluate(()=>{document.querySelector('#material').src='about:blank';});
  await panel.waitFor({state:'hidden'});
  if(engine===chromium){
    await teacher.reload();
    await teacher.waitForFunction(()=>window.loaded);
    late=true;
    await ask(teacher);await send.click();
    await frame(teacher).getByText('Unavailable',{exact:true}).waitFor({timeout:5500});
    late=false;
    await teacher.waitForTimeout(400);
    await ask(teacher);await send.waitFor();
    const started=Date.now();
    await panel.waitFor({state:'hidden',timeout:23000});
    assert.ok(Date.now()-started>=19000,'Expired before the decision deadline');
    await frame(teacher).getByText('Unavailable',{exact:true}).waitFor();
  }
  assert.equal(checks,initial+2);
  assert.equal(reads,initial+2);
  assert.deepEqual(errors,[]);
  await browser.close();browser=null;
  console.log(engine.name(),'OK');
}
try{
  const origin=await start();
  for(const engine of [chromium,webkit])await exercise(engine,origin);
}finally{
  await browser?.close();
  approval.close();
  if(server)await new Promise(resolve=>server.close(resolve));
  await rm(root,{recursive:true,force:true});
}
