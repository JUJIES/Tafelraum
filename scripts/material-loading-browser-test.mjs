// Built app + isolated temporary archive. No external files or live services.
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {mkdtemp,readFile,rm,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {createDesktopServer,initializeEmptyArchive} from "../prototypes/surface-shell-a-b/desktop-server.mjs";
const {chromium,webkit}=createRequire(new URL("../prototypes/surface-shell-a-b/package.json",import.meta.url))("playwright");
const [engine,build]=process.argv.slice(2);
assert.ok(["chromium","webkit"].includes(engine) && build);

// Numbered A4 pages with distinct coloured vector marks.
function fixture(pages,scan) {
  const objects=["<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Count "+pages+" /Kids ["+Array.from({length:pages},(_,i)=>(4+2*i)+" 0 R").join(" ")+"] >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];
  for(let n=1;n<=pages;n++) {
    const content=[scan ? "q 595 0 0 842 0 0 cm /Scan Do Q" : "", "BT /F1 36 Tf 36 770 Td (Seite "+n+") Tj ET",
      ...Array.from({length:240},(_,i)=>[n/25,(i%10)/12,0.5,"rg",36+(i%12)*44,35+Math.floor(i/12)*35,37,29,"re f"].join(" "))].join("\n")+"\n";
    objects.push("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << "+(scan?"/XObject << /Scan "+(4+pages*2)+" 0 R >> ":"")+"/Font << /F1 3 0 R >> >> /Contents "+(objects.length+2)+" 0 R >>",
      "<< /Length "+content.length+" >>\nstream\n"+content+"endstream");
  }
  if(scan) objects.push("<< /Type /XObject /Subtype /Image /Width 1190 /Height 1684 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length "+scan.length+" >>\nstream\n"+scan+"\nendstream");
  let pdf="%PDF-1.4\n",index="0000000000 65535 f \n";
  objects.forEach((value,i)=>{
    index+=String(pdf.length).padStart(10,"0")+" 00000 n \n";
    pdf+=(i+1)+" 0 obj\n"+value+"\nendobj\n";
  });
  const size=objects.length+1;
  return pdf+"xref\n0 "+size+"\n"+index+"trailer\n<< /Size "+size+" /Root 1 0 R >>\nstartxref\n"+pdf.length+"\n%%EOF\n";
}

const home=await mkdtemp(path.join(tmpdir(),"material-loading-"));
let server,browser;
try {
  const archiveRoot=path.join(home,"archive");
  await initializeEmptyArchive(archiveRoot);
  server=await createDesktopServer({archiveRoot,webRoot:path.resolve(build)});
  const origin="http://127.0.0.1:"+server.address().port+"/";
  browser=await ({chromium,webkit})[engine].launch(engine==="chromium"?{channel:"chromium"}:{});
  const page=await browser.newPage({viewport:{width:1280,height:800}});
  const errors=[];
  page.on("pageerror",error=>errors.push(error.message));
  if(process.env.NO_WORKER) await page.addInitScript(()=>{
    window.Worker=new Proxy(window.Worker,{construct(target,args){
      if(String(args[0]).includes("pdf-page-encoder")) throw new Error("Worker disabled for test");
      return Reflect.construct(target,args);
    }});
  });
  const workers=[];
  page.on("worker",worker=>workers.push(worker.url()));
  await page.goto(origin);
  const add=page.getByRole("button",{name:"Material hinzufügen",exact:true});
  await add.waitFor();
  await page.waitForFunction(()=>!document.querySelector('[aria-label="Material hinzufügen"]')?.disabled);
  const media=await readFile(new URL("fixtures/agent-media/blue.mp4",import.meta.url));
  const large=Buffer.alloc(32*1024*1024);
  media.copy(large);
  large.writeUInt32BE(large.length-media.length,media.length);
  large.write("free",media.length+4);
  await writeFile(path.join(home,"Video.mp4"),large);
  const scan=process.env.SCAN ? Buffer.from(await page.evaluate(()=>{
    const canvas=document.createElement("canvas");
    canvas.width=1190; canvas.height=1684;
    const context=canvas.getContext("2d");
    const pixels=context.createImageData(canvas.width,canvas.height);
    let seed=1;
    for(let i=0;i<pixels.data.length;i+=4){
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      pixels.data[i]=pixels.data[i+1]=pixels.data[i+2]=185+(seed>>>26);
      pixels.data[i+3]=255;
    }
    context.putImageData(pixels,0,0);
    return canvas.toDataURL("image/jpeg",.9).split(",")[1];
  }),"base64").toString("latin1") : undefined;
  await writeFile(path.join(home,"Seiten.pdf"),fixture(12,scan),"latin1");
  await writeFile(path.join(home,"Grenze.pdf"),fixture(21));
  await page.evaluate(()=>{
    const input=document.createElement("input");
    input.type="file"; input.hidden=true; input.id="test-input"; document.body.append(input);
  });
  async function drop(name,shelf=false) {
    await page.locator("#test-input").setInputFiles(path.join(home,name));
    const metrics=await page.evaluate(async shelf=>{
      const target=document.querySelector(shelf?".lesson-material-panel":".canvas-engine");
      const dataTransfer=new DataTransfer();
      dataTransfer.items.add(document.querySelector("#test-input").files[0]);
      const start=performance.now(),frames=[],updates=[];
      let busy=false,last=start,finished=0;
      target.dispatchEvent(new DragEvent("drop",{dataTransfer,bubbles:true,cancelable:true,clientX:560,clientY:320}));
      do {
        await new Promise(resolve=>requestAnimationFrame(resolve));
        const now=performance.now();
        frames.push(now-last);last=now;
        const text=document.querySelector(".material-load-status")?.textContent;
        if(text && text!==updates.at(-1)?.[1]) updates.push([Math.round(now-start),text]);
        const pending=!!document.querySelector('[aria-label="Wird importiert"]');
        busy ||= pending;
        if(busy && !pending) finished ||= now;
        if(finished && now-finished>450) break;
        if(now-start>30000) throw Error("Import timeout "+document.body.innerText.slice(-250));
      } while(true);
      return {total:Math.round(finished-start),max:Math.round(Math.max(...frames)),over25:frames.filter(f=>f>25).length,updates};
    },shelf);
    console.log(JSON.stringify({engine,name,...metrics,updates:metrics.updates.length,first:metrics.updates[0]}));
    assert.equal(await page.locator(".material-load-status").count(),0);
    return metrics;
  }
  await add.click();
  await page.locator(".lesson-material-panel").waitFor();
  const video=await drop("Video.mp4",true);
  assert.ok(video.updates.some(([,text])=>text.includes("Video.mp4") && text.includes("Ablage")));
  await page.locator(".lesson-material-item").filter({hasText:"Video.mp4"}).waitFor();
  await page.getByRole("button",{name:"Material schließen"}).click();
  const proof=process.env.MATERIAL_PROOF && page.locator(".material-load-status progress")
    .waitFor({timeout:5000}).then(()=>page.screenshot({path:process.env.MATERIAL_PROOF}));
  const pdf=await drop("Seiten.pdf");
  if(proof) await proof;
  assert.ok(pdf.updates.some(([,text])=>text.includes("Seiten.pdf") && text.includes("von 12")));
  assert.equal(workers.some(url=>url.includes("pdf-page-encoder")),!process.env.NO_WORKER);
  async function numbers(){
    const response=await fetch(origin+"api/archive/lessons/lesson-start/board");
    return response.ok ? (await response.json()).elements.filter(e=>!e.isDeleted && e.type==="image").map(e=>e.customData.sourcePageNumber) : [];
  }
  for(let i=0;i<80 && (await numbers()).length<12;i++) await new Promise(resolve=>setTimeout(resolve,100));
  const order=Array.from({length:12},(_,i)=>i+1);
  assert.deepEqual(await numbers(),order);
  await drop("Grenze.pdf");
  await page.getByRole("alert").filter({hasText:"21 Seiten"}).waitFor();
  assert.deepEqual(await numbers(),order);
  assert.deepEqual(errors,[]);
} finally {
  await browser?.close();
  server?.close();
  server?.closeAllConnections();
  await rm(home,{recursive:true,force:true});
}
