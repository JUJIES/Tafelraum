import assert from "node:assert/strict";
import test from "node:test";
import {setImmediate} from "node:timers/promises";
import {
  clearNeighborImages, matchOpeningImages, neighborIds, preparedAssets, prepareNeighbors, takePreparedImage,
} from "./neighbor-images.ts";

test("only visible neighbors in the same series qualify, in display order", () => {
  const lessons = ["third", "first", "second"].map(id =>
    ({id, classId:"c", subjectId:"s", seriesId:"r"} as Parameters<typeof neighborIds>[1]));
  const classes = [{id:"c", subjects:[{id:"s", series:[{id:"r", lessons}]}]}] as Parameters<typeof neighborIds>[0];
  assert.deepEqual(neighborIds(classes, lessons[1]), ["second","third"]);
  assert.deepEqual(neighborIds(classes, lessons[2]), ["first"]);
  assert.deepEqual(neighborIds(classes, {...lessons[0], seriesId:"other"}), []);
});

test("cancel or skip busy preparation, remember empty neighbors, evict on departure", async t => {
  t.mock.timers.enable({apis:["setTimeout"]});
  t.after(clearNeighborImages);
  const request = t.mock.method(globalThis, "fetch", async () => Response.json({files:[]}));
  const prepare = async (id:string, busy = false) => {
    const cancel = prepareNeighbors("active", [id], () => busy);
    t.mock.timers.tick(351);
    await setImmediate();
    cancel();
  };
  prepareNeighbors("active", ["cancelled"], () => false)();
  await prepare("a",true);
  assert.equal(request.mock.callCount(),0);
  await prepare("a");
  await prepare("a");
  assert.equal(request.mock.callCount(),1);
  await prepare("b");
  await prepare("a");
  assert.equal(request.mock.callCount(),2, "outside empty neighbors remain cheap on return");
  for (let i=0; i<8; i++) await prepare("other-" + i);
  await prepare("a");
  assert.equal(request.mock.callCount(),11, "old misses are bounded");
});

test("revalidation holds the offered bytes through eviction and refuses changed content", async t => {
  t.mock.timers.enable({apis:["setTimeout"]});
  const old = Object.getOwnPropertyDescriptor(globalThis,"Image");
  class Picture { async decode() {} }
  Object.defineProperty(globalThis,"Image",{value:Picture,configurable:true});
  t.after(() => {
    clearNeighborImages();
    if (old) Object.defineProperty(globalThis,"Image",old);
    else Reflect.deleteProperty(globalThis,"Image");
  });
  const image = {id:"same", dataURL:"data:image/png;base64,AAAA", version:"v1"};
  t.mock.method(globalThis, "fetch", async () => Response.json({files:[image]}));
  const cancel = prepareNeighbors("active", ["a"], () => false);
  t.mock.timers.tick(351);
  await setImmediate();
  cancel();
  assert.equal(preparedAssets("other",["same"]),undefined);
  const offer = preparedAssets("a",["same"])!;
  assert.deepEqual(offer.versions,[{id:"same", version:"v1"}]);
  type File = Parameters<typeof takePreparedImage>[0];
  const file = {id:"same"} as File;
  offer.restore(file);
  matchOpeningImages("a",[file]);
  assert.ok(takePreparedImage(file) instanceof Picture);
  assert.equal(takePreparedImage(file),undefined);
  const changed = {id:"same", dataURL:"data:image/png;base64,BBBB"} as File;
  offer.restore(changed);
  matchOpeningImages("a",[changed]);
  assert.equal(takePreparedImage(changed),undefined);
  assert.equal(preparedAssets("a",["same"]),undefined);
  clearNeighborImages();
  const late = {id:"same"} as File;
  offer.restore(late);
  assert.equal(late.dataURL,image.dataURL);
});

test("late replies cannot start decoding or suppress a retry after cancellation, timeout or failure", async t => {
  t.mock.timers.enable({apis:["setTimeout"]});
  t.after(clearNeighborImages);
  const pending: Array<(r: Response) => void> = [];
  const signals: AbortSignal[] = [];
  const request = t.mock.method(globalThis, "fetch", (_input: string, init: RequestInit) => {
    signals.push(init.signal!);
    return new Promise<Response>(resolve => pending.push(resolve));
  });
  const start = () => {
    const cancel = prepareNeighbors("active", ["target"], () => false);
    t.mock.timers.tick(351);
    return cancel;
  };
  start()();
  assert.ok(signals[0].aborted);
  pending[0](Response.json({files:[]}));
  await setImmediate();
  const cancel = start();
  t.mock.timers.tick(8000);
  assert.ok(signals[1].aborted);
  pending[1](Response.json({files:[]}));
  await setImmediate();
  cancel();
  const stop = start();
  pending[2](new Response(null, {status:503}));
  await setImmediate();
  stop();
  start()();
  pending[3](Response.json({files:[]}));
  assert.equal(request.mock.callCount(),4);
});

