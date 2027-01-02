import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { copyFile, mkdtemp, mkdir, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { once } from "node:events";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { createDesktopServer, initializeEmptyArchive, stopWhenParentExits } from "./desktop-server.mjs";

test("creates a fresh archive only when no archive exists", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "tafelraum-desktop-archive-"));
  try {
    assert.equal(await initializeEmptyArchive(root, new Date("2026-09-21T10:00:00.000Z")), true);
    const first = await readFile(path.join(root, "archive.json"), "utf8");
    const parsed = JSON.parse(first);
    assert.deepEqual(parsed.catalog.lessons[0].materialBasis, {
      scope: "lesson", archiveSeriesId: "series-start",
      archivePath: "faecher/subject-start/reihen/series-start/stunden/lesson-start/material",
    });
    assert.equal(parsed.format, "tafelraum-unterrichtsarchiv");
    assert.deepEqual(parsed.classes, [{ id: "class-start", label: "Meine Klasse" }]);
    assert.equal(parsed.catalog.lessons[0].title, "Erster Unterricht");
    assert.equal(await initializeEmptyArchive(root, new Date("2027-01-01T00:00:00.000Z")), false);
    assert.equal(await readFile(path.join(root, "archive.json"), "utf8"), first);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("serves the packaged app and local APIs from one loopback origin", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "tafelraum-desktop-server-"));
  const webRoot = path.join(root, "web");
  const archiveRoot = path.join(root, "archive");
  const notesRoot = path.join(root, "personal-notes");
  await mkdir(notesRoot, { recursive: true });
  const legacyNotes = '{"version":1,"notes":[{"text":"Existing private note"}]}';
  await writeFile(path.join(notesRoot, "notes.json"), legacyNotes);
  await mkdir(webRoot, { recursive: true });
  await writeFile(path.join(webRoot, "index.html"), "<!doctype html><title>Tafelraum</title>");
  await writeFile(path.join(webRoot, "pdf.worker.mjs"), "export const ready = true;");
  const server = await createDesktopServer({ archiveRoot, notesRoot, webRoot });
  try {
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const baseUrl = `http://127.0.0.1:${address.port}`;
    const health = await fetch(`${baseUrl}/api/desktop/health`);
    assert.equal(health.status, 200);
    assert.equal((await health.json()).ready, true);
    const archive = await fetch(`${baseUrl}/api/archive`);
    assert.equal(archive.status, 200);
    assert.equal((await archive.json()).format, "tafelraum-unterrichtsarchiv");
    for (const method of ["GET", "POST", "PUT", "DELETE"]) {
      const retired = await fetch(`${baseUrl}/api/personal-notes`, { method });
      assert.equal(retired.status, 404);
    }
    assert.equal(await readFile(path.join(notesRoot, "notes.json"), "utf8"), legacyNotes);
    const page = await fetch(baseUrl);
    assert.match(await page.text(), /<title>Tafelraum<\/title>/);
    const worker = await fetch(`${baseUrl}/pdf.worker.mjs`);
    assert.match(worker.headers.get("content-type"), /^text\/javascript/);
    assert.equal(worker.headers.get("x-content-type-options"), "nosniff");
    const packageRoot = path.join(archiveRoot, "faecher/subject-start/reihen/series-start/stunden/lesson-start/material/interaktiv/test");
    await mkdir(packageRoot, { recursive: true });
    await writeFile(path.join(packageRoot, "manifest.json"), JSON.stringify({
      format: "tafelraum-interactive-html", schemaVersion: 1, id: "test", title: "Test", entry: "index.html",
    }));
    await writeFile(path.join(packageRoot, "index.html"), '<!doctype html><img src="blue.svg">');
    await writeFile(path.join(packageRoot, "blue.svg"), '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="blue" width="10" height="10"/></svg>');
    const entryPath = "/api/archive/lessons/lesson-start/materials/interactive/test/index.html";
    const entry = await fetch(`${baseUrl}${entryPath}`, { redirect: "manual" });
    assert.equal(entry.status, 302);
    const capability = entry.headers.get("location");
    assert.match(capability, /^\/__material\/[a-f0-9]{64}\/lesson-start\/test\/index.html$/);
    // Native opaque-package redirect must preserve the explicit output context.
    const manifest=JSON.parse(await readFile(path.join(packageRoot,'manifest.json'),'utf8'));
    manifest.playback={protocol:'room-v1',initialState:{version:1,slide:0}};
    await writeFile(path.join(packageRoot,'manifest.json'),JSON.stringify(manifest));
    const controller=await fetch(`${baseUrl}${entryPath}`);
    assert.match(controller.headers.get('permissions-policy'),/fullscreen=\(\)/);
    const teacherHtml=await controller.text();
    assert.match(teacherHtml,/blue.svg/);assert.match(teacherHtml,/tafelraumPlaybackMirror/);assert.doesNotMatch(teacherHtml,/Room Canvas starten/);
    const preview = await fetch(baseUrl + entryPath + '?chat-preview=workspace');
    assert.match(preview.headers.get('content-security-policy'), /sandbox allow-scripts/);
    const previewHtml = await preview.text();
    assert.match(previewHtml, /blue.svg/);
    assert.doesNotMatch(previewHtml, /tafelraumPlaybackMirror|tafelraum:playback-output|data-tafelraum-bridge/);
    const outputRedirect=await fetch(`${baseUrl}${entryPath}?tafelraum-playback=output`,{redirect:'manual'});
    assert.ok(outputRedirect.headers.get('location').endsWith('?tafelraum-playback=output'));
    const output=await fetch(`${baseUrl}${outputRedirect.headers.get('location')}`,{headers:{'Sec-Fetch-Site':'cross-site','Sec-Fetch-Dest':'iframe'}});
    const outputHtml=await output.text();
    assert.match(output.headers.get('permissions-policy'),/fullscreen=\*/);
    assert.match(output.headers.get('permissions-policy'),/camera=\(\), microphone=\(\)/);
    assert.match(outputHtml,/<img src="blue.svg">/);
    assert.match(outputHtml,/tafelraum:playback-output/);
    assert.doesNotMatch(outputHtml,/id="chapter"/);
    const localRedirect=await fetch(`${baseUrl}${entryPath}?tafelraum-playback=local`,{redirect:'manual'});
    assert.ok(localRedirect.headers.get('location').endsWith('?tafelraum-playback=local'));
    const localHtml=await (await fetch(`${baseUrl}${localRedirect.headers.get('location')}`,{headers:{'Sec-Fetch-Site':'cross-site'}})).text();
    assert.match(localHtml,/<img src="blue.svg">/);assert.doesNotMatch(localHtml,/id="chapter"/);
    await writeFile(path.join(packageRoot,'controller.html'),'<!doctype html><html><head><title>Gleiche Oberfläche</title></head><body><img src="blue.svg"><button>Abspielen</button></body></html>');
    manifest.playback.controllerEntry='controller.html';
    await writeFile(path.join(packageRoot,'manifest.json'),JSON.stringify(manifest));
    const authored=await fetch(`${baseUrl}${entryPath}`),authoredHtml=await authored.text();
    assert.doesNotMatch(authoredHtml,/Gleiche Oberfläche/);assert.match(authoredHtml,/blue.svg/);assert.match(authoredHtml,/tafelraumPlaybackMirror/);
    assert.doesNotMatch(authored.headers.get('content-security-policy'),/media-src 'none'/);
    assert.doesNotMatch(authoredHtml,/id="chapter"/);
    const stillOriginal=await (await fetch(`${baseUrl}${entryPath}?tafelraum-playback=local`)).text();
    assert.doesNotMatch(stillOriginal,/Gleiche Oberfläche/);assert.match(stillOriginal,/blue.svg/);
    manifest.playback.controllerEntry='missing.html';await writeFile(path.join(packageRoot,'manifest.json'),JSON.stringify(manifest));
    const withoutLegacy=await fetch(`${baseUrl}${entryPath}`);assert.equal(withoutLegacy.status,200,'unused legacy control file cannot hide the original material');assert.match(await withoutLegacy.text(),/blue.svg/);
    delete manifest.playback;
    await writeFile(path.join(packageRoot,'manifest.json'),JSON.stringify(manifest));
    // A valid token grants this package, including relative opaque-origin assets.
    const scoped = await fetch(`${baseUrl}${capability}`, { headers: { "sec-fetch-site": "cross-site" } });
    assert.match(scoped.headers.get('permissions-policy'),/fullscreen=\(\)/);
    const fakeOutput=await fetch(`${baseUrl}${capability}?tafelraum-playback=output`);
    assert.match(fakeOutput.headers.get('permissions-policy'),/fullscreen=\(\)/,'query alone never grants fullscreen');
    assert.equal(scoped.status, 200);
    assert.match(await scoped.text(), /blue.svg/);
    const csp = scoped.headers.get("content-security-policy");
    assert.ok(csp.includes(`img-src 'self' ${baseUrl}${capability.replace("index.html", "")}`));
    assert.match(csp, /connect-src 'none'/);
    const image = await fetch(`${baseUrl}${capability.replace("index.html", "blue.svg")}`, { headers: { "sec-fetch-site": "cross-site" } });
    assert.equal(image.status, 200);
    assert.match(image.headers.get("content-type"), /image\/svg\+xml/);
    assert.match(await image.text(), /fill="blue"/);
    for (const url of [entryPath, "/api/archive", capability.replace("/test/", "/other/"), capability.replace("/lesson-start/", "/other/")]) {
      assert.equal((await fetch(`${baseUrl}${url}`, { headers: { "sec-fetch-site": "cross-site" } })).status, 403);
    }
    assert.equal((await fetch(`${baseUrl}${capability}`, { method: "POST" })).status, 403);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await rm(root, { recursive: true, force: true });
  }
});

