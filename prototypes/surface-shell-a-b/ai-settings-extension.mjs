import {createHash, randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';
import channels from './distribution/desktop-channels.json' with {type:'json'};
import {createDirectSentenceGateway, createVideoLabSentenceGateway} from './interactive-html-sentence-check.mjs';

function supportsAiRelease(release) {
  return release?.schemaVersion === 1 && [channels.personal,channels.public].some(lane =>
    release.channel === lane.channel && release.identifier === lane.identifier && release.port === lane.port);
}

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

// No public approval endpoint. Each private child pipe is a fresh desktop session.
// Neither the learner response nor a settings value is written to stdout.
export function createTeacherApprovalPipe(input, output, timeoutMs = 3000) {
  const replies = createInterface({input});
  const pending = new Map();
  const used = new Map();
  let closed = false;
  replies.on('line', line => {
    const match = /^TAFELRAUM_AI_REPLY ([a-f0-9-]{36}) (yes|no|key (sk-[a-zA-Z0-9_-]{16,509}))$/.exec(line);
    if (match) pending.get(match[1])?.(match[3] ?? (match[2] === 'yes'));
  });
  replies.on('close', () => {
    closed = true;
    for (const finish of pending.values()) finish(false);
  });
  return {
    close: () => replies.close(),
    confirm(action, digest, signal, protocol) {
      const now = performance.now();
      for (const [id, expiry] of used) if (expiry <= now) used.delete(id);
      if (closed || signal?.aborted || !['tafelraum-v1','video-lab-v1','lesson-chat-v1','media-v1'].includes(protocol)
        || !uuid.test(action) || !/^[0-9a-f]{64}$/.test(digest)
        || used.has(action) || pending.size >= 4 || used.size >= 256) return false;
      used.set(action, now + 60000);
      const challenge = randomUUID();
      return new Promise(resolve => {
        const cancel = () => finish(false);
        const timer = setTimeout(cancel, timeoutMs);
        function finish(accepted) {
          if (!pending.delete(challenge)) return;
          clearTimeout(timer);
          signal?.removeEventListener('abort', cancel);
          resolve(performance.now() - now < timeoutMs ? accepted : false);
        }
        pending.set(challenge, finish);
        signal?.addEventListener('abort', cancel, {once:true});
        output.write(`TAFELRAUM_AI_CHECK ${challenge} ${action} ${digest} ${protocol}\n`);
      });
    },
  };
}

// These checks select a transport, not a trusted parent. Even a perfect copy
// with forged argv has no native credential reader. Only the real desktop
// parent can provide its own child's one-request credential on the private pipe.
export async function nativeAiSession({parentPid, port, channel}) {
  if (process.platform !== 'darwin' || parentPid !== process.ppid || !['public','colleagues'].includes(channel)) return;
  try {
    const resources = fileURLToPath(new URL('../', import.meta.url));
    if (process.execPath !== path.join(resources, 'runtime/node')) return;
    const nativeRelease = JSON.parse(await readFile(new URL('./desktop-release.json', import.meta.url), 'utf8'));
    if (!supportsAiRelease(nativeRelease) || nativeRelease.channel !== channel || nativeRelease.port !== port) return;
    return {nativeRelease, approval:createTeacherApprovalPipe(process.stdin, process.stdout)};
  } catch { return; }
}

export function createDesktopAiServices({nativeSession, sentenceRequest, configPath} = {}) {
  const {nativeRelease, approval} = nativeSession ?? {};
  if (!supportsAiRelease(nativeRelease) || !approval) return {};
  // A confirmed credential is owned by exactly one request. It is never
  // reused by a second check, stored in settings or returned by the HTTP API.
  const credentials = new WeakMap();
  const keyStore = {read(context) {
    const key = credentials.get(context);
    credentials.delete(context);
    return key;
  }};
  const consumeApproval = async (_, context) => {
    const {request:req, body, capability, signal} = context;
    const action = req.headers['x-tafelraum-teacher-action'];
    if (!uuid.test(action) || req.headers.host !== '127.0.0.1:' + req.socket.localPort) return false;
    const scope = [req.method, req.url, capability.protocol, capability.projectId, body];
    const digest = createHash('sha256').update(JSON.stringify(scope)).digest('hex');
    const result = await approval.confirm(action, digest, signal, capability.protocol);
    if (signal.aborted) return false;
    if (capability.protocol === 'video-lab-v1') return result === true;
    if (typeof result !== 'string') return false;
    credentials.set(context, result);
    return true;
  };
  return {
    gateway:createDirectSentenceGateway({keyStore, request:sentenceRequest, consumeApproval}),
    companion:createVideoLabSentenceGateway({configPath, request:sentenceRequest, consumeApproval}),
  };
}

// Vite and browser previews have no authenticated native teacher.
export function aiSettingsPlugins(){return [];}
