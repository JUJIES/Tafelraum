import test from "node:test";
import assert from "node:assert/strict";

let moduleId = 0;
const freshArchive = () => import(`./archive-file-persistence.ts?test=${++moduleId}`) as Promise<typeof import("./archive-file-persistence.ts")>;
const snapshot = { schemaVersion: 1 as const, elements: [], viewport: { scrollX: 0, scrollY: 0, zoom: { value: 1 as never } } };
const file = (id: string, data = "AA==") => ({ id: id as never, dataURL: `data:image/png;base64,${data}` as never, mimeType: "image/png" as const, created: 1 });
const ok = (body: unknown = { saved: true, revision: '"r2"' }) => new Response(JSON.stringify(body));

test("large asset requests preserve the JSON bytes, batch order and content type", async t => {
  const archive = await freshArchive();
  const files = [file("Seite ä", "AAAA".repeat(150000)), file("Seite 2", "BBBB".repeat(150000))];
  const requests: Request[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init?: RequestInit) => {
    requests.push(new Request(new URL(url, "http://localhost"), init));
    return ok();
  });
  await archive.saveFileCanvasFiles("source", files);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].headers.get("Content-Type"), "application/json");
  assert.equal(await requests[0].text(), JSON.stringify({files}));
});

for (const failure of ["offline", "server"] as const) {
  test(`failed ${failure} asset writes reject and remain visible until their retry succeeds`, async t => {
    const archive = await freshArchive();
    let failing = true;
    const batches: string[][] = [];
    const states: string[] = [];
    archive.subscribeArchiveFileState(state => states.push(state));
    t.mock.method(globalThis, "fetch", async (url: string, init?: RequestInit) => {
      if (url.endsWith("/assets")) {
        batches.push(JSON.parse(String(init?.body)).files.map((entry: { id: string }) => entry.id));
        if (failing) {
          if (failure === "offline") throw new Error("offline");
          return new Response(JSON.stringify({ error: "Disk full" }), { status: 500 });
        }
      }
      return ok({ saved: true, revision: '"r2"', catalog: {}, classes: [] });
    });
    await assert.rejects(archive.saveFileCanvasFiles("source", [file("original")]));
    const expected = failure === "offline" ? "browser-only" : "error";
    assert.equal(states.at(-1), expected);
    assert.equal(archive.fileCanvasSaveStatus("source").pending, true);
    // Neither an unrelated board write nor a successful archive read repairs the missing image.
    await archive.saveFileCanvasSnapshot("other", snapshot);
    await archive.loadFileArchiveProfile();
    assert.equal(states.at(-1), expected);
    failing = false;
    // Confirm the failed batch separately before the new one (preserve request size bounds).
    await archive.saveFileCanvasFiles("source", [file("later")]);
    assert.deepEqual(batches, [["original"], ["original"], ["later"]]);
    assert.equal(states.at(-1), "saved");
    assert.equal(archive.fileCanvasSaveStatus("source").pending, false);
  });
}

test("board writes retry pending assets first and do not commit while assets still fail", async t => {
  const archive = await freshArchive();
  let failing = true;
  const paths: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string) => {
    paths.push(url.split("/").at(-1)!);
    if (url.endsWith("/assets") && failing) throw new Error("offline");
    return ok();
  });
  await assert.rejects(archive.saveFileCanvasFiles("source", [file("image")]));
  await assert.rejects(archive.saveFileCanvasSnapshot("source", snapshot));
  assert.deepEqual(paths, ["assets", "assets"]);
  failing = false;
  await archive.saveFileCanvasSnapshot("source", snapshot);
  assert.deepEqual(paths, ["assets", "assets", "assets", "board"]);
});

test("flush retries assets even when no snapshot is waiting", async t => {
  const archive = await freshArchive();
  let failing = true;
  t.mock.method(globalThis, "fetch", async () => {
    if (failing) throw new Error("offline");
    return ok();
  });
  await assert.rejects(archive.saveFileCanvasFiles("source", [file("image")]));
  await assert.rejects(archive.flushFileCanvasSnapshot("source"));
  failing = false;
  await archive.flushFileCanvasSnapshot("source");
  assert.equal(archive.fileCanvasSaveStatus("source").pending, false);
});

