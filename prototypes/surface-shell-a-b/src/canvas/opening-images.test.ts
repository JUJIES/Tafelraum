import assert from "node:assert/strict";
import test from "node:test";
import { loadOpeningImage, markOpeningImages } from "./opening-images.ts";

type File = Parameters<typeof loadOpeningImage>[0];
const file = (length = 65536, type = "png") => ({
  id: "shared", dataURL: `data:image/${type};base64,` + "A".repeat(length),
}) as File;

test("opening images use object identity, a single decode and the original load outcome", async t => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "Image");
  let current: FakeImage;
  let finish!: () => void;
  class FakeImage {
    onload!: () => void;
    onerror!: (reason: Error) => void;
    src = "";
    constructor() { current = this; }
    decode() { return new Promise<void>(resolve => { finish = resolve; }); }
  }
  Object.defineProperty(globalThis, "Image", {value: FakeImage, configurable: true});
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, "Image", descriptor);
    else Reflect.deleteProperty(globalThis, "Image");
  });

  const original = Promise.resolve({} as HTMLImageElement);
  const load = (f: File) => loadOpeningImage(f, () => original);
  const files = Array.from({length: 13}, () => file());
  const excluded = [file(8), file(65536, "svg+xml"), file(17 * 1024 * 1024)];
  markOpeningImages([...excluded, ...files]);
  for (const f of [...excluded, files[12], {...files[0]}]) assert.equal(load(f), original);

  const first = load(files[0]);
  assert.equal(current!.src, files[0].dataURL);
  assert.equal(load(files[0]), original);
  current!.onload();
  let published = false;
  void first.then(() => { published = true; });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(published, false);
  finish();
  assert.equal(await first, current!);

  FakeImage.prototype.decode = () => Promise.reject(new Error("unsupported"));
  const fallback = load(files[1]);
  current!.onload();
  assert.equal(await fallback, current!);
  const broken = load(files[2]);
  current!.onerror(new Error("invalid image"));
  await assert.rejects(broken, /invalid image/);
});

test("cold batches start before adoption, yield between groups and preserve failed loads", async t => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "Image");
  const started: FakeImage[] = [];
  class FakeImage {
    src = "";
    onload!: () => void;
    onerror!: (reason: Error) => void;
    constructor() { started.push(this); }
    async decode() {}
  }
  Object.defineProperty(globalThis, "Image", {value: FakeImage, configurable: true});
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, "Image", descriptor);
    else Reflect.deleteProperty(globalThis, "Image");
  });
  t.mock.timers.enable({apis:["setTimeout"]});
  const files = [file(1_200_000), file(1_200_000), file(1_200_000), file(2_000_000)];
  const fallback = Promise.resolve({} as HTMLImageElement);
  const load = (f: File) => loadOpeningImage(f, () => fallback);
  markOpeningImages(files, true);
  assert.equal(started.length, 2);
  assert.equal(load({...files[0]}), fallback);
  const error = new Error("unreadable image");
  started[0].onerror(error);
  started[1].onload();
  await new Promise(resolve => setImmediate(resolve));
  await assert.rejects(load(files[0]), error);
  assert.equal(await load(files[1]), started[1]);
  assert.equal(load(files[1]), fallback);

  const third = load(files[2]);
  const fourth = load(files[3]);
  assert.equal(started.length, 2, "adoption must not issue duplicate requests");
  t.mock.timers.tick(1);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(started.length, 3);
  assert.equal(started[2].src, files[2].dataURL);
  t.mock.timers.tick(1);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(started.length, 4, "a slow decode need not hold up the next group");
  started[3].onload();
  started[2].onload();
  assert.equal(await fourth, started[3]);
  assert.equal(await third, started[2]);

  const small = [file(), file()];
  markOpeningImages(small, true);
  markOpeningImages([file(4_000_000)], true);
  markOpeningImages(files, false);
  assert.equal(started.length, 4, "small, single and cached sets stay lazy");
});
