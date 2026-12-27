// Run against npm run build. No existing profile or archive.
import assert from "node:assert/strict";
import {mkdtemp,readFile,writeFile,rm} from "node:fs/promises";
import {join,resolve} from "node:path";
import {tmpdir} from "node:os";
import {setTimeout as delay} from "node:timers/promises";
import {PNG} from "pngjs";
import {webkit,chromium} from "playwright";
import {initializeEmptyArchive,createDesktopServer} from "./desktop-server.mjs";
import {runTeachingCommand} from "../../scripts/tafelraum-unterricht.mjs";

const image = {
  id:"same-element", fileId:"same-file", type:"image", status:"saved", scale:[1,1], crop:null,
  x:60,y:70,width:216,height:144,angle:0,strokeColor:"transparent",backgroundColor:"transparent",
  fillStyle:"solid",strokeWidth:1,strokeStyle:"solid",roughness:0,opacity:100,groupIds:[],
  frameId:null,roundness:null,seed:3,version:1,versionNonce:7,isDeleted:false,boundElements:[],
  updated:1,link:null,locked:false,
};
const ids=["lesson-start","second","third","fourth"];
const colors=[[225,22,55],[47,200,30],[53,63,193],[210,160,20]];
function raster(color) {
  const png = new PNG({width:432,height:288});
  for(let i=0;i<png.data.length;i+=4) png.data.set([...color,255],i);
  return {id:image.fileId,mimeType:"image/png",created:1,
    dataURL:"data:image/png;base64,"+PNG.sync.write(png,{deflateLevel:0}).toString("base64")};
}
for(const engine of [webkit,chromium]){
  const root=await mkdtemp(join(tmpdir(),"lab-archive-"));
  const archiveRoot=join(root,"archive");
  let server,browser;
  try {
    await initializeEmptyArchive(archiveRoot);
    const path=join(archiveRoot,"archive.json"), data=JSON.parse(await readFile(path,"utf8"));
    const catalog=data.catalog, [first]=catalog.lessons;
    catalog.lessons=ids.map(id=>({...first,id,title:id,materialBasis:undefined}));
    catalog.lessonOrderBySeriesId[first.seriesId]=ids;
    await writeFile(path,JSON.stringify(data));
    server=await createDesktopServer({archiveRoot,webRoot:resolve("dist")});
    const url="http://127.0.0.1:"+server.address().port;
    const endpoint=(i,part)=>url+"/api/archive/lessons/"+ids[i]+"/"+part;
    async function put(i,part,body){
      const response=await fetch(endpoint(i,part),{method:"PUT",body:JSON.stringify(body),
        headers:{"Content-Type":"application/json",...(part==="board"?{"If-None-Match":"*"}:{})}});
      assert.equal(response.status,200);
    }
    for (const [i,color] of colors.entries()){
      await put(i,"assets",{files:[raster(color)]});
      await put(i,"board",{schemaVersion:1,elements:[image],viewport:{scrollX:i*8,scrollY:0,zoom:{value:1}}});
    }
    browser=await engine.launch();
    const page=await browser.newPage();
    page.setDefaultTimeout(9000);
    const errors=[],reads=[],offers=[],phases=new Set();
    // Exercise the same switches with and without desktop sampling.
    if(engine===webkit) await page.addInitScript(()=>localStorage.setItem("tafelraum-performance-next","1"));
    page.on("response",response=>{
      if(response.url()===url+"/api/desktop/performance" && response.ok()){
        for(const event of response.request().postDataJSON().events??[]) phases.add(event.phase);
      }
    });
    page.on("pageerror",error=>errors.push(error.message));
    page.on("response",response=>{if(response.request().method()==="POST" && response.url().endsWith("/assets")) {
      const body=response.request().postDataJSON();
      if(body.prepareImages) reads.push(response.url());
      if(body.prepared?.length) offers.push(response.url());
    }});
    await page.route(address=>address.origin!==url,route=>route.abort());
    const verify=async (i,color=colors[i])=>{
      await page.waitForFunction(expected=>{
        const c=document.querySelector(".canvas-engine canvas.static");
        if (!c?.clientWidth || !c.clientHeight) return false;
        // The camera is in logical units. Sample the center in backing pixels.
        const x=(expected.x + 168)*c.width/c.clientWidth;
        const y=142*c.height/c.clientHeight;
        const pixel=c.getContext("2d").getImageData(x,y,1,1).data;
        return pixel && expected.color.every((v,k)=>Math.abs(pixel[k]-v)<5);
      },{color,x:i*8});
      const {context}=await runTeachingCommand("context",{url});
      assert.equal(context.lessonId,ids[i]);
      assert.ok(context.ready);
      return context.canvasSessionId;
    };
    await page.goto(url+"/?dev=1");
    const a=await verify(0);
    await page.evaluate(()=>{window.labOriginal=document.querySelector(".canvas-engine canvas.static");});
    await page.waitForFunction(()=>document.querySelector('.lesson-link[aria-current="page"]'));
    for(let i=0;i<60&&!reads.includes(endpoint(1,"assets"));i++)await delay(60);
    assert.ok(reads.includes(endpoint(1,"assets")));
    assert.ok(!reads.includes(endpoint(2,"assets")));
    await delay(200);
    // Mutate only this generated fixture between speculative read and adoption.
    assert.ok((await fetch(endpoint(1,"assets"),{method:"DELETE"})).ok);
    const changed=[155,20,180];
    await put(1,"assets",{files:[raster(changed)]});
    const api=async (route,body)=>{
      const r=await fetch(url+"/api/canvas-agent/"+route,{method:body?"POST":"GET",
        headers:{"Content-Type":"application/json","X-Tafelraum-Agent":"1"},body:JSON.stringify(body)});
      if(!r.ok) throw Error(r.status+" "+await r.text());
      return r.json();
    };
    let count=0;
    async function job(i,session,command){
      const requestId="lab-"+(++count), base="sessions/"+session+"/jobs";
      await api(base,{lessonId:ids[i],requestId,command});
      for(let j=0;j<90;j++){
        const reply=await api(base+"/"+requestId);
        if(reply.status==="completed")return reply.result;
        await delay(80);
      }
      throw Error("Agent job timed out");
    }
    const edit=async(i,session)=>{
      const {state}=await job(i,session,{type:"inspect"});
      assert.equal(state.viewport.scrollX,i*8);
      const result=await job(i,session,{type:"apply",expectedRevision:state.revision,operations:[
        {type:"text",key:"lab",x:370,y:300,text:"only-"+i,fontSize:24},
      ]});
      assert.ok(result.ok && result.undo);
      return result;
    };
    const source=await edit(0,a);
    const open=async (from,to)=>runTeachingCommand("open",{url,lesson:ids[to],"from-lesson":ids[from]});
    await open(0,1);
    const b=await verify(1,changed);
    assert.notEqual(a,b);
    assert.ok(offers.includes(endpoint(1,"assets")), "changed image revalidated on open");
    assert.ok(await page.evaluate(()=>window.labOriginal!==document.querySelector(".canvas-engine canvas.static")));
    const objects=async()=> (await job(1,b,{type:"inspect"})).state.objects;
    assert.deepEqual((await objects()).map(o=>o.id),[image.id]);
    await page.keyboard.press(process.platform==="darwin"?"Meta+z":"Control+z");
    await delay(300);
    assert.deepEqual((await objects()).map(o=>o.id),[image.id]);
    const target=await edit(1,b);
    await assert.rejects(job(1,b,{type:"undo",expectedRevision:target.commitRevision,undoId:source.undo.id}),
      /409 .*Keine bestätigte Agentenänderung/);
    assert.ok((await job(1,b,{type:"undo",expectedRevision:target.commitRevision,undoId:target.undo.id})).ok);
    await open(1,0);
    const back=await verify(0);
    assert.notEqual(back,a);
    const restored=await job(0,back,{type:"inspect"});
    assert.ok(restored.state.objects.some(o=>o.id===source.created.lab[0]));
    assert.ok(!restored.state.objects.some(o=>o.id===target.created.lab[0]));
    const sessions=new Set([a,b,back]);
    let from=0;
    for(const to of [1,2,3,2,1,0,3,0,1,0,1,0]){
      await open(from,to);
      const session=await verify(to,to===1?changed:colors[to]);
      assert.ok(!sessions.has(session));
      sessions.add(session);
      const {state}=await job(to,session,{type:"inspect"});
      assert.equal(state.viewport.scrollX,to*8);
      assert.deepEqual(state.objects.map(o=>o.id).sort(),to===0
        ?[image.id,source.created.lab[0]].sort():[image.id]);
      assert.ok(await page.evaluate(()=>window.labOriginal!==document.querySelector(".canvas-engine canvas.static")));
      from=to;
    }
    if(engine===webkit){
      for(let i=0;i<60&&!phases.has("imageWait");i++) await delay(50);
      for(const phase of ["imageLocal","imageArchive","imageCache","imageWait"]) assert.ok(phases.has(phase),phase);
    }else assert.equal(phases.size,0);
    await page.reload();
    const reloaded=await verify(0);
    assert.ok((await job(0,reloaded,{type:"inspect"})).state.objects.some(o=>o.id===source.created.lab[0]));
    assert.deepEqual(errors,[]);
    console.log(engine.name(),"fresh editor, same IDs with different pixels, changed preload, viewport, agent edit, stale undo, return and reload OK");
  }finally{
    await browser?.close();
    server?.closeAllConnections();
    server?.close();
    await rm(root,{recursive:true,force:true});
  }
}