test("a confirmed asset batch cannot remove newer queued bytes for the same file", async t => {
  const archive = await freshArchive();
  const states: string[] = [];
  archive.subscribeArchiveFileState(state => states.push(state));
  let release!: () => void;
  let started!: () => void;
  const firstStarted = new Promise<void>(resolve => { started = resolve; });
  const firstReleased = new Promise<void>(resolve => { release = resolve; });
  const batches: unknown[] = [];
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    batches.push(JSON.parse(String(init.body)).files);
    if (batches.length === 1) { started(); await firstReleased; }
    return ok();
  });
  const original = file("image"), updated = file("image", "AQ==");
  const first = archive.saveFileCanvasFiles("source", [original]);
  await firstStarted;
  const second = archive.saveFileCanvasFiles("source", [updated, file("extra")]);
  release();
  await Promise.all([first, second]);
  assert.deepEqual(batches, [[original], [updated, file("extra")]]);
  assert.equal(archive.fileCanvasSaveStatus("source").pending, false);
  assert.equal(states.filter(state => state === "saved").length, 1, "only the drained queue may announce success");
});

test("successful asset removal clears failed uploads so later flush cannot resurrect them", async t => {
  const archive = await freshArchive();
  const methods: string[] = [];
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    methods.push(init.method!);
    if (init.method === "PUT") throw new Error("offline");
    return ok();
  });
  await assert.rejects(archive.saveFileCanvasFiles("source", [file("image")]));
  await archive.archiveFileCanvasFiles("source");
  await archive.flushFileCanvasSnapshot("source");
  assert.deepEqual(methods, ["PUT", "DELETE"]);
  assert.equal(archive.fileCanvasSaveStatus("source").state, "saved");
});

test("an upload queued after removal is written even when it reuses the same file object", async t => {
  const archive = await freshArchive();
  let release!: () => void;
  let started!: () => void;
  const firstStarted = new Promise<void>(resolve => { started = resolve; });
  const firstReleased = new Promise<void>(resolve => { release = resolve; });
  const methods: string[] = [];
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    methods.push(init.method!);
    if (methods.length === 1) { started(); await firstReleased; }
    return ok();
  });
  const image = file("image");
  const first = archive.saveFileCanvasFiles("source", [image]);
  await firstStarted;
  const removal = archive.archiveFileCanvasFiles("source");
  const later = archive.saveFileCanvasFiles("source", [image]);
  release();
  await Promise.all([first, removal, later]);
  assert.deepEqual(methods, ["PUT", "DELETE", "PUT"]);
});

test('failed board remains unsaved across unrelated success and flush retries the guarded recovery', async t => {
  const previousWindow=globalThis.window;
  Object.assign(globalThis,{window:{setTimeout,clearTimeout}});
  t.after(()=>{Object.assign(globalThis,{window:previousWindow});});
  const archive=await freshArchive();let fail=true;
  const headers:Record<string,string>[]=[];
  t.mock.method(globalThis,'fetch',async(url:string,init?:RequestInit)=>{
    if(url.includes('/draft/')){
      headers.push(init?.headers as Record<string,string>);
      if(fail)return new Response(JSON.stringify({error:'Disk full'}),{status:500});
    }
    return ok();
  });
  archive.restoreFileCanvasRevision('draft','"base"');
  archive.queueFileCanvasSnapshot('draft',snapshot,{preservePrevious:true});
  await assert.rejects(archive.flushFileCanvasSnapshot('draft'),/Disk full/);
  await archive.saveFileCanvasSnapshot('unrelated',snapshot);
  assert.equal(archive.fileCanvasSaveStatus('draft').state,'error');
  await assert.rejects(archive.flushArchiveWrites(),/Disk full/);
  fail=false;await archive.flushArchiveWrites();
  assert.equal(archive.fileCanvasSaveStatus('draft').state,'saved');
  assert.ok(headers.every(h=>h['If-Match']==='"base"'&&h['X-Tafelraum-Recovery']==='1'));
});

