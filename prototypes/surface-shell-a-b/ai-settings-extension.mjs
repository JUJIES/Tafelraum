import {createHash, randomUUID} from 'node:crypto';
import {execFile} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {createPersonalAiKeyStore, supportsAiRelease} from './personal-ai-key.mjs';
import {createPersonalAiSettings} from './personal-ai-settings.mjs';
import {createDirectSentenceGateway, createVideoLabSentenceGateway} from './interactive-html-sentence-check.mjs';

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

// No public approval endpoint. Each private child pipe is a fresh desktop session.
// Neither the learner response nor a settings value is written to stdout.
export function createTeacherApprovalPipe(input, output, timeoutMs = 3000) {
  const replies = createInterface({input});
  const pending = new Map();
  const used = new Map();
  let closed = false;
  replies.on('line', line => {
    const match = /^TAFELRAUM_AI_REPLY ([a-f0-9-]{36}) (yes|no)$/.exec(line);
    if (match) pending.get(match[1])?.(match[2] === 'yes');
  });
  replies.on('close', () => {
    closed = true;
    for (const finish of pending.values()) finish(false);
  });
  return {
    close: () => replies.close(),
    confirm(action, digest, signal) {
      const now = performance.now();
      for (const [id, expiry] of used) if (expiry <= now) used.delete(id);
      if (closed || signal?.aborted || !uuid.test(action) || !/^[0-9a-f]{64}$/.test(digest)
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
          resolve(accepted && performance.now() - now < timeoutMs);
        }
        pending.set(challenge, finish);
        signal?.addEventListener('abort', cancel, {once:true});
        output.write(`TAFELRAUM_AI_CHECK ${challenge} ${action} ${digest}\n`);
      });
    },
  };
}

// Verify the staged identity against the native parent's selected channel, the
// actual bundle and the bound port. Browser/dev servers never acquire a pipe.
export async function nativeAiSession({parentPid, port, channel}) {
  if (process.platform !== 'darwin' || parentPid !== process.ppid || !['public','colleagues'].includes(channel)) return;
  try {
    const resources = fileURLToPath(new URL('../', import.meta.url));
    if (process.execPath !== path.join(resources, 'runtime/node')) return;
    const {stdout} = await promisify(execFile)('/bin/ps', ['-ww', '-p', String(parentPid), '-o', 'comm='], {timeout:2000});
    if (stdout.trim() !== path.resolve(resources, '../../MacOS/tafelraum')) return;
    const nativeRelease = JSON.parse(await readFile(new URL('./desktop-release.json', import.meta.url), 'utf8'));
    if (!supportsAiRelease(nativeRelease) || nativeRelease.channel !== channel || nativeRelease.port !== port) return;
    return {nativeRelease, approval:createTeacherApprovalPipe(process.stdin, process.stdout)};
  } catch { return; }
}

export function createDesktopAiServices({nativeSession, aiKeyStore, sentenceRequest, configPath} = {}) {
  const {nativeRelease, approval} = nativeSession ?? {};
  if (!supportsAiRelease(nativeRelease) || !approval) return {};
  const keyStore = aiKeyStore ?? createPersonalAiKeyStore({nativeRelease});
  const confirm = (req, body, capability, signal) => {
    const action = req.headers['x-tafelraum-teacher-action'];
    if (!uuid.test(action) || req.headers.host !== '127.0.0.1:' + req.socket.localPort) return false;
    const scope = [req.method, req.url, capability?.protocol ?? '', capability?.projectId ?? '', body];
    return approval.confirm(action, createHash('sha256').update(JSON.stringify(scope)).digest('hex'), signal);
  };
  const consumeApproval = (_, {request, body, capability, signal}) => confirm(request, body, capability, signal);
  return {
    settings:createPersonalAiSettings(keyStore, {isTeacher:confirm}),
    gateway:createDirectSentenceGateway({keyStore, request:sentenceRequest, consumeApproval}),
    companion:createVideoLabSentenceGateway({configPath, request:sentenceRequest, consumeApproval}),
  };
}

// Vite and browser previews have no authenticated native teacher.
export function aiSettingsPlugins(){return [];}
