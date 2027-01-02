import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtemp, mkdir, writeFile, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { createInterface } from 'node:readline';
import { initializeEmptyArchive } from '../../prototypes/surface-shell-a-b/desktop-server.mjs';

export const binary = join(import.meta.dirname, 'target/release/tafelraum-backup-lab');
export const live = 'unterrichtsarchiv',
  bundle = 'test.tafelraum-backup';
export const lesson = 'faecher/subject-start/reihen/series-start/stunden/lesson-start';
export const conversation = '0a000000-0000-4000-8000-000000000001',
  artifact = '0b000000-0000-4000-8000-000000000002';
export const chat = '_private/lesson-agent/conversations/' + conversation + '.json';
export const upload =
  '_private/lesson-agent/material-results/' + conversation + '/' + artifact + '/attachment.pdf';
export const note = '_private/student-notes/lessons/lesson-start.json';
export async function put(dir, name, data) {
  const path = join(dir, name);
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  await writeFile(path, typeof data === 'string' || Buffer.isBuffer(data) ? data : JSON.stringify(data), {
    mode: 0o600,
  });
}
export async function fixture(fn) {
  const root = await mkdtemp(join(tmpdir(), 'tafelraum-backup-lab-'));
  const archive = join(root, live);
  const secret = randomBytes(32).toString('base64');
  const rescue = randomBytes(32).toString('base64');
  const run = (op, opts = {}) => job(root, op, { secret, rescue, ...opts });
  try {
    await put(root, 'synthetic', 'lab-v1');
    await put(root, '.lab-work/owner', 'lab-v1');
    await put(root, 'generation', 'initial');
    await initializeEmptyArchive(archive);
    const pdf = await readFile(new URL('../fixtures/agent-media/two-pages.pdf', import.meta.url));
    await put(archive, upload, pdf);
    await put(archive, chat, {
      schemaVersion: 2,
      id: conversation,
      revision: 1,
      draftVersion: 0,
      title: 'Example',
      status: 'active',
      draft: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      messages: [
        {
          question: 'synthetic private conversation',
          answer: 'ok',
          uploads: [
            { id: artifact, kind: 'file', files: [{ name: 'attachment.pdf', packageFolder: false }] },
          ],
        },
      ],
    });
    await put(archive, '_private/lesson-agent/native-threads/ignored', 'session');
    await put(archive, note, {
      schemaVersion: 2,
      classId: 'class-start',
      lessonId: 'lesson-start',
      text: 'private note',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      scheduledForAtFirstNote: null,
    });
    await put(archive, lesson + '/material/Example.pdf', pdf);
    await put(archive, lesson + '/board/scene.json', {
      schemaVersion: 1,
      elements: [{ id: 'one', customData: { archiveMaterialPath: lesson + '/material/Example.pdf' } }],
    });
    await put(archive, lesson + '/.history/board/old.json', { elements: [] });
    await mkdir(join(archive, lesson, 'material/empty'));
    await fn({ root, archive, run, secret, rescue });
  } finally {
    await rm(root, { force: true, recursive: true, maxRetries: 3 });
  }
}

function job(root, op, { secret, rescue, fault, pause, generation = 'initial', quota, time = false }) {
  const args = [binary, op, root, generation];
  const start = performance.now();
  const child = spawn(...(time ? ['/usr/bin/time', ['-l', ...args]] : [binary, args.slice(1)]), {
    env: {
      ...process.env,
      LAB_NODE: process.execPath,
      ...(fault && { LAB_FAULT: fault }),
      ...(pause && { LAB_PAUSE: pause }),
      ...(quota && { LAB_QUOTA: String(quota) }),
    },
  });
  const ready = Promise.withResolvers();
  let port;
  let output = '',
    errors = '';
  createInterface({ input: child.stdout }).on('line', (line) => {
    output += line + '\n';
    if (line.startsWith('port ')) port = Number(line.split(' ')[1]);
    if (line.startsWith('paused ') || line === 'writer-ready') ready.resolve(true);
  });
  child.stderr.on('data', (data) => {
    errors += data;
  });
  child.stdin.on('error', (error) => {
    if (error.code !== 'EPIPE') throw error;
  });
  if (!['writer', 'host'].includes(op))
    child.stdin.end(secret + '\n' + (op === 'restore' ? rescue + '\n' : ''));
  const done = new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('close', (code, signal) => {
      ready.resolve(false);
      resolve({
        code,
        signal,
        output,
        errors,
        ms: Math.round(performance.now() - start),
        peakMiB: Math.round(Number(errors.match(/(\d+)\s+maximum resident set size/)?.[1]) / 1048576),
      });
    });
  });
  return {
    child,
    done,
    get port() {
      return port;
    },
    ready: ready.promise,
  };
}
export async function success(job) {
  const result = await job.done;
  if (result.code !== 0) throw Error(result.errors + '\n' + result.output.slice(-400));
  return result;
}