test('flush waits for an already-running board write and rejects its failure', async t => {
  const previousWindow=globalThis.window;
  Object.assign(globalThis,{window:{setTimeout,clearTimeout}});
  t.after(()=>{Object.assign(globalThis,{window:previousWindow});});
  const archive=await freshArchive();let release!:(r:Response)=>void;
  t.mock.method(globalThis,'fetch',()=>new Promise<Response>(resolve=>{release=resolve;}));
  archive.queueFileCanvasSnapshot('closing',snapshot);
  const first=archive.flushFileCanvasSnapshot('closing');
  const rejection=assert.rejects(first,/Disk full/);
  let settled=false;
  const second=archive.flushFileCanvasSnapshot('closing').finally(()=>{settled=true;});
  const secondRejection=assert.rejects(second,/Disk full/);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(settled,false);
  release(new Response(JSON.stringify({error:'Disk full'}),{status:500}));
  await Promise.all([rejection,secondRejection]);
});

for (const { firstFails, successorFails } of [
  { firstFails: true, successorFails: false },
  { firstFails: true, successorFails: true },
  { firstFails: false, successorFails: false },
]) {
  test(`overlapping board writes keep the newest snapshot (first fails: ${firstFails}, successor fails: ${successorFails})`, async t => {
    const previousWindow = globalThis.window;
    Object.assign(globalThis, { window: { setTimeout, clearTimeout } });
    t.after(() => { Object.assign(globalThis, { window: previousWindow }); });
    const archive = await freshArchive();
    const firstStarted = Promise.withResolvers<void>();
    const firstResponse = Promise.withResolvers<Response>();
    const secondStarted = Promise.withResolvers<void>();
    const secondResponse = Promise.withResolvers<Response>();
    const sent: { value: number; revision: string | null; recovery: string | null }[] = [];
    const sentSnapshot = (value: number) => ({ ...snapshot, viewport: { ...snapshot.viewport, scrollX: value } });
    const failure = () => Response.json({ error: "Disk full" }, { status: 500 });
    const confirmed: number[] = [];
    const enqueue = (value: number, preservePrevious = false) => archive.queueFileCanvasSnapshot("overlap", sentSnapshot(value), {
      preservePrevious,
      confirmed: async () => { confirmed.push(value); },
    });
    t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
      const headers = new Headers(init.headers);
      sent.push({ value: JSON.parse(String(init.body)).viewport.scrollX, revision: headers.get("If-Match"), recovery: headers.get("X-Tafelraum-Recovery") });
      if (sent.length === 1) {
        firstStarted.resolve();
        return firstResponse.promise;
      }
      if (sent.length === 2) {
        secondStarted.resolve();
        return secondResponse.promise;
      }
      return ok({ saved: true, revision: `"r${sent.length}"` });
    });

    archive.restoreFileCanvasRevision("overlap", '"base"');
    enqueue(1, true);
    const firstWrite = archive.flushFileCanvasSnapshot("overlap");
    const first = firstFails ? assert.rejects(firstWrite, /Disk full/) : firstWrite;
    await firstStarted.promise;
    enqueue(2);
    const second = archive.flushFileCanvasSnapshot("overlap");
    const successor = successorFails ? assert.rejects(second, /Disk full/) : second;
    firstResponse.resolve(firstFails ? failure() : ok({ saved: true, revision: '"r1"' }));
    await secondStarted.promise;
    secondResponse.resolve(successorFails ? failure() : ok());
    await Promise.all([first, successor]);
    await archive.flushArchiveWrites();
    const settled = {
      sent: [...sent],
      confirmed: [...confirmed],
      status: archive.fileCanvasSaveStatus("overlap"),
    };

    enqueue(3);
    await archive.flushArchiveWrites();
    assert.deepEqual(settled, {
      sent: [
        { value: 1, revision: '"base"', recovery: "1" },
        { value: 2, revision: firstFails ? '"base"' : '"r1"', recovery: firstFails ? "1" : null },
        ...(successorFails ? [{ value: 2, revision: '"base"', recovery: "1" }] : []),
      ],
      confirmed: firstFails ? [2] : [1, 2],
      status: { archiveRevision: successorFails ? '"r3"' : '"r2"', state: "saved", pending: false },
    });
    assert.deepEqual(sent.at(-1), { value: 3, revision: settled.status.archiveRevision, recovery: null });
    assert.deepEqual(confirmed, [...settled.confirmed, 3]);
  });
}

