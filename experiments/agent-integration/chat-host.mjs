import {createHash, randomUUID} from 'node:crypto';
import {mkdir, mkdtemp, readdir, realpath, rm, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {serverModule, vendor} from './host-layout.mjs';
import {connectAppServer, nativeToolVersion} from './app-server.mjs';
import {readJson} from './model-fixture.mjs';
import {chatgptRenewalUnavailable, createChatgptSession} from './chatgpt-session.mjs';
import {openNativeHistory} from './native-history.mjs';
import {startLog} from './run-log.mjs';
import {createConversations} from './lesson-chats.mjs';
import {bindLesson, withStudioTools} from './studio.mjs';
import {createKitAuthoring} from './kit-authoring.mjs';
import {openLessonFiles, attachment, attachmentInput, workModes} from './lesson-files.mjs';
import {createCanvasUndo} from './canvas-undo.mjs';
import {createLiveTurn} from './live-turn.mjs';
import {createAutomationGrants} from './automation-grants.mjs';
import {createSearchTurn} from './search-turn.mjs';
import {createMediaTurn, generatedMediaFile, previewMedia} from './media-tools.mjs';
import {installedReferences, resolveReference} from './lesson-references.mjs';
import {createMaterialResults, projectMaterialResult} from './material-results.mjs';
import {
  completeExchange, eligibleRecall, proofKind, proofVersion, recalledQuestion, selectAutomaticRecall, validCollectionDependencies,
} from './automatic-recall.mjs';

import {bindMaterialDirectory, materialVersion} from './workspace-material.mjs';

const {resolveLessonMaterialBasis} = await import(serverModule('archive-material-paths.mjs'));
const {teachingCatalog} = await import(serverModule('teaching-agent-protocol.mjs'));

export const lessonChatPrefix = '/_agent-experiment/';
const searchModel = 'gpt-6.2-sol';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

function turnResponse(conversationId, exchange, chatVersion) {
  return {conversationId, turnId: exchange.turnId, status: exchange.status, destination: exchange.destination,
    text: [...(exchange.progress ?? []), exchange.answer].filter(Boolean).join('\n'),
    interrupted: exchange.status === 'interrupted', chatVersion};
}

function sourceDependencies(current) {
  return {
    contexts: [...current.sources].map(([id, known]) => [id, [...known]]),
    materials: [...current.materials].map(([id, {archivePath, paths}]) => [id, {archivePath, paths: [...paths],
      versions: [...paths].flatMap(path => [...(current.materialVersions.get(archivePath)?.get(path)?.values() ?? [])]
        .map(version => [path, version]))}]),
    conversations: [...current.chatSources],
    collection: current.collection,
    shareable: !current.temporaryRights && !current.unverifiableAttachments,
  };
}

function resultDependencies(artifact, savedDependencies) {
  return Object.hasOwn(artifact, 'dependencies') ? artifact.dependencies : savedDependencies;
}

function rememberVersion(expected, archivePath, path, version) {
  const versions = expected.get(archivePath) ?? new Map();
  const proofs = versions.get(path) ?? new Map();
  const kind = proofKind(version);
  if (proofs.has(kind) && proofs.get(kind) !== version) throw Error('Eine frühere Materialquelle wurde ersetzt.');
  proofs.set(kind, version);
  versions.set(path, proofs);
  expected.set(archivePath, versions);
}

export async function createLessonChatHost({
  previewOrigin, archive, home, workspace, binary, lessons, live, navigation, authoring,
  record, lab, external, initialLesson = false, personal = false, oauth, openAgent = connectAppServer, prepareRuntime, media, searchApproval,
}) {
  const archiveRoot = await realpath(archive);
  const checkArchiveRoot = await bindMaterialDirectory(archiveRoot);
  async function checkArchive() {
    await checkArchiveRoot();
    if (await realpath(archive) !== archiveRoot) throw Error('Die Archivwurzel wurde ausgetauscht.');
  }
  const files = await openLessonFiles(archiveRoot, workspace);
  const chats = await createConversations(files);
  const materialResults = navigation && authoring ? await createMaterialResults({archive: archiveRoot, getKit: () => lessons.kit, checkArchive}) : undefined;
  const nativeHistory = personal && navigation && authoring && openAgent === connectAppServer ? await openNativeHistory(archiveRoot, checkArchive) : undefined;
  if (nativeHistory) {
    for (const {id} of chats.list()) {
      // A crashed model process may have written more than the last committed
      // turn. Only a completed checkpoint may be considered for resume.
      const {inFlight, generation} = chats.nativeState(id);
      if (!inFlight) await nativeHistory.prune(id, generation).catch(() => {});
    }
  }
  for (const id of chats.purgedIds()) {
    // The durable tombstone survives a failed or interrupted file cleanup.
    await materialResults?.purge(id).catch(() => {});
    await nativeHistory?.prune(id).catch(() => {});
  }
  const clientName = 'Tafelraum';
  let chatVersion = 0;
  let connection;
  const canvasUndo = createCanvasUndo();
  let login;
  let automation;
  let automationLifetime;
  let enabling;
  function endAutomation() {
    automationLifetime?.abort();
    automationLifetime = automation = enabling = undefined;
  }
  let turnSettled;
  let contextRemoval;
  let collectionChange;
  const usesWorkModes = personal && navigation;
  const blockedWorkModes = new Set();
  let workModeChange;
  let workModeVersion = 0;
  let accessVersion = 0;
  let runtimeOpening;
  let conversationChange;
  let turnReservation;
  let artifactAction;
  const retired = new Map();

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

  async function checkMaterials(observed, visible, expected, deepPaths = new Map()) {
    const versions = new Map();
    if (!observed.length) return versions;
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
      const listing = await readArchiveRoute('/api/archive/lessons/' + encodeURIComponent(id) + '/materials');
      if (listing.lessonId !== id || listing.basis?.archivePath !== archivePath) throw Error('Die Materialbasis wurde gewechselt.');
      const available = new Map(listing.materials.map(item => [item.path, item]));
      const checked = new Map();
      for (const path of paths) {
        const item = available.get(path);
        if (!item) throw Error('Ein verwendetes Material wurde entfernt.');
        const prior = expected.get(archivePath)?.get(path);
        const deep = prior?.has('h') || deepPaths.get(archivePath)?.has(path);
        const proofs = new Map();
        if (deep) proofs.set('h', await materialVersion(archiveRoot, archivePath, item, true));
        if (!deep || prior?.has('m')) proofs.set('m', await materialVersion(archiveRoot, archivePath, item));
        for (const [kind, version] of proofs) {
          if (prior?.has(kind) && prior.get(kind) !== version) throw Error('Eine frühere Materialquelle wurde ersetzt.');
        }
        checked.set(path, proofs);
      }
      versions.set(archivePath, checked);
    }));
    await checkArchive();
    return versions;
  }

  async function collectionGranted(account) {
    return Boolean(navigation && account && await files.collectionGranted(account.recipient));
  }

  async function resolveVisible(id) {
    if (typeof id !== 'string' || !id || id.length > 200) throw Error('Ungültige Stunde.');
    const {lesson} = await lessons.archiveCommand('resolve', {lesson: id});
    if (lesson.id !== id) throw Error('Ungültige Stunden-ID.');
    return lesson;
  }

  function retire(current) {
    if (!current || current !== connection) return;
    connection = undefined;
    // close() synchronously closes the broker and cancels native RPC before
    // stopping approvals and releasing private files.
    const stopped = current.agent
      ? current.agent.close()
      : current.opening.then(agent => agent.close(), () => current.agent?.close());
    current.turn?.revoke();
    current.worksheetHistory.clear();
    current.previews.clear();
    const cleanup = Promise.allSettled([stopped, current.turnFinished]).then(async () => {
      if (current.native && !current.nativeSaved) {
        await nativeHistory.discard(current.conversationId, current.native.generation).catch(() => {});
      }
      if (current.directory) await rm(current.directory, {recursive: true, force: true});
    }).catch(() => {}); // Never reuse a generation, even if cleanup failed.
    retired.set(cleanup, current.conversationId);
    void cleanup.then(() => retired.delete(cleanup));
  }

  async function checkContextSources(sources, visible) {
    await Promise.all(sources.map(async ([id, known]) => {
      if (!visible.has(id)) throw Error('Eine Quelle ist nicht mehr sichtbar.');
      if (!known.length) return;
      const available = new Set((await files.listContext(id)).map(file => file.id));
      if (known.some(fileId => !available.has(fileId))) throw Error('Der Stundenkontext wurde entfernt.');
    }));
  }

  async function checkChatSources(ids) {
    if (!ids.length) return;
    const persisted = new Map(await files.readConversations(ids));
    for (const id of ids) {
      if (!['active', 'archived'].includes(persisted.get(id)?.status)) {
        throw Error('Ein Gespräch ist nicht mehr sichtbar.');
      }
    }
  }

  async function verifyRecallSources({contexts, materials, conversations}, visible) {
    try {
      await checkChatSources(conversations);
      const expected = new Map();
      for (const [, {archivePath, versions}] of materials) {
        for (const [path, version] of versions) rememberVersion(expected, archivePath, path, version);
      }
      await Promise.all([checkContextSources(contexts, visible), checkMaterials(materials, visible, expected)]);
      return true;
    } catch { return false; }
  }

  async function checkAccess(current, snapshot) {
    while (current === connection && current.login === login && !closing) {
      if (current.materialRename) {
        await current.materialRename.catch(() => {});
        snapshot = undefined;
        continue;
      }
      const version = current.rightsVersion;
      const expected = current.materialVersions;
      try {
        const {contexts, materials, conversations} = sourceDependencies(current);
        const visible = snapshot ?? await visibleCatalog();
        snapshot = undefined;
        const [versions, granted] = await Promise.all([
          checkMaterials(materials, visible, expected, current.deepMaterials),
          collectionGranted(current.login), checkContextSources(contexts, visible), checkChatSources(conversations),
        ]);
        if (current !== connection || current.login !== login || closing) return false;
        if (version !== current.rightsVersion || expected !== current.materialVersions) continue;
        if (granted !== current.collection) throw Error('Die Sammlungsfreigabe wurde geändert.');
        if (!personal) {
          // Offline experiments already treat the visible archive as their source scope.
          for (const id of visible.keys()) {
            if (current.sources.has(id)) continue;
            current.sources.set(id, new Set());
            current.rightsVersion++;
          }
        }
        if (!isDeepStrictEqual(expected, versions)) current.materialVersions = versions;
        current.visible = visible;
        return true;
      } catch {
        if (version !== current.rightsVersion || expected !== current.materialVersions) continue;
        current.nativeSaved = false;
        retire(current);
        return false;
      }
    }
    return false;
  }

  async function renameMaterial(current, id, basis, previous, name, rename) {
    if (current !== connection || current.materialRename) throw Error('Der Quellenzugriff wurde widerrufen.');
    if (!current.materialVersions.get(basis)?.get(previous.path)?.has('m')) return rename();
    // Suspend access checks while the guarded archive write changes the listed
    // display name. Once verified, advance only that exact metadata proof.
    current.rightsVersion++;
    current.materialRename = (async () => {
      const before = await materialVersion(archiveRoot, basis, previous);
      const proofs = current.materialVersions.get(basis)?.get(previous.path);
      if (current !== connection || proofs?.get('m') !== before) {
        retire(current);
        throw Error('Das Material wurde vor der Umbenennung geändert.');
      }
      const result = await rename();
      if (current !== connection || !result.persisted || !result.verified || result.lesson?.id !== id) return result;
      const {displayName: _priorName, ...item} = previous;
      const displayName = name.trim();
      const renamed = displayName === (previous.displayName ?? previous.name) ? previous
        : displayName === previous.name ? item : {...item, displayName};
      if (!isDeepStrictEqual(result.result?.material, renamed)) {
        retire(current);
        return result;
      }
      proofs.set('m', await materialVersion(archiveRoot, basis, renamed));
      return result;
    })();
    try { return await current.materialRename; }
    finally {
      current.materialRename = undefined;
      current.rightsVersion++;
    }
  }

  async function connectAgent(conversationId, originId, workMode, durable) {
    const account = login;
    const collection = await collectionGranted(account);
    if (closing || !account || account !== login || contextRemoval || collectionChange) {
      throw Error('Der Stundenchat ist nicht verbunden.');
    }
    // Outside the collection, the starting lesson still supplies implicit
    // per-lesson read rights. Changing that lesson changes the rights.
    const scope = navigation && personal && !collection ? originId : undefined;
    if (connection?.agent?.stopped || connection?.scope !== scope || connection?.collection !== collection
      || connection?.conversationId !== conversationId || connection?.login !== account
      || connection?.durable !== durable) retire(connection);
    if (connection && navigation) await checkAccess(connection);
    if (closing || account !== login || contextRemoval || collectionChange) throw Error('Der Stundenchat wurde getrennt.');
    if (!connection) {
      const current = {
        conversationId, scope, login: account, collection, durable, sources: new Map(),
        chatSources: new Set(), materialVersions: new Map(), deepMaterials: new Map(),
        rightsVersion: 0, materials: new Map(), worksheetHistory: new Map(), previews: new Map(),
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
        const options = {
          binary, home: runtimeHome, workspace: scratch, kit: lessons.kit, authoring, navigation, personal,
          mediaEnabled: Boolean(media && navigation && authoring),
          searchEnabled: Boolean(searchApproval && personal && navigation && authoring && account.chatgpt?.model === searchModel),
          chatgpt: current.login.chatgpt, modelEndpoint: current.login.modelEndpoint,
          checkAccess: navigation ? () => checkAccess(current)
            : live ? () => current === connection && current.login === login && !closing : undefined,
        };
        if (durable) {
          const binding = digest(['tafelraum/native-thread/v1', account.recipient, account.chatgpt?.model, collection, workMode,
            lessons.kit.revision, nativeToolVersion(options)]);
          const [[, persisted] = []] = await files.readConversations([conversationId]);
          const last = persisted?.messages?.at(-1);
          const checkpoint = last?.nativeThread;
          if (checkpoint?.binding === binding && uuid.test(checkpoint.id)
            && eligibleRecall(last, {collection, scope, restrictToLesson: true})
            && await verifyRecallSources(last.dependencies, await visibleCatalog())) {
            try {
              const native = await nativeHistory.open(conversationId, checkpoint.generation);
              current.agent = await openAgent({...options, home: native.home, persistent: true, resumeThread: checkpoint.id});
              for (const [id, ids] of last.dependencies.contexts) current.sources.set(id, new Set(ids));
              for (const [id, {archivePath, paths, versions}] of last.dependencies.materials) {
                current.materials.set(id, {archivePath, paths: new Set(paths)});
                for (const [path, version] of versions) rememberVersion(current.materialVersions, archivePath, path, version);
              }
              current.chatSources = new Set(last.dependencies.conversations);
              current.native = {...native, binding};
              current.hasHistory = current.nativeSaved = true;
            } catch {
              await current.agent?.close();
              current.agent = undefined;
            }
          }
          if (!current.agent && current === connection) {
            try {
              current.native = {...await nativeHistory.open(conversationId, undefined, true), binding};
              current.agent = await openAgent({...options, home: current.native.home, persistent: true});
            } catch {
              if (current.native) await nativeHistory.discard(conversationId, current.native.generation).catch(() => {});
              current.native = undefined;
            }
          }
        }
        if (!current.agent && current === connection) current.agent = await openAgent(options);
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
    let jwks;
    const verifyIdToken = oauth?.verifyIdToken ?? (async (token, audience) => {
      const {createRemoteJWKSet, jwtVerify} = await import(vendor('node_modules/jose/dist/webapi/index.js'));
      jwks ??= createRemoteJWKSet(new URL('https://auth.openai.com/.well-known/jwks.json'));
      return (await jwtVerify(token, jwks, {
        issuer: 'https://auth.openai.com', audience, algorithms: ['RS256'], requiredClaims: ['exp', 'sub', 'nonce'],
      })).payload;
    });
    const storedRegistration = personal ? await files.oauthRegistration() : undefined;
    const hostId = typeof storedRegistration?.hostId === 'string'
      && storedRegistration.hostId.startsWith('urn:uuid:') && uuid.test(storedRegistration.hostId.slice(9))
      ? storedRegistration.hostId : 'urn:uuid:' + randomUUID();
    const savedAccounts = storedRegistration?.hostId === hostId && Array.isArray(storedRegistration.accounts)
      ? storedRegistration.accounts : [];
    session = createChatgptSession({
      origin: previewOrigin,
      hostId, savedAccounts,
      saveRegistration: personal ? files.saveOauthRegistration : undefined,
      requestedModel: searchModel,
      clientName,
      verifyIdToken,
      fetchRequest: oauth?.fetchRequest,
      onExpired: () => { void stopChatgptLogin().catch(() => {}); },
      onProbe: proof => record && writeFile(join(record, 'plan-proof.json'), JSON.stringify(proof, null, 2), {mode: 0o600}),
      connect: async ({recipient, ...grant}) => {
        if (closing) throw Error('Die Vorschau wird beendet.');
        endAutomation();
        login = {chatgpt: {...grant, clientName}, recipient, id: randomUUID()};
        if (personal && navigation && authoring && recipient && media && searchApproval && grant.model === searchModel) {
          automationLifetime = new AbortController();
          const {signal} = automationLifetime;
          automation = createAutomationGrants({approval: searchApproval, connectionId: login.id, signal});
          const remove = searchApproval.onMediaRevoke?.(() => {
            automation?.revoke('media');
            chatVersion++;
          });
          if (remove) signal.addEventListener('abort', remove, {once: true});
        }
        chatVersion++;
      },
    });
  }

  async function stopChatgptLogin() {
    endAutomation();
    clearBrowserPreview();
    login = undefined;
    artifactAction?.controller.abort();
    retire(connection);
    chatVersion++;
    await Promise.all([turnSettled, artifactAction?.done, contextRemoval, collectionChange, workModeChange, ...retired.keys()]);
  }

  function connectionStatus() {
    if (!session) return {phase: login ? 'connected' : 'disconnected'};
    const status = session.status();
    const model = login?.chatgpt?.model;
    return {...status, model, ...(status.phase === 'connected' && {
      searchAvailable: Boolean(searchApproval && personal && navigation && authoring && model === searchModel),
    })};
  }

  // Keep the two roles of one open pair available independently. A different
  // result replaces both views. Opening a key never extends the sheet's lease.
  const browserPreviews = new Map();
  function clearBrowserPreview() {
    for (const view of browserPreviews.values()) clearTimeout(view.timer);
    browserPreviews.clear();
  }

  async function serveMaterial(req, res, url) {
    try {
      if (req.method === 'GET' && req.headers.host === new URL(previewOrigin).host) {
        for (const [role, current] of browserPreviews) {
          const asset = current.snapshot.asset(url.pathname);
          if (asset && await current.allowed() && current === browserPreviews.get(role)) {
            res.writeHead(200, asset.headers);
            return res.end(asset.bytes);
          }
        }
      }
    } catch { /* Missing, malformed and revoked links have the same response. */ }
    res.writeHead(404, {'Cache-Control': 'no-store'});
    res.end();
  }

  async function verifyResultSources(conversationId, account, dependencies) {
    if (account !== login || connectionStatus().phase !== 'connected' || closing
      || !['active', 'archived'].includes(chats.version(conversationId)?.status)) {
      throw Error('Die Verbindung oder das Gespräch wurde gewechselt.');
    }
    await checkChatSources([conversationId]);
    if (dependencies.collection && (collectionChange || !await collectionGranted(account))) {
      throw Error('Ein benötigter Quellenzugriff ist nicht mehr verfügbar.');
    }
    const visible = await visibleCatalog();
    if (!await verifyRecallSources(dependencies, visible) || account !== login || closing) {
      throw Error('Ein benötigter Quellenzugriff ist nicht mehr verfügbar.');
    }
    return visible;
  }

  async function handleArtifact(action, value, previewSignal) {
    if (!materialResults) throw Error('Materialergebnisse sind in dieser Vorschau nicht verfügbar.');
    const {conversationId, artifactId, lessonId} = value;
    if (typeof conversationId !== 'string' || !uuid.test(conversationId)
        || typeof artifactId !== 'string' || !uuid.test(artifactId)) throw Error('Unbekanntes Materialergebnis.');
    const account = login;
    const conversation = chats.get(conversationId);
    const exchange = conversation?.messages.find(message => message.artifacts?.some(item => item.id === artifactId));
    const artifact = exchange?.artifacts.find(item => item.id === artifactId);
    const dependencies = artifact && resultDependencies(artifact, exchange.dependencies);
    if (!account || !artifact || conversation.status === 'trash' || !['completed', 'interrupted'].includes(exchange.status)
      || exchange.recipient !== account.recipient || !dependencies || !validCollectionDependencies(dependencies)) {
      throw Error('Das Materialergebnis ist für diese Verbindung nicht verfügbar.');
    }
    const verifySources = () => verifyResultSources(conversationId, account, dependencies);

    if (action === 'artifact-open') {
      const version = accessVersion;
      await verifySources();
      const snapshot = await materialResults.open(conversationId, artifact, previewOrigin, value.role);
      async function allowed() {
        await verifySources();
        return version === accessVersion && !collectionChange && !contextRemoval && !conversationChange;
      }
      if (!await allowed()) throw Error('Der Quellenzugriff wurde geändert.');
      const role = value.role ?? 'worksheet';
      if ([...browserPreviews.values()].some(view => view.artifactId !== artifactId || view.conversationId !== conversationId)) {
        clearBrowserPreview();
      }
      clearTimeout(browserPreviews.get(role)?.timer);
      const timer = setTimeout(() => browserPreviews.delete(role), 10 * 60_000).unref();
      browserPreviews.set(role, {artifactId, conversationId, snapshot, allowed, timer});
      return {path: snapshot.path};
    }
    if (action === 'artifact-preview') {
      previewSignal.throwIfAborted();
      await verifySources();
      const preview = await materialResults.preview(conversationId, artifact, previewSignal);
      previewSignal.throwIfAborted();
      await verifySources();
      return preview;
    }
    if (typeof lessonId !== 'string' || !lessonId || lessonId.length > 200) throw Error('Wähle die sichtbare Zielstunde.');
    if (artifact.adoption) {
      await verifySources();
      if (artifact.adoption.lessonId !== lessonId) throw Error('Das Ergebnis ist bereits einer anderen Stunde zugeordnet.');
      return {artifact: projectMaterialResult(artifact, true), chatVersion};
    }
    if (busy || artifactAction || contextRemoval || collectionChange || conversationChange) throw Error('Ein Vorgang läuft bereits.');
    const controller = new AbortController();
    const signal = controller.signal;
    let done;
    artifactAction = {artifactId, controller, dependencies, done: new Promise(resolve => { done = resolve; })};
    busy = true;
    const update = async adoption => {
      const current = chats.get(conversationId)?.messages.find(message => message.turnId === exchange.turnId);
      if (!current) throw Error('Der Beitrag ist nicht mehr verfügbar.');
      await chats.putTurn(conversationId, {...current,
        artifacts: current.artifacts.map(item => item.id === artifactId ? {...item, adoption} : item)});
      chatVersion++;
    };

    let reserved = false;
    try {
      const visible = await verifySources();
      const destination = visible.get(lessonId);
      if (!destination) throw Error('Die Zielstunde ist nicht mehr sichtbar.');
      const basis = resolveLessonMaterialBasis(destination);
      const verify = async () => {
        signal.throwIfAborted();
        const active = await lessons.context({signal});
        const current = (await verifySources()).get(lessonId);
        if (!active.ready || active.id !== lessonId || !current
          || !isDeepStrictEqual(resolveLessonMaterialBasis(current), basis)) {
          throw Error('Die Zielstunde oder ihre Materialzuordnung wurde gewechselt.');
        }
        signal.throwIfAborted();
      };
      await verify();
      const references = await materialResults.adopt({conversationId, artifact, lessonId, lessons, signal, verify, async beforeWrite() {
        await verify();
        if (!reserved) {
          await update({status: 'pending', lessonId});
          reserved = true;
        }
      }});
      const adoption = {status: 'confirmed', lessonId, references};
      await update(adoption);
      return {artifact: projectMaterialResult({...artifact, adoption}, account === login), chatVersion};
    } catch (error) {
      if (reserved) await update({status: 'uncertain', lessonId}).catch(() => {});
      throw error;
    } finally {
      artifactAction = undefined;
      busy = false;
      done();
    }
  }

  async function handle(req, res, url) {
    const json = (status, data) => {
      res.writeHead(status, {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'});
      res.end(JSON.stringify(data));
    };
    try {
      const action = url.pathname.slice(lessonChatPrefix.length);
      if (session && req.method === 'GET' && action === 'session') {
        const {phase, detail, model, models, searchAvailable} = connectionStatus();
        return json(200, {phase, detail, model, models, searchAvailable, busy, chatVersion});
      }
      if (req.method === 'GET' && action === 'state' && req.headers['x-tafelraum-agent'] === '1') {
        const lessonId = url.searchParams.get('lesson') ?? '';
        if (lessonId.length > 200) return json(400, {error: 'Ungültige Stunde.'});
        await checkArchive();
        const requestedId = url.searchParams.get('conversationId');
        const id = requestedId || chats.selectedId;
        const startLogin = login;
        let context;
        let visible;
        if (connectionStatus().phase === 'connected' && lessonId) {
          visible = await visibleCatalog().catch(() => undefined);
          if (visible?.has(lessonId)) {
            const listed = await files.listContext(lessonId);
            visible = await visibleCatalog().catch(() => undefined);
            if (visible?.has(lessonId)) context = listed;
          }
        }
        const current = connection;
        if (current?.turn && navigation) await checkAccess(current, visible);
        const permissionVersion = accessVersion;
        const granted = startLogin === login && !collectionChange && await collectionGranted(startLogin).catch(() => false);
        let workMode;
        let workModeError;
        if (usesWorkModes && startLogin && startLogin === login && connectionStatus().phase === 'connected') {
          try {
            await workModeChange;
            workMode = await files.getWorkMode(startLogin.recipient);
            workModeError = blockedWorkModes.has(startLogin.recipient);
          } catch { workModeError = true; }
        }
        const status = connectionStatus();
        const disclose = startLogin === login && status.phase === 'connected';
        const collection = Boolean(granted && disclose && permissionVersion === accessVersion && !collectionChange);
        const stateVersion = chatVersion;
        const fresh = url.searchParams.get('version') !== String(stateVersion);
        const detail = fresh ? chats.get(id) : chats.version(id);
        if (requestedId && !detail) return json(404, {error: 'Dieses Gespräch ist nicht verfügbar.'});
        const messages = fresh ? detail?.messages.map(({recipient, dependencies, requestHash, artifacts, nativeThread, ...message}) => ({
          ...message, effects: message.effects?.map(({requestDigest, ...effect}) => effect),
          ...(message.status !== 'running' && Array.isArray(artifacts) && {artifacts: artifacts.map(item => projectMaterialResult(item,
            disclose && detail.status !== 'trash' && recipient === startLogin?.recipient
              && (!resultDependencies(item, dependencies)?.collection || collection),
            artifactAction?.artifactId === item.id))}),
        })) : undefined;
        const recovery = disclose && !busy && detail?.status !== 'trash' && canvasUndo.get(startLogin?.id, id);
        return json(200, {lessonId, status, busy, chatVersion: stateVersion,
          ...(recovery && recovery.lessonId === lessonId && {undoEffectId: recovery.effectId}), connectionId: login?.id, automation: disclose ? automation?.status() : undefined, collection, bootstrap: needsInitialLesson,
          ...(disclose && {workMode, ...(workModeError && {workModeError})}),
          conversationId: detail?.id, revision: detail?.revision, draftVersion: detail?.draftVersion,
          running: disclose ? liveTurn?.snapshot(id) : undefined,
          ...(fresh ? {conversations: chats.list(), skippedLegacy: chats.skippedLegacy,
            messages, draft: detail?.draft, context: disclose ? context : undefined} : {})});
      }
      if (req.method !== 'POST' || !['conversation', 'lesson', 'turn', 'external-check', 'login', 'logout', 'interrupt', 'answer', 'steer', 'reference', 'context-read', 'context-remove', 'collection', 'work-mode', 'automation', 'model', 'media-preview', 'artifact-preview', 'artifact-open', 'artifact-adopt'].includes(action)) return json(404, {error: 'Seite nicht gefunden.'});
      if (req.headers.origin !== previewOrigin || req.headers['content-type'] !== 'application/json') {
        return json(403, {error: 'Diese Aktion ist nur aus der lokalen Vorschau möglich.'});
      }
      if (closing) return json(409, {error: 'Die Vorschau wird beendet.'});
      if (action === 'conversation') {
        const change = await readJson(req, 12 * 1024 * 1024);
        const {op, conversationId} = change;
        await checkArchive();
        if (closing) return json(409, {error: 'Die Vorschau wird beendet.'});
        const removesSource = op === 'trash' || op === 'purge';
        const changesStatus = removesSource || op === 'archive' || op === 'restore';
        if (conversationChange || (changesStatus && (artifactAction || conversationId === turnReservation?.conversationId))) {
          return json(409, {error: 'Dieses Gespräch wird gerade bearbeitet.'});
        }
        if (removesSource) accessVersion++;
        conversationChange = (async () => {
          const previous = chats.get(conversationId);
          if (removesSource && previous && previous.revision === change.revision
            && (op === 'trash' || (previous.status === 'trash' && change.confirmed === true))
            && (connection?.conversationId === conversationId || connection?.chatSources.has(conversationId))) retire(connection);
          try {
            await chats.change(change);
            chatVersion++;
            if (op === 'purge') {
              await Promise.all([...retired].filter(([, id]) => id === conversationId).map(([done]) => done));
              await nativeHistory?.prune(conversationId);
              await materialResults?.purge(conversationId);
            }
            const detail = chats.get(op === 'create' || op === 'purge' ? chats.selectedId : conversationId);
            return json(200, {conversationId: detail?.id, revision: detail?.revision, draftVersion: detail?.draftVersion});
          } catch (error) {
            return json(409, {error: error.message});
          }
        })();
        try { return await conversationChange; }
        finally { conversationChange = undefined; }
      }
      if ((['collection', 'work-mode', 'automation', 'model', 'media-preview', 'artifact-preview', 'artifact-open', 'artifact-adopt', 'steer'].includes(action) || (session && ['turn', 'logout', 'interrupt', 'answer', 'reference', 'context-read', 'context-remove'].includes(action)))
        && (!login || req.headers['x-tafelraum-chat-connection'] !== login.id)) {
        return json(409, {error: 'Die ChatGPT-Verbindung wurde geändert.'});
      }
      if (action === 'artifact-preview' || action === 'artifact-open' || action === 'artifact-adopt') {
        const account = login;
        const value = await readJson(req, 2048);
        if (account !== login) return json(409, {error: 'Die ChatGPT-Verbindung wurde geändert.'});
        // A removal followed by a restore can complete while a result
        // verifies a different source. Check the epoch at response time.
        const version = accessVersion;
        const unavailable = () => account !== login || closing || version !== accessVersion ||
          collectionChange || contextRemoval || conversationChange || connectionStatus().phase !== 'connected';
        const controller = action === 'artifact-preview' ? new AbortController() : undefined;
        const abortPreview = () => controller.abort();
        if (controller) {
          res.once('close', abortPreview);
          if (res.destroyed) abortPreview();
        }
        try {
          if (unavailable()) throw Error('Der Quellenzugriff wird geändert.');
          const result = await handleArtifact(action, value, controller?.signal);
          if (controller?.signal.aborted) return;
          if (unavailable()) {
            return json(409, {error: 'Der Quellenzugriff wurde geändert.'});
          }
          return json(200, result);
        }
        catch (error) {
          if (!controller?.signal.aborted) return json(409, {error: error.message});
        } finally {
          if (controller) res.off('close', abortPreview);
        }
        return;
      }
      if (action === 'model') {
        if (!session) return json(404, {error: 'Seite nicht gefunden.'});
        const account = login;
        const body = await readJson(req, 2048).catch(() => undefined);
        const {model} = body ?? {};
        const status = connectionStatus();
        if (account !== login || status.phase !== 'connected' || closing) {
          return json(409, {error: 'Die ChatGPT-Verbindung wurde geändert.'});
        }
        if (typeof model !== 'string' || Object.keys(body).length !== 1 || !status.models?.some(entry => entry.slug === model)) {
          return json(400, {error: 'Dieses Modell steht für das verbundene ChatGPT-Konto nicht zur Auswahl.'});
        }
        if (model === status.model) return json(200, {model, searchAvailable: status.searchAvailable, chatVersion});
        if (busy || enabling) return json(409, {error: 'Ein Vorgang läuft bereits.'});
        // The next turn opens a broker pinned to the selected model. Keep the
        // login and its private archive receipts, but retire transient context.
        retire(connection);
        if (model !== searchModel) automation?.revoke('search');
        account.chatgpt = {...account.chatgpt, model};
        return json(200, {model, searchAvailable: connectionStatus().searchAvailable, chatVersion: ++chatVersion});
      }
      if (action === 'automation') {
        const grants = automation;
        const body = await readJson(req, 2048);
        if (!grants || grants !== automation || closing || connectionStatus().phase !== 'connected') {
          return json(409, {error: 'Die ChatGPT-Verbindung wurde geändert.'});
        }
        const {kind, enabled, action: proof} = body ?? {};
        const fields = ['kind', 'enabled', ...(enabled ? ['action'] : [])];
        if (!['media', 'search'].includes(kind) || typeof enabled !== 'boolean' || Object.keys(body).some(key => !fields.includes(key))) {
          return json(400, {error: 'Ungültige Freigabe.'});
        }
        if (!enabled) grants.revoke(kind);
        else {
          if (kind === 'search' && login.chatgpt?.model !== searchModel) {
            return json(409, {error: 'Websuche ist mit diesem Modell nicht verfügbar.'});
          }
          if (busy || enabling) return json(409, {error: 'Ein Vorgang läuft bereits.'});
          enabling = grants;
          try {
            if (!await grants.enable({kind, action: proof}) || automation !== grants) {
              return json(409, {error: 'Die Freigabe wurde nicht bestätigt.'});
            }
          } finally { if (enabling === grants) enabling = undefined; }
        }
        chatVersion++;
        return json(200, grants.status());
      }
      if (action === 'media-preview') {
        const current = connection;
        const {id, conversationId} = await readJson(req, 2048);
        if (media && current?.agent && current.conversationId === conversationId && typeof id === 'string'
          && current.previews.has(id) && await checkAccess(current)) {
          const preview = await previewMedia(current, id).catch(() => undefined);
          if (preview && await checkAccess(current)) return json(200, preview);
        }
        return json(404, {error: 'Vorschau nicht verfügbar'});
      }
      if (action === 'work-mode') {
        if (!usesWorkModes) return json(404, {error: 'Seite nicht gefunden.'});
        const account = login;
        const body = await readJson(req, 2048).catch(() => undefined);
        const {mode, expectedMode, confirmed} = body ?? {};
        if (!workModes.includes(mode) || !workModes.includes(expectedMode)
          || Object.keys(body).some(key => !['mode', 'expectedMode', 'confirmed'].includes(key))
          || (mode === 'prepare' ? confirmed !== true : confirmed !== undefined)) {
          return json(400, {error: 'Der Arbeitsmodus wurde nicht gültig ausgewählt oder bestätigt.'});
        }
        if (workModeChange) return json(409, {error: 'Der Arbeitsmodus wird bereits geändert.'});
        workModeChange = (async () => {
          try {
            if (account !== login || connectionStatus().phase !== 'connected' || closing) {
              return {error: 'Die ChatGPT-Verbindung wurde geändert.'};
            }
            await checkArchive();
            const previous = await files.getWorkMode(account.recipient);
            if (account !== login || connectionStatus().phase !== 'connected' || closing) {
              return {error: 'Die ChatGPT-Verbindung wurde geändert.'};
            }
            if (previous !== expectedMode) return {error: 'Der Arbeitsmodus wurde zwischenzeitlich geändert.'};
            const difference = workModes.indexOf(mode) - workModes.indexOf(previous);
            if (difference > 0 && busy) return {error: 'Der Auftrag läuft. Wähle den Arbeitsmodus nach Abschluss.'};
            if (difference < 0) {
              ++workModeVersion;
              retire(connection);
              blockedWorkModes.add(account.recipient);
            }
            const saved = await files.setWorkMode(account.recipient, mode, previous);
            if (saved === false) return {error: 'Der Arbeitsmodus wurde zwischenzeitlich geändert.'};
            blockedWorkModes.delete(account.recipient);
            if (account !== login || closing) return {error: 'Die ChatGPT-Verbindung wurde geändert.'};
            return {workMode: saved};
          } catch {
            return {error: 'Der Arbeitsmodus konnte nicht sicher gelesen oder gespeichert werden.'};
          } finally {
            chatVersion++;
          }
        })();
        try {
          const result = await workModeChange;
          return json(result.error ? 409 : 200, result);
        } finally { workModeChange = undefined; }
      }
      if (action === 'collection') {
        const account = login;
        const {granted} = await readJson(req, 2048);
        if (typeof granted !== 'boolean') return json(400, {error: 'Ungültige Sammlungsfreigabe.'});
        if (account !== login || connectionStatus().phase !== 'connected' || closing || !navigation) {
          return json(409, {error: 'Die ChatGPT-Verbindung wurde geändert.'});
        }
        if (collectionChange) return json(409, {error: 'Die Sammlungsfreigabe wird geändert.'});
        accessVersion++;
        collectionChange = (async () => {
          // Revoke the live generation before waiting on archive persistence.
          if (!granted && artifactAction?.dependencies.collection) artifactAction.controller.abort();
          if (!granted && connection?.collection) retire(connection);
          await checkArchive();
          if (account !== login || closing) return false;
          if (granted && connection && !connection.collection) retire(connection);
          await files.setCollectionGranted(account.recipient, granted);
          chatVersion++;
          return account === login && !closing;
        })();
        try {
          if (!await collectionChange) return json(409, {error: 'Die ChatGPT-Verbindung wurde geändert.'});
          return json(200, {collection: granted});
        } finally { collectionChange = undefined; }
      }
      if (action === 'steer') {
        const current = connection;
        const running = liveTurn;
        const startLogin = login;
        const {conversationId, turnId, clientMessageId, text} = await readJson(req, 12 * 1024);
        if (typeof clientMessageId !== 'string' || !uuid.test(clientMessageId) || typeof text !== 'string'
          || text.length > 2000 || !text.trim()) {
          return json(400, {error: 'Gib einen Hinweis mit bis zu 2000 Zeichen ein.'});
        }
        if (!running || current !== connection || current?.turn !== running || startLogin !== login || running !== liveTurn
          || running.signal.aborted || conversationId !== running.conversationId || turnId !== running.id || !current.steer) {
          return json(409, {error: 'Dieser Auftrag nimmt keine Hinweise mehr an.'});
        }
        const result = await current.steer(clientMessageId.toLowerCase(), text.trim());
        if (current !== connection || startLogin !== login || running.revoked || closing) {
          return json(409, {error: 'Die ChatGPT-Verbindung oder der Quellenzugriff wurde geändert.'});
        }
        return json(result.error ? 409 : 200, result);
      }
      if (action === 'interrupt' || action === 'answer') {
        const running = liveTurn;
        const startLogin = login;
        const value = await readJson(req, 12 * 1024);
        if (!running || running.revoked || running !== liveTurn || startLogin !== login
          || value.turnId !== running.id || value.conversationId !== running.conversationId) return json(409, {error: 'Dieser Auftrag ist bereits beendet.'});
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
          accessVersion++;
          contextRemoval = new Promise(resolve => { settled = resolve; });
          try {
            if (artifactAction?.dependencies.contexts.some(([id, known]) => id === lesson.id && known.includes(value.id))) {
              artifactAction.controller.abort();
            }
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
            if (prepareRuntime) {
              runtimeOpening ??= prepareRuntime();
              try {
                ({lessons, binary} = await runtimeOpening);
                prepareRuntime = undefined;
              } finally { runtimeOpening = undefined; }
              if (closing) return json(409, {error: 'Die Vorschau wird beendet.'});
            }
            if (retryId !== undefined || cancel === true) {
              if (accountId !== undefined) return json(400, {error: 'Wähle die Anmeldung oder die Wiederholung.'});
              return json(200, {authorizationUrl: session.retry(retryId, cancel === true)});
            }
            return json(200, {authorizationUrl: session.begin(accountId)});
          }
          return json(200, await session.disconnect(stopChatgptLogin));
        } catch (error) {
          return json(409, {error: error.message});
        }
      }
      if (action === 'lesson') {
        if (personal) return json(404, {error: 'Seite nicht gefunden.'});
        try {
          const active = await lessons.context({open: !busy && needsInitialLesson});
          if (active.ready && active.id !== 'lesson-start') needsInitialLesson = false;
          return json(200, {...active, chatVersion});
        } catch {
          return json(200, {ready: false});
        }
      }
      if (live && action === 'external-check') return json(404, {error: 'Diese Gegenprobe gehört zur Offline-Vorschau.'});
      const startingLogin = login;
      const {
        conversationId, clientTurnId, text, lessonId, contextLessonId, revision, canvasRevision, recall = [], legacyRecallConfirmed,
        test, model: selectedModel, attachments = [], saved = [], keep = false,
      } = await readJson(req, 12 * 1024 * 1024);
      if (canvasRevision !== undefined) return json(400, {error: 'Tafelrechte werden über die Arbeitsweise festgelegt.'});
      if ([lessonId, contextLessonId].some(id => id != null && (typeof id !== 'string' || id.length > 200))) {
        return json(400, {error: 'Ungültige Stunde.'});
      }
      if (typeof clientTurnId !== 'string' || !uuid.test(clientTurnId) || typeof conversationId !== 'string' || !conversationId) {
        return json(400, {error: 'Gespräch und Auftrags-ID werden benötigt.'});
      }
      if (typeof text !== 'string' || !text.trim() || text.length > 2000) return json(400, {error: 'Gib einen Auftrag mit bis zu 2000 Zeichen ein.'});
      if (!Array.isArray(attachments) || !Array.isArray(saved) || attachments.length + saved.length > 4
        || saved.some(id => typeof id !== 'string' || !/^[a-f0-9]{64}$/.test(id)) || typeof keep !== 'boolean') {
        return json(400, {error: 'Wähle bis zu vier Kontextdateien pro Nachricht.'});
      }
      if (!Array.isArray(recall) || new Set(recall).size !== recall.length
        || recall.some(index => !Number.isSafeInteger(index) || index < 0)) {
        return json(400, {error: 'Die Auswahl früherer Gesprächsbeiträge ist ungültig.'});
      }
      let uploads;
      try { uploads = attachments.map(attachment); }
      catch (error) { return json(400, {error: error.message}); }
      if (!startingLogin || startingLogin !== login || connectionStatus().phase !== 'connected' || closing) {
        return json(409, {error: 'Verbinde zuerst den Stundenchat.'});
      }
      if (!await checkArchive().then(() => true, () => false)) {
        retire(connection);
        return json(409, {error: 'Die Archivwurzel wurde ausgetauscht.'});
      }
      const conversation = chats.get(conversationId);
      if (!conversation || conversation.status === 'trash') return json(409, {error: 'Dieses Gespräch ist nicht verfügbar.'});
      const turnId = clientTurnId.toLowerCase();
      const requestHash = digest([action, text, lessonId ?? null, uploads.map(({id, name}) => [id, name]),
        saved, keep, contextLessonId ?? null, recall, recall.length ? revision : null, test ?? null,
        ...(selectedModel === undefined ? [] : [selectedModel])]);
      const previous = conversation.messages.find(message => message.turnId === turnId);
      if (previous) {
        if (startingLogin !== login || previous.recipient !== startingLogin.recipient) {
          return json(409, {error: 'Dieser Auftrag gehört zu einer anderen Verbindung.'});
        }
        if (previous.requestHash !== requestHash) return json(409, {error: 'Diese Auftrags-ID wurde bereits für einen anderen Inhalt verwendet.'});
        return json(200, turnResponse(conversationId, previous, chatVersion));
      }
      const pending = turnReservation;
      if (pending?.conversationId === conversationId && pending.turnId === turnId) {
        if (pending.requestHash !== requestHash) return json(409, {error: 'Diese Auftrags-ID wurde bereits für einen anderen Inhalt verwendet.'});
        const entry = await pending.accepted;
        if (!entry || startingLogin !== login) return json(409, {error: 'Der Auftrag konnte nicht angenommen werden.'});
        return json(200, turnResponse(conversationId, entry, chatVersion));
      }
      if (busy || enabling || contextRemoval || collectionChange || workModeChange || conversationChange || startingLogin !== login || closing) {
        return json(409, {error: 'Ein Vorgang läuft bereits oder der Agent startet.'});
      }
      if (selectedModel !== undefined && selectedModel !== startingLogin.chatgpt?.model) {
        return json(409, {error: 'Das ChatGPT-Modell wurde geändert. Prüfe die Auswahl und sende erneut.'});
      }
      busy = true;
      const assignedWorkModeVersion = workModeVersion;
      let settleAcceptance;
      turnReservation = {conversationId, turnId, requestHash, accepted: new Promise(resolve => { settleAcceptance = resolve; })};
      let settle;
      turnSettled = new Promise(resolve => { settle = resolve; });
      let current;
      let watch;
      let exchange;
      let accepted = false;
      let turnWritten = Promise.resolve();
      let steeringRequest;
      let activeTurn;
      let response;
      const respond = (status, data) => { response = {status, data}; };
      const effects = new Map();
      const progress = [];
      let logWarning;
      const steeringFields = () => {
        const steering = activeTurn?.steeringEntries();
        return steering?.length ? {steering} : {};
      };
      const writeTurnUpdate = update => {
        turnWritten = turnWritten.then(async () => {
          const patch = update();
          if (patch === false) return;
          const next = {...exchange, ...patch, effects: [...effects.values()], ...steeringFields()};
          await chats.putTurn(conversationId, next);
          exchange = next;
          chatVersion++;
        });
        return turnWritten;
      };
      const recordEffect = effect => canvasUndo.record(startingLogin.id, conversationId, effect,
        receipt => writeTurnUpdate(() => { effects.set(receipt.id, receipt); }));
      async function stopSteering() {
        if (current && current.turn === activeTurn) {
          current.steer = undefined;
          activeTurn?.setSteering(undefined);
        }
        await steeringRequest?.result;
      }
      try {
        let workMode;
        if (usesWorkModes) {
          workMode = await files.getWorkMode(startingLogin.recipient).catch(() => undefined);
          if (!workMode || blockedWorkModes.has(startingLogin.recipient)) {
            return respond(409, {error: 'Prüfe den Arbeitsmodus in den Agentenrechten und sende erneut.'});
          }
        }
        const active = lessonId ? await lessons.context().catch(() => ({ready: false})) : {ready: false};
        if (lessonId && (!active.ready || active.id !== lessonId)) {
          return respond(409, {error: 'Die Stunde wurde gewechselt. Prüfe das Ziel und sende erneut.'});
        }
        if ((saved.length || keep) && (!contextLessonId || contextLessonId !== active.id)) {
          return respond(409, {error: 'Wähle die Kontextdateien für die aktuelle Stunde erneut aus.'});
        }
        if (recall.length && revision !== conversation.revision) {
          return respond(409, {error: 'Das Gespräch wurde geändert. Wähle die früheren Beiträge erneut aus.'});
        }
        const recalled = [];
        const recallAccess = {scope: active.id,
          restrictToLesson: Boolean(navigation && personal)};
        if (recall.length) recallAccess.collection = await collectionGranted(startingLogin);
        const recallNeedsCollection = recall.some(index => conversation.messages[index]?.dependencies?.collection === true);
        const recallContexts = new Map();
        const recallMaterials = new Map();
        const recalledVersions = new Map();
        const recallConversations = new Set();
        for (const index of recall) {
          const earlier = conversation.messages[index];
          const origin = conversation.legacyLessonId;
          if (!earlier?.question?.trim() || !earlier.answer?.trim() || earlier.interrupted
            || (earlier.turnId
              ? !eligibleRecall(earlier, recallAccess)
              : !origin || index >= conversation.legacyMessageCount)) {
            return respond(409, {error: 'Dieser Beitrag ist für die aktuelle Verbindung nicht verfügbar.'});
          }
          if (origin && !earlier.turnId) {
            if (legacyRecallConfirmed !== true) {
              return respond(409, {error: 'Bestätige die Übermittlung des alten Beitrags an das verbundene ChatGPT-Konto.'});
            }
            recallContexts.set(origin, recallContexts.get(origin) ?? new Set());
            for (const item of [...(earlier.sources ?? []), ...(earlier.references ?? [])]) {
              if (!item.lessonId) continue;
              recallContexts.set(item.lessonId, recallContexts.get(item.lessonId) ?? new Set());
              if (!item.path) continue;
              const lesson = await resolveVisible(item.lessonId).catch(() => undefined);
              if (!lesson) return respond(409, {error: 'Eine frühere Materialquelle ist nicht sichtbar.'});
              const archivePath = resolveLessonMaterialBasis(lesson).archivePath;
              const known = recallMaterials.get(item.lessonId) ?? {archivePath, paths: new Set()};
              known.paths.add(item.path);
              recallMaterials.set(item.lessonId, known);
            }
          }
          for (const [id, files] of earlier.dependencies?.contexts ?? []) {
            const known = recallContexts.get(id) ?? new Set();
            for (const file of files) known.add(file);
            recallContexts.set(id, known);
          }
          for (const [id, {archivePath, paths, versions}] of earlier.dependencies?.materials ?? []) {
            const recalledPaths = new Set(paths);
            try {
              if (!Array.isArray(versions) || new Set(versions.map(([path]) => path)).size !== recalledPaths.size) {
                throw Error('Die frühere Materialversion ist nicht eindeutig.');
              }
              for (const [path, version] of versions) {
                if (!recalledPaths.has(path) || typeof version !== 'string'
                  || !proofVersion.test(version)) {
                  throw Error('Die frühere Materialversion ist nicht eindeutig.');
                }
                rememberVersion(recalledVersions, archivePath, path, version);
              }
            } catch {
              return respond(409, {error: 'Die frühere Materialversion ist nicht eindeutig.'});
            }
            const known = recallMaterials.get(id) ?? {archivePath, paths: new Set()};
            if (known.archivePath !== archivePath) return respond(409, {error: 'Eine frühere Materialbasis wurde geändert.'});
            for (const path of paths) known.paths.add(path);
            recallMaterials.set(id, known);
          }
          for (const id of earlier.dependencies?.conversations ?? []) recallConversations.add(id);
          recalled.push({question: recalledQuestion(earlier), answer: earlier.answer});
        }
        if (recalled.reduce((size, item) => size + item.question.length + item.answer.length, 0) > 16000) {
          return respond(400, {error: 'Die früheren Beiträge dürfen zusammen höchstens 16000 Zeichen umfassen.'});
        }
        let attached, inputs;
        try {
          const inputFiles = [...uploads, ...await Promise.all(saved.map(id => files.readContext(contextLessonId, id)))];
          attached = [...new Map(inputFiles.map(file => [file.id, file])).values()];
          if (attached.reduce((size, file) => size + file.size, 0) > 8 * 1024 * 1024) throw Error('Die Anhänge dürfen zusammen höchstens 8 MB belegen.');
          inputs = (await Promise.all(attached.map(attachmentInput))).flat();
        } catch (error) { return respond(400, {error: error.message}); }
        if (assignedWorkModeVersion !== workModeVersion) {
          return respond(409, {error: 'Der Arbeitsmodus wurde geändert.'});
        }
        if (startingLogin !== login || contextRemoval || collectionChange || closing
          || (recall.length && chats.get(conversationId)?.revision !== revision)) {
          return respond(409, {error: 'Verbindung oder Gespräch wurden geändert. Prüfe deine Auswahl.'});
        }
        if (recall.length) retire(connection);
        const durable = Boolean(nativeHistory && action === 'turn' && !recall.length && (!uploads.length || keep));
        current = await connectAgent(conversationId, navigation ? active.id : undefined, workMode, durable);
        current.turnFinished = turnSettled;
        if (assignedWorkModeVersion !== workModeVersion) {
          retire(current);
          return respond(409, {error: 'Der Arbeitsmodus wurde geändert.'});
        }
        if (startingLogin !== current.login) return respond(409, {error: 'Die ChatGPT-Verbindung wurde geändert.'});
        if (recallNeedsCollection && !current.collection) {
          return respond(409, {error: 'Die Sammlungsfreigabe dieses Beitrags fehlt.'});
        }
        current.temporaryRights ||= recall.length > 0;
        current.unverifiableAttachments ||= uploads.length > 0 && !keep;
        current.materialVersions = recall.length ? recalledVersions : current.materialVersions;
        if (navigation && active.id) trackLesson(active.id);
        for (const [id, files] of recallContexts) {
          const known = current.sources.get(id) ?? new Set();
          for (const file of files) known.add(file);
          current.sources.set(id, known);
        }
        for (const [id, material] of recallMaterials) current.materials.set(id, material);
        for (const id of recallConversations) current.chatSources.add(id);
        if (recall.length) current.rightsVersion++;
        function trackLesson(id) {
          if (current !== connection) throw Error('Der Quellenzugriff wurde widerrufen.');
          if (!current.sources.has(id)) {
            current.sources.set(id, new Set());
            current.rightsVersion++;
          }
          return current.sources.get(id);
        }
        function trackChatSource(id) {
          if (current.chatSources.has(id)) return;
          current.chatSources.add(id);
          current.rightsVersion++;
        }
        function trackContext(id, ids) {
          const known = trackLesson(id);
          for (const fileId of ids) {
            if (known.has(fileId)) continue;
            known.add(fileId);
            current.rightsVersion++;
          }
        }
        function trackMaterialVersion(id, archivePath, path, proof) {
          if (current !== connection) throw Error('Der Quellenzugriff wurde widerrufen.');
          try {
            const material = current.materials.get(id) ?? {archivePath, paths: new Set()};
            if (material.archivePath !== archivePath) throw Error('Eine frühere Materialbasis wurde geändert.');
            if (proof === 'content') {
              const deep = current.deepMaterials.get(archivePath) ?? new Set();
              deep.add(path);
              current.deepMaterials.set(archivePath, deep);
            } else if (typeof proof === 'string' && proofVersion.test(proof)) {
              rememberVersion(current.materialVersions, archivePath, path, proof);
            }
            material.paths.add(path);
            current.materials.set(id, material);
            current.rightsVersion++;
          } catch (error) {
            retire(current);
            throw error;
          }
        }
        function trackDependencies(dependencies) {
          for (const id of dependencies.conversations) trackChatSource(id);
          for (const [id, fileIds] of dependencies.contexts) trackContext(id, fileIds);
          for (const [id, {archivePath, versions}] of dependencies.materials) {
            for (const [path, version] of versions) trackMaterialVersion(id, archivePath, path, version);
          }
        }
        // A warm native thread already has its authorized history. Rebuild
        // only on a fresh generation and verify each older exchange separately.
        if (navigation && !recall.length && !current.hasHistory && action === 'turn') {
          const [[, persisted] = []] = await files.readConversations([conversationId]);
          if (persisted?.revision !== conversation.revision || persisted?.status !== conversation.status) {
            return respond(409, {error: 'Das Gespräch wurde inzwischen geändert. Lade es erneut.'});
          }
          const verified = new Map();
          let visible;
          const automatic = await selectAutomaticRecall(conversation,
            {...recallAccess, collection: current.collection}, async dependencies => {
              const key = JSON.stringify(dependencies);
              if (!verified.has(key)) {
                visible ??= await visibleCatalog();
                verified.set(key, await verifyRecallSources(dependencies, visible));
              }
              return verified.get(key);
            });
          await conversationChange;
          if (current !== connection) return respond(409, {error: 'Der Quellenzugriff wurde widerrufen.'});
          for (const {question, answer, dependencies} of automatic) {
            trackDependencies(dependencies);
            recalled.push({question, answer});
          }
        }
        if (navigation && saved.length) trackContext(contextLessonId, saved);
        if (current === connection) await current.login.chatgpt?.getAccessToken?.();
        if (current !== connection || (navigation && !await checkAccess(current))) {
          return respond(409, {error: 'Der Quellenzugriff wurde widerrufen.'});
        }
        exchange = {turnId, requestHash, status: 'running', question: text, answer: '',
          attachments: attached.map(file => file.name), recipient: current.login.recipient, destination: active.id};
        await chats.putTurn(conversationId, exchange);
        current.nativeSaved = false;
        accepted = true;
        settleAcceptance(exchange);
        chatVersion++;
        activeTurn = liveTurn = current.turn = createLiveTurn(conversationId, text, exchange.attachments, turnId);
        async function checkWorkMode(signal) {
          signal?.throwIfAborted();
          activeTurn.signal.throwIfAborted();
          if (!usesWorkModes) return;
          const saved = await files.getWorkMode(startingLogin.recipient).catch(() => undefined);
          if (current !== connection || startingLogin !== login || current.turn !== activeTurn || closing
            || assignedWorkModeVersion !== workModeVersion || blockedWorkModes.has(startingLogin.recipient) || workMode !== saved) {
            if (current.turn === activeTurn) retire(current);
            throw Error('Der Arbeitsmodus wurde geändert oder konnte nicht geprüft werden.');
          }
          signal?.throwIfAborted();
          activeTurn.signal.throwIfAborted();
        }
        if (current !== connection) return respond(409, {error: 'Der Quellenzugriff wurde widerrufen.'});
        const steeringUnavailable = {error: 'Dieser Auftrag nimmt keine Hinweise mehr an.'};
        current.steer = (id, text) => {
          const previous = activeTurn.steering(id);
          if (previous && previous.text !== text) return {error: 'Diese Hinweis-ID gehört zu einem anderen Text.'};
          if (steeringRequest?.id === id) return steeringRequest.text === text ? steeringRequest.result
            : {error: 'Diese Hinweis-ID gehört zu einem anderen Text.'};
          if (previous?.status === 'accepted') return {ok: true};
          if (previous) return {error: 'Der Eingang dieses Hinweises konnte nicht bestätigt werden.'};
          if (steeringRequest || !activeTurn.steerable) return steeringUnavailable;
          const result = sendSteering(id, text).finally(() => { steeringRequest = undefined; });
          steeringRequest = {id, text, result};
          return result;
        };
        async function sendSteering(id, text) {
          const entry = {id, text, status: 'pending'};
          const remember = record => writeTurnUpdate(() => { activeTurn.recordSteering(id, record); });
          try {
            await checkWorkMode(activeTurn.signal);
            const allowed = navigation ? await checkAccess(current) : await checkArchive().then(() => true, () => false);
            if (!allowed || current !== connection || !activeTurn.steerable) return steeringUnavailable;
            await remember(entry);
            try {
              await checkWorkMode(activeTurn.signal);
              await activeTurn.steer(entry);
            } catch (error) {
              await remember(error.steeringUncertain ? {...entry, status: 'uncertain'} : undefined);
              return {error: error.steeringUncertain ? 'Der Eingang dieses Hinweises konnte nicht bestätigt werden.'
                : 'Dieser Auftrag konnte den Hinweis nicht annehmen.'};
            }
            await remember({...entry, status: 'accepted'});
            return {ok: true};
          } catch {
            if (current === connection && activeTurn.steerable) activeTurn.stop();
            return {error: 'Der Hinweis konnte nicht sicher gespeichert oder gesendet werden.'};
          }
        }
        if (keep && attached.length) {
          for (const file of attached) {
            const effect = {id: randomUUID(), kind: 'context', lessonId: contextLessonId, title: file.name};
            await recordEffect({...effect, status: 'pending'});
            if (current !== connection || liveTurn.signal.aborted || (navigation && !await checkAccess(current))) {
              return respond(409, {error: 'Der Quellenzugriff wurde widerrufen.'});
            }
            await files.saveContext(contextLessonId, file);
            await recordEffect({...effect, status: 'confirmed'});
            if (navigation && current === connection) trackContext(contextLessonId, [file.id]);
          }
        }
        const reportProgress = text => {
          if (current === connection) { progress.push(text); liveTurn.report(text); }
        };
        const scopedLessons = lessons.withWorkspace?.(navigation || live ? current.staging : undefined, {recordEffect}) ?? lessons;
        const target = navigation ? bindLesson(scopedLessons, active.id) : scopedLessons;
        async function searchSavedChats(query, ownConversation) {
          if ((!ownConversation && !current.collection) || !await checkAccess(current)) {
            throw Error('Der Zugriff auf gespeicherte Gespräche fehlt.');
          }
          const visible = await visibleCatalog();
          const verified = new Map();
          const result = await chats.searchCollection(query, async (source, message, index) => {
            const dependencies = message.dependencies;
            if (ownConversation
              ? !eligibleRecall(message, {...recallAccess, collection: current.collection})
              : message.recipient !== current.login.recipient || dependencies?.shareable !== true
                || !validCollectionDependencies(dependencies)) return false;
            if (!await verifyRecallSources(dependencies, visible)) return false;
            verified.set(JSON.stringify([source.id, index]), dependencies);
            return true;
          }, ownConversation ? conversationId : undefined);
          await conversationChange;
          if (!await checkAccess(current)) throw Error('Der Quellenzugriff wurde widerrufen.');
          for (const {id, revision, excerpts} of result.matches) {
            if (chats.version(id)?.revision !== revision) throw Error('Eine Gesprächsquelle wurde geändert.');
            if (!ownConversation) trackChatSource(id);
            for (const {index} of excerpts) {
              const dependencies = verified.get(JSON.stringify([id, index]));
              if (!dependencies) throw Error('Die Gesprächsquelle konnte nicht geprüft werden.');
              trackDependencies(dependencies);
            }
          }
          if (!await checkAccess(current)) throw Error('Der Quellenzugriff wurde widerrufen.');
          return result;
        }
        const scopedChats = {
          searchCurrent: query => searchSavedChats(query, true),
          searchCollection: query => searchSavedChats(query, false),
          async search(...args) {
            const before = new Map(chats.list().filter(item => item.legacyLessonId && item.status !== 'trash')
              .map(item => [item.legacyLessonId, item]));
            const result = await chats.search(...args);
            await conversationChange;
            for (const item of result.matches) {
              const source = before.get(item.id);
              if (!source || chats.version(source.id)?.revision !== source.revision || current !== connection) {
                throw Error('Eine Gesprächsquelle wurde geändert.');
              }
              trackChatSource(source.id);
              current.temporaryRights = true;
            }
            if (!await checkAccess(current)) throw Error('Der Quellenzugriff wurde widerrufen.');
            return result;
          },
        };
        const web = searchApproval && personal && navigation && authoring && current.login.chatgpt?.model === searchModel
          ? createSearchTurn({automation, approval: searchApproval, chatgpt: current.login.chatgpt, liveTurn, fetchRequest: oauth?.fetchRequest,
            checkAccess: () => checkAccess(current)}) : undefined;
        const reopened = new Map();
        const resultUnavailable = 'Dieses Materialergebnis ist im aktuellen Auftrag nicht zur Weiterbearbeitung verfügbar.';
        function resultTurnActive(signal, version) {
          return !signal.aborted && current === connection && current.turn === activeTurn
            && startingLogin === login && version === accessVersion && !closing
            && !collectionChange && !contextRemoval && !conversationChange;
        }
        async function verifyResultTurn(signal, version) {
          signal.throwIfAborted();
          if (!resultTurnActive(signal, version) || !await checkAccess(current) || !resultTurnActive(signal, version)) {
            throw Error('Der Quellenzugriff wurde widerrufen.');
          }
        }
        function privateResultCandidates() {
          const saved = chats.get(conversationId);
          if (!['active', 'archived'].includes(saved?.status)) return [];
          return saved.messages.reverse().flatMap(message => {
            if (message.recipient !== startingLogin.recipient || !['completed', 'interrupted'].includes(message.status)
              || !Array.isArray(message.artifacts)) return [];
            return message.artifacts.filter(artifact => artifact.kind !== 'link' && artifact.files?.length
              && typeof artifact.id === 'string' && uuid.test(artifact.id)).map(artifact =>
              ({artifact, dependencies: resultDependencies(artifact, message.dependencies), destination: message.destination}));
          });
        }
        function mayReopen({dependencies, destination}) {
          if (dependencies?.shareable !== true || !validCollectionDependencies(dependencies)) return false;
          if (current.collection) return true;
          if (dependencies.collection || dependencies.conversations.length) return false;
          return !personal || ((destination ?? undefined) === current.scope
            && dependencies.contexts.every(([id, ids]) => !ids.length || id === current.scope)
            && dependencies.materials.every(([id]) => id === current.scope));
        }
        async function listResults(cancellation, {query = '', after} = {}) {
          const signal = AbortSignal.any([cancellation, activeTurn.signal]);
          const version = accessVersion;
          await verifyResultTurn(signal, version);
          const titleKey = text => text.normalize('NFC').toLowerCase();
          const needle = titleKey(query.trim());
          const candidates = privateResultCandidates().filter(candidate =>
            (!needle || (typeof candidate.artifact.title === 'string'
              && titleKey(candidate.artifact.title).includes(needle))) && mayReopen(candidate));
          async function copyIsAvailable({artifact, dependencies}) {
            try {
              await verifyResultSources(conversationId, startingLogin, dependencies);
              await materialResults.checkWorkingCopy(conversationId, artifact, signal);
              await verifyResultSources(conversationId, startingLogin, dependencies);
              return true;
            } catch {
              if (!resultTurnActive(signal, version)) throw Error('Der Quellenzugriff wurde widerrufen.');
              return false;
            }
          }
          let start = 0;
          if (after !== undefined) {
            const index = candidates.findIndex(({artifact}) => artifact.id === after);
            if (index < 0 || !await copyIsAvailable(candidates[index])) throw Error(resultUnavailable);
            start = index + 1;
          }
          const results = [];
          for (let index = start; index < candidates.length; index++) {
            const candidate = candidates[index];
            if (!await copyIsAvailable(candidate)) continue;
            results.push(candidate);
            if (results.length === 20) break;
          }
          for (const {dependencies} of results) trackDependencies(dependencies);
          await verifyResultTurn(signal, version);
          return results.map(({artifact: {id, title, kind}}) => ({id, title, kind}));
        }
        async function reopenResult(id, cancellation) {
          const signal = AbortSignal.any([cancellation, activeTurn.signal]);
          const version = accessVersion;
          await verifyResultTurn(signal, version);
          const candidate = privateResultCandidates().find(({artifact}) => artifact.id === id);
          if (!candidate || !mayReopen(candidate)) throw Error(resultUnavailable);
          const {artifact, dependencies} = candidate;
          try {
            await verifyResultSources(conversationId, startingLogin, dependencies);
          } catch {
            throw Error(resultUnavailable);
          }
          trackDependencies(dependencies);
          await verifyResultTurn(signal, version);
          const result = await materialResults.workingCopy(conversationId, artifact, current.agent.workspace, signal);
          try {
            await verifyResultSources(conversationId, startingLogin, dependencies);
            await verifyResultTurn(signal, version);
          } catch (error) {
            // An untrusted runtime may already have seen the scratch path.
            retire(current);
            throw error;
          }
          reopened.set(id, candidate);
          return result;
        }
        const contextFiles = {
          workMode, checkWorkMode,
          async readReopenedProof(args, cancellation) {
            const candidate = [...reopened.values()].find(item => item.artifact.proofs?.id === args.proofId);
            if (!candidate) return;
            const signal = AbortSignal.any([cancellation, activeTurn.signal]);
            const version = accessVersion;
            await verifyResultTurn(signal, version);
            await verifyResultSources(conversationId, startingLogin, candidate.dependencies);
            const block = await materialResults.readProof(conversationId, candidate.artifact, args, signal);
            await verifyResultSources(conversationId, startingLogin, candidate.dependencies);
            await verifyResultTurn(signal, version);
            return block;
          },
          listResults: materialResults ? listResults : undefined,
          reopenResult: materialResults ? reopenResult : undefined,
          lastCanvasUndo: () => current === connection && startingLogin === login && current.turn === activeTurn
            ? canvasUndo.get(startingLogin.id, conversationId) : undefined,
          offerMaterial: materialResults ? async (request, cancellation) => {
            if ((exchange.artifacts?.length ?? 0) >= 5) throw Error('Pro Auftrag sind bis zu fünf Materialergebnisse möglich.');
            const {revisionOf} = request;
            if (revisionOf !== undefined && !reopened.has(revisionOf)) {
              throw Error('Öffne die Ausgangsfassung zuerst in diesem Auftrag.');
            }
            const signal = AbortSignal.any([cancellation, activeTurn.signal]);
            const version = accessVersion;
            await verifyResultTurn(signal, version);
            const artifact = await materialResults.offer(conversationId, request, signal, effects);
            let writing = false;
            try {
              await verifyResultTurn(signal, version);
              const rights = current.rightsVersion;
              await writeTurnUpdate(() => {
                if (!resultTurnActive(signal, version) || rights !== current.rightsVersion
                    || exchange.status !== 'running' || (exchange.artifacts?.length ?? 0) >= 5) return false;
                const dependencies = sourceDependencies(current);
                const saved = {...artifact, ...(revisionOf !== undefined && {revisionOf}), dependencies};
                writing = true;
                return {artifacts: [...(exchange.artifacts ?? []), saved], dependencies};
              });
              if (!writing) throw Error('Das Materialergebnis konnte im laufenden Auftrag nicht gesichert werden.');
              await verifyResultTurn(signal, version);
              return artifact;
            } catch (error) {
              // If the writer lost its acknowledgement, confirm the record
              // before removing potentially referenced material.
              const persisted = writing && (await files.readConversations([conversationId]).catch(() => []))[0]?.[1];
              if (!writing || (persisted && !persisted.messages?.some(message => message.artifacts?.some(item => item.id === artifact.id)))) {
                await materialResults.discard(conversationId, artifact).catch(() => {});
              }
              throw error;
            }
          } : undefined,
          searchWeb: web?.search,
          generatedMedia: media ? path => generatedMediaFile(current, path) : undefined,
          media: media && navigation && authoring ? createMediaTurn({automation, media, liveTurn, workspace: current.agent.workspace,
            prior: conversation.messages.filter(item => item.recipient === startingLogin.recipient).flatMap(item => item.effects ?? []),
            staging: current.staging, previews: current.previews, recordEffect, checkAccess: () => checkAccess(current)}) : undefined,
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
          attached, uploadIds: new Set(uploads.map(file => file.id)), liveTurn, personal, recordEffect, collection: current.collection, worksheetHistory: current.worksheetHistory,
          accountSession: live,
          async trackMaterial(id, path, proof) {
            const observed = current.materials.get(id);
            if (observed) return trackMaterialVersion(id, observed.archivePath, path, proof);
            // Confirmed write targets can be observed without gaining read rights.
            const lesson = current.visible?.get(id) ?? (await visibleCatalog()).get(id);
            if (!lesson) throw Error('Die Materialquelle ist nicht mehr sichtbar.');
            trackMaterialVersion(id, resolveLessonMaterialBasis(lesson).archivePath, path, proof);
          },
          renameMaterial: (id, basis, previous, name, rename) => renameMaterial(current, id, basis, previous, name, rename),
          trackCatalog: trackLesson,
          authorizeSource(id, {collection = false} = {}) {
            if (collection && !current.collection) throw Error('Die Sammlungsfreigabe fehlt.');
            if (!collection) current.temporaryRights = true;
            trackLesson(id);
          },
          restrictNativeHistory() { current.nativeRestricted = true; },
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
        const provider = authoring ? await createKitAuthoring({kit: lessons.kit, workspace: current.staging, sourceWorkspace: navigation ? current.agent.workspace : undefined, lessons: target,
          worksheetHistory: current.worksheetHistory, navigation, trackMaterial: contextFiles.trackMaterial, allowPrivateDraft: Boolean(materialResults)}) : undefined;
        const author = navigation ? withStudioTools(provider, target, scopedChats, current.agent.workspace, lab?.page, contextFiles) : provider;
        const earlier = navigation || !active.ready ? undefined : await lessons.previousMaterial();
        const activeContext = personal && active.ready ? {id: active.id, title: active.title, ready: true} : active;
        const context = {active: activeContext, collection: current.collection, workMode, earlier, ...(recalled.length ? {recall: recalled} : {})};
        const log = startLog(record, {model: current.login.chatgpt?.model ?? 'fixture', lessonId: active.id,
          test: ['archive', 'worksheet', 'revision', 'context'].includes(test) ? test : 'interactive'});
        let result;
        try {
          result = action === 'external-check'
          ? {text: 'Externe Gegenprobe archiviert und platziert.', applied: await scopedLessons.place({
            external,
            progress: text => progress.push(text),
          })}
          : await current.agent.turn({
            conversationId, text, log, liveTurn, attachments: inputs, context, author, progress: reportProgress,
            place: (revision, signal) => scopedLessons.place({revision, signal, progress: reportProgress}),
          });
        } catch (error) {
          if (current === connection) throw error;
        } finally {
          await stopSteering();
          if (current === connection) await log.finish(author, result, active.id).catch(() => { logWarning = 'Laufprotokoll konnte nicht gespeichert werden.'; });
        }
        if (current !== connection || (navigation && !await checkAccess(current))) {
          return respond(409, {error: 'Der Quellenzugriff wurde widerrufen.'});
        }
        const destination = active.id;
        const sources = [...(author?.sources?.values() ?? [])];
        const references = [...(author?.references ?? []), ...await installedReferences(lessons, result.applied)];
        const unique = [...new Map(references.map(reference => [
          JSON.stringify([reference.kind, reference.lessonId, reference.path ?? reference.clipId]), reference,
        ])).values()];
        await turnWritten;
        if (current !== connection || (navigation && !await checkAccess(current))) {
          return respond(409, {error: 'Der Quellenzugriff wurde widerrufen.'});
        }
        const interrupted = Boolean(result.interrupted || liveTurn.signal.aborted);
        const completed = {...exchange, ...steeringFields(), answer: [result.text, result.applied?.statusNote, logWarning].filter(Boolean).join('\n'),
          ...(web?.sources.size && !interrupted ? {webSources: [...web.sources.values()]} : {}),
          sources, references: unique, progress, interrupted, status: interrupted ? 'interrupted' : 'completed',
          effects: [...effects.values()].map(effect => effect.status === 'pending' ? {...effect, status: 'uncertain'} : effect),
          dependencies: sourceDependencies(current)};
        if (current.native && !current.nativeRestricted && completeExchange(completed)
          && validCollectionDependencies(completed.dependencies) && completed.dependencies.shareable
          && uuid.test(current.agent.persistentThreadId)) {
          completed.nativeThread = {id: current.agent.persistentThreadId, generation: current.native.generation,
            binding: current.native.binding};
        }
        await chats.putTurn(conversationId, completed);
        current.nativeSaved = Boolean(completed.nativeThread);
        if (completed.nativeThread) await nativeHistory.prune(conversationId, current.native.generation).catch(() => {});
        exchange = completed;
        if (current !== connection) return respond(409, {error: 'Der Quellenzugriff wurde widerrufen.'});
        try {
          if (record) await writeFile(join(record, 'turn-' + ++run + '.json'), JSON.stringify({...result, progress, destination,
            conversationId, turnId, sources, toolCalls: author?.toolCalls.map(call => ['browser', 'import_package'].includes(call.name) ? {...call, args: {}} : call)}, null, 2));
        } catch {
          progress.push('Prüfprotokoll konnte nicht geschrieben werden.');
        }
        if (current !== connection) return respond(409, {error: 'Der Quellenzugriff wurde widerrufen.'});
        return respond(200, turnResponse(conversationId, exchange, chatVersion + 1));
      } finally {
        clearInterval(watch);
        try {
          if (accepted && exchange.status === 'running') {
            await stopSteering();
            await turnWritten.catch(() => {});
            const interrupted = {...exchange, ...steeringFields(), status: 'interrupted', interrupted: true,
              effects: [...effects.values()].map(effect => effect.status === 'pending' ? {...effect, status: 'uncertain'} : effect)};
            await chats.putTurn(conversationId, interrupted);
            exchange = interrupted;
          }
        } finally {
          if (current) {
            current.turn = undefined;
            if (current.temporaryRights || current.unverifiableAttachments || current.agent.stopped

              || !completeExchange(exchange)) retire(current);
            else if (action === 'turn') current.hasHistory = true;
          }
          liveTurn = undefined;
          settle();
          turnSettled = undefined;
          turnReservation = undefined;
          settleAcceptance();
          chatVersion++;
          busy = false;
        }
        if (response) json(response.status, response.data);
      }

    } catch (error) {
      const status = session?.status();
      if (!res.headersSent && status?.phase === 'error' && !login && status.detail) return json(409, {error: status.detail});
      if (!res.headersSent && error.message === chatgptRenewalUnavailable) return json(503, {error: chatgptRenewalUnavailable});
      if (!personal) console.error(error.message.slice(0, 1000));
      if (!res.headersSent) json(500, {error: live && !personal
        ? 'Der Live-Auftrag konnte nicht bestätigt werden. ' + error.message.slice(0, 200)
        : 'Der Auftrag konnte nicht bestätigt werden. Prüfe den Canvas vor einem erneuten Versuch.'});
      else res.end();
    }
  }

  return {
    handle, serveMaterial,
    // A restore or reimport can finish between two catalogue reads. Revoke
    // at the archive commit as well, including an in-flight read whose
    // individual path has not reached trackMaterial yet.
    sourcesRemoved(ids, path) {
      accessVersion++;
      const dependencies = artifactAction?.dependencies;
      if (dependencies && (dependencies.contexts.some(([id]) => !path && ids.includes(id))
        || dependencies.materials.some(([id, source]) => ids.includes(id) && (!path || source.paths.includes(path))))) {
        artifactAction.controller.abort();
      }
      const current = connection;
      if (!current) return;
      const affected = ids.some(id => {
        const observed = current.materials.get(id);
        const inFlight = busy && (current.collection || !personal || current.sources.has(id));
        if (!path) return current.sources.has(id) || Boolean(observed) || inFlight;
        return observed?.paths.has(path) || inFlight;
      });
      if (affected) {
        current.nativeSaved = false;
        retire(current);
      }
    },
    get busy() { return busy || ['verifying', 'disconnecting'].includes(session?.status().phase); },
    acceptLogin: params => !closing && session?.accept(params),
    async startFixture(modelEndpoint) {
      retire(connection);
      endAutomation();
      login = {modelEndpoint, recipient: digest(['fixture', modelEndpoint]), id: randomUUID()};
      chatVersion++;
    },
    async close() {
      closing = true;
      clearBrowserPreview();
      endAutomation();
      artifactAction?.controller.abort();
      retire(connection);
      login = undefined;
      await Promise.all([turnSettled, artifactAction?.done, contextRemoval, collectionChange, workModeChange, conversationChange, runtimeOpening, ...retired.keys(), session?.close()]);
    },
  };
}