test("desktop shutdown releases both agent polls before waiting for HTTP to drain", async t => {
  const root = await mkdtemp(path.join(tmpdir(), "tafelraum-desktop-stop-"));
  t.after(() => rm(root, {recursive: true, force: true}));
  await writeFile(path.join(root, "index.html"), "<!doctype html>");
  const server = await createDesktopServer({archiveRoot: path.join(root, "archive"), webRoot: root});
  t.after(() => {
    if (server.listening) server.close();
    server.closeAllConnections();
  });
  const headers = {"x-tafelraum-agent": "1"};
  const polls = [];
  for (const agent of ["canvas", "teaching"]) {
    const base = `http://127.0.0.1:${server.address().port}/api/${agent}-agent`;
    const host = await fetch(`${base}/hosts`, {
      method: "POST", headers, body: JSON.stringify({lessonId: "lesson", title: "Test"}),
    });
    assert.equal(host.status, 201);
    const {id, token} = await host.json();
    const received = once(server, "request");
    polls.push(fetch(`${base}/sessions/${id}/poll`, {
      method: "POST", headers: {...headers, authorization: `Bearer ${token}`},
    }).then(response => response.json()));
    await received;
  }
  const closed = once(server, "close", {signal: AbortSignal.timeout(3000)});
  server.close();
  const [results] = await Promise.all([Promise.all(polls), closed]);
  assert.deepEqual(results, [{job: null}, {job: null}]);
});