test("board transport can start early but a failed material check cannot adopt a revision or a reset", async t => {
  const archive = await freshArchive();
  archive.restoreFileCanvasRevision("target", '"base"');
  const responses = [
    Response.json(snapshot, { headers: { ETag: '"discarded"' } }),
    Response.json({}, { status: 404 }),
    Response.json(snapshot, { headers: { ETag: '"ready"' } }),
  ];
  const fetchBoard = t.mock.method(globalThis, "fetch", async () => responses.shift());
  for (let attempt = 1; attempt <= 3; attempt++) {
    const check = Promise.withResolvers<void>();
    const load = archive.loadFileCanvasSnapshot("target", undefined, check.promise);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(fetchBoard.mock.callCount(), attempt);
    assert.equal(archive.fileCanvasRevision("target"), '"base"');
    if (attempt < 3) {
      check.reject(new Error("Material list unavailable"));
      await assert.rejects(load, /Material list unavailable/);
      assert.equal(archive.fileCanvasRevision("target"), '"base"');
    } else {
      check.resolve();
      assert.deepEqual(await load, snapshot);
      assert.equal(archive.fileCanvasRevision("target"), '"ready"');
    }
  }
});

test("a material cleanup only adopts a matching board and never adopts an archive reset", async t => {
  const archive = await freshArchive();
  const cleanedSnapshot = { ...snapshot, viewport: { ...snapshot.viewport, scrollX: 1 } };
  const differentSnapshot = { ...snapshot, viewport: { ...snapshot.viewport, scrollX: 2 } };
  const responses = [
    Response.json(differentSnapshot, { headers: { ETag: '"unrelated"' } }),
    Response.json({}, { status: 404 }),
    Response.json(cleanedSnapshot, { headers: { ETag: '"pruned"' } }),
  ];
  t.mock.method(globalThis, "fetch", async () => responses.shift());
  archive.restoreFileCanvasRevision("material", '"base"');
  await archive.loadFileCanvasSnapshot("material", cleanedSnapshot);
  const afterUnrelatedWrite = archive.fileCanvasRevision("material");
  await archive.loadFileCanvasSnapshot("material", cleanedSnapshot);
  const afterReset = archive.fileCanvasRevision("material");
  await archive.loadFileCanvasSnapshot("material", cleanedSnapshot);
  assert.deepEqual([afterUnrelatedWrite, afterReset, archive.fileCanvasRevision("material")], ['"base"', '"base"', '"pruned"']);
});

test("a delayed matching material cleanup cannot replace a newer acknowledged revision", async t => {
  const archive = await freshArchive();
  const cleanup = Promise.withResolvers<Response>();
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) =>
    init.method === "PUT" ? ok({ saved: true, revision: '"newer"' }) : cleanup.promise);
  archive.restoreFileCanvasRevision("material", '"base"');
  const refresh = archive.loadFileCanvasSnapshot("material", snapshot);
  await archive.saveFileCanvasSnapshot("material", snapshot);
  cleanup.resolve(Response.json(snapshot, { headers: { ETag: '"pruned"' } }));
  await refresh;
  assert.equal(archive.fileCanvasRevision("material"), '"newer"');
});

