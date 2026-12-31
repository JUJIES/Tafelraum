import assert from 'node:assert/strict';import{createServer}from'node:http';import{readFile,mkdir,writeFile}from'node:fs/promises';import{createRequire}from'node:module';
const require=createRequire(new URL('../prototypes/surface-shell-a-b/package.json',import.meta.url));
const{chromium}=require('playwright');
const html=await readFile(new URL('./downloads/index.html',import.meta.url));
let mixedSource=false,wrong=false,combined=false;
let sharedMdm=false,badMdmChannel=false,badMdmUpdater=false;const server=createServer((req,res)=>{
 const u=new URL(req.url,'http://localhost'),channel=u.pathname.startsWith('/tafelraum-public/')?'public':'mdm',version=channel==='public'?'0.1.88':'0.1.90';
 if(u.pathname.endsWith('/download/')){res.setHeader('Content-Type','text/html');res.end(html);return;}
 res.setHeader('Content-Type','application/json');
 if(u.pathname.endsWith('/latest.json')){
  if(channel==='mdm'&&sharedMdm){
   const url='https://updates.jujies.app/'+(badMdmUpdater?'tafelraum-public':'tafelraum')+'/releases/'+version+'/Tafelraum.app.tar.gz?v='+version;
   res.end(JSON.stringify({version,platforms:{'darwin-aarch64':{url,signature:'synthetic signature'}}}));return;
  }
  res.end(JSON.stringify({version,...(mixedSource?{sourceCommit:'c'.repeat(40)}:{}),...(combined&&channel==='public'?{platforms:{'windows-x86_64':{url:'https://github.com/JUJIES/Tafelraum/releases/download/v'+version+'/Tafelraum-Public-'+version+'-Windows-x64-setup.exe'}}}:{})}));return;}
 if(u.pathname.endsWith('/windows-download.json')){res.writeHead(404);res.end();return;}
 res.end(JSON.stringify({channel:wrong?'bad':channel,profile:channel==='mdm'&&!sharedMdm?'personal':'public',...(channel==='mdm'&&sharedMdm?{updateChannel:badMdmChannel?'public':'colleagues',bundleName:'Tafelraum.app'}:{}),version,filename:'Tafelraum-'+(channel==='mdm'?'MDM':'Public')+'-'+version+'-macOS-arm64.zip',sha256:'a'.repeat(64),sourceCommit:'b'.repeat(40)}));
});await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch();const page=await browser.newPage();const checks=[];
try{
 for(const[channel,product,word]of[['mdm','tafelraum','MDM-Installationsanleitung lesen'],['public','tafelraum-public','Read the installation guide']]){
  await page.goto(base+'/'+product+'/download/');await page.getByRole('link',{name:word,exact:true}).waitFor();
  const sourceLinks=await page.locator('#source a').evaluateAll(links=>links.map(a=>a.href));
  const repo='https://github.com/JUJIES/Tafelraum/';
  assert.deepEqual(sourceLinks,channel==='mdm'?[]:[repo+'tree/'+'b'.repeat(40),repo+'archive/'+'b'.repeat(40)+'.zip']);
  const href=await page.locator('#download').getAttribute('href');assert.ok(href.includes(channel==='mdm'?'Tafelraum-MDM-0.1.90':'Tafelraum-Public-0.1.88'));checks.push(channel+' link, version and guide matched');
  await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);checks.push(channel+' narrow viewport fits');
  await page.setViewportSize({width:1280,height:900});
 }
 sharedMdm=true;
 await page.goto(base+'/tafelraum/download/');
 await page.getByRole('link',{name:'Version 0.1.90 für Mac herunterladen'}).waitFor();
 assert.equal(await page.locator('#download').getAttribute('href'),base+'/tafelraum/releases/0.1.90/Tafelraum-MDM-0.1.90-macOS-arm64.zip');
 assert.equal(await page.locator('select').count(),0);
 for(const wrongField of ['channel','updater']){
  badMdmChannel=wrongField==='channel';badMdmUpdater=wrongField==='updater';
  await page.reload();
  await page.getByText('Der Download ist gerade nicht verfügbar.',{exact:false}).waitFor();
  assert.equal(await page.locator('#download').isVisible(),false);
 }
 checks.push('shared-source MDM keeps the colleagues download and rejects crossed channels');
 mixedSource=true;
 await page.goto(base+'/tafelraum-public/download/');
 await page.getByText('No public desktop download is available right now.',{exact:false}).waitFor();
 assert.equal(await page.locator('#download').isVisible(),false);
 assert.equal(await page.locator('#source a').count(),0);
 checks.push('mixed commits hide both app and source links');
 mixedSource=false;
 wrong=true;await page.goto(base+'/tafelraum-public/download/');await page.getByText('No public desktop download is available right now. Please try again later.',{exact:true}).waitFor();assert.equal(await page.locator('#download').isVisible(),false);checks.push('profile mismatch hides download');
 wrong=false;combined=true;
 await page.goto(base+'/tafelraum-public/download/');
 await page.locator('#download').waitFor();
 assert.equal(await page.locator('select').count(),0);
 assert.ok((await page.locator('#download').getAttribute('href')).endsWith('-macOS-arm64.zip'));
 assert.ok((await page.locator('#guide a').getAttribute('href')).endsWith('INSTALLATIONSANLEITUNG.txt'));
 assert.ok((await page.locator('#hash').textContent()).includes('a'.repeat(64)));
 checks.push('legacy feed offers only Mac even when Windows metadata is offline');
 await mkdir(new URL('../output/download-workflow/',import.meta.url),{recursive:true});
 await writeFile(new URL('../output/download-workflow/browser-fixture-checks.json',import.meta.url),JSON.stringify(checks,null,2));console.log(checks.join('\n'));
}finally{await browser.close();await new Promise(r=>server.close(r));}
