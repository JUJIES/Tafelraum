import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir} from 'node:fs/promises';
const {chromium,webkit}=createRequire(new URL('../prototypes/surface-shell-a-b/package.json',import.meta.url))('playwright');
const origin=process.argv[2]||'http://127.0.0.1:5987';
const screens=new URL('../output/public-preview/screens/',import.meta.url);
await mkdir(screens,{recursive:true});
for(const english of [true,false]){
 const sheetId=english?'cold-glass':'glasbogen';
 const filmId=english?'water-world':'wasserwelten-v12';
 const query=english?'/?lesson=condensation':'/?lesson=kondensation';
 const assistant=english?'Open assistant':'Assistent öffnen';
 const answer=english?'Both additions are saved with the lesson materials.':'Beide Ergänzungen sind im Stundenmaterial gespeichert.';
 const input=english?'solid':'fest';
 for(const engine of [chromium,webkit]){
 const browser=await engine.launch();
 try {
  const ctx=await browser.newContext({viewport:engine===chromium?{width:1440,height:900}:{width:1024,height:720}});
  const failures=[];
  ctx.on('request',r=>{
    if(r.url().startsWith('http')&&(new URL(r.url()).origin!==origin||r.method()!=='GET'))failures.push(r.url());
  });
  ctx.on('response',r=>{if(r.status()>=400)failures.push(r.url()+' '+r.status())});
  const p=await ctx.newPage();
  p.setDefaultTimeout(12000);
  p.on('pageerror',e=>failures.push(e.message));
  await p.goto(origin+(english?query:'/'));
  assert.equal(await p.locator('html').getAttribute('lang'),english?'en':'de');
  assert.equal(await p.title(),'Tafelraum');
  assert.deepEqual(await p.locator('link[rel=icon]').evaluateAll(links=>links.map(el=>el.getAttribute('href'))),
    ['/icons/desktop-32.png','/icons/desktop-64.png']);
  const sheet=p.frameLocator('iframe[src*="/'+sheetId+'/"]').first();
  const ice=sheet.locator('#eis');
  await ice.waitFor();
  if(english)assert.equal(await ice.getAttribute('aria-label'),'Ice is');
  else await sheet.locator('img').first().evaluate(img=>img.decode());
  const film=p.frameLocator('iframe[src*="/'+filmId+'/"]').first();
  await film.locator('#next').waitFor();
  await p.waitForTimeout(650);
  await p.screenshot({path:new URL(engine.name()+'-'+sheetId+'.png',screens).pathname});
  for(const field of [ice,film.locator('#next')]){
    const rect=await field.boundingBox();
    assert.ok(rect.x>=0&&rect.y>0&&rect.x+rect.width<=p.viewportSize().width&&rect.y+rect.height<p.viewportSize().height);
  }
  assert.equal(await p.locator('#preview-bar').count(),0);
  await p.getByRole('button',{name:assistant,exact:true}).click();
  const panel=p.locator('[data-ui="assistant"][data-open="true"]');
  await panel.getByText(english?/Example conversation from the video/:/Eigene Fragen kannst du in der Desktop-Version/).waitFor();
  assert.equal(await panel.locator('[data-ui="chat-question"]').count(),3);
  assert.equal(await panel.locator('[data-ui="chat-answer"]').count(),3);
  assert.equal(await panel.locator('[data-ui="chat-composer"], textarea, [contenteditable=true]').count(),0);
  await panel.getByText(answer).scrollIntoViewIfNeeded();
  await panel.locator('[data-ui="chat-close"]').click();
  await p.waitForTimeout(300);
  await film.locator('#next').click();
  await film.getByText('2 / 4',{exact:true}).waitFor();
  await ice.click();await p.keyboard.type(input);
  assert.equal(await ice.inputValue(),input);
  const other=await ctx.newPage();
  await other.goto(origin+query);
  assert.equal(await other.frameLocator('iframe[src*="/'+sheetId+'/"]').first().locator('#eis').inputValue(),'');
  await other.goto(origin+'/?lesson=map-room');
  await other.frameLocator('iframe[src*="/glasbogen/"]').first().locator('#eis').waitFor();
  await other.close();
  const popup=ctx.waitForEvent('page');
  await p.getByRole('button',{name:english?'Start room view':'Raumansicht starten',exact:true}).click();
  const room=await popup;
  await p.getByRole('button',{name:english?'Show material clip 1':'Materialclip 1 zeigen',exact:true}).click();
  const mirror=room.frameLocator('iframe').first();
  await mirror.locator('#eis').waitFor({timeout:15000});
  assert.equal(await room.locator('html').getAttribute('lang'),english?'en':'de');
  // The field can be visible before the iframe receives the initial postMessage.
  async function checkRoomAnswer(selector,expected){
    const field=mirror.locator(selector);
    await field.evaluate((el,value)=>new Promise((resolve,reject)=>{
      const limit=Date.now()+6000;
      function wait(){
        if(el.value===value)resolve();
        else if(Date.now()>limit)reject(Error('Room sync: '+el.id));
        else setTimeout(wait,80);
      }
      wait();
    }),expected);
    assert.equal(await field.inputValue(),expected);
  }
  await checkRoomAnswer('#eis',input);
  assert.equal(await room.locator('iframe').count(),1);
  const liquid=english?'liquid':'flüssig';
  await sheet.locator('#wasser').fill(liquid);
  await checkRoomAnswer('#wasser',liquid);
  await checkRoomAnswer('#eis',input);
  await room.close();
  await p.getByRole('button',{name:assistant,exact:true}).click();
  await panel.getByText(answer).scrollIntoViewIfNeeded();
  await panel.getByRole('button',{name:english?'Open Worksheet in browser':'Arbeitsbogen im Browser öffnen',exact:true}).hover();
  await panel.getByRole('button',{name:english?'Show Worksheet in the lesson':'Arbeitsbogen in der Stunde zeigen',exact:true}).locator('svg').click();
  await p.locator('[data-ui="assistant"][data-open="false"]').waitFor();
  assert.equal(await ice.inputValue(),input);
  await p.reload();
  assert.equal(await ice.inputValue(),'');
  assert.deepEqual(failures,[]);
  console.log(engine.name(),sheetId,'PASS water, presentation, input, independent tab, clip 1, sync and reset');
 }finally{await browser.close()}
}
}