test("only a coded board revision conflict offers recovery and remains typed through flush", async t => {
  const archive = await freshArchive();
  let conflict = true;
  t.mock.method(globalThis, "fetch", async () => conflict
    ? new Response(JSON.stringify({error:"Newer archive revision", code:"board_revision_conflict"}), {status:409})
    : ok());
  await assert.rejects(archive.saveFileCanvasSnapshot("lesson", snapshot), archive.CanvasRevisionConflict);
  assert.equal(archive.hasCanvasRevisionConflict("lesson"), true);
  await assert.rejects(archive.flushFileCanvasSnapshot("lesson"), archive.CanvasRevisionConflict);
  conflict = false;
  await archive.saveFileCanvasSnapshot("lesson", snapshot);
  assert.equal(archive.hasCanvasRevisionConflict("lesson"), false);
  t.mock.method(globalThis, "fetch", async () => new Response(JSON.stringify({error:"Other conflict",code:"other_conflict"}),{status:409}));
  await assert.rejects(archive.saveFileCanvasSnapshot("other",snapshot));
  assert.equal(archive.hasCanvasRevisionConflict("other"), false);
});

test("an offline upload that later conflicts cannot block the next image or shutdown flush", async t => {
  const archive = await freshArchive();
  const rejected = file("old"), next = file("next");
  const batches: string[][] = [];
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    const ids = JSON.parse(String(init.body)).files.map((f: {id: string}) => f.id);
    batches.push(ids);
    if (batches.length === 1) throw Error("offline");
    if (ids.includes(rejected.id)) return new Response(JSON.stringify({
      error: "Different original", code: "asset_content_conflict", fileIds: [rejected.id],
    }), { status: 409 });
    return ok();
  });
  await assert.rejects(archive.saveFileCanvasFiles("source", [rejected]));
  await archive.saveFileCanvasFiles("source", [next]);
  await archive.flushArchiveWrites();
  assert.deepEqual(batches, [[rejected.id], [rejected.id], [next.id]]);
  assert.equal(archive.fileCanvasSaveStatus("source").state, "saved");
});

test("a removal can advance only its own base revision even with pending viewport edits", async t => {
  const archive = await freshArchive();
  const sent: (string | null)[] = [];
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    sent.push(new Headers(init.headers).get("If-Match"));
    return ok();
  });
  for (const base of ['"original"', '"concurrent"']) {
    archive.restoreFileCanvasRevision(base, base);
    archive.acceptMaterialCleanupRevision(base, { previous: '"original"', revision: '"cleaned"' });
    await archive.saveFileCanvasSnapshot(base, { ...snapshot, viewport: { ...snapshot.viewport, scrollX: 42 } });
  }
  assert.deepEqual(sent, ['"cleaned"', '"concurrent"']);
});

for (const success of [true, false]) {
  test(`a queued rename ${success ? "forgets confirmed" : "retries failed"} trash edits`, async t => {
    const archive = await freshArchive();
    const sent: string[][] = [];
    const records: string[][] = [];
    const ack = Promise.withResolvers<Response>();
    t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      sent.push(body.trashChanges);
      records.push(Object.keys(body.edits).filter(key => !key.startsWith("trash:")));
      return sent.length === 1 ? ack.promise : ok({ catalog: body.catalog });
    });
    const catalog = { trash: [{ kind: "lesson", id: "first" }] } as never;
    const remove = archive.saveFileArchiveCatalog(catalog, {"trash:lesson:first":"delete", "subjects:english":"edit"});
    const rename = archive.saveFileArchiveCatalog(catalog, {"lessons:second":"edit"});
    ack.resolve(success ? ok({ catalog }) : Response.json({ error: "disk" }, { status: 503 }));
    if (success) await remove;
    else await assert.rejects(remove, /disk/);
    await rename;
    assert.deepEqual(sent, [["lesson:first"], success ? [] : ["lesson:first"]]);
    assert.deepEqual(records, [["subjects:english"], success ? ["lessons:second"] : ["subjects:english", "lessons:second"]]);
  });
}

