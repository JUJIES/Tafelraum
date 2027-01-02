// Local HTTP round trips only. No UI, external service, real archive or OS file dialog.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { createArchiveMiddleware } from "../prototypes/surface-shell-a-b/archive-server.mjs";
import { initializeEmptyArchive } from "../prototypes/surface-shell-a-b/desktop-server.mjs";

const runs = 5;
const fixtures = new URL("fixtures/agent-media/", import.meta.url);
const video = await readFile(new URL("blue.mp4", fixtures));
const pdf = await readFile(new URL("two-pages.pdf", fixtures));

async function archive(root) {
  await initializeEmptyArchive(root);
  const api = createArchiveMiddleware(root);
  const server = createServer((req,res)=>api(req,res,()=>res.writeHead(404).end()));
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  return {
    close:()=>server.close(),
    async call(action,id,body,method="POST") {
      const url = "http://127.0.0.1:"+server.address().port+"/api/archive/packages/"+action+"?id="+id;
      const response = await fetch(url,{method,headers:{"X-Tafelraum-Package":"1"},body});
      if(!response.ok) throw Error(await response.text());
      return action==="download" ? response.blob() : response.json();
    },
  };
}

async function measure(mib,documents,lessons) {
  const temp=await mkdtemp(path.join(tmpdir(),"lesson-perf-"));
  const root=path.join(temp,"from"), target=path.join(temp,"to");
  let a,b;
  try {
    a=await archive(root);
    b=await archive(target);
    const profile=path.join(root,"archive.json");
    const doc=JSON.parse(await readFile(profile));
    const list=doc.catalog.lessons;
    for(let i=1;i<lessons;i++) list.push({...list[0],id:"lesson-"+i,title:"Example "+i});
    await writeFile(profile,JSON.stringify(doc));
    const material=path.join(root,"faecher/subject-start/reihen/series-start/stunden/lesson-start/material");
    await mkdir(material,{recursive:true});
    for(let i=0;i<documents;i++) await writeFile(path.join(material,i+".pdf"),pdf);
    if(mib) {
      // A playable synthetic MP4 with a large free box. ZIP stores MP4 without recompression.
      const bytes=Buffer.alloc(mib*1024*1024);
      video.copy(bytes);
      bytes.writeUInt32BE(bytes.length-video.length,video.length);
      bytes.write("free",video.length+4);
      await writeFile(path.join(material,"Video.mp4"),bytes);
    }
    const samples=[];
    let size;
    for(let i=0;i<=runs;i++) {
      const start=performance.now();
      const out=await a.call("export","lesson-start");
      const packed=performance.now();
      const blob=await a.call("download",out.ticket,undefined,"GET");
      const received=performance.now();
      size=blob.size;
      assert.equal(size,out.bytes);
      const review=await b.call("inspect","series-start",blob);
      const inspected=performance.now();
      const result=await b.call("commit",review.ticket,JSON.stringify({title:"Copy "+i}));
      const done=performance.now();
      assert.ok(result.lessonId && !result.repairPending);
      assert.equal(review.items.length,documents+Number(Boolean(mib)));
      if(i) samples.push([packed-start,received-packed,inspected-received,done-inspected,done-received]);
      await a.call("cancel",out.ticket,undefined,"DELETE");
      await b.call("cancel",review.ticket,undefined,"DELETE");
    }
    const median=samples[0].map((_,i)=>Math.round(samples.map(s=>s[i]).sort((a,b)=>a-b)[Math.floor(runs/2)]));
    console.log(JSON.stringify({mib,documents,lessons,size,median}));
  } finally {
    a?.close(); b?.close();
    await rm(temp,{recursive:true,force:true});
  }
}
console.log("Median ms over",runs,"runs after warmup: export, download, inspect, commit, import total");
for(const args of [[0,1,1],[0,1,2500],[0,1,5000],[0,100,1],[32,5,1],[128,5,1]]) await measure(...args);