test("a switch during decode can validate the entire response but draws only completed images", async t => {
  t.mock.timers.enable({apis:["setTimeout"]});
  const old = Object.getOwnPropertyDescriptor(globalThis,"Image");
  let finish!: () => void;
  class Picture {
    src = "";
    async decode() {
      if (this.src.endsWith("BBBB")) await new Promise<void>(resolve => { finish = resolve; });
    }
  }
  Object.defineProperty(globalThis,"Image",{value:Picture,configurable:true});
  t.after(() => {
    clearNeighborImages();
    if (old) Object.defineProperty(globalThis,"Image",old);
    else Reflect.deleteProperty(globalThis,"Image");
  });
  const files = ["AAAA","BBBB","CCCC"].map(id => ({
    id, version:id, dataURL:"data:image/png;base64,"+id,
  }));
  t.mock.method(globalThis,"fetch",async () => Response.json({files}));
  const cancel = prepareNeighbors("active", ["next"], () => false);
  t.mock.timers.tick(351);
  await setImmediate();
  cancel();
  finish();
  await setImmediate();
  const offer = preparedAssets("next",files.map(f=>f.id))!;
  assert.equal(offer.versions.length,3);
  const loaded = files.map(({id}) => ({id} as Parameters<typeof takePreparedImage>[0]));
  loaded.forEach(offer.restore);
  assert.deepEqual(loaded.map(f=>f.dataURL),files.map(f=>f.dataURL));
  matchOpeningImages("next",loaded);
  assert.deepEqual(loaded.map(f=>Boolean(takePreparedImage(f))),[true,false,false]);
});

test("preparation yields before a request, parsing and each decode, with cancellation while waiting", async t => {
  t.mock.timers.enable({apis:["setTimeout"]});
  const old = Object.getOwnPropertyDescriptor(globalThis, "Image");
  const work: string[] = [];
  class Picture {
    src = "";
    async decode() { work.push(this.src.slice(-4)); }
  }
  Object.defineProperty(globalThis, "Image", {value: Picture, configurable: true});
  t.after(() => {
    clearNeighborImages();
    if (old) Object.defineProperty(globalThis, "Image", old);
    else Reflect.deleteProperty(globalThis, "Image");
  });
  const files = ["AAAA", "BBBB"].map(id => ({id, version: id, dataURL: "data:image/png;base64," + id}));
  t.mock.method(globalThis, "fetch", async () => {
    work.push("request");
    return {ok: true, async json() { work.push("parse"); return {files}; }};
  });
  let resume!: () => void;
  const wait = () => new Promise<void>(resolve => { resume = resolve; });
  const step = async () => { resume(); await setImmediate(); };
  const cancel = prepareNeighbors("active", ["next"], () => false, wait);
  t.mock.timers.tick(351);
  assert.deepEqual(work, []);
  await step();
  assert.deepEqual(work, ["request"]);
  await step();
  assert.deepEqual(work, ["request", "parse"]);
  await step();
  assert.deepEqual(work, ["request", "parse", "AAAA"]);
  cancel();
  await step();
  assert.deepEqual(work, ["request", "parse", "AAAA"]);
  assert.equal(preparedAssets("next", ["AAAA", "BBBB"])?.versions.length, 2);
});

test("resuming a deferred preparation rechecks ink, cancellation and timeout", async t => {
  t.mock.timers.enable({apis:["setTimeout"]});
  t.after(clearNeighborImages);
  const request = t.mock.method(globalThis, "fetch", async () => Response.json({files: []}));
  for (const reason of ["ink", "cancel", "timeout"]) {
    let busy = false, resume!: () => void;
    const cancel = prepareNeighbors("active", ["target"], () => busy,
      () => new Promise<void>(resolve => { resume = resolve; }));
    t.mock.timers.tick(351);
    if (reason === "ink") busy = true;
    if (reason === "timeout") t.mock.timers.tick(8000);
    if (reason === "cancel") cancel();
    resume();
    await setImmediate();
    assert.equal(request.mock.callCount(), 0, reason);
    cancel();
  }
});
