// Run against a built frontend, never a teacher archive.
// node scripts/lesson-drop-performance.mjs chromium /absolute/path/to/dist 600 30
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {mkdtemp,readFile,rm,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {createDesktopServer, initializeEmptyArchive} from "../prototypes/surface-shell-a-b/desktop-server.mjs";

const {chromium,webkit}=createRequire(new URL("../prototypes/surface-shell-a-b/package.json",import.meta.url))("playwright");
const [engine="chromium",build,count="600",units="2"]=process.argv.slice(2);
assert.ok(["chromium","webkit"].includes(engine) && build && Number.isInteger(+count) && +count>=1);
const home=await mkdtemp(path.join(tmpdir(),"lesson-drag-"));
let server,browser;
try {
  const archiveRoot=path.join(home,"archive");
  await initializeEmptyArchive(archiveRoot);
  const profile=path.join(archiveRoot,"archive.json");
  const data=JSON.parse(await readFile(profile,"utf8"));
  const lessons=data.catalog.lessons;
  data.catalog.series.unshift({...data.catalog.series[0],id:"landing",label:"Zielreihe"});
  assert.ok(Number.isInteger(+units) && +units>=2);
  for(let n=2;n<+units;n++)
    data.catalog.series.push({...data.catalog.series[1],id:"series-"+n,label:"Reihe "+n});
  for(let n=1;n<+count;n++) lessons.push({...lessons[0],id:"lesson-"+n,title:"Übung "+n,
    seriesId:data.catalog.series[1+(n%(+units-1))].id});
  await writeFile(profile,JSON.stringify(data));
  server=await createDesktopServer({archiveRoot,webRoot:path.resolve(build)});
  browser=await ({chromium,webkit})[engine].launch(engine==="chromium"?{channel:"chromium"}:{});
  const page=await browser.newPage({viewport:{width:1280,height:800}});
  const errors=[];
  page.on("pageerror",error=>errors.push(error.message));
  await page.goto("http://127.0.0.1:"+server.address().port+"/");
  await page.locator(".archive-import").waitFor({state:"attached"});
  const open=page.getByRole("button",{name:"Unterricht öffnen",exact:true});
  if(await open.isVisible()) await open.click();
  await page.locator(".archive-series summary").first().waitFor();
  // Long lists mount only nearby blocks. Verify the whole selection, including
  // offscreen lessons, before measuring the drag.
  const first = page.locator(".lesson-link").first();
  await first.waitFor();
  if (+count > 1) {
    await first.focus();
    await page.keyboard.press("Control+a");
    await page.keyboard.press("Shift+F10");
    const selected = page.locator(".archive-selection-count");
    await selected.waitFor({timeout:5000});
    assert.equal(parseInt(await selected.innerText(), 10), +count);
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
  }
  await page.evaluate(()=>document.fonts.ready.then(()=>true));
  const results=await page.evaluate(async()=>{
    const api="/api/archive/packages/";
    const headers={"x-tafelraum-package":"1"};
    const {ticket}=await (await fetch(api+"export?id=lesson-start",{method:"POST",headers})).json();
    const blob=await (await fetch(api+"download?id="+ticket,{headers})).blob();
    await fetch(api+"cancel?id="+ticket,{method:"DELETE",headers});
    const picker=document.querySelector(".class-picker-trigger");
    const row=document.querySelector(".archive-series summary");
    const icon=row.querySelector("svg");
    const dt=new DataTransfer();
    dt.items.add(new File([blob],"probe.tafelraum"));
    const frame=()=>new Promise(resolve=>requestAnimationFrame(()=>resolve(performance.now())));
    const fire=(target,type)=>target.dispatchEvent(new DragEvent(type,{bubbles:true,cancelable:true,dataTransfer:dt}));
    const samples=[];
    for(const mode of ["idle","steady","switch"]) {
      let writes=0,misses=0,late=0;
      const observer=new MutationObserver(records=>{ writes+=records.length; });
      const times=[],cost=[];
      for(let n=-12;n<72;n++){
        const now=await frame();
        if(n>=0 && mode==="switch" && !!document.querySelector(".class-picker-option")!==(n%2!==0)) late++;
        if(n===0) observer.observe(document.documentElement,{attributes:true,attributeFilter:["data-file-drop"]});
        if(mode!=="idle") {
          const target=mode==="switch" && n%2===0 ? picker : row;
          for(let j=0;j<4;j++) fire(target===row && j%2===0 ? icon : target,j===0?"dragenter":"dragover");
          if(!target.hasAttribute("data-file-hover")) misses++;
        }
        if(n>=0) { times.push(now);cost.push(performance.now()-now); }
      }
      times.push(await frame());
      observer.disconnect();
      fire(row,"dragend");
      const gaps=cost.map((_,i)=>times[i+1]-times[i]).sort((a,b)=>a-b);
      const p95=list=>+list.sort((a,b)=>a-b)[Math.floor(list.length*.95)].toFixed(2);
      samples.push({mode,writes,misses,late,dispatchP95:p95(cost),frameP95:p95(gaps),max:+gaps.at(-1).toFixed(2),over25:gaps.filter(g=>g>25).length});
    }
    // Check internal ordering separately. Exercise both halves of a row
    // and cancel the drag so the archive remains unchanged.
    const rows=document.querySelectorAll('[data-import-series="series-start"] .lesson-link');
    if(rows.length>=3) {
      const transfer=new DataTransfer();
      const move=(node,type,y)=>node.dispatchEvent(new DragEvent(type,{bubbles:true,cancelable:true,dataTransfer:transfer,clientY:y}));
      move(rows[0],"dragstart",0);
      await frame();
      const bounds=rows[1].getBoundingClientRect();
      const gaps=[];
      let misses=0;
      for(let i=0;i<36;i++) {
        const pos=i%2 ? "before" : "after";
        const start=await frame();
        move(rows[1],"dragover",i%2 ? bounds.top+2 : bounds.bottom-2);
        gaps.push((await frame())-start);
        if(rows[1].dataset.dropPosition!==pos) misses++;
      }
      move(rows[0],"dragend",0);
      await frame();
      if(document.querySelector(".archive-sortable[data-drop-position]")) throw Error("Stale insertion marker");
      samples.push({mode:"reorder",misses,max:+Math.max(...gaps).toFixed(2),over25:gaps.filter(g=>g>25).length});
    }
    // Release on the other row immediately after entering its icon. No
    // intervening dragover or animation frame is guaranteed by the browser.
    const timings=[];
    const other=document.querySelector('[data-import-series="series-start"] summary');
    for(let i=0;i<6;i++) {
      const current=i%2 ? row : other;
      const expected=current.parentElement.dataset.importSeries;
      await frame();
      fire(i%2 ? other : row,"dragover");
      fire(current.querySelector("svg"),"dragenter");
      const start=performance.now();
      fire(current,"drop");
      const wait=async selector=>{
        while(!document.querySelector(selector)) {
          if(performance.now()-start>5000) throw Error("Drop timed out: "+selector);
          await frame();
        }
        return performance.now()-start;
      };
      const dialog=await wait("dialog.lesson-package[open]");
      const ready=await wait("#destination-series");
      if(document.querySelector("#destination-series").value!==expected) throw Error("Wrong target");
      timings.push([Math.round(dialog),Math.round(ready)]);
      document.querySelector(".lesson-package footer button").click();
      while(document.querySelector("dialog.lesson-package[open]")) await frame();
    }
    return {samples,timings};
  });
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({engine,count:+count,units:+units,results}));
  assert.ok(results.samples.every(item=>item.misses===0));
} finally {
  await browser?.close();
  server?.close();
  server?.closeAllConnections();
  await rm(home,{recursive:true,force:true,maxRetries:10});
}
