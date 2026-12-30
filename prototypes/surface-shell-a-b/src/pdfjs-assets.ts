import pdfJs from "pdfjs-dist/package.json";

// PDF.js appends fixed filenames to this directory. A new decoder version needs a new cache key.
export const pdfJsWasmDirectory = `pdfjs-wasm/${pdfJs.version}/`;
