// node sentence-frame.browser.mjs — real desktop redirects, sandbox and approval UI.
// Only native window transport and the paid request are replaced.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'vite';
import {chromium,webkit} from 'playwright';
import {createDesktopServer} from './desktop-server.mjs';
import {sentenceTasks} from './sentence-check-tasks.mjs';

const root=await mkdtemp(path.join(tmpdir(),'sentence-frame-'));
const app=fileURLToPath(new URL('./',import.meta.url));
const webRoot=path.join(root,'web'),archiveRoot=path.join(root,'archive');
const projectId='words-in-context-01',channel=randomUUID();
const request={projectId,sceneId:'transfer',questionId:'verb',value:'We assess the risks.',
  assessment:sentenceTasks[projectId].transfer.verb};
const source='/api/archive/lessons/lesson-start/materials/interactive/bite/index.html';
const foreign='https://replacement.invalid/';
let server;

async function setup(){
  const modules={
    'frame-main':`
      import {bindSentenceCheckFrame} from './src/canvas/interactive-html-sentence-check';
      const frame=document.querySelector('iframe');
      bindSentenceCheckFrame(frame,frame.getAttribute('src'));
      window.calls=0;
    `,
    '../teacher-ai-action':`
      export const aiWindow=()=>location.pathname==='/'?'main':'room-canvas';
      export const hasNativeAi=async()=>true;
      export async function teacherRequest(event,{signal}){
        if(!event.isTrusted)throw Error('Missing user action');
        ++window.calls;
        // Deliberately resolve even after abort, like a late provider reply.
        return new Promise(resolve=>{
          window.complete=feedback=>resolve(Response.json({correct:true,feedback}));
          signal.addEventListener('abort',()=>window.aborted=true,{once:true});
        });
      }
    `,
    '@tauri-apps/api/core':'export const invoke=async()=>true;',
    '@tauri-apps/api/event':`
      const bus=new BroadcastChannel('frame-test');
      export async function emitTo(target,event,payload){bus.postMessage(payload);}
      export async function listen(event,fn){bus.onmessage=e=>fn({payload:e.data});return ()=>bus.close();}
    `,
  };
  await build({root:app,configFile:false,logLevel:'error',cacheDir:path.join(root,'cache'),
    plugins:[{name:'frame-fixture',enforce:'pre',
      resolveId(id){
        if(id==='frame-main')return path.join(app,'frame-main.js');
        if(Object.hasOwn(modules,id))return '\0'+id;
      },
      load(id){
        if(id===path.join(app,'frame-main.js'))return modules['frame-main'];
        if(id.startsWith('\0'))return modules[id.slice(1)];
      }}],
    build:{outDir:webRoot,rollupOptions:{input:'frame-main',output:{entryFileNames:'test.js'}}}});
  for(const room of [false,true]){
    await writeFile(path.join(webRoot,room?'room.html':'index.html'),`<!doctype html><html lang="de">
      <body><div ${room?'data-room-material-id':'data-canvas-element-id'}="same-instance">
      <iframe sandbox="allow-scripts" src="${source}${room?'?tafelraum-playback=passive':''}"></iframe>
      </div><script type="module" src="/test.js"></script></body></html>`);
  }
  server=await createDesktopServer({webRoot,archiveRoot});
  const lesson=JSON.parse(await readFile(path.join(archiveRoot,'archive.json'),'utf8')).catalog.lessons[0];
  const dir=path.join(archiveRoot,lesson.materialBasis.archivePath,'interaktiv','bite');
  await mkdir(dir,{recursive:true});
  await writeFile(path.join(dir,'manifest.json'),JSON.stringify({format:'tafelraum-interactive-html',
    schemaVersion:1,id:'bite',title:'Word families',entry:'index.html',sentenceCheck:{protocol:'tafelraum-v1',projectId}}));
  await writeFile(path.join(dir,'index.html'),`<!doctype html><body><button>Check</button><output>Idle</output>
    <script>
    const out=document.querySelector('output');
    document.querySelector('button').onclick=async()=>{
      out.textContent='Waiting';
      try{out.textContent=(await tafelraumSentenceCheck.check(${JSON.stringify(request)})).feedback;}
      catch{out.textContent='Cancelled';}
    };
    </script></body>`);
  return 'http://127.0.0.1:'+server.address().port;
}

