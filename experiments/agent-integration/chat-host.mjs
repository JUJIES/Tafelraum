import {randomUUID} from 'node:crypto';
import {mkdtemp, realpath, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {vendor} from './host-layout.mjs';
import {connectAppServer} from './app-server.mjs';
import {readJson} from './model-fixture.mjs';
import {createChatgptSession} from './chatgpt-session.mjs';
import {startLog} from './run-log.mjs';
import {createLessonChats} from './lesson-chats.mjs';
import {bindLesson, withStudioTools} from './studio.mjs';
import {createKitAuthoring} from './kit-authoring.mjs';
import {openLessonFiles, attachment, attachmentInput} from './lesson-files.mjs';
import {createLiveTurn} from './live-turn.mjs';
import {installedReferences, resolveReference} from './lesson-references.mjs';

export const lessonChatPrefix = '/_agent-experiment/';

export async function createLessonChatHost({
  previewOrigin, archive, home, workspace, binary, lessons, live, navigation, authoring,
  record, lab, external, initialLesson = false, personal = false,
}) {
  const files = await openLessonFiles(archive);
  const chats = await createLessonChats(files);
  const worksheetHistory = new Map();
  const clientName = 'Tafelraum';
  let chatVersion = 0;
  let agent;
  let busy = false;
  let needsInitialLesson = initialLesson;
  let liveTurn;
  let closing = false;
  let run = 0;
  // Keep generated code outside the checkout and away from host-owned
  // proof, staging, session and archive paths. Rotate it on reconnect.
  async function connectAgent(options) {
    const scratch = navigation ? await realpath(await mkdtemp(join(tmpdir(), 'tafelraum-lab-'))) : workspace;
    const cleanup = async () => {
      if (navigation) await rm(scratch, {recursive: true, force: true});
    };
    try {
      const connection = await connectAppServer({binary, home, workspace: scratch, kit: lessons.kit, authoring, navigation, personal, ...options});
      const close = connection.close;
      connection.close = async () => { await close(); await cleanup(); };
      return connection;
    } catch (error) {
      await cleanup();
      throw error;
    }
  }
  let session;
  if (live) {
    const {createRemoteJWKSet, jwtVerify} = await import(vendor('node_modules/jose/dist/webapi/index.js'));
    const jwks = createRemoteJWKSet(new URL('https://auth.openai.com/.well-known/jwks.json'));
    const hostId = 'urn:uuid:' + randomUUID();
    session = createChatgptSession({
      origin: previewOrigin,
      hostId,
      requestedModel: 'gpt-6.2-sol',
      clientName,
      verifyIdToken: async (token, audience) => (await jwtVerify(token, jwks, {
        issuer: 'https://auth.openai.com', audience, algorithms: ['RS256'], requiredClaims: ['exp', 'sub', 'nonce'],
      })).payload,
      onProbe: proof => record && writeFile(join(record, 'plan-proof.json'), JSON.stringify(proof, null, 2), {mode: 0o600}),
      connect: async grant => {
        if (closing) throw Error('Die Vorschau wird beendet.');
        const connection = await connectAgent({chatgpt: {...grant, clientName}});
        if (closing) {
          await connection.close();
          throw Error('Die Vorschau wird beendet.');
        }
        worksheetHistory.clear();
        agent = connection;
      },
    });
  }
  async function connectionStatus() {
    if (session && !busy && agent?.stopped && session.status().phase === 'connected') {
      const stoppedAgent = agent;
      agent = undefined;
      worksheetHistory.clear();
      await stoppedAgent.close();
      await session.disconnect();
    }
    return session?.status() ?? {phase: agent && !agent.stopped ? 'connected' : 'disconnected'};
  }

  async function handle(req, res, url) {
    const json = (status, data) => {
      res.writeHead(status, {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'});
      res.end(JSON.stringify(data));
    };
    try {
      const action = url.pathname.slice(lessonChatPrefix.length);
      if (session && req.method === 'GET' && action === 'session') {
        return json(200, {...await connectionStatus(), busy, chatVersion});
      }
      if (req.method === 'GET' && action === 'state' && req.headers['x-tafelraum-agent'] === '1') {
        const lessonId = url.searchParams.get('lesson') ?? '';
        if (lessonId.length > 200) return json(400, {error: 'Ungültige Stunde.'});
        const status = await connectionStatus();
        const fresh = url.searchParams.get('version') !== String(chatVersion);
        return json(200, {lessonId, status, busy, chatVersion, bootstrap: needsInitialLesson, running: liveTurn?.snapshot(),
          ...(fresh && status.phase === 'connected' && lessonId ? {messages: chats.messages(lessonId), context: await files.listContext(lessonId)} : {})});
      }
      if (req.method !== 'POST' || !['lesson', 'turn', 'external-check', 'login', 'logout', 'interrupt', 'answer', 'reference', 'context-read', 'context-remove'].includes(action)) return json(404, {error: 'Seite nicht gefunden.'});
      if (req.headers.origin !== previewOrigin || req.headers['content-type'] !== 'application/json') {
        return json(403, {error: 'Diese Aktion ist nur aus der lokalen Vorschau möglich.'});
      }
      if (action === 'interrupt' || action === 'answer') {
        const value = await readJson(req, 12 * 1024);
        if (!liveTurn || value.turnId !== liveTurn.id) return json(409, {error: 'Dieser Auftrag ist bereits beendet.'});
        if (action === 'interrupt') liveTurn.stop();
        else if (!liveTurn.answer(value.requestId, value.value)) return json(409, {error: 'Diese Rückfrage ist bereits beantwortet.'});
        return json(200, {ok: true});
      }
      if (['reference', 'context-read', 'context-remove'].includes(action)) {
        if (!agent || agent.stopped || (session && session.status().phase !== 'connected')) return json(403, {error: 'Verbinde zuerst den Stundenchat.'});
        const value = await readJson(req, 12 * 1024);
        try {
          if (action === 'reference') return json(200, await resolveReference(lessons, value));
          const {lesson} = await lessons.archiveCommand('resolve', {lesson: value.lessonId});
          if (action === 'context-read') return json(200, await files.readContext(lesson.id, value.id));
          if (busy) return json(409, {error: 'Ein Auftrag läuft bereits.'});
          await files.removeContext(lesson.id, value.id);
          agent.forgetLesson(lesson.id);
          chatVersion++;
          return json(200, {ok: true});
        } catch (error) { return json(404, {error: error.message}); }
      }
      if (action === 'login' || action === 'logout') {
        if (!session) return json(404, {error: 'Die Testvorschau hat keinen ChatGPT-Login.'});
        if (busy) return json(409, {error: 'Ein Auftrag läuft bereits.'});
        try {
          if (action === 'login') return json(200, {authorizationUrl: session.begin()});
          if (session.status().phase === 'verifying') return json(409, {error: 'Die Anmeldung wird geprüft.'});
          busy = true;
          await agent?.close();
          agent = undefined;
          worksheetHistory.clear();
          return json(200, await session.disconnect());
        } catch (error) {
          return json(409, {error: error.message});
        } finally {
          busy = false;
        }
      }
      if (action === 'lesson') {
        if (personal) return json(404, {error: 'Seite nicht gefunden.'});
        try {
          const active = await lessons.context({open: !busy && needsInitialLesson});
          if (active.ready && active.id !== 'lesson-start') needsInitialLesson = false;
          return json(200, {...active, messages: chats.messages(active.id), chatVersion});
        } catch {
          return json(200, {ready: false});
        }
      }
      if (live && action === 'external-check') return json(404, {error: 'Diese Gegenprobe gehört zur Offline-Vorschau.'});
      if (busy || !agent) return json(409, {error: 'Ein Auftrag läuft bereits oder der Agent startet.'});
      busy = true;
      try {
        const {text, lessonId, test, attachments = [], saved = [], keep = false, clientTurnId} = await readJson(req, 12 * 1024 * 1024);
        if (typeof text !== 'string' || !text.trim() || text.length > 2000) return json(400, {error: 'Gib einen Auftrag mit bis zu 2000 Zeichen ein.'});
        const active = await lessons.context();
        if (lessonId && active.id !== lessonId) return json(409, {error: 'Die Stunde wurde gewechselt. Prüfe das Ziel und sende erneut.'});
        if (!active.ready) return json(409, {error: 'Öffne eine Stunde und sende den Auftrag erneut.'});
        if (!Array.isArray(attachments) || !Array.isArray(saved) || attachments.length + saved.length > 4) {
          return json(400, {error: 'Wähle bis zu vier Kontextdateien pro Nachricht.'});
        }
        let attached, inputs;
        try {
          const inputFiles = [...attachments.map(attachment), ...await Promise.all(saved.map(id => files.readContext(active.id, id)))];
          attached = [...new Map(inputFiles.map(file => [file.id, file])).values()];
          if (attached.reduce((size, file) => size + file.size, 0) > 8 * 1024 * 1024) throw Error('Die Anhänge dürfen zusammen höchstens 8 MB belegen.');
          inputs = (await Promise.all(attached.map(attachmentInput))).flat();
          if (keep === true) {
            for (const file of attached) await files.saveContext(active.id, file);
            chatVersion++;
          }
        } catch (error) { return json(400, {error: error.message}); }
        liveTurn = createLiveTurn(active.id, text, attached.map(file => file.name),
          typeof clientTurnId === 'string' && /^[a-f0-9-]{36}$/i.test(clientTurnId) ? clientTurnId : undefined);
        const progress = [];
        const reportProgress = text => { progress.push(text); liveTurn.report(text); };
        const target = navigation ? bindLesson(lessons, active.id) : lessons;
        const provider = authoring ? await createKitAuthoring({kit: lessons.kit, workspace, lessons: target, worksheetHistory, navigation}) : undefined;
        const author = navigation ? withStudioTools(provider, target, chats, agent?.workspace, lab?.page, {files, attached, liveTurn, personal}) : provider;
        const earlier = navigation ? undefined : await lessons.previousMaterial();
        const log = startLog(record, {model: session?.status().model ?? 'fixture', lessonId: active.id,
          test: ['archive', 'worksheet', 'revision', 'context'].includes(test) ? test : 'interactive'});
        let result;
        try {
          result = action === 'external-check'
          ? {text: 'Externe Gegenprobe archiviert und platziert.', applied: await lessons.place({
            external,
            progress: text => progress.push(text),
          })}
          : await agent.turn({text, log, liveTurn, attachments: inputs, history: chats.messages(active.id), context: {active: personal ? {id: active.id, title: active.title, ready: active.ready} : active, earlier}, author, progress: reportProgress,
            place: (revision, signal) => lessons.place({
            revision, signal, progress: reportProgress,
          })});
        } finally {
          await log.finish(author, result, target.targetId ?? active.id).catch(() => progress.push('Laufprotokoll konnte nicht gespeichert werden.'));
        }
        const messages = [...progress, result.text, result.applied?.statusNote];
        const destination = result.applied?.lesson ?? target.targetId ?? active.id;
        const sources = [...(author?.sources?.values() ?? [])];
        const references = [...(author?.references ?? []), ...await installedReferences(lessons, result.applied)];
        const unique = [...new Map(references.map(reference => [
          JSON.stringify([reference.kind, reference.lessonId, reference.path ?? reference.clipId]), reference,
        ])).values()];
        const exchange = {question: text, answer: [result.text, result.applied?.statusNote].filter(Boolean).join('\n'),
          attachments: attached.map(file => file.name), sources, references: unique, progress, interrupted: Boolean(result.interrupted)};
        // A manual switch leaves targetId alone. An explicit, confirmed agent
        // open preserves the studio workflow and files the turn at its destination.
        await chats.append(destination, exchange);
        try {
          if (record) await writeFile(join(record, 'turn-' + ++run + '.json'), JSON.stringify({...result, progress, destination, sources, toolCalls: author?.toolCalls.map(call => ['browser', 'import_package'].includes(call.name) ? {...call, args: {}} : call)}, null, 2));
        } catch {
          messages.push('Prüfprotokoll konnte nicht geschrieben werden.');
        }
        return json(200, {text: messages.filter(Boolean).join('\n'), destination, chatVersion: chatVersion + 1, interrupted: result.interrupted});
      } finally {
        liveTurn = undefined;
        chatVersion++;
        busy = false;
      }

    } catch (error) {
      if (!personal) console.error(error.message.slice(0, 1000));
      if (!res.headersSent) json(500, {error: live && !personal
        ? 'Der Live-Auftrag konnte nicht bestätigt werden. ' + error.message.slice(0, 200)
        : 'Der Auftrag konnte nicht bestätigt werden. Prüfe den Canvas vor einem erneuten Versuch.'});
      else res.end();
    }
  }

  return {
    handle,
    get busy() { return busy || ['verifying', 'disconnecting'].includes(session?.status().phase); },
    acceptLogin: params => session?.accept(params),
    async startFixture(modelEndpoint) { agent = await connectAgent({modelEndpoint}); },
    async close() {
      closing = true;
      liveTurn?.stop();
      await agent?.close();
      await session?.close();
    },
  };
}