test("opening a lesson consumes only its own board once and waits for recovery checks", async t => {
  const archive = await freshArchive();
  const fetchBoard = t.mock.method(globalThis, "fetch", async () =>
    Response.json(snapshot, { headers: { ETag: '"loaded"' } }));
  const opening = archive.beginBoardRead("target");
  assert.equal(fetchBoard.mock.callCount(), 1);
  const check = Promise.withResolvers<void>();
  const load = archive.loadFileCanvasSnapshot("target", undefined, check.promise, opening);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(archive.fileCanvasRevision("target"), undefined);
  check.resolve();
  assert.deepEqual(await load, snapshot);
  assert.equal(archive.fileCanvasRevision("target"), '"loaded"');
  assert.equal(fetchBoard.mock.callCount(), 1);
  await archive.loadFileCanvasSnapshot("target", undefined, undefined, opening);
  assert.equal(fetchBoard.mock.callCount(), 2);
  const unrelated = archive.beginBoardRead("other");
  await archive.loadFileCanvasSnapshot("target", undefined, undefined, unrelated);
  assert.equal(fetchBoard.mock.callCount(), 4);
  assert.equal(archive.fileCanvasRevision("other"), undefined);
});

test("a prepared reset cannot replace a revision changed during startup", async t => {
  const archive = await freshArchive();
  archive.restoreFileCanvasRevision("target", '"base"');
  const responses = [
    new Response(null, { status: 404 }),
    Response.json(snapshot, { headers: { ETag: '"new"' } }),
  ];
  t.mock.method(globalThis, "fetch", async () => responses.shift());
  const check = Promise.withResolvers<void>();
  const load = archive.loadFileCanvasSnapshot("target", undefined, check.promise, archive.beginBoardRead("target"));
  archive.acceptMaterialCleanupRevision("target", { previous: '"base"', revision: '"new"' });
  check.resolve();
  assert.deepEqual(await load, snapshot);
  assert.equal(archive.fileCanvasRevision("target"), '"new"');
});

test("opening discards a stale board even when the revision changes while decoding", async t => {
  const archive = await freshArchive();
  const decoding = Promise.withResolvers<void>();
  const decoded = Promise.withResolvers<typeof snapshot>();
  const stale = Response.json(snapshot, { headers: { ETag: '"old"' } });
  t.mock.method(stale, "json", () => { decoding.resolve(); return decoded.promise; });
  const current = { ...snapshot, viewport: { ...snapshot.viewport, scrollX: 42 } };
  const responses = [stale, Response.json(current, { headers: { ETag: '"new"' } })];
  t.mock.method(globalThis, "fetch", async () => responses.shift());
  const load = archive.loadFileCanvasSnapshot("target", undefined, undefined, archive.beginBoardRead("target"));
  await decoding.promise;
  archive.restoreFileCanvasRevision("target", '"new"');
  decoded.resolve(snapshot);
  assert.deepEqual(await load, current);
  assert.equal(archive.fileCanvasRevision("target"), '"new"');
});

test("a failed startup check discards a prepared board without adopting its revision", async t => {
  const archive = await freshArchive();
  const response = Response.json(snapshot, { headers: { ETag: '"unused"' } });
  t.mock.method(globalThis, "fetch", async () => response);
  const opening = archive.beginBoardRead("target");
  const check = Promise.reject(new Error("Material list unavailable"));
  await assert.rejects(archive.loadFileCanvasSnapshot("target", undefined, check, opening), /Material list unavailable/);
  assert.equal(archive.fileCanvasRevision("target"), undefined);
  assert.equal(response.bodyUsed, false);
  assert.equal(opening.take("target"), undefined);
});

