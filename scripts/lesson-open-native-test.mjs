// macOS integration test. Build an isolated Tauri shell around the production
// inbox and web UI. No app installation, OS file association or real archive.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, readdir, rm, truncate, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { createDesktopServer } from "../prototypes/surface-shell-a-b/desktop-server.mjs";
import { jsonBytes, writePackage } from "../prototypes/surface-shell-a-b/lesson-package-zip.mjs";

const app=fileURLToPath(new URL("../prototypes/surface-shell-a-b/",import.meta.url));
const native=path.join(app,"src-tauri");
const readJson=async file=>JSON.parse(await readFile(file,"utf8"));
assert.equal(process.platform,"darwin","Run with the macOS desktop toolchain");
const temp=await mkdtemp(path.join(tmpdir(),"lesson-open-"));
const webRoot=path.join(temp,"web"), archiveRoot=path.join(temp,"archive");
const lessonSession=randomBytes(32).toString("hex");

async function buildShell(port) {
  for(const name of ["Cargo.toml","Cargo.lock","build.rs","src","icons","capabilities"])
    await cp(path.join(native,name),path.join(temp,name),{recursive:true});
  const config=await readJson(path.join(native,"tauri.conf.json"));
  config.identifier="app.jujies.lesson-test-"+randomBytes(6).toString("hex");
  config.build.devUrl="http://127.0.0.1:"+port;
  delete config.bundle.resources;
  delete config.bundle.fileAssociations;
  await writeFile(path.join(temp,"tauri.conf.json"),JSON.stringify(config));
  const file=path.join(temp,"capabilities/default.json");
  const capability=await readJson(file);
  capability.remote.urls=[config.build.devUrl+"/*"];
  await writeFile(file,JSON.stringify(capability));
  await writeFile(path.join(temp,"src/lib.rs"),`
mod lesson_open;
fn desktop_origin(_: &tauri::AppHandle)->Result<String,String>{Ok("${config.build.devUrl}".into())}
pub fn run(){
    let mut line=String::new();
    std::io::stdin().read_line(&mut line).unwrap();
    tauri::Builder::default()
        .manage(lesson_open::ServiceKey::from_ready(&line,${port}).unwrap())
        .manage(lesson_open::Inbox::default())
        .invoke_handler(tauri::generate_handler![lesson_open::next_opened_lesson,
            lesson_open::inspect_opened_lesson,lesson_open::release_opened_lesson])
        .setup(|app|{
            lesson_open::enqueue(app.handle(),std::env::args_os().skip(1).map(std::path::PathBuf::from));
            Ok(())
        })
        .run(tauri::generate_context!()).unwrap();
}`);
  execFileSync("cargo",["build","--offline","--locked","--quiet","--target-dir",path.join(temp,"target")],
    {cwd:temp,stdio:"inherit"});
}

async function fixture(size) {
  const file=path.join(temp,size+".tafelraum");
  if(size==="bad") {await writeFile(file,"invalid");return file;}
  const media=path.join(temp,"demo.mp4");
  await writeFile(media,"synthetic");
  await truncate(media,size*1024*1024);
  await writePackage(file,"Test "+size,[
    ["board/scene.json",jsonBytes({schemaVersion:1,elements:[],clips:[]})],
    ["assets/manifest.json",jsonBytes({schemaVersion:1,assets:[]})],
    ["material/index.json",jsonBytes({schemaVersion:1,materials:[
      {id:"m1",kind:"video",name:"Demo.mp4",path:"Demo.mp4",mimeType:"video/mp4"}]})],
    ["material/Demo.mp4",media],["content.json",jsonBytes({})],["content.md",Buffer.from("test")]]);
  return file;
}

// Both drivers run only in the temporary web build.
function measureReview(){
  let feedback,dialog,frame,ready;
  const observer=new MutationObserver(()=>{
    const start=window.nativeStart;
    if(!start)return;
    const modal=document.querySelector("dialog.lesson-package[open]");
    if(feedback===undefined && (modal || document.querySelector(".material-load-status"))) {
      feedback=performance.now()-start;
      requestAnimationFrame(()=>requestAnimationFrame(()=>{frame=performance.now()-start;}));
    }
    if(!modal)return;
    dialog??=performance.now()-start;
    if(!modal.querySelector("input"))return;
    ready=performance.now()-start;
    observer.disconnect();
    requestAnimationFrame(()=>requestAnimationFrame(()=>{
      modal.querySelector("footer button").click();
      fetch("/test-report",{method:"POST",body:JSON.stringify({feedback,dialog,frame,ready})});
    }));
  });
  observer.observe(document,{subtree:true,childList:true,attributes:true});
}

