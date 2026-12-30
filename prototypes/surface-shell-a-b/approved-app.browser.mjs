// Built web app, synthetic native reply, empty archive. No real port or provider.
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {chromium,webkit} from 'playwright';
import {expect} from 'playwright/test';
import {createDesktopServer} from './desktop-server.mjs';

const origin='http://127.0.0.1:49318';
const app={id:'synthetic',name:'TestApp',sourceUrl:'https://synthetic.invalid/teacher?embed=1',
  directUrl:'https://synthetic.invalid/teacher',defaultViewport:{width:1000,height:720},
  roomView:{protocol:'rrweb-2.2-v1'},iconUrl:'data:image/svg+xml;base64,PHN2Zy8+'};
for(const engine of [chromium,webkit]){
  const temp=await mkdtemp(join(tmpdir(),'approved-app-'));
  const server=await createDesktopServer({archiveRoot:join(temp,'archive'),webRoot:join(import.meta.dirname,'dist')});
  const browser=await engine.launch();
  let closing=false;
  try{
    const page=await browser.newPage({locale:'de-DE',serviceWorkers:'block'});
    page.setDefaultTimeout(7500);
    const external=[],errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.route('**/*',async route=>{
      const url=new URL(route.request().url());
      if(url.origin!==origin){
        external.push(url.href);
        return route.fulfill({contentType:'text/html',body:'<p>Test</p>'});
      }
      url.port=String(server.address().port);
      const headers=route.request().headers();
      if(headers.origin===origin) headers.origin=url.origin;
      if(headers.referer?.startsWith(origin+'/')) headers.referer=headers.referer.replace(origin,url.origin);
      try {
        const response=await route.fetch({url:url.href,headers,maxRedirects:0});
        await route.fulfill({response});
      } catch(error) {
        if(!closing) errors.push(error.message.split('\n')[0]);
      }
    });
    let enabled=false;
    await page.exposeFunction('approvedApp',()=>enabled?app:null);
    await page.addInitScript(()=>{
      window.isTauri=true;
      window.__TAURI_EVENT_PLUGIN_INTERNALS__={unregisterListener(){}};
      window.__TAURI_INTERNALS__={metadata:{currentWindow:{label:'main'}},
        transformCallback:()=>1,unregisterCallback(){},
        invoke:async cmd=>{
          if(cmd==='read_approved_app') return window.approvedApp();
          if(cmd==='desktop_update_overview') return {updateChannel:'public',updatesEnabled:true};
          if(cmd==='plugin:event|listen') return 1;
          return false;
        }};
    });
    await page.goto(origin);
    const button=page.getByRole('button',{name:'Apps',exact:true});
    await page.locator('.canvas-engine').first().waitFor();
    assert.equal(await button.count(),0);
    enabled=true;
    await page.reload();
    await button.click();
    assert.deepEqual(external,[]);
    await page.getByRole('menuitem',{name:/TestApp/}).click();
    await page.locator('iframe[src^="https://synthetic.invalid/"]').waitFor();
    assert.deepEqual(external,[app.sourceUrl]);
    const scene=join(temp,'archive/faecher/subject-start/reihen/series-start/stunden/lesson-start/board/scene.json');
    await expect.poll(()=>readFile(scene,'utf8').catch(()=>''),{timeout:8000}).toContain('embeddedAppId');
    const saved=await readFile(scene,'utf8');
    assert.doesNotMatch(saved,/synthetic\.invalid|data:image\/svg/);
    await page.reload();
    await page.locator('iframe[src^="https://synthetic.invalid/"]').waitFor();
    enabled=false;
    await page.reload();
    await page.locator('.canvas-engine').first().waitFor();
    assert.equal(await button.count(),0);
    assert.deepEqual(external,[app.sourceUrl,app.sourceUrl]);
    assert.deepEqual(errors,[]);
    console.log(engine.name(),'empty profile, approved menu, user-initiated placement passed');
  } finally {
    closing=true;
    await browser.close();
    await new Promise(resolve=>server.close(resolve));
    await rm(temp,{recursive:true,force:true});
  }
}
