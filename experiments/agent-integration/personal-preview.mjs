import {createHash, randomBytes, randomUUID, timingSafeEqual} from 'node:crypto';
import {mkdir, readFile, realpath, rename, rm, writeFile} from 'node:fs/promises';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {personal, kitRoot, serverModule, vendor} from './host-layout.mjs';
import {createLessonChatHost, lessonChatPrefix} from './chat-host.mjs';
import {connectLessons} from './lesson.mjs';
import {readJson} from './model-fixture.mjs';
import {checkSandbox} from './sandbox-check.mjs';
import {personalMedia} from './personal-media.mjs';

export async function createPersonalLessonChat(archive, getOrigin, approval) {
  if (!personal) throw Error('Die Stundenchat-Vorschau gehört zur persönlichen Mac-Arbeitsversion.');
  const settings = join(dirname(archive), 'lesson-chat-preview.json');
  const stored = await readFile(settings, 'utf8').then(JSON.parse).catch(() => undefined);
  let enabled = stored?.enabled === true;
  let changing = false;
  let opening;
  let chat;
  let access;
  const hasAccess = value => Boolean(access && typeof value === 'string'
    && /^[a-f0-9]{64}$/.test(value) && timingSafeEqual(Buffer.from(value, 'hex'), access));

  async function saveEnabled(value) {
    const temporary = settings + '.' + randomUUID();
    try {
      await writeFile(temporary, JSON.stringify({enabled: value}) + '\n', {mode: 0o600, flag: 'wx'});
      await rename(temporary, settings);
      enabled = value;
    } finally {
      await rm(temporary, {force: true});
    }
  }

  async function open() {
    const previewOrigin = getOrigin();
    const local = join(dirname(archive), 'lesson-chat');
    await mkdir(local, {recursive: true, mode: 0o700});
    if (await realpath(local) !== local) throw Error('Ungültiger lokaler Stundenchat-Ordner.');
    const workspace = join(local, 'workspace');
    await mkdir(workspace, {recursive: true, mode: 0o700});
    if (await realpath(workspace) !== workspace) throw Error('Ungültiger lokaler Stundenchat-Ordner.');
    return createLessonChatHost({previewOrigin, archive, workspace,
      live: true, navigation: true, authoring: true, personal: true,
      searchApproval: approval,
      media: approval ? personalMedia(approval) : undefined,
      async prepareRuntime() {
        const {verifyAgentKit} = await import(serverModule('agent-kit-contract.mjs'));
        const {manifestSha256} = await verifyAgentKit(fileURLToPath(kitRoot));
        if (manifestSha256 !== (await readFile(serverModule('agent-kit.sha256'), 'utf8')).trim()) {
          throw Error('Das Agent Kit gehört zu einem anderen Build.');
        }
        const binary = await realpath(vendor('node_modules/@openai/codex-darwin-arm64/vendor/aarch64-apple-darwin/bin/codex'));
        const lessons = await connectLessons({origin: previewOrigin, archive, workspace, navigation: true, synthetic: false});
        await checkSandbox({binary, kit: lessons.kit});
        return {binary, lessons};
      },
    });
  }

  async function localChat() {
    if (chat) return chat;
    opening ??= open();
    try { return chat = await opening; }
    finally { opening = undefined; }
  }

  return {
    serveMaterial(req, res, url) {
      if (enabled && !changing && chat) return chat.serveMaterial(req, res, url);
      res.writeHead(404);
      res.end();
    },
    sourcesRemoved: (ids, path) => chat?.sourcesRemoved(ids, path),
    entryMarker: '<meta name="tafelraum-lesson-chat" content="personal">',
    matches: url => url.pathname === '/auth/callback' || url.pathname.startsWith(lessonChatPrefix),
    async handle(req, res, url) {
      const json = (status, data) => {
        res.writeHead(status, {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'});
        res.end(JSON.stringify(data));
      };
      try {
        const origin = getOrigin();
        if (req.headers.host !== new URL(origin).host) return json(403, {error: 'Ungültiger lokaler Host.'});
        if (url.pathname === '/auth/callback' && req.method === 'GET') {
          if (!enabled || changing || !chat?.acceptLogin(url.searchParams)) {
            return json(400, {error: 'Die Anmeldeanfrage ist abgelaufen oder ungültig.'});
          }
          res.writeHead(200, {'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer'});
          return res.end('Die Anmeldung wird geprüft. Kehre zu Tafelraum zurück.');
        }
        const action = url.pathname.slice(lessonChatPrefix.length);
        const sameOriginPost = req.method === 'POST' && req.headers.origin === origin
          && req.headers['content-type'] === 'application/json';
        if (action === 'access' && sameOriginPost) {
          const {id} = await readJson(req, 2048);
          const digest = createHash('sha256').update('tafelraum-lesson-chat:' + id).digest('hex');
          if (await approval?.confirm(id, digest, undefined, 'lesson-chat-v1') !== true) {
            return json(403, {error: 'Öffne die Tafelraum-Lehreransicht.'});
          }
          access = randomBytes(32);
          return json(200, {access: access.toString('hex')});
        }
        if (!hasAccess(req.headers['x-tafelraum-lesson-chat'])) {
          return json(403, {error: 'Öffne die Tafelraum-Lehreransicht.'});
        }
        if (req.method === 'GET' && action === 'state' && req.headers['x-tafelraum-agent'] === '1') {
          if (enabled && !changing) return await (await localChat()).handle(req, res, url);
          const lessonId = url.searchParams.get('lesson') ?? '';
          if (lessonId.length > 200) return json(400, {error: 'Ungültige Stunde.'});
          return json(200, {lessonId, status: {phase: enabled ? 'disconnected' : 'disabled'}, busy: changing || Boolean(opening), chatVersion: 0});
        }
        if (!sameOriginPost) {
          return json(403, {error: 'Diese Aktion ist nur aus der lokalen Lehreransicht möglich.'});
        }
        if (action === 'enable' || action === 'disable') {
          if (changing || opening || (action === 'enable' && chat?.busy)) return json(409, {error: 'Ein Vorgang läuft bereits.'});
          changing = true;
          try {
            await readJson(req, 2048);
            await saveEnabled(action === 'enable');
            if (!enabled && chat) {
              const active = chat;
              chat = undefined;
              await active.close();
            }
            return json(200, {enabled});
          } finally {
            changing = false;
          }
        }
        if (!enabled || changing) return json(403, {error: 'Schalte zuerst die Stundenchat-Vorschau ein.'});
        return await (await localChat()).handle(req, res, url);
      } catch {
        if (!res.headersSent) json(500, {error: 'Die Stundenchat-Vorschau konnte den Vorgang nicht abschließen.'});
        else res.end();
      }
    },
    async close() {
      const active = chat ?? await opening?.catch(() => undefined);
      await active?.close();
    },
  };
}