test("rejects an invalid parent process id", () => {
  assert.throws(() => stopWhenParentExits({ once() {} }, 1), /Elternprozess-ID/);
});

test("retired Remote routes return 404 and ignore a former service configuration", async t => {
  const root = await mkdtemp(path.join(tmpdir(), "tafelraum-desktop-remote-"));
  t.after(() => rm(root, {recursive:true, force:true}));
  let calls = 0;
  const formerService = createServer((_request, response) => {
    calls++;
    response.writeHead(500).end();
  });
  await new Promise(resolve => formerService.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => formerService.close(resolve)));
  const baseUrl = `http://127.0.0.1:${formerService.address().port}`;
  const configPath = path.join(root, "live-canvas.json");
  const fixture = JSON.stringify({baseUrl, adminKey:"synthetic-retired-token"});
  await writeFile(configPath, fixture);
  const webRoot = path.join(root, "web");
  await mkdir(webRoot);
  await writeFile(path.join(webRoot, "index.html"), "<title>Test</title>");
  const server = await createDesktopServer({archiveRoot:path.join(root, "archive"), webRoot});
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = `http://127.0.0.1:${server.address().port}`;
  for (const [pathname, method] of [
    ["/api/live/config", "GET"],
    ["/api/live/rooms", "GET"],
    ["/api/live/rooms", "POST"],
    ["/api/live/meeting", "GET"],
  ]) {
    const response = await fetch(origin + pathname, {
      method, headers:{Origin:origin, "X-Live-Canvas":"create"},
    });
    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), {error:"Unbekannter API-Pfad."});
  }
  assert.equal(calls, 0);
  assert.equal(await readFile(configPath, "utf8"), fixture);
});