async function exercise(engine,origin){
  const browser=await engine.launch();
  try{
    const context=await browser.newContext();
    await context.route('**/*',route=>{
      const url=route.request().url();
      if(url.startsWith(origin+'/'))return route.continue();
      if(url!==foreign)return route.abort();
      return route.fulfill({contentType:'text/html',body:`<button>Forge</button><output>Idle</output><script>
        const out=document.querySelector('output');
        onmessage=e=>{if(e.data.type==='tafelraum:sentence-result')out.textContent='Leaked';};
        document.querySelector('button').onclick=()=>{
          const msg={type:'tafelraum:sentence-check',id:'reused',request:${JSON.stringify(request)}};
          parent.postMessage(msg,'*');
          const {port1,port2}=new MessageChannel();
          port1.onmessage=({data})=>{
            if(data.type==='probe')port1.postMessage({type:'ready',probe:data.probe,href:${JSON.stringify(origin+source)}});
            if(data.type==='result')out.textContent=data.error?'Rejected':'Leaked';
          };
          parent.postMessage(msg,'*',[port2]);
        };
      </script>`});
    });
    const teacher=await context.newPage(),room=await context.newPage();
    for(const page of [teacher,room]){
      page.setDefaultTimeout(4000);
      await page.goto(origin+(page===teacher?'/':'/room.html?channel='+channel));
      await page.waitForFunction(()=>window.calls===0);
    }
    const panel=teacher.locator('.sentence-approval');
    const approve=async()=>{await teacher.bringToFront();await panel.locator('button').last().click();};
    let calls=0;
    for(const page of [teacher,room]){
      const frame=page.frameLocator('iframe');
      const check=async()=>{
        await page.bringToFront();
        await frame.getByText('Check',{exact:true}).click();
        await panel.waitFor();
      };
      const navigate=async href=>{
        await frame.locator('button').evaluate((_,href)=>href?location.assign(href):location.reload(),href);
        await frame.getByText(href?'Forge':'Idle',{exact:true}).waitFor();
        await panel.waitFor({state:'hidden'});
      };
      await check();
      await navigate(null);
      assert.equal(await teacher.evaluate(()=>window.calls),calls);
      await page.waitForTimeout(950); // Existing host cooldown.
      await check();
      await teacher.evaluate(()=>window.aborted=false);
      await approve();
      await teacher.waitForFunction(n=>window.calls===n,++calls);
      await navigate(foreign);
      await teacher.waitForFunction(()=>window.aborted);
      await teacher.evaluate(()=>window.completeLate=window.complete);
      await page.bringToFront();
      await page.waitForTimeout(950);
      await frame.getByText('Forge').click();
      await frame.getByText('Rejected').waitFor();
      assert.equal(await panel.count(),0);
      assert.equal(await teacher.evaluate(()=>window.calls),calls);
      await page.locator('iframe').evaluate(f=>f.setAttribute('src',f.getAttribute('src')));
      await frame.getByText('Idle').waitFor();
      await page.waitForTimeout(950);
      await check();
      await approve();
      await teacher.waitForFunction(n=>window.calls===n,++calls);
      await teacher.evaluate(()=>window.completeLate('Late'));
      await teacher.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      assert.equal(await frame.locator('output').textContent(),'Waiting');
      assert.equal(await panel.count(),1);
      await teacher.evaluate(()=>window.complete('Fresh'));
      await frame.getByText('Fresh').waitFor();
      await page.waitForTimeout(950);
    }
    console.log(engine.name(),'Teacher + Room: reload, self-navigation, forgery, late reply and fresh check OK');
  }finally{await browser.close();}
}

try{
  const origin=await setup();
  for(const engine of [chromium,webkit])await exercise(engine,origin);
}finally{
  if(server)await new Promise(resolve=>server.close(resolve));
  await rm(root,{recursive:true,force:true});
}
