import {createHash, randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';
import channels from './distribution/desktop-channels.json' with {type:'json'};
import {createDirectSentenceGateway, createVideoLabSentenceGateway} from './interactive-html-sentence-check.mjs';

function supportsAiRelease(release) {
  if (release?.schemaVersion !== 1) return false;
  if (release.channel === 'development') {
    return process.platform === 'darwin' && process.arch === 'arm64' && release.profile === 'public'
      && release.identifier === 'app.jujies.tafelraum.public.development' && release.port === 49326
      && release.updatesEnabled === false;
  }
  return [channels.personal,channels.public].some(lane =>
    release.channel === lane.channel && release.identifier === lane.identifier && release.port === lane.port);
}

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

// No public approval endpoint. Each private child pipe is a fresh desktop session.
// Neither the learner response nor a settings value is written to stdout.
export function createTeacherApprovalPipe(input, output, timeoutMs = 3000, mediaKeychainTimeoutMs = 90_000) {
  const replies = createInterface({input});
  const pending = new Map();
  const used = new Map();
  const mediaRevokers = new Set();
  let media = new AbortController();
  let mediaGeneration = 0n;
  let closed = false;

  function revokeMedia() {
    media.abort();
    for (const request of pending.values()) if (request.media) request.cancel();
    let revoked = true;
    for (const callback of [...mediaRevokers]) {
      try { callback(); }
      catch { revoked = false; }
    }
    return revoked;
  }

  replies.on('line', line => {
    const site = /^TAFELRAUM_SITE_REPLY ([a-f0-9-]{36}) (-|[A-Za-z0-9+/=]{1,10924})$/.exec(line);
    if (site) return pending.get(site[1])?.website?.(site[2]);
    const control = /^TAFELRAUM_AI_MEDIA_(LOCK|UNLOCK) ([1-9][0-9]{0,19})$/.exec(line);
    if (control) {
      const generation = BigInt(control[2]);
      if (control[1] === 'LOCK' && generation > mediaGeneration) {
        mediaGeneration = generation;
        if (revokeMedia()) output.write(`TAFELRAUM_AI_MEDIA_LOCKED ${generation}\n`);
      } else if (control[1] === 'UNLOCK' && generation === mediaGeneration && media.signal.aborted) {
        media = new AbortController();
      }
      return;
    }
    const match = /^TAFELRAUM_AI_REPLY ([a-f0-9-]{36}) (approved|yes|no|key (sk-[a-zA-Z0-9_-]{16,509}))$/.exec(line);
    if (match) pending.get(match[1])?.receive?.(match[3] ?? match[2]);
  });
  replies.on('close', () => {
    closed = true;
    revokeMedia();
    mediaRevokers.clear();
    for (const {cancel} of pending.values()) cancel();
  });
  return {
    close: () => replies.close(),
    mediaSignal: () => media.signal,
    onMediaRevoke(callback) {
      if (!closed) mediaRevokers.add(callback);
      return () => { mediaRevokers.delete(callback); };
    },
    // Only the verified personal desktop parent handles this private protocol.
    website(scope, host, operation) {
      if (closed || pending.size >= 4 || !/^[a-f0-9]{64}$/.test(scope) || !/^[a-z0-9.-]{1,253}$/.test(host)
        || !['key', 'read', 'save', 'forget', 'erase'].includes(operation)) return;
      const challenge = randomUUID();
      return new Promise(resolve => {
        const cancel = () => website('-');
        const timer = setTimeout(cancel, mediaKeychainTimeoutMs);
        function website(value) {
          if (!pending.delete(challenge)) return;
          clearTimeout(timer);
          resolve(value === '-' ? undefined : Buffer.from(value, 'base64'));
        }
        pending.set(challenge, {website, cancel});
        output.write(`TAFELRAUM_AI_CHECK ${challenge} ${scope} ${host} ${operation} website-v1\n`);
      });
    },
    confirm(action, digest, signal, protocol) {
      const isMedia = protocol === 'media-v1';
      const now = performance.now();
      for (const [id, expiry] of used) if (expiry <= now) used.delete(id);
      if (closed || signal?.aborted || (isMedia && media.signal.aborted) || !['tafelraum-v1','video-lab-v1','lesson-chat-v1','media-v1','search-v1','image-v1'].includes(protocol)
        || !uuid.test(action) || !/^[0-9a-f]{64}$/.test(digest)
        || used.has(action) || pending.size >= 4 || used.size >= 256) return false;
      used.set(action, now + 60000);
      const challenge = randomUUID();
      return new Promise(resolve => {
        let expires = now + timeoutMs;
        let waitingForKey = false;
        const cancel = () => finish(false);
        let timer = setTimeout(cancel, timeoutMs);
        function finish(accepted) {
          if (!pending.delete(challenge)) return;
          clearTimeout(timer);
          signal?.removeEventListener('abort', cancel);
          resolve(accepted);
        }
        function receive(reply) {
          const time = performance.now();
          if (signal?.aborted || time >= expires) return cancel();
          if (protocol === 'search-v1' || protocol === 'image-v1') return finish(reply === 'yes');
          if (reply === 'approved') {
            if (!isMedia) return;
            if (waitingForKey) return cancel();
            // The native parent has already consumed the short-lived click.
            waitingForKey = true;
            expires = time + mediaKeychainTimeoutMs;
            used.set(action, expires + 60_000);
            clearTimeout(timer);
            timer = setTimeout(cancel, mediaKeychainTimeoutMs);
            return;
          }
          if (isMedia && (!waitingForKey || !reply.startsWith('sk-'))) return cancel();
          finish(reply.startsWith('sk-') ? reply : reply === 'yes');
        }
        pending.set(challenge, {receive, cancel, media: isMedia});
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
  if (process.platform !== 'darwin' || parentPid !== process.ppid || !['public','colleagues','development'].includes(channel)) return;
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
