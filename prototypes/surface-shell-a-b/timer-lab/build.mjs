import { build } from 'vite';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const root = import.meta.dirname;
const target = process.argv[2];
if (!target) throw new Error('Provide an output HTML path');
const result = await build({
  root, configFile: false, publicDir: false,
  define: { 'process.env.NODE_ENV': '"production"' },
  oxc: { jsx: { runtime: 'automatic' } },
  build: { write: false, lib: { entry: join(root,'lab.tsx'), formats: ['iife'], name: 'TimerLab' } },
});
const files = (Array.isArray(result) ? result[0] : result).output;
const js = files.find(f => f.type === 'chunk').code;
const css = files.find(f => f.fileName.endsWith('.css')).source;
await writeFile(target, `<!doctype html><html lang="de"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Jade Precision V2 · Tafelraum</title><style>${css}</style>
<div id="root"></div><script>${js.replaceAll('</script', '<\\/script')}</script></html>`);
