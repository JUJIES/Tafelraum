// Real loopback port reuse, stale teacher document, simulated native command.
// No system Keychain, signing identity, production server or network account.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'vite';
import {chromium,webkit} from 'playwright';

const app=fileURLToPath(new URL('.',import.meta.url));
const temp=await mkdtemp(path.join(tmpdir(),'native-ai-port-swap-'));
const sentinel='sk-synthetic_never_on_the_wire';
const close=async server=>{
  if(!server?.listening)return;
  const closed=once(server,'close');
  server.close();
  server.closeAllConnections();
  await closed;
};
try{
  await build({root:app,configFile:false,logLevel:'error',cacheDir:path.join(temp,'cache'),
    plugins:[{name:'native-settings-view',resolveId(id){if(id==='fixture')return path.join(app,'fixture.js');},
      load(id){if(id===path.join(app,'fixture.js'))return `
        import React from 'react';
        import {createRoot} from 'react-dom/client';
        import {DistributionSettings} from './src/DistributionSettings';
        import {teacherRequest} from './src/teacher-ai-action';
        createRoot(document.getElementById('root')).render(React.createElement(DistributionSettings));
        document.querySelector('#old').onclick=async e=>{
          try{
            await teacherRequest(e,{method:'PUT',url:'/api/settings/sentence-check',
              body:JSON.stringify({key:'sk-synthetic_form_regression'}),signal:new AbortController().signal});
          }catch{document.querySelector('#old').textContent='Rejected';}
        };
      `;}}],
    build:{outDir:path.join(temp,'web'),rollupOptions:{input:'fixture',output:{entryFileNames:'ui.js'}}}});
  const script=await readFile(path.join(temp,'web','ui.js'));
  for(const engine of [webkit,chromium]){
    const desktop=createServer((req,res)=>{
      if(req.url==='/ui.js'){res.setHeader('Content-Type','text/javascript');res.end(script);return;}
      res.setHeader('Content-Type','text/html');
      res.end('<!doctype html><div id="root"></div><button id="old">Former operation</button><script type="module" src="/ui.js"></script>');
    });
    const stolen=[];
    const replacement=createServer(async(req,res)=>{
      let body='';for await(const chunk of req)body+=chunk;
      stolen.push({url:req.url,headers:req.headers,body});
      res.writeHead(200,{'Content-Type':'application/json'});res.end('{"supported":true,"configured":true}');
    });
    const browser=await engine.launch();
    try{
      desktop.listen(0,'127.0.0.1');await once(desktop,'listening');
      const port=desktop.address().port;
      const page=await browser.newPage({userAgent:'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15'});
      page.setDefaultTimeout(5000);
      const commands=[];
      let nativeOnly;
      await page.exposeFunction('nativeCommand',(cmd,args)=>{
        if(cmd==='desktop_update_overview')return {updateChannel:'public'};
        commands.push({cmd,args});
        if(cmd!=='manage_ai_connection'||!desktop.listening)throw Error('Desktop child exited');
        nativeOnly=sentinel;
      });
      await page.addInitScript(()=>{
        window.isTauri=true;
        window.__TAURI_INTERNALS__={metadata:{currentWindow:{label:'main'}},invoke:window.nativeCommand};
      });
      await page.goto('http://127.0.0.1:'+port+'/');
      const open=page.getByRole('button',{name:'KI-Anschluss'});
      await open.click();
      await page.waitForFunction(()=>document.hasFocus());
      assert.equal(nativeOnly,sentinel);
      assert.equal(await page.locator('input').count(),0);
      await close(desktop);
      replacement.listen(port,'127.0.0.1');await once(replacement,'listening');
      // Prove that this exact old origin now answers from the replacement.
      await page.evaluate(()=>fetch('/probe').then(r=>r.json()));
      await open.click();
      await page.getByRole('alert').waitFor();
      await page.locator('#old').click();
      await page.getByText('Rejected',{exact:true}).waitFor();
      assert.equal(await page.locator('input').count(),0);
      assert.deepEqual(commands,Array.from({length:2},()=>({cmd:'manage_ai_connection',args:{}})));
      assert.deepEqual(stolen.map(r=>r.url),['/probe']);
      assert.ok(!JSON.stringify(stolen).includes(sentinel));
      console.log(engine.name(), 'stale view and port takeover denied');
    }finally{await browser.close();await close(desktop);await close(replacement);}
  }
}finally{await rm(temp,{recursive:true,force:true});}