test("the desktop host interrupts an open turn before waiting for its HTTP response", {
  skip: process.platform === "win32", // The teacher chat is staged on macOS only.
}, async t => {
  const root = await mkdtemp(path.join(tmpdir(), "tafelraum-turn-stop-"));
  t.after(() => rm(root, {recursive: true, force: true}));
  const app = path.join(root, "app");
  const chat = path.join(root, "experiments", "agent-integration");
  await mkdir(app);
  await mkdir(chat, {recursive: true});
  await writeFile(path.join(app, "index.html"), "<!doctype html>");
  // Reproduce the packaged layout, with a synthetic turn waiting for an answer.
  for (const name of await readdir(import.meta.dirname)) {
    if (!name.endsWith(".mjs")) continue;
    const stage = name === "desktop-server.mjs" ? copyFile : symlink;
    await stage(path.join(import.meta.dirname, name), path.join(app, name));
  }
  await writeFile(path.join(chat, "personal-preview.mjs"), `
    export function createPersonalLessonChat() {
      let response;
      return {
        sourcesRemoved() {},
        matches: url => url.pathname === "/turn",
        handle(req, res) { response = res; },
        async close() { response.end("interrupted"); },
      };
    }
  `);
  const staged = await import(pathToFileURL(path.join(app, "desktop-server.mjs")));
  const server = await staged.createDesktopServer({archiveRoot: path.join(root, "archive"), webRoot: app});
  t.after(() => server.closeAllConnections());
  const received = once(server, "request");
  const turn = fetch(`http://127.0.0.1:${server.address().port}/turn`, {method: "POST"}).then(r => r.text());
  await received;
  const closed = once(server, "close", {signal: AbortSignal.timeout(3000)});
  server.close();
  const [reply] = await Promise.all([turn, closed, server.lessonChatShutdown]);
  assert.equal(reply, "interrupted");
});

