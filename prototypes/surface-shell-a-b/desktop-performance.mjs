import {createHash, randomBytes} from 'node:crypto';
import {lstat, mkdir, open, readFile, readdir, unlink} from 'node:fs/promises';
import {cpus, freemem, totalmem} from 'node:os';
import {join} from 'node:path';
import {performance, monitorEventLoopDelay} from 'node:perf_hooks';

const fields = ['elapsed', 'frames', 'frameMs', 'p95', 'worst', 'worstAt', 'over33', 'over50', 'over100',
  'motionFrames', 'motionMs', 'motionSlow', 'inputMax', 'lessons', 'elements', 'visible', 'width', 'height'];
const phases = ['catalog', 'merge', 'board', 'switch', 'ready', 'imageLocal', 'imageArchive', 'imageCache', 'imageWait'];
const number = value => Number.isFinite(value) && value >= 0 && value <= 1e9;
const round = value => Math.round(value * 10) / 10;
const lifetime = 60 * 60 * 1000;

function machine() {
  let idle = 0, total = 0;
  for (const {times} of cpus()) {
    idle += times.idle;
    total += times.idle + times.user + times.nice + times.sys + times.irq;
  }
  return {idle, total, cpu: process.cpuUsage(), time: performance.now()};
}

function sample(before, after) {
  const delta = after.total - before.total;
  const cpu = after.cpu.user + after.cpu.system - before.cpu.user - before.cpu.system;
  return {
    systemCpu: delta > 0 ? round(100 * (1 - (after.idle - before.idle) / delta)) : null,
    serverCpu: round(cpu / (10 * Math.max(1, after.time - before.time))),
    serverMB: Math.round(process.memoryUsage.rss() / 1048576), freeMB: Math.round(freemem() / 1048576),
  };
}

// Never persist caller objects, request paths, archive identifiers or arbitrary strings.
function metrics(body) {
  if (!fields.every(key => number(body[key])) || !Array.isArray(body.events) || body.events.length > 32) throw Error();
  const events = body.events.map(({phase, at, ms}) => {
    if (!phases.includes(phase) || !number(at) || !number(ms)) throw Error();
    return {phase, at, ms};
  });
  return {...Object.fromEntries(fields.map(key => [key, body[key]])), events,
    room: body.room === true, assistantBusy: body.assistantBusy === true};
}

async function newLog(directory) {
  await mkdir(directory, {mode: 0o700}).catch(error => { if (error.code !== 'EEXIST') throw error; });
  const stat = await lstat(directory);
  if (!stat.isDirectory() || (process.getuid && (stat.uid !== process.getuid() || (stat.mode & 0o077)))) throw Error();
  const names = (await readdir(directory)).filter(name => /^run-\d{13}-[a-f0-9]{16}\.jsonl$/.test(name)).sort();
  for (const old of names.slice(0, -7)) await unlink(join(directory, old));
  const name = 'run-' + Date.now() + '-' + randomBytes(8).toString('hex') + '.jsonl';
  return open(join(directory, name), 'wx', 0o600);
}

export function desktopPerformance(directory, webRoot) {
  const token = randomBytes(24).toString('hex');
  let session;
  let queue = Promise.resolve();
  function close() {
    const current = session;
    session = undefined;
    clearTimeout(current?.timer);
    current?.delay.disable();
    return current?.file.close().catch(() => {});
  }
  async function record(body) {
    if (body.op === 'start') {
      if (!/^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(String(body.version)) || typeof body.version !== 'string'
        || typeof body.startup !== 'boolean' || typeof body.desktop !== 'boolean' || !number(body.navigationMs)) throw Error();
      const id = randomBytes(12).toString('hex');
      await close();
      const build = createHash('sha256').update(await readFile(join(webRoot, 'index.html'))).digest('hex').slice(0, 12);
      const file = await newLog(directory);
      const baseline = machine();
      const timer = setTimeout(close, lifetime + 15000);
      timer.unref();
      const delay = monitorEventLoopDelay({resolution: 20});
      delay.enable();
      session = {id, file, timer, baseline, delay, start: baseline.time, requests: {}, count: 0};
      await file.writeFile(JSON.stringify({schema: 1, build, version: body.version, startup: body.startup, desktop: body.desktop,
        navigationMs: body.navigationMs, serverAgeMs: Math.round(baseline.time), totalMB: Math.round(totalmem() / 1048576)}) + '\n');
      return {id};
    }
    const current = session;
    if (!current || body.id !== current.id || !['sample', 'stop'].includes(body.op) || current.count >= 1900) throw Error();
    const data = metrics(body);
    const now = machine();
    const row = {...data, ...sample(current.baseline, now), requests: current.requests, stopped: body.op === 'stop',
      loopDelayMs: Math.max(0, Math.round(current.delay.max / 1e6) - 20)};
    current.delay.reset();
    current.requests = {};
    current.baseline = now;
    current.count++;
    await current.file.writeFile(JSON.stringify(row) + '\n');
    if (row.stopped) await close();
    return {};
  }
  return {
    marker: '<meta name="tafelraum-performance" content="' + token + '">',
    close,
    observe(path, method, response) {
      const current = session;
      if (!current || !path.startsWith('/api/archive')) return;
      // POST selects a subset of files or prepares a neighbor. Only PUT
      // and DELETE change canvas assets.
      const key = method === 'POST' && /^\/api\/archive\/lessons\/[^/]+\/assets$/.test(path) ? 'assets'
        : method !== 'GET' ? 'write' : path === '/api/archive' ? 'catalog'
        : path.endsWith('/board') ? 'board' : path.includes('/materials') ? 'materials' : 'other';
      const start = performance.now();
      response.once('finish', () => {
        if (session !== current) return;
        const entry = current.requests[key] ??= {count: 0, max: 0, errors: 0, at: 0};
        const now = performance.now();
        entry.count++;
        if (response.statusCode >= 400 && !(key === 'board' && response.statusCode === 404)) entry.errors++;
        if (now - start >= entry.max) {
          entry.max = round(now - start);
          entry.at = Math.round(now - current.start);
        }
      });
    },
    async handle(req, res, json) {
      if (req.method !== 'POST' || req.headers.origin !== 'http://' + req.headers.host ||
        req.headers['x-tafelraum-performance'] !== token || req.headers['content-type'] !== 'application/json') {
        return json(res, 403, {});
      }
      try {
        let text = '';
        for await (const chunk of req) {
          text += chunk;
          if (text.length > 4096) throw Error();
        }
        const body = JSON.parse(text);
        const result = queue.then(() => record(body));
        queue = result.catch(() => {});
        json(res, 200, await result);
      } catch { json(res, 400, {}); }
    },
  };
}
