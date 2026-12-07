import {randomUUID} from 'node:crypto';
import {mkdir, mkdtemp, readdir, realpath, rm, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {serverModule, vendor} from './host-layout.mjs';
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

import {bindMaterialDirectory} from './workspace-material.mjs';

const {resolveLessonMaterialBasis} = await import(serverModule('archive-material-paths.mjs'));
const {teachingCatalog} = await import(serverModule('teaching-agent-protocol.mjs'));

export const lessonChatPrefix = '/_agent-experiment/';

export async function createLessonChatHost({
  previewOrigin, archive, home, workspace, binary, lessons, live, navigation, authoring,
  record, lab, external, initialLesson = false, personal = false, oauth, openAgent = connectAppServer,
}) {
  const archiveRoot = await realpath(archive);
  const checkArchiveRoot = await bindMaterialDirectory(archiveRoot);
  async function checkArchive() {
    await checkArchiveRoot();
    if (await realpath(archive) !== archiveRoot) throw Error('Die Archivwurzel wurde ausgetauscht.');
  }
  const files = await openLessonFiles(archiveRoot);
  const chats = await createLessonChats(files);
  const clientName = 'Tafelraum';
  let chatVersion = 0;
  let connection;
  let login;
  let turnSettled;
  let contextRemoval;
  const retired = new Set();

  if (navigation || live) {
    // A prior crash can leave private directories behind. Only reap our own
    // names whose host process has exited. Every new connection uses mkdtemp.
    for (const entry of await readdir(workspace, {withFileTypes: true})) {
      const match = /^connection-([1-9][0-9]*)-[a-zA-Z0-9]{6}$/.exec(entry.name);
      if (!entry.isDirectory() || !match) continue;
      const owner = Number(match[1]);
      if (!Number.isSafeInteger(owner) || owner > 0x7fffffff) continue;
      try { process.kill(owner, 0); }
      catch (error) {
        if (error.code === 'ESRCH') await rm(join(workspace, entry.name), {recursive: true, force: true}).catch(() => {});
      }
    }
  }
  let busy = false;
  let needsInitialLesson = initialLesson;
  let liveTurn;
  let closing = false;
  let run = 0;
  async function readArchiveRoute(route) {
    const origin = lessons.kit.appUrl;
    if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(origin)) throw Error('Unerwartete Archivverbindung.');
    const response = await fetch(origin + route, {
      headers: {'X-Tafelraum-Agent': '1'}, redirect: 'error', signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw Error('Der Archivstand konnte nicht geprüft werden.');
    return response.json();
  }

  async function visibleCatalog() {
    await checkArchive();
    const status = await readArchiveRoute('/api/archive/status');
    if (!status.available || status.archiveRoot !== archive) throw Error('Unerwartetes Archiv.');
    const {lessons: visible} = teachingCatalog(await readArchiveRoute('/api/archive'));
    await checkArchive();
    return new Map(visible.map(lesson => [lesson.id, lesson]));
  }

  async function checkMaterials(observed, visible) {
    if (!observed.length) return;
    await checkArchive();
    const groups = new Map();
    for (const [id, {archivePath, paths}] of observed) {
      const lesson = visible.get(id);
      if (!lesson || resolveLessonMaterialBasis(lesson).archivePath !== archivePath) {
        throw Error('Eine Materialquelle ist nicht mehr sichtbar.');
      }
      if (!groups.has(archivePath)) groups.set(archivePath, {id, paths: new Set()});
      const group = groups.get(archivePath);
      for (const path of paths) group.paths.add(path);
    }
    await Promise.all([...groups].map(async ([archivePath, {id, paths}]) => {
      // The archive route resolves the shared basis and applies its removal log.
      const listing = await readArchiveRoute('/api/archive/lessons/' + encodeURIComponent(id) + '/materials');
      if (listing.lessonId !== id || listing.basis?.archivePath !== archivePath) throw Error('Die Materialbasis wurde gewechselt.');
      const available = new Set(listing.materials.map(material => material.path));
      if ([...paths].some(path => !available.has(path))) throw Error('Ein verwendetes Material wurde entfernt.');
    }));
    await checkArchive();
  }

  async function resolveVisible(id) {
    if (typeof id !== 'string' || !id || id.length > 200) throw Error('Ungültige Stunde.');
    const {lesson} = await lessons.archiveCommand('resolve', {lesson: id});
    if (lesson.id !== id) throw Error('Ungültige Stunden-ID.');
    return lesson;
  }

  function retire(current, {revoke = true} = {}) {
    if (!current || current !== connection) return;
    connection = undefined;
    // close() synchronously closes the broker and cancels native RPC before
    // stopping approvals and releasing private files.
    const stopped = current.agent
      ? current.agent.close()
      : current.opening.then(agent => agent.close(), () => current.agent?.close());
    if (revoke) current.turn?.revoke();
    current.worksheetHistory.clear();
    const cleanup = Promise.allSettled([stopped, current.turnFinished]).then(async () => {
      if (current.directory) await rm(current.directory, {recursive: true, force: true});
    }).catch(() => {}); // Never reuse a generation, even if cleanup failed.
    retired.add(cleanup);
    void cleanup.then(() => retired.delete(cleanup));
  }

  async function checkAccess(current, snapshot) {
    try {
      while (current === connection && current.login === login && !closing) {
        const version = current.rightsVersion;
        const sources = [...current.sources].map(([id, known]) => [id, [...known]]);
        const observed = [...current.materials].map(([id, {archivePath, paths}]) => [id, {archivePath, paths: [...paths]}]);
        const visible = snapshot ?? await visibleCatalog();
        snapshot = undefined;
        await Promise.all([
          checkMaterials(observed, visible),
          ...sources.map(async ([id, known]) => {
            if (!visible.has(id)) throw Error('Eine Quelle ist nicht mehr sichtbar.');
            if (!known.length) return;
            const available = new Set((await files.listContext(id)).map(file => file.id));
            if (known.some(fileId => !available.has(fileId))) throw Error('Der Stundenkontext wurde entfernt.');
          }),
        ]);
        if (current !== connection || current.login !== login || closing) return false;
        if (version !== current.rightsVersion) continue;
        if (!personal) {
          // Synthetic experiments use the entire visible archive as their source scope.
          for (const id of visible.keys()) {
            if (current.sources.has(id)) continue;
            current.sources.set(id, new Set());
            current.rightsVersion++;
          }
        }
        current.visible = visible;
        return true;
      }
    } catch {
      retire(current);
    }
    return false;
  }

  async function connectAgent(originId) {
    if (connection?.agent?.stopped || connection?.originId !== originId) retire(connection);
    if (connection && navigation && !await checkAccess(connection)) {
      // A revoked warm connection can be replaced using the existing login.
      if (closing || !login) throw Error('Der Stundenchat wurde getrennt.');
    }
    if (!connection) {
      if (closing || !login || contextRemoval) throw Error('Der Stundenchat ist nicht verbunden.');
      const current = {
        originId, login, sources: new Map(navigation ? [[originId, new Set()]] : []),
        rightsVersion: 0, materials: new Map(), worksheetHistory: new Map(),
      };
      connection = current;
      current.opening = (async () => {
        let scratch = workspace;
        let runtimeHome = home;
        current.staging = workspace;
        if (navigation || live) {
          current.directory = await realpath(await mkdtemp(join(workspace, 'connection-' + process.pid + '-')));
          scratch = join(current.directory, 'scratch');
          current.staging = join(current.directory, 'staging');
          runtimeHome = join(current.directory, 'codex');
          await Promise.all([scratch, current.staging, runtimeHome].map(path => mkdir(path, {mode: 0o700})));
        }
        if (current !== connection) throw Error('Der Stundenchat wurde getrennt.');
        current.agent = await openAgent({
          binary, home: runtimeHome, workspace: scratch, kit: lessons.kit, authoring, navigation, personal,
          chatgpt: current.login.chatgpt, modelEndpoint: current.login.modelEndpoint,
          checkAccess: navigation ? () => checkAccess(current)
            : live ? () => current === connection && current.login === login && !closing : undefined,
        });
        if (current !== connection) throw Error('Der Stundenchat wurde getrennt.');
        return current.agent;
      })();
      try { await current.opening; }
      catch (error) {
        retire(current);
        await current.agent?.close();
        throw error;
      }
    }
    if (!connection) throw Error('Der Stundenchat wurde getrennt.');
    return connection;
  }
  let session;
  if (live) {
    let verifyIdToken = oauth?.verifyIdToken;
    if (!verifyIdToken) {
      const {createRemoteJWKSet, jwtVerify} = await import(vendor('node_modules/jose/dist/webapi/index.js'));
      const jwks = createRemoteJWKSet(new URL('https://auth.openai.com/.well-known/jwks.json'));
      verifyIdToken = async (token, audience) => (await jwtVerify(token, jwks, {
        issuer: 'https://auth.openai.com', audience, algorithms: ['RS256'], requiredClaims: ['exp', 'sub', 'nonce'],
      })).payload;
    }
    const hostId = 'urn:uuid:' + randomUUID();
    session = createChatgptSession({
      origin: previewOrigin,
      hostId,
      requestedModel: 'gpt-6.2-sol',
      clientName,
      verifyIdToken,
      fetchRequest: oauth?.fetchRequest,
      onProbe: proof => record && writeFile(join(record, 'plan-proof.json'), JSON.stringify(proof, null, 2), {mode: 0o600}),
      connect: async grant => {
        if (closing) throw Error('Die Vorschau wird beendet.');
        login = {chatgpt: {...grant, clientName}, id: randomUUID()};
        chatVersion++;
      },
    });
  }

  function connectionStatus() {
    return session?.status() ?? {phase: login ? 'connected' : 'disconnected'};
  }

  async function handle(req, res, url) {
    const json = (status, data) => {
      res.writeHead(status, {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'});
      res.end(JSON.stringify(data));
    };
    try {
      const action = url.pathname.slice(lessonChatPrefix.length);
      if (session && req.method === 'GET' && action === 'session') {
        const {phase, detail, model} = connectionStatus();
        return json(200, {phase, detail, model, busy, chatVersion});
      }
      if (req.method === 'GET' && action === 'state' && req.headers['x-tafelraum-agent'] === '1') {
        const lessonId = url.searchParams.get('lesson') ?? '';
        if (lessonId.length > 200) return json(400, {error: 'Ungültige Stunde.'});
        const stateVersion = chatVersion;
        const fresh = url.searchParams.get('version') !== String(stateVersion);
        const requestedApprovalId = session && req.headers['x-tafelraum-chat-connection'] !== login?.id
          ? null : url.searchParams.get('approval');
        const running = liveTurn;
        const startLogin = login;
        let visible = connectionStatus().phase === 'connected' && lessonId
          && (await visibleCatalog().catch(() => undefined));
        let context;
        if (fresh && visible && visible.has(lessonId)) {
          context = await files.listContext(lessonId);
          visible = await visibleCatalog().catch(() => undefined);
        }
        if (connection && navigation && running && (running.lessonId === lessonId || requestedApprovalId)) {
          await checkAccess(connection, visible || undefined);
        }
        const status = connectionStatus();
        const disclose = visible && visible.has(lessonId) && startLogin === login && status.phase === 'connected';
        return json(200, {lessonId, status, busy, chatVersion: stateVersion, connectionId: login?.id, bootstrap: needsInitialLesson,
          running: disclose && running === liveTurn && visible.has(running?.lessonId) ? running.snapshot(lessonId, requestedApprovalId) : undefined,
          ...(fresh && disclose ? {messages: chats.messages(lessonId), context} : {})});
      }
      if (req.method !== 'POST' || !['lesson', 'turn', 'external-check', 'login', 'logout', 'interrupt', 'answer', 'reference', 'context-read', 'context-remove'].includes(action)) return json(404, {error: 'Seite nicht gefunden.'});
      if (req.headers.origin !== previewOrigin || req.headers['content-type'] !== 'application/json') {
        return json(403, {error: 'Diese Aktion ist nur aus der lokalen Vorschau möglich.'});
      }
      if (closing) return json(409, {error: 'Die Vorschau wird beendet.'});
      if (session && ['turn', 'logout', 'interrupt', 'answer', 'reference', 'context-read', 'context-remove'].includes(action)
        && (!login || req.headers['x-tafelraum-chat-connection'] !== login.id)) {
        return json(409, {error: 'Die ChatGPT-Verbindung wurde geändert.'});
      }
      if (action === 'interrupt' || action === 'answer') {
        const running = liveTurn;
        const value = await readJson(req, 12 * 1024);
        if (!running || running !== liveTurn || value.turnId !== running.id) return json(409, {error: 'Dieser Auftrag ist bereits beendet.'});
        if (action === 'interrupt') running.stop();
        else if (!running.answer(value.requestId, value.value)) return json(409, {error: 'Diese Rückfrage ist bereits beantwortet.'});
        return json(200, {ok: true});
      }
      if (['reference', 'context-read', 'context-remove'].includes(action)) {
        if (connectionStatus().phase !== 'connected') return json(403, {error: 'Verbinde zuerst den Stundenchat.'});
        const startLogin = login;
        const value = await readJson(req, 12 * 1024);
        try {
          if (startLogin !== login) return json(403, {error: 'Verbinde zuerst den Stundenchat.'});
          if (action === 'reference') {
            const reference = await resolveReference(lessons, value);
            if (startLogin !== login) return json(403, {error: 'Verbinde zuerst den Stundenchat.'});
            return json(200, reference);
          }
          const lesson = await resolveVisible(value.lessonId);
          if (startLogin !== login) return json(403, {error: 'Verbinde zuerst den Stundenchat.'});
          if (action === 'context-read') {
            const file = await files.readContext(lesson.id, value.id);
            await resolveVisible(lesson.id);
            if (startLogin !== login) return json(403, {error: 'Verbinde zuerst den Stundenchat.'});
            return json(200, file);
          }
          if (typeof value.id !== 'string' || !/^[a-f0-9]{64}$/.test(value.id)) return json(400, {error: 'Unbekannte Kontextdatei.'});
          if (contextRemoval) return json(409, {error: 'Der Stundenkontext wird geändert.'});
          let settled;
          contextRemoval = new Promise(resolve => { settled = resolve; });
          try {
            if (connection?.sources.has(lesson.id) || !navigation) retire(connection);
            await files.removeContext(lesson.id, value.id);
            chatVersion++;
            return json(200, {ok: true});
          } finally {
            settled();
            contextRemoval = undefined;
          }
        } catch (error) { return json(404, {error: error.message}); }
      }
      if (action === 'login' || action === 'logout') {
        if (!session) return json(404, {error: 'Die Testvorschau hat keinen ChatGPT-Login.'});
        try {
          if (action === 'login') {
            const {accountId, retryId, cancel} = await readJson(req, 2048);
            if (closing) return json(409, {error: 'Die Vorschau wird beendet.'});
            if (retryId !== undefined || cancel === true) {
              if (accountId !== undefined) return json(400, {error: 'Wähle die Anmeldung oder die Wiederholung.'});
              return json(200, {authorizationUrl: session.retry(retryId, cancel === true)});
            }
            return json(200, {authorizationUrl: session.begin(accountId)});
          }
          return json(200, await session.disconnect(async () => {
            login = undefined;
            retire(connection);
            chatVersion++;
            await Promise.all([turnSettled, contextRemoval, ...retired]);
          }));
        } catch (error) {
          return json(409, {error: error.message});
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
      if (busy || contextRemoval || !login || connectionStatus().phase !== 'connected') {
        return json(409, {error: 'Ein Auftrag läuft bereits oder der Agent startet.'});
      }
      busy = true;
      let settle;
      turnSettled = new Promise(resolve => { settle = resolve; });
      const startingLogin = login;
      let current;
      let watch;
      try {
        const {text, lessonId, test, attachments = [], saved = [], keep = false, clientTurnId} = await readJson(req, 12 * 1024 * 1024);
        if (typeof text !== 'string' || !text.trim() || text.length > 2000) return json(400, {error: 'Gib einen Auftrag mit bis zu 2000 Zeichen ein.'});
        const active = await lessons.context();
        if (lessonId && active.id !== lessonId) return json(409, {error: 'Die Stunde wurde gewechselt. Prüfe das Ziel und sende erneut.'});
        if (!active.ready) return json(409, {error: 'Öffne eine Stunde und sende den Auftrag erneut.'});
        if (!Array.isArray(attachments) || !Array.isArray(saved) || attachments.length + saved.length > 4) {
          return json(400, {error: 'Wähle bis zu vier Kontextdateien pro Nachricht.'});
        }
        if (startingLogin !== login || contextRemoval) return json(409, {error: 'Der Stundenchat wurde getrennt.'});
        current = await connectAgent(navigation ? active.id : undefined);
        current.turnFinished = turnSettled;
        function trackContext(id, ids) {
          const known = current.sources.get(id);
          if (current !== connection || !known) throw Error('Der Quellenzugriff wurde widerrufen.');
          for (const fileId of ids) {
            if (known.has(fileId)) continue;
            known.add(fileId);
            current.rightsVersion++;
          }
        }
        let attached, inputs;
        try {
          const inputFiles = [...attachments.map(attachment), ...await Promise.all(saved.map(id => files.readContext(active.id, id)))];
          attached = [...new Map(inputFiles.map(file => [file.id, file])).values()];
          if (attached.reduce((size, file) => size + file.size, 0) > 8 * 1024 * 1024) throw Error('Die Anhänge dürfen zusammen höchstens 8 MB belegen.');
          inputs = (await Promise.all(attached.map(attachmentInput))).flat();
          if (current !== connection) return json(409, {error: 'Der Quellenzugriff wurde widerrufen.'});
          if (navigation) trackContext(active.id, saved);
          if (keep === true) {
            for (const file of attached) await files.saveContext(active.id, file);
            if (navigation) trackContext(active.id, attached.map(file => file.id));
            chatVersion++;
          }
        } catch (error) { return json(400, {error: error.message}); }
        if (current !== connection) return json(409, {error: 'Der Quellenzugriff wurde widerrufen.'});
        liveTurn = current.turn = createLiveTurn(active.id, text, attached.map(file => file.name),
          typeof clientTurnId === 'string' && /^[a-f0-9-]{36}$/i.test(clientTurnId) ? clientTurnId : undefined);
        const progress = [];
        const reportProgress = text => {
          if (current === connection) { progress.push(text); liveTurn.report(text); }
        };
        const scopedLessons = lessons.withWorkspace?.(current.staging) ?? lessons;
        const target = navigation ? bindLesson(scopedLessons, active.id) : lessons;
        const contextFiles = {
          files: {
            async listContext(id) {
              const list = await files.listContext(id);
              trackContext(id, list.map(file => file.id));
              return list;
            },
            async readContext(id, fileId) {
              const file = await files.readContext(id, fileId);
              trackContext(id, [fileId]);
              return file;
            },
            async saveContext(id, file) {
              const savedFile = await files.saveContext(id, file);
              if (current.sources.has(id)) trackContext(id, [savedFile.id]);
              return savedFile;
            },
          },
          attached, liveTurn, personal, worksheetHistory: current.worksheetHistory,
          accountSession: live,
          async trackMaterial(id, path) {
            if (current !== connection) throw Error('Der Quellenzugriff wurde widerrufen.');
            let observed = current.materials.get(id);
            if (!observed) {
              // Confirmed write targets can be observed without gaining read rights.
              const lesson = current.visible?.get(id) ?? (await visibleCatalog()).get(id);
              if (!lesson || current !== connection) throw Error('Die Materialquelle ist nicht mehr sichtbar.');
              observed = current.materials.get(id);
              if (!observed) {
                observed = {archivePath: resolveLessonMaterialBasis(lesson).archivePath, paths: new Set()};
                current.materials.set(id, observed);
              }
            }
            if (observed.paths.has(path)) return;
            observed.paths.add(path);
            current.rightsVersion++;
          },
          authorizeSource(id) {
            if (current !== connection) throw Error('Der Quellenzugriff wurde widerrufen.');
            current.temporaryRights = true;
            if (current.sources.has(id)) return;
            current.sources.set(id, new Set());
            current.rightsVersion++;
          },
          checkAccess: () => checkAccess(current),
        };
        if (navigation) {
          let checking = false;
          watch = setInterval(async () => {
            if (checking) return;
            checking = true;
            try { await checkAccess(current); }
            finally { checking = false; }
          }, 1000);
        }
        const provider = authoring ? await createKitAuthoring({kit: lessons.kit, workspace: current.staging, lessons: target,
          worksheetHistory: current.worksheetHistory, navigation}) : undefined;
        const author = navigation ? withStudioTools(provider, target, chats, current.agent.workspace, lab?.page, contextFiles) : provider;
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
          : await current.agent.turn({text, log, liveTurn, attachments: inputs, context: {active: personal ? {id: active.id, title: active.title, ready: active.ready} : active, earlier}, author, progress: reportProgress,
            place: (revision, signal) => lessons.place({
            revision, signal, progress: reportProgress,
          })});
        } catch (error) {
          if (current === connection) throw error;
        } finally {
          if (current === connection) await log.finish(author, result, active.id).catch(() => progress.push('Laufprotokoll konnte nicht gespeichert werden.'));
        }
        if (current !== connection || (navigation && !await checkAccess(current))) {
          return json(409, {error: 'Der Quellenzugriff wurde widerrufen.'});
        }
        const messages = [...progress, result.text, result.applied?.statusNote];
        const destination = active.id;
        const sources = [...(author?.sources?.values() ?? [])];
        const references = [...(author?.references ?? []), ...await installedReferences(lessons, result.applied)];
        const unique = [...new Map(references.map(reference => [
          JSON.stringify([reference.kind, reference.lessonId, reference.path ?? reference.clipId]), reference,
        ])).values()];
        const exchange = {question: text, answer: [result.text, result.applied?.statusNote].filter(Boolean).join('\n'),
          attachments: attached.map(file => file.name), sources, references: unique, progress, interrupted: Boolean(result.interrupted)};
        // Archive actions carry their own confirmed destination references.
        // The exchange belongs to the lesson where the teacher sent it.
        if (current !== connection || (navigation && !await checkAccess(current))) {
          return json(409, {error: 'Der Quellenzugriff wurde widerrufen.'});
        }
        await chats.append(destination, exchange);
        if (current !== connection) return json(409, {error: 'Der Quellenzugriff wurde widerrufen.'});
        try {
          if (record) await writeFile(join(record, 'turn-' + ++run + '.json'), JSON.stringify({...result, progress, destination, sources, toolCalls: author?.toolCalls.map(call => ['browser', 'import_package'].includes(call.name) ? {...call, args: {}} : call)}, null, 2));
        } catch {
          messages.push('Prüfprotokoll konnte nicht geschrieben werden.');
        }
        if (current !== connection) return json(409, {error: 'Der Quellenzugriff wurde widerrufen.'});
        return json(200, {text: messages.filter(Boolean).join('\n'), destination, chatVersion: chatVersion + 1, interrupted: result.interrupted});
      } finally {
        clearInterval(watch);
        liveTurn = undefined;
        if (current) {
          current.turn = undefined;
          if (current.temporaryRights || current.agent.stopped) retire(current, {revoke: false});
        }
        settle();
        turnSettled = undefined;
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
    // A restore or reimport can finish between two catalogue reads. Revoke
    // at the archive commit as well, including an in-flight read whose
    // individual path has not reached trackMaterial yet.
    sourcesRemoved(ids, path) {
      const current = connection;
      if (!current) return;
      const affected = ids.some(id => {
        const observed = current.materials.get(id);
        if (!path) return current.sources.has(id) || Boolean(observed);
        return observed?.paths.has(path) || (busy && current.sources.has(id));
      });
      if (affected) retire(current);
    },
    get busy() { return busy || ['verifying', 'disconnecting'].includes(session?.status().phase); },
    acceptLogin: params => !closing && session?.accept(params),
    async startFixture(modelEndpoint) {
      retire(connection);
      login = {modelEndpoint};
      if (!navigation) await connectAgent();
    },
    async close() {
      closing = true;
      retire(connection);
      login = undefined;
      await Promise.all([turnSettled, contextRemoval, ...retired, session?.close()]);
    },
  };
}