test('managed A → B → A fences stale browser and agent requests on the same port', async t => {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tafelraum-switch-'));
  t.after(() => rm(dataRoot, {recursive:true, force:true}));
  const webRoot = path.join(dataRoot,'web');
  await mkdir(webRoot);
  await writeFile(path.join(webRoot,'index.html'),'<html><head></head></html>');
  const b = 'b'.repeat(64);
  const archives = {main:path.join(dataRoot,'unterrichtsarchiv'),[b]:path.join(dataRoot,'archives',b,'unterrichtsarchiv')};
  await assert.rejects(createDesktopServer({archiveRoot:archives[b],webRoot,archiveId:b,dataRoot}),/ENOENT/);
  for (const [id,dir] of Object.entries(archives)) {
    assert(await initializeEmptyArchive(dir));
    const file = path.join(dir,'archive.json');
    const doc = JSON.parse(await readFile(file));
    doc.catalog.lessons[0].title=id;
    await writeFile(file,JSON.stringify(doc));
  }
  let port=0;
  const previous=[];
  const {runTeachingCommand}=await import('../../scripts/tafelraum-unterricht.mjs');
  const {promisify}=await import('node:util');
  const run=promisify((await import('node:child_process')).execFile);
  const canvas=path.resolve(import.meta.dirname,'../../scripts/tafelraum-canvas-agent.mjs');
  for(const archiveId of ['main',b,'main']){
    const server=await createDesktopServer({webRoot,archiveId,archiveRoot:archives[archiveId],dataRoot,port});
    try{
      port=server.address().port;
      const base='http://127.0.0.1:'+port;
      const html=await fetch(base);
      assert.equal(html.headers.get('cache-control'),'no-store');
      const session=(await html.text()).match(/name="tafelraum-session" content="([^"]+)"/)[1];
      assert.equal(session.split('.')[0],archiveId);
      assert.equal((await fetch(base+'/api/archive/status')).headers.get('x-tafelraum-session'),session);
      const headers={'X-Tafelraum-Session':session};
      const status=await runTeachingCommand('status',{url:base});
      assert.equal(status.archiveSession,session);
      await assert.rejects(runTeachingCommand('find',{url:base}),/archive-session/);
      await runTeachingCommand('find',{url:base,'archive-session':session});
      await assert.rejects(run(process.execPath,[canvas,'inspect','--url',base]),err=>err.stderr.includes('--session'));
      const media=base+'/api/archive/lessons/lesson-start/materials/';
      const entry=media+'interactive/demo/index.html';
      assert.equal((await fetch(entry,{redirect:'manual'})).status,409);
      const htmlEntry=await fetch(entry+'?trSession='+session.split('.')[1]+'&tafelraum-playback=local',{redirect:'manual'});
      assert.equal(htmlEntry.status,302);
      assert(!htmlEntry.headers.get('location').includes('trSession'));
      assert(htmlEntry.headers.get('location').endsWith('?tafelraum-playback=local'));
      const archive=await (await fetch(base+'/api/archive',{headers})).json();
      assert.equal(archive.catalog.lessons[0].title,archiveId);
      for(const token of previous){
        await assert.rejects(runTeachingCommand('find',{url:base,'archive-session':token}),/gewechselt/);
        await assert.rejects(run(process.execPath,[canvas,'sessions','--url',base,'--archive-session',token]),err=>err.stderr.includes('gewechselt'));
        const generation=token.split('.')[1];
        assert.equal((await fetch(entry+'?trSession='+generation,{redirect:'manual'})).status,409);
        assert.equal((await fetch(media+'file?path=Demo.mp4&trSession='+generation,{headers:{Range:'bytes=0-31'}})).status,409);
        const stale={'X-Tafelraum-Session':token};
        assert.equal((await fetch(base+'/api/archive',{headers:stale})).status,409);
        assert.equal((await fetch(base+'/api/archive',{method:'PUT',headers:stale,body:'{}'})).status,409);
      }
      assert.equal((await fetch(base+'/api/archive',{method:'PUT',headers:{Origin:base},body:'{}'})).status,409);
      previous.push(session);
    }finally{
      server.closeAllConnections();
      await new Promise(resolve=>server.close(resolve));
    }
  }
});

test('Mac shutdown releases a live archive lease and the port for the next desktop process', {
  timeout: 15000, skip:process.platform==='win32'
}, async t=>{
  const {spawn}=await import('node:child_process');
  const {once}=await import('node:events');
  const {createHmac,randomBytes}=await import('node:crypto');
  const {createInterface}=await import('node:readline');
  const data=await mkdtemp(path.join(tmpdir(),'tr-stop-'));
  t.after(()=>rm(data,{recursive:true,force:true}));
  const archiveRoot=path.join(data,'unterrichtsarchiv');
  await initializeEmptyArchive(archiveRoot);
  await writeFile(path.join(data,'index.html'),'<html><head></head></html>');
  let port=0;
  for(const archiveId of ['main','recovery','main']){
    const child=spawn(process.execPath,[path.join(import.meta.dirname,'desktop-server.mjs'),
      '--web-root',data,'--archive-root',archiveRoot,'--archive-id',archiveId,'--port',String(port),
      '--parent-pid',String(process.pid),'--native-ai-channel','disabled','--lesson-session','pipe'],
      {stdio:['ignore','pipe','inherit']});
    const exit=once(child,'exit');
    t.after(()=>{if(child.exitCode===null&&!child.signalCode)child.kill('SIGKILL')});
    const reader=createInterface({input:child.stdout});
    const [line]=await Promise.race([once(reader,'line'),exit.then(()=>{throw Error('server exited before READY')})]);
    const [ready,address,key]=line.split(' ');
    assert.equal(ready,'TAFELRAUM_READY');
    port=Number(address);
    if(archiveId==='main'){
      const id=randomBytes(32).toString('hex');
      const lock=await fetch('http://127.0.0.1:'+port+'/api/archive/backup-lock',{method:'POST',
        headers:{'X-Backup-Id':id,'X-Backup-Signature':createHmac('sha256',key).update('lock:'+id).digest('hex')}});
      assert.equal(lock.status,200);
    }
    child.kill('SIGTERM');
    assert.deepEqual(await exit,[0,null]);
    reader.close();
  }
});
