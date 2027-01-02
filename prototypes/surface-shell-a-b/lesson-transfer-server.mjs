import { randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, readFile, rm, stat, unlink, writeFile } from 'node:fs/promises';
import { hostname, tmpdir } from 'node:os';
import path from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { packageLimit, PackageSizeError, unpackPackage, writeLessonSelection, selectionChild } from './lesson-package-zip.mjs';
import limits from './lesson-transfer.json' with { type: 'json' };

export function createLessonTransfers({
  archiveRoot, jsonResponse, readRequestJson, materialMimeType,
  prepareExport, resolveTarget, prepareImport, commit,
}) {
  // Short-lived, local teacher-only transfer tickets. Preparing an import never
  // publishes a lesson or launches a package script.
  const transfers = new Map();
  // The URL visible to a frame is a separate capability for exactly one
  // material, never the review ticket used for import or download.
  const previewFrames = new Map();
  async function previewTransfer(job,request,response) {
    const {index,run,allowHtml,child,details} = await readRequestJson(request);
    let items = job.items;
    if (job.children) {
      if (!Number.isInteger(child) || child < 0 || child >= job.children.length)
        throw new Error('Vorschau nicht verfügbar');
      const review = JSON.parse(await readFile(path.join(job.dir,'review-'+child+'.json'),
        {encoding:'utf8',signal:job.controller.signal}));
      if (details) return jsonResponse(response,200,review);
      items = review.items;
    }
    const resource = job.children ? child+'-'+index : String(index);
    if (!Number.isInteger(index) || index < -1 || index >= items.length)
      throw new Error('Vorschau nicht verfügbar');
    const item = index===-1 ? null : items[index];
    if (item?.kind==='link' || (run && job.lesson && allowHtml!==true))
      throw new Error('Vorschau nicht verfügbar');
    // Imports are already checked and staged. For exports, selectively read the
    // immutable ZIP on first use, even if the original lesson has since changed.
    let root = job.ready;
    if (!job.lesson) {
      if (!job.resources.has(resource)) {
        const folder = path.join(job.dir,'preview-'+resource);
        const key = item && 'material/'+item.path;
        const source = job.children ? selectionChild(job.file,job.children[child]) : Promise.resolve(job.file);
        const pending = source.then(file=>unpackPackage(file,folder,name=>!item
          ? name==='board/scene.json' || name.startsWith('assets/')
          : item.kind==='interactive' ? name.startsWith(key+'/') : name===key,job.controller.signal)).then(()=>folder);
        job.resources.set(resource,pending);
      }
      root = await job.resources.get(resource);
    }
    const {signal} = job.controller;
    const read = async name=>JSON.parse(await readFile(path.join(root,name),{encoding:'utf8',signal}));
    if (!item) {
      const scene = await read('board/scene.json');
      const used = new Set(scene.elements.filter(e=>e.type==='image').map(e=>e.fileId));
      const files = Object.create(null);
      let budget = limits.previewImageMiB*1024*1024;
      for (const {fileId,fileName,mimeType,created} of (await read('assets/manifest.json')).assets) {
        if (!used.has(fileId)) continue;
        const file = path.join(root,'assets',fileName);
        if ((budget-=(await stat(file)).size)<0) throw new Error('Vorschau nicht verfügbar');
        files[fileId]={id:fileId,mimeType,created,dataURL:'data:'+mimeType+';base64,'+(await readFile(file,{signal})).toString('base64')};
      }
      return jsonResponse(response,200,{scene,files});
    }
    job.controller.signal.throwIfAborted();
    if (item.kind==='interactive') {
      const key = resource+':'+Boolean(run);
      if (!job.frames.has(key)) {
        const handle = 'preview-'+randomUUID();
        job.frames.set(key,handle);
        previewFrames.set(handle,{root,material:path.posix.basename(item.path),run:run===true});
      }
      return jsonResponse(response,200,{handle:job.frames.get(key)});
    }
    const file = path.join(root,'material',item.path);
    response.setHeader('X-Content-Type-Options','nosniff');
    response.setHeader('Content-Security-Policy',"default-src 'none'; sandbox");
    response.setHeader('Content-Type',materialMimeType(file));
    return pipeline(createReadStream(file),response,{signal:job.controller.signal});
  }

  async function releaseTransfer(id) {
    const job = transfers.get(id);
    if (!job) return;
    job.expired = true;
    job.controller.abort();
    for (const handle of job.frames.values()) previewFrames.delete(handle);
    if (job.busy || job.readers) return;
    transfers.delete(id);
    clearTimeout(job.timer);
    await rm(job.dir,{recursive:true,force:true,maxRetries:3});
  }

  function armExpiry(ticket,job,ms) {
    clearTimeout(job.timer);
    job.timer=setTimeout(()=>{void releaseTransfer(ticket).catch(()=>{});},ms);
    job.timer.unref();
  }

  async function prepare(request,response,url,action,id) {
    if (request.method !== 'POST' || transfers.size >= limits.maxTransfers) throw new Error('Bitte zuerst die laufende Übertragung beenden.');
    const ticket = randomUUID();
    const selection = action === 'selection';
    const exporting = selection || action === 'export';
    const dir = path.join(exporting ? tmpdir() : archiveRoot,'.tafelraum-transfer-'+ticket);
    const file = path.join(dir,selection ? 'selection.zip' : 'lesson.tafelraum');
    if (response.destroyed) return;
    const controller = new AbortController();
    const {signal} = controller;
    const disconnected = () => controller.abort();
    response.once('close',disconnected);
    const job = {dir,file,controller,ready:path.join(dir,'ready'),frames:new Map(),resources:new Map(),readers:0};
    // Reserve a slot before the first await. Never remove a directory we didn't create.
    transfers.set(ticket,job);
    let created = false;
    try {
      if (!exporting && Number(request.headers['content-length']) > packageLimit) throw new PackageSizeError();
      await mkdir(dir,{mode:0o700});
      created = true;
      signal.throwIfAborted();
      let summary;
      if (exporting) {
        if (url.searchParams.has('selection')) throw new Error('Bitte Tafelraum neu laden.');
        if (selection) job.children = [];
        async function recordReview({counts,items,links,unplaced},offset,bytes) {
          const data = JSON.stringify({counts,items,links,unplaced});
          if (Buffer.byteLength(data)>limits.maxReviewMiB*1024*1024)
            throw new Error('Die Übersicht ist zu groß. Bitte die Materialien und Links prüfen.');
          await writeFile(path.join(dir,'review-'+job.children.length+'.json'),data,{flag:'wx',signal});
          job.children.push({offset,bytes,counts,unplaced:unplaced.length});
        }
        summary = selection
          ? await writeLessonSelection(file,await readRequestJson(request),prepareExport,signal,recordReview)
          : await prepareExport(id,file,signal);
      } else {
        job.fresh={id:'lesson-'+randomUUID(),classId:'class-'+randomUUID(),subjectId:'subject-'+randomUUID(),seriesId:'series-'+randomUUID()};
        job.lesson = id ? await resolveTarget(id,job.fresh.id) : job.fresh;
        job.needsTarget = !id;
        job.ticket=ticket;
        await writeFile(path.join(dir,'owner.json'),JSON.stringify({pid:process.pid,host:hostname(),lesson:job.lesson,ticket}),{flag:'wx'});
        let bytes = 0;
        await pipeline(request,new Transform({transform(chunk,_,done){
          bytes += chunk.length;
          if (bytes > packageLimit) done(new PackageSizeError());
          else done(null,chunk);
        }}),createWriteStream(file,{flags:'wx',mode:0o600}),{signal});
        await mkdir(job.ready);
        summary = await prepareImport(file,job.ready,job.lesson,signal);
        await unlink(file);
      }
      signal.throwIfAborted();
      if (selection) summary.lessons = summary.lessons.map(({title,bytes,empty},i) => ({
        title,bytes,empty,counts:job.children[i].counts,unplaced:job.children[i].unplaced,
      }));
      job.items = summary.items;
      if (exporting) summary.bytes = (await stat(file)).size;
      if (response.destroyed) return await releaseTransfer(ticket);
      // A review is provisional until the UI has parsed it and renewed the ticket.
      // Keep old local clients' response shape, but enforce the same byte budget.
      job.awaitingAck=request.headers['x-tafelraum-review']==='1';
      const review={...summary,ticket};
      if (job.awaitingAck) {
        delete review.materials;
        delete review.paths;
      }
      const payload=JSON.stringify(review);
      if (Buffer.byteLength(payload)>limits.maxReviewMiB*1024*1024)
        throw new Error('Die Übersicht ist zu groß. Bitte die Materialien und Links prüfen.');
      armExpiry(ticket,job,job.awaitingAck ? limits.reviewAckMs : limits.ticketLifetimeMs);
      response.once('close',()=>{
        if (!response.writableFinished) void releaseTransfer(ticket).catch(()=>{});
      });
      response.setHeader('Content-Type','application/json; charset=utf-8');
      response.end(payload);
    } catch (error) {
      if (created) await releaseTransfer(ticket);
      else transfers.delete(ticket);
      throw error;
    } finally {
      response.off('close',disconnected);
    }
  }

  async function transfer(request,response,url) {
    const host = request.headers.host;
    if (!/^(127\.0\.0\.1|localhost):\d+$/.test(host) || request.headers['x-tafelraum-package'] !== '1' ||
        (request.headers.origin !== undefined && request.headers.origin !== 'http://'+host) ||
        ['cross-site','same-site'].includes(request.headers['sec-fetch-site']))
      return jsonResponse(response,403,{error:'Nur in der lokalen Lehreransicht verfügbar.'});
    response.setHeader('Cache-Control','no-store');
    const action = url.pathname.slice('/api/archive/packages/'.length);
    const id = url.searchParams.get('id');
    if (action === 'selection' || action === 'export' || action === 'inspect') {
      return prepare(request,response,url,action,id);
    }
    const job = transfers.get(id);
    if (!job?.timer || job.expired) return jsonResponse(response,410,{error:'Übertragung abgelaufen.'});
    if (job.committing && action === 'cancel') return jsonResponse(response,409,{error:'Die Stunde wird bereits gespeichert.'});
    if (job.busy && action !== 'cancel' && action !== 'renew' && !(action === 'preview' && !job.lesson)) throw new Error('Die Übertragung läuft bereits.');
    if (request.method === 'POST' && action === 'renew') {
      if (job.awaitingAck) {
        job.awaitingAck=false;
        armExpiry(id,job,limits.ticketLifetimeMs);
      } else job.timer.refresh();
      return jsonResponse(response,200,{});
    }
    if (request.method === 'DELETE' && action === 'cancel') {
      await releaseTransfer(id);
      return jsonResponse(response,200,{});
    }
    if (job.awaitingAck) return jsonResponse(response,409,{error:'Übertragung noch nicht bestätigt.'});
    if (request.method === 'POST' && action === 'preview') {
      job.readers++;
      try { return await previewTransfer(job,request,response); }
      finally {
        job.readers--;
        if (job.expired) await releaseTransfer(id);
      }
    }
    // Cancellation stops reads immediately. A catalogue commit already in
    // progress must finish or roll back before its staging directory is removed.
    job.busy = true;
    try {
      if (request.method === 'GET' && action === 'download' && !job.lesson) {
        response.setHeader('Content-Type','application/octet-stream');
        response.setHeader('Content-Length',(await stat(job.file)).size);
        return await pipeline(createReadStream(job.file),response,{signal:job.controller.signal});
      }
      if (request.method === 'POST' && action === 'commit' && job.lesson) {
        const {title,destination} = await readRequestJson(request);
        if (typeof title !== 'string' || !title.trim() || title.trim().length > 80) throw new Error('Titel prüfen.');
        job.controller.signal.throwIfAborted();
        const result = await commit(job,title,destination,()=>{
          job.controller.signal.throwIfAborted();
          job.committing = true;
        });
        return jsonResponse(response,200,{lessonId:result.lesson.id,title:result.lesson.title,
          repairPending:result.repairPending,alreadySaved:result.alreadySaved});
      }
      throw new Error('Unbekannte Paketaktion.');
    } finally {
      job.committing = false;
      job.busy = false;
      if (job.expired) await releaseTransfer(id);
    }
  }

  return {
    previewFrame: id => previewFrames.get(id),
    async handle(request,response,url) {
      try {
        await transfer(request,response,url);
      } catch (error) {
        if (response.headersSent || response.destroyed) return;
        const message = error.code || error instanceof SyntaxError
          ? 'Datei oder Material konnte nicht gelesen werden.' : error.message;
        jsonResponse(response,error instanceof PackageSizeError ? 413 : 400,{error:message,selectionIndex:error.selectionIndex});
      }
    },
  };
}