test("a delayed view acknowledgement keeps a return to the original view and never replaces an edit", async t => {
  const archive = await freshArchive();
  const previousWindow = globalThis.window;
  Object.assign(globalThis, {window: {setTimeout, clearTimeout}});
  t.after(() => {Object.assign(globalThis, {window: previousWindow});});
  const view = {...snapshot, viewport: {...snapshot.viewport, scrollX: 30}};
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const sent: unknown[] = [];
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    if (!init.method) return Response.json(snapshot, {headers: {
      "ETag": '"r1"', "X-Tafelraum-Archive-Session": "one",
    }});
    sent.push([init.method, JSON.parse(String(init.body)), new Headers(init.headers).get("If-Match")]);
    if (sent.length === 1) { started.resolve(); await release.promise; }
    return ok({saved: true, revision: init.method === "PUT" ? '"r2"' : '"r1"'});
  });
  await archive.loadFileCanvasSnapshot("one");
  assert.equal(archive.queueConfirmedView("one", view, false), true);
  const first = archive.flushFileCanvasSnapshot("one");
  await started.promise;
  assert.equal(archive.queueConfirmedView("one", snapshot, false), true);
  release.resolve();
  await first;
  await archive.flushFileCanvasSnapshot("one");
  assert.deepEqual(sent, [["POST", {viewport: view.viewport}, '"r1"'], ["POST", {viewport: snapshot.viewport}, '"r1"']]);
  const edited = {...view, elements: [{id: "new"} as never]};
  assert.equal(archive.queueConfirmedView("one", edited, false), false);
  archive.queueFileCanvasSnapshot("one", edited);
  assert.equal(archive.queueConfirmedView("one", view, false), false);
  await archive.flushFileCanvasSnapshot("one");
  assert.deepEqual(sent.at(-1), ["PUT", edited, '"r1"']);
});

test("matching element versions cannot hide a changed drawing, clip or interactive state", async t => {
  const archive = await freshArchive();
  const original = {...snapshot, elements: [{id: "pen", version: 1, x: 10}]};
  t.mock.method(globalThis, "fetch", async () => Response.json(original, {headers: {
    "ETag": '"r1"', "X-Tafelraum-Archive-Session": "one",
  }}));
  const loaded = (await archive.loadFileCanvasSnapshot("one"))!;
  assert.equal(archive.queueConfirmedView("one", loaded, true), true);
  assert.equal(archive.queueConfirmedView("one", {...loaded, clips: [{id: "clip"} as never]}, true), false);
  assert.equal(archive.queueConfirmedView("one", {...loaded, interactiveHtmlStates: {html: {} as never}}, true), false);
  Object.assign(loaded.elements[0], {x: 25});
  assert.equal(archive.queueConfirmedView("one", loaded, true), false);
});

test("the replica comparison uses the exact projection returned by this read", async t => {
  const archive = await freshArchive();
  const original = {...snapshot, elements: [{id: "sheet", version: 1} as never]};
  const bodies = [original, snapshot];
  t.mock.method(globalThis, "fetch", async () => Response.json(bodies.shift(), { headers: {
    ETag: '"same"', "X-Tafelraum-Archive-Session": "one",
  }}));
  const first = (await archive.loadFileCanvasSnapshotWithEncoding("one"))!;
  // Removing material can change what a GET returns without changing scene.json.
  const second = (await archive.loadFileCanvasSnapshotWithEncoding("one"))!;
  assert.equal(first.encoded, archive.encodeSnapshot(original));
  assert.equal(second.encoded, archive.encodeSnapshot(snapshot));
  assert.notEqual(first.encoded, second.encoded);
  assert.equal(archive.queueConfirmedView("one", first.snapshot, true), false);
  assert.equal(archive.queueConfirmedView("one", second.snapshot, true), true);
  // A later in-place edit must not change the stored comparison.
  Object.assign(second.snapshot, { clips: [{id: "new"}] });
  assert.notEqual(second.encoded, archive.encodeSnapshot(second.snapshot));
  assert.equal(archive.queueConfirmedView("one", second.snapshot, true), false);
});