function driveReview(){
  const report=value=>fetch("/test-report",{method:"POST",body:JSON.stringify(value)});
  let stage=0;
  window.alert=message=>report({error:message});
  const poll=setInterval(()=>{
    const modal=document.querySelector("dialog.lesson-package[open]");
    if(!modal) {
      if(stage===8){clearInterval(poll);report({done:true});}
      return;
    }
    const title=modal.querySelector("input")?.value;
    const cancel=modal.querySelector("footer button");
    const primary=modal.querySelector("footer button.primary");
    const bar=modal.querySelector("progress");
    const retry=modal.innerText.includes("Erneut prüfen");
    if(stage===0 && retry && modal.innerText.includes("Archivdienst nicht erkannt")){
      stage++;primary.click();
    }else if(stage===1 && bar?.value>0){
      stage++;cancel.click();
    }else if(stage===2 && title==="Test 1"){
      stage++;cancel.click();
    }else if(stage===3 && modal.querySelector("[role=alert]")){
      stage++;cancel.click();
    }else if(stage===4 && modal.innerText.includes("geprüft")){
      stage++;cancel.click();
    }else if(stage===5 && title==="Test 32"){
      stage++;primary.click();
    }else if(stage===6 && retry){
      stage++;primary.click();
    }else if(stage===7 && title==="Test 32" && primary?.innerText.includes("importieren")){
      stage++;primary.click();
    }
  },10);
}

let server,child;
try {
  execFileSync(process.execPath,[path.join(app,"node_modules/vite/bin/vite.js"),"build","--outDir",webRoot],
    {cwd:app,env:{...process.env,TAFELRAUM_ARCHIVE_ROOT_URL:pathToFileURL(archiveRoot+"/").href}});
  const page=path.join(webRoot,"index.html");
  const html=await readFile(page,"utf8");
  const driver=fn=>writeFile(page,html.replace("<head>",()=>"<head><script>("+fn+")()</script>"));
  const files=[];
  for(const size of [240,1,"bad",128,32]) files.push(await fixture(size));
  server=await createDesktopServer({archiveRoot,webRoot,lessonSession});
  const port=server.address().port;
  await buildShell(port);
  let inspections=0,proofs=0,expired=false,aborted=false,done=false,failure,measurement;
  let measuring=false;
  const [dispatch]=server.listeners("request");
  server.removeListener("request",dispatch);
  server.on("request",(req,res)=>{
    if(req.url==="/test-report"){
      let text="";
      req.on("data",chunk=>text+=chunk);
      req.on("end",()=>{const result=JSON.parse(text);if(measuring) measurement=result; else {failure??=result.error;done=result.done;}res.end();});
      return;
    }
    if(measuring) return dispatch(req,res);
    if(req.url.endsWith("/packages/service") && ++proofs===1){
      res.writeHead(204,{"X-Tafelraum-Proof":"wrong"}).end();
      return;
    }
    if(req.url.includes("/packages/inspect?")){
      if(proofs<2) failure="Received payload without service verification";
      if(++inspections===1){
        // Apply backpressure so cancellation reliably occurs during upload.
        let bytes=0;
        req.on("data",chunk=>{bytes+=chunk.length;req.pause();setTimeout(()=>req.resume(),4);});
        req.on("close",()=>{aborted=bytes>0 && bytes<Number(req.headers["content-length"]);});
      }
    }
    if(!expired && req.url.includes("/packages/commit?")){
      expired=true;
      req.method="DELETE";
      req.url=req.url.replace("commit","cancel");
      const end=res.end.bind(res);
      res.end=()=>{res.statusCode=410;return end("{}");};
    }
    dispatch(req,res);
  });
  function launch(paths){
    child=spawn(path.join(temp,"target/debug/tafelraum"),paths,{stdio:["pipe","inherit","inherit"]});
    child.stdin.end("TAFELRAUM_READY "+port+" "+lessonSession+"\n");
  }
  if(process.argv.includes("--measure")){
    measuring=true;
    await driver(measureReview);
    const assets=path.join(webRoot,"assets");
    const main=path.join(assets,(await readdir(assets)).find(n=>/^main-.*\.js$/.test(n)));
    const source=await readFile(main,"utf8");
    // Mark the actual dequeue call in the temporary bundle only.
    const marked=source.replace(/[`'"]next_opened_lesson[`'"]/,m=>"(window.nativeStart??=performance.now(),"+m+")");
    assert.ok(marked!==source,"Missing native start marker");
    await writeFile(main,marked);
    for(const index of [1,4,3,0]){
      measurement=undefined;
      launch([files[index]]);
      for(let i=0;i<600&&!measurement&&child.exitCode===null;i++) await delay(50);
      assert.ok(measurement && Number.isFinite(measurement.frame),"No native measurement");
      console.log(path.basename(files[index]),"ms",measurement);
      await delay(200);
      child.kill("SIGKILL");
      await delay(200);
    }
    measuring=false;
  }
  await driver(driveReview);
  launch(files);
  for(let i=0;i<600&&!done&&!failure&&child.exitCode===null;i++)await delay(100);
  assert.ifError(failure);
  assert.deepEqual({done,aborted,expired,inspections,proofs},{done:true,aborted:true,expired:true,inspections:6,proofs:7});
  const leftovers=async()=> (await readdir(archiveRoot)).filter(n=>n.startsWith(".tafelraum-transfer-"));
  for(let i=0;i<100 && (await leftovers()).length;i++)await delay(50);
  assert.deepEqual(await leftovers(),[]);
  const {catalog}=await readJson(path.join(archiveRoot,"archive.json"));
  assert.deepEqual(catalog.lessons.map(l=>l.title),["Erster Unterricht","Test 32"]);
  console.log("Native lesson queue, service proof, cancellation, retry and cleanup OK");
} finally {
  if(child && child.exitCode===null) child.kill("SIGKILL");
  server?.close();
  server?.closeAllConnections();
  await rm(temp,{recursive:true,force:true,maxRetries:3});
}
