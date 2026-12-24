import './recordings.mjs';
import { build } from 'vite';
import { createPracticeRun } from './practice-archive.mjs';
import { servePractice } from './practice-server.mjs';

const run = await createPracticeRun();
try {
  await build({ mode: process.argv.includes('--reference') ? 'practice-reference' : 'production', logLevel: 'error', build: { outDir: run.web } });
  const preview = await servePractice(run, Number(process.env.PILOT_PORT ?? 51985));
  console.log(preview.launcher);
  await new Promise((resolve) => {
    process.once('SIGINT', resolve);
    process.once('SIGTERM', resolve);
  });
  await preview.close();
} finally {
  await run.dispose();
}
