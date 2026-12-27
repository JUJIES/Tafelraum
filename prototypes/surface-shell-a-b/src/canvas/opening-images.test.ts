import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { clearNeighborImages, matchOpeningImages, prepareNeighbors } from "./neighbor-images.ts";
import { loadOpeningImage, markOpeningImages } from "./opening-images.ts";

type File = Parameters<typeof loadOpeningImage>[0];
const file = (length = 65536, type = "png") => ({
  id: "shared", dataURL: `data:image/${type};base64,` + "A".repeat(length),
}) as File;

function installImage(t: TestContext, FakeImage: unknown) {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "Image");
  Object.defineProperty(globalThis, "Image", {value: FakeImage, configurable: true});
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, "Image", descriptor);
    else Reflect.deleteProperty(globalThis, "Image");
  });
}

test("opening images use object identity, a single decode and the original load outcome", async t => {
  let current: FakeImage;
  let finish!: () => void;
  class FakeImage {
    onload!: () => void;
    onerror!: (reason: Error) => void;
    src = "";
    constructor() { current = this; }
    decode() { return new Promise<void>(resolve => { finish = resolve; }); }
  }
  installImage(t, FakeImage);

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
  const started: FakeImage[] = [];
  class FakeImage {
    src = "";
    onload!: () => void;
    onerror!: (reason: Error) => void;
    constructor() { started.push(this); }
    async decode() {}
  }
  installImage(t, FakeImage);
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

test("a prepared original refreshes once at adoption and survives an unsupported repeat decode", async t => {
  t.mock.timers.enable({apis: ["setTimeout"]});
  t.mock.getter(navigator, "userAgent", () => "Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15");
  t.after(clearNeighborImages);
  const original = file();
  const decodes: Picture[] = [];
  class Picture {
    src = "";
    async decode() {
      decodes.push(this);
      if (decodes.length > 1) throw Error("repeat decode unsupported");
    }
  }
  installImage(t, Picture);
  t.mock.method(globalThis, "fetch", async () => Response.json({files: [{...original, version: "v"}]}));
  const cancel = prepareNeighbors("active", ["next"], () => false);
  t.mock.timers.tick(351);
  await new Promise(resolve => setImmediate(resolve));
  cancel();
  matchOpeningImages("next", [original]);
  markOpeningImages([original], true);
  assert.equal(decodes.length, 1, "do not refresh before the editor requests the image");
  const fallback = Promise.resolve({} as HTMLImageElement);
  assert.equal(loadOpeningImage({...original}, () => fallback), fallback);
  assert.equal(await loadOpeningImage(original, () => fallback), decodes[0]);
  assert.equal(decodes.length, 2);
  assert.equal(decodes[0], decodes[1]);
  assert.equal(loadOpeningImage(original, () => fallback), fallback);

  t.mock.getter(navigator, "userAgent", () => "Mozilla/5.0 AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36");
  const next = {...original};
  const batch = [next, ...Array.from({length: 12}, () => file())];
  matchOpeningImages("next", [next]);
  markOpeningImages(batch);
  assert.equal(await loadOpeningImage(next, () => fallback), decodes[0]);
  assert.equal(decodes.length, 2, "Chromium keeps the completed image without a second decode");
  assert.equal(loadOpeningImage(batch[12], () => fallback), fallback);
});

test("demand batches respect cold limits and yield without holding up image errors", async t => {
  t.mock.timers.enable({apis: ["setTimeout"]});
  t.mock.getter(navigator, "userAgent", () => "Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15");
  const started: Picture[] = [];
  class Picture {
    onload!: () => void;
    onerror!: (reason: Error) => void;
    set src(_url: string) { started.push(this); }
    async decode() {}
  }
  installImage(t, Picture);
  const fallback = Promise.resolve({} as HTMLImageElement);
  const load = (f: File) => loadOpeningImage(f, () => fallback);
  const step = async () => {
    t.mock.timers.tick(1);
    await new Promise(resolve => setImmediate(resolve));
  };
  const batch = Array.from({length: 25}, () => file(1_200_000));
  markOpeningImages(batch, true);
  for (let i = 0; i < 10; i++) await step();
  assert.equal(started.length, 12, "do not speculate past the original twelve images");
  const pending = [batch[12], batch[13], batch[24]].map(load);
  assert.equal(load(batch[24]), fallback, "even a late file is adopted only once");
  assert.equal(started.length, 14, "only the first demand group starts immediately");
  await step();
  assert.equal(started.length, 15);
  started[14].onerror(Error("unreadable tail"));
  await assert.rejects(pending[2], /unreadable tail/);
  started.slice(0,14).forEach(image => image.onload());
  await Promise.all(pending.slice(0,2));

  const large = [file(11_000_000), file(11_000_000), file(12_000_000)];
  markOpeningImages(large, false);
  assert.equal(started.length, 15, "cached originals wait for demand");
  const images = large.map(load);
  assert.equal(started.length, 16);
  await step();
  assert.equal(started.length, 17);
  await step();
  assert.equal(started.length, 18, "large files each get their own task");
  started.slice(15).forEach(image => image.onload());
  await Promise.all(images);

  const small = Array.from({length: 13}, () => file());
  markOpeningImages(small);
  const rest = small.map(load);
  assert.equal(started.length, 30, "limit the number of starts even below the byte threshold");
  await step();
  assert.equal(started.length, 31);
  started.slice(18).forEach(image => image.onload());
  await Promise.all(rest);
});
