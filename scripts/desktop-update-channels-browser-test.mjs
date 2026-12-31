import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {mkdir,writeFile} from 'node:fs/promises';
const app=fileURLToPath(new URL('../prototypes/surface-shell-a-b/',import.meta.url));
const require=createRequire(app+'package.json');
const {createServer}=await import(require.resolve('vite'));
const {default:react}=await import(require.resolve('@vitejs/plugin-react'));
const {chromium,webkit}=require('playwright');
const server=await createServer({configFile:false,root:app,plugins:[react()],define:{__TAFELRAUM_VERSION__:JSON.stringify('channel-test')},server:{host:'127.0.0.1',port:0,watch:{ignored:['**/src-tauri/target/**','**/desktop-resources/**']}}});
const output=new URL('../output/desktop-update-channels/',import.meta.url);await mkdir(output,{recursive:true});
const checks=[];let browser;
try {
 await server.listen();const origin='http://127.0.0.1:'+server.httpServer.address().port;
 for(const [engine,name] of [[chromium,'chromium'],[webkit,'webkit']]) {
  browser=await engine.launch();
  for(const [mode,updateChannel,updatesEnabled] of [
   ['manual','manual',false],['public','public',true],['colleagues','colleagues',true],
   ['personal','colleagues',false],['qa-update','qa-update',true],
  ]) {
   const context=await browser.newContext({viewport:{width:1100,height:800}});
   await context.addInitScript(delivery=>{window.testDelivery=delivery;}, {updateChannel,updatesEnabled,operatingSystem:'Windows Build 26100.1234'});
   const page=await context.newPage();const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
   await page.goto(origin+'/src/desktop-update-prompt.browser.html');
   await page.waitForFunction(()=>window.setPresenting&&window.emitUpdate);
   const label='Über Tafelraum';
   await page.getByRole('button',{name:label,exact:true}).click();
   const dialog=page.getByRole('dialog',{name:label,exact:true});
   await dialog.getByText('Version 0.1.45 · Windows Build 26100.1234',{exact:true}).waitFor();
   assert.equal(await dialog.getByRole('button',{name:'Nach Updates suchen',exact:true}).count(),updatesEnabled?1:0);
   await page.screenshot({path:new URL(name+'-'+mode+'.png',output).pathname});
   await page.keyboard.press('Escape');
   const offer=()=>page.evaluate(()=>window.emitUpdate({currentVersion:'channel-test',availableVersion:'9.9.9',phase:'idle',...window.testDelivery}));
   await page.evaluate(()=>window.setPresenting(true));
   await offer();
   assert.equal(await page.evaluate(()=>window.updateCheckRequests??0),0);
   await page.evaluate(()=>window.setPresenting(false));
   if(updatesEnabled)await page.waitForFunction(()=>window.updateCheckRequests>0);
   await offer();
   await page.getByRole('button',{name:label,exact:true}).click();
   await dialog.getByText('Version channel-test · Windows Build 26100.1234',{exact:true}).waitFor();
   assert.equal(await dialog.getByRole('link',{name:'Feedback'}).getAttribute('href'),
    'mailto:mail@jujies.app?subject=Tafelraum%20Feedback%20channel-test%20(Windows%20Build%2026100.1234)','Feedback uses the running version, not the available update');
   assert.equal(await dialog.getByRole('button',{name:'Jetzt aktualisieren …',exact:true}).count(),updatesEnabled?1:0);
   assert.equal(await dialog.getByRole('button',{name:'Später',exact:true}).count(),updatesEnabled?1:0);
   assert.equal(await page.evaluate(()=>window.updateCheckRequests??0),updatesEnabled?1:0);
   assert.deepEqual(errors,[]);checks.push(name+': '+mode+' UI, presentation guard and one-time offer');
   await context.close();
  }
  await browser.close();browser=null;
 }
 await writeFile(new URL('report.json',output),JSON.stringify(checks,null,2));console.log(checks.join('\n'));
} finally {await browser?.close();await server.close();}
