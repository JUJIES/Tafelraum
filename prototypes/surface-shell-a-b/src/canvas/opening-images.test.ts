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