test("queued retries keep the accepted bytes and comparison key across in-place edits", async t => {
  const previousWindow = globalThis.window;
  Object.assign(globalThis, { window: { setTimeout, clearTimeout } });
  t.after(() => { Object.assign(globalThis, { window: previousWindow }); });
  const archive = await freshArchive();
  const bodies: string[] = [];
  t.mock.method(globalThis, "fetch", async (_url: string, init?: RequestInit) => {
    if (!init?.method) return Response.json(snapshot, { headers: {
      ETag: '"r1"', "X-Tafelraum-Archive-Session": "one",
    } });
    bodies.push(String(init.body));
    return bodies.length === 1 ? Response.json({ error: "Disk full" }, { status: 503 }) : ok();
  });
  const scene = (await archive.loadFileCanvasSnapshot("one"))!;
  const element = { id: "shape", x: 370, version: 1 };
  scene.elements = [element as never];
  const accepted = structuredClone(scene);
  archive.queueFileCanvasSnapshot("one", scene);
  element.x = 468;
  await assert.rejects(archive.flushFileCanvasSnapshot("one"), /Disk full/);
  element.x = 560;
  element.version++;
  scene.viewport.scrollX = 21;
  await archive.flushFileCanvasSnapshot("one");
  const encoded = archive.encodeSnapshot(accepted);
  assert.deepEqual(bodies, [encoded, encoded]);
  assert.equal(archive.queueConfirmedView("one", scene, true), false);
  assert.equal(archive.queueConfirmedView("one", accepted, true), true);
  accepted.viewport.scrollX = 10;
  assert.equal(archive.queueConfirmedView("one", accepted, false), true);
  accepted.viewport.scrollX = 20;
  await archive.flushFileCanvasSnapshot("one");
  assert.equal(JSON.parse(bodies[2]).viewport.scrollX, 10);
});

test("large page batches retry only unconfirmed files in order", async t => {
  const archive = await freshArchive();
  const batches: string[][] = [];
  const pages = ["a","b","c"].map(id => file(id, "A".repeat(2 * 1024 * 1024)));
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    const body = await new Response(init.body).json();
    batches.push(body.files.map((entry: { id: string }) => entry.id));
    if (batches.length === 2) throw Error("offline");
    return ok();
  });
  await assert.rejects(archive.saveFileCanvasFiles("source", pages));
  assert.equal(archive.fileCanvasSaveStatus("source").pending, true);
  await archive.flushArchiveWrites();
  assert.deepEqual(batches, [["a"], ["b"], ["b"], ["c"]]);
  assert.equal(archive.fileCanvasSaveStatus("source").pending, false);
});

test("copy reads never advance editor If-Match, even with parallel edits, 404 or offline", async t => {
  const archive = await freshArchive();
  let state = "r1";
  let sent;
  t.mock.method(globalThis, "fetch", async (_url:string, init?:RequestInit) => {
    if (init?.method === "PUT") {
      sent = new Headers(init.headers).get("If-Match");
      return new Response(JSON.stringify({code:"board_revision_conflict"}),{status:409});
    }
    if (state === "offline") throw new Error("offline");
    if (state === "missing") return new Response(null,{status:404});
    return new Response(JSON.stringify({...snapshot,elements:[{id:state}]}),{headers:{ETag:state}});
  });
  await archive.loadFileCanvasSnapshot("source");
  state = "r2";
  assert.equal((await archive.readBoardForCopy("source"))?.elements[0].id,"r2");
  state = "missing";
  assert.equal(await archive.readBoardForCopy("source"), null);
  state = "offline";
  await assert.rejects(archive.readBoardForCopy("source"), /offline/);
  await assert.rejects(archive.saveFileCanvasSnapshot("source",snapshot),archive.CanvasRevisionConflict);
  assert.equal(sent,"r1");
});

test("a rejected group deletion cannot ride along with a queued insert or retry", async t => {
  const archive = await freshArchive();
  const sent: Record<string,string>[] = [];
  const catalog = { trash: [] } as never;
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    sent.push(JSON.parse(String(init.body)).edits);
    if (sent.length === 1) return Response.json({ code: "last_visible_lesson", catalog }, { status: 409 });
    return ok({ catalog });
  });
  const removal = archive.saveFileArchiveCatalog(catalog, {
    "trash:lesson:a":"delete", "trash:lesson:d":"delete", "lessons:b":"edit",
  }, undefined, true);
  const next = archive.saveFileArchiveCatalog(catalog, { "lessons:e":"insert" });
  await assert.rejects(removal, archive.CatalogDeletionRejected);
  await next;
  assert.deepEqual(sent[1], { "lessons:b":"edit", "lessons:e":"insert" });
});
