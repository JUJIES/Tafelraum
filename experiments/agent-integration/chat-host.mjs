import {openNativeMemory} from './native-memory.mjs';
import {createHash, randomUUID} from 'node:crypto';
import {mkdir, mkdtemp, readdir, realpath, rm, writeFile} from 'node:fs/promises';
import {dirname, join} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {startTurnDiagnostics} from './turn-diagnostics.mjs';
import {diagnosticRelease, lessonChatPrefix, serverModule} from './host-layout.mjs';
import {connectAppServer, defaultModel, nativeToolVersion, openCodexAccount, openIsolatedThread} from './app-server.mjs';
import {readJson} from './read-json.mjs';
import {createCodexSession} from './codex-session.mjs';
import {openNativeHistory} from './native-history.mjs';
import {startLog} from './run-log.mjs';
import {createConversations} from './lesson-chats.mjs';
import {bindLesson, withStudioTools} from './studio.mjs';
import {createKitAuthoring} from './kit-authoring.mjs';
import {openLessonFiles, attachment, attachmentInput, workModes} from './lesson-files.mjs';
import {createCanvasUndo} from './canvas-undo.mjs';
import {createLiveTurn} from './live-turn.mjs';
import {createAutomationGrants} from './automation-grants.mjs';
import {websiteStore} from './website-store.mjs';
import {connectedApps, createWebBrowser} from './web-browser.mjs';
import {createSearchTurn} from './search-turn.mjs';
import {createMediaTurn, generatedMediaFile, previewMedia} from './media-tools.mjs';
import {checkedInputReferences, installedReferences, resolveInputReferences, resolveReference} from './lesson-references.mjs';
import {createMaterialResults, materialAdoption, projectMaterialResult, recordMaterialAdoption, recoverableMaterial} from './material-results.mjs';
import {
  completeExchange, eligibleCheckpoint, eligibleRecall, proofVersion, recalledQuestion, selectAutomaticRecall, validCollectionDependencies,
} from './automatic-recall.mjs';

import {archiveMaterialPath, bindMaterialDirectory} from './workspace-material.mjs';

const {resolveLessonMaterialBasis} = await import(serverModule('archive-material-paths.mjs'));
const {teachingCatalog} = await import(serverModule('teaching-agent-protocol.mjs'));

export {lessonChatPrefix};
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

function turnResponse(conversationId, exchange, chatVersion) {
  return {conversationId, turnId: exchange.turnId, status: exchange.status, destination: exchange.destination,
    text: exchange.answer,
    interrupted: exchange.status === 'interrupted', chatVersion};
}

function sourceDependencies(current) {
  return {
    contexts: [...current.sources].map(([id, known]) => [id, [...known]]),
    materials: [...current.materials].map(([id, {archivePath, paths, revocations}]) =>
      [id, {archivePath, paths: [...paths], revocations: [...revocations]}]),
    conversations: [...current.chatSources],
    collection: Boolean(current.usedCollection),
    shareable: !current.temporaryRights,
    ...(current.chatAttachments && {chatAttachments: true}),
  };
}

// Within a lesson each path must refer to one archive location and one
// generation, including the original generation without a revocation token.
function mergeMaterialPath(materials, id, archivePath, path, token) {
  const material = materials.get(id) ?? {archivePath, paths: new Set(), revocations: new Map()};
  if (material.archivePath !== archivePath) return false;
  if (material.paths.has(path)) return material.revocations.get(path) === token;
  material.paths.add(path);
  if (token) material.revocations.set(path, token);
  materials.set(id, material);
  return true;
}

// Plan cleanup without touching the stored files. Interrupted turns and
// partial batches keep their recoverable media even after a normal reply.
function planTurnArtifacts({artifacts, effects, interrupted}) {
  if (interrupted || !artifacts?.some(item => item.recovery)) return {artifacts, discard: []};
  if (artifacts.length === 1 && !effects.some(effect => effect.kind === 'import')) {
    const {recovery, ...standalone} = artifacts[0];
    return {artifacts: [standalone], discard: []};
  }
  const confirmed = new Map();
  for (const effect of effects) {
    if (!effect.batchId || effect.status !== 'confirmed') continue;
    confirmed.set(effect.batchId, (confirmed.get(effect.batchId) ?? 0) + 1);
  }
  const partial = new Set(effects.filter(effect => effect.batchId
    && (confirmed.get(effect.batchId) ?? 0) < effect.count).map(effect => effect.id));
  const keep = [], discard = [];
  for (const item of artifacts) {
    if (item.recovery && !partial.has(item.mediaEffectId)) discard.push(item);
    else keep.push(item);
  }
  return {artifacts: keep, discard};
}

function resultDependencies(artifact, savedDependencies) {
  return Object.hasOwn(artifact, 'dependencies') ? artifact.dependencies : savedDependencies;
}

const {materialRevocations, mediaByteResponse} = await import(serverModule('archive-server.mjs'));

export async function createLessonChatHost({
  previewOrigin, archive, home, workspace, binary, lessons, live, navigation, authoring,
  record, lab, external, initialLesson = false, personal = false, persistentAccountDir, openAccount, openAgent = connectAppServer, prepareRuntime, media, searchApproval, captureCanvas,
}) {
  const searchAvailable = Boolean(searchApproval && personal && navigation && authoring);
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
      // turn. Only a committed checkpoint may be considered for resume.
      const {inFlight, generation} = chats.nativeState(id);
      if (!inFlight) await nativeHistory.prune(id, generation).catch(() => {});
    }
  }
  for (const id of chats.purgedIds()) {
    // The durable tombstone survives a failed or interrupted file cleanup.
    await materialResults?.purge(id).catch(() => {});
    await nativeHistory?.prune(id).catch(() => {});
  }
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
  async function fetchArchiveRoute(route, revision) {
    const origin = lessons.kit.appUrl;
    if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(origin)) throw Error('Unerwartete Archivverbindung.');
    const response = await fetch(origin + route, {
      headers: {'X-Tafelraum-Agent': '1', ...(revision && {'If-None-Match': revision})},
      redirect: 'error', signal: AbortSignal.timeout(5000),
    });
    if (revision && response.status === 304 && response.headers.get('etag') === revision) return response;
    if (!response.ok) throw Error('Der Archivstand konnte nicht geprüft werden.');
    return response;
  }

  async function readArchiveRoute(route) {
    return (await fetchArchiveRoute(route)).json();
  }

  // At most one teaching projection for this login. Recheck the archive
  // identity and current bytes on every call, including after context reads.
  const projections = new WeakMap();
  async function visibleCatalog() {
    await checkArchive();
    const status = await readArchiveRoute('/api/archive/status');
    if (!status.available || status.archiveRoot !== archive) throw Error('Unerwartetes Archiv.');
    const account = login;
    const previous = projections.get(account);
    const response = await fetchArchiveRoute('/api/archive', previous?.revision);
    const visible = response.status === 304 ? previous.visible
      : new Map(teachingCatalog(await response.json()).lessons.map(lesson => [lesson.id, lesson]));
    await checkArchive();
    const revision = response.headers.get('etag');
    if (account && account === login && revision && response.status === 200) {
      projections.set(account, {revision, visible});
    }
    return visible;
  }

  async function listedMaterialPaths(id, archivePath) {
    const listing = await readArchiveRoute('/api/archive/lessons/' + encodeURIComponent(id) + '/materials?readOnly=1');
    if (listing.lessonId !== id || listing.basis?.archivePath !== archivePath) throw Error('Die Materialbasis wurde gewechselt.');
    return new Set(listing.materials.map(item => item.path));
  }

  async function checkMaterials(observed, visible, revoked) {
    const groups = new Map();
    for (const [id, {archivePath, paths, revocations = []}] of observed) {
      const lesson = visible.get(id);
      if (!lesson || resolveLessonMaterialBasis(lesson).archivePath !== archivePath) {
        throw Error('Eine Materialquelle ist nicht mehr sichtbar.');
      }
      const group = groups.get(archivePath) ?? {id, paths: new Set()};
      const authorized = new Map(revocations);
      for (const path of paths) {
        if (revoked.get(archiveMaterialPath(archivePath, path)) !== authorized.get(path)) {
          throw Error('Eine frühere Materialquelle wurde entfernt.');
        }
        group.paths.add(path);
      }
      groups.set(archivePath, group);
    }
    await Promise.all([...groups].map(async ([archivePath, {id, paths}]) => {
      const available = await listedMaterialPaths(id, archivePath);
      if ([...paths].some(path => !available.has(path))) throw Error('Ein verwendetes Material wurde entfernt.');
    }));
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

  function invalidateAccess() {
    accessVersion++;
    connection?.suggestion?.controller.abort();
  }

  // Share the same authorization between sample dispatch and the visible placeholder.
  // Only the local receipt ID may leave the host, including on incremental polls.
  function suggestionFor(conversationId) {
    const source = connection?.suggestion;
    if (source && connection.login === login && !busy && !closing && !source.controller.signal.aborted
        && source.version === accessVersion && source.mode === workModeVersion
        && connection.conversationId === conversationId && chats.selectedId === conversationId
        && chats.version(conversationId)?.status === 'active') return source;
  }

  function retire(current) {
    if (!current || current !== connection) return;
    current.suggestion?.controller.abort();
    connection = undefined;
    // Revoke an active worker synchronously. An idle thread can unload without signing out.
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
      await checkArchive();
      await checkChatSources(conversations);
      const revoked = materials.length ? await materialRevocations(archiveRoot) : new Map();
      await Promise.all([checkContextSources(contexts, visible), checkMaterials(materials, visible, revoked)]);
      await checkArchive();
      return true;
    } catch { return false; }
  }

  // The host cannot revoke a native capability in a running Codex thread.
  function stopNativeCapability(kind) {
    if (kind === 'search' ? !connection?.nativeSearch : !(connection?.imageApproval && connection.imageInput)) return;
    connection.suggestion?.controller.abort();
    if (connection.turn) connection.turn.stop();
    else retire(connection);
  }

  async function checkAccess(current) {
    return Boolean(await verifyConnectionSources(current));
  }

  // Return only this read's verified settings. Failed source checks still
  // retire the connection. No authorization is reused across requests.
  async function verifyConnectionSources(current, snapshot, includeMode = false) {
    while (current === connection && current.login === login && !closing) {
      const version = current.rightsVersion;
      try {
        const {contexts, materials, conversations} = sourceDependencies(current);
        const visible = snapshot ?? await visibleCatalog();
        snapshot = undefined;
        const revoked = await materialRevocations(archiveRoot);
        const [settings] = await Promise.all([
          verifySettings(current.login, includeMode), checkContextSources(contexts, visible), checkChatSources(conversations),
          checkMaterials(materials, visible, revoked),
        ]);
        await checkArchive();
        if (current !== connection || current.login !== login || closing) return false;
        if (version !== current.rightsVersion) continue;
        if (settings.granted !== current.collection) throw Error('Die Sammlungsfreigabe wurde geändert.');
        if (!personal) {
          // Offline experiments already treat the visible archive as their source scope.
          for (const id of visible.keys()) {
            if (current.sources.has(id)) continue;
            current.sources.set(id, new Set());
            current.rightsVersion++;
          }
        }
        current.materialRevocations = revoked;
        current.visible = visible;
        return settings;
      } catch {
        if (version !== current.rightsVersion) continue;
        current.nativeSaved = false;
        retire(current);
        return false;
      }
    }
    return false;
  }

  async function connectAgent(conversationId, durable) {
    const account = login;
    const collection = await collectionGranted(account);
    if (closing || !account || account !== login || contextRemoval || collectionChange) {
      throw Error('Der Stundenchat ist nicht verbunden.');
    }
    const directImages = () => {
      const grant = automation?.status().media;
      return Boolean(grant?.enabled && !grant.needsDecision);
    };
    const directSearch = () => searchAvailable && automation?.allowsSearch() === true;
    if (connection?.imageApproval !== directImages() || connection?.nativeSearch !== directSearch() || connection?.agent?.stopped || connection?.collection !== collection
      || connection?.conversationId !== conversationId || connection?.login !== account
      || connection?.durable !== durable) retire(connection);
    if (connection && navigation) await checkAccess(connection);
    // One authenticated process serves successive, separately sandboxed threads.
    // Wait until the last thread is unloaded before reopening its snapshot.
    if (account.chatgpt?.rpc) await Promise.all(retired.keys());
    if (closing || account !== login || contextRemoval || collectionChange) throw Error('Der Stundenchat wurde getrennt.');
    if (!connection) {
      const nativeSearch = directSearch();
      const current = {
        imageInput: Boolean(navigation && authoring && session?.status().models?.some(item =>
          item.slug === account.chatgpt?.model && item.imageInput)),
        audioInput: Boolean(navigation && authoring && session?.status().models?.some(item =>
          item.slug === account.chatgpt?.model && item.audioInput)),
        conversationId, login: account, collection, durable, nativeSearch, imageApproval: directImages(), sources: new Map(),
        chatSources: new Set(), materialRevocations: new Map(),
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
          runtimeHome = account.chatgpt ? undefined : join(current.directory, 'codex');
          await Promise.all([scratch, current.staging, runtimeHome].filter(Boolean).map(path => mkdir(path, {mode: 0o700})));
        }
        if (current !== connection) throw Error('Der Stundenchat wurde getrennt.');
        const options = {
          binary, home: runtimeHome, workspace: scratch, kit: lessons.kit, authoring, navigation, personal,
          canvasCapture: Boolean(captureCanvas), labCanvas: Boolean(lab?.page),
          imageApproval: current.imageApproval, imageInput: current.imageInput, audioInput: current.audioInput,
          mediaEnabled: Boolean(media && navigation && authoring),
          browserEnabled: Boolean(current.login.browser), searchEnabled: searchAvailable, nativeSearch,
          chatgpt: current.login.chatgpt, modelEndpoint: current.login.modelEndpoint,
          checkAccess: navigation ? () => checkAccess(current)
            : live ? () => current === connection && current.login === login && !closing : undefined,
        };
        if (durable) {
          if (account.memory?.enabled) {
            await account.memory.purge(chats.purgedIds());
            options.learn = true;
          }
          const binding = digest(['tafelraum/codex-thread/v1', account.recipient, account.chatgpt?.model,
            lessons.kit.revision, nativeToolVersion(options), ...(account.memory?.epoch ? [account.memory.epoch] : [])]);
          const [[, persisted] = []] = await files.readConversations([conversationId]);
          const last = persisted?.messages?.at(-1);
          const checkpoint = last?.nativeThread;
          if (checkpoint?.binding === binding && uuid.test(checkpoint.id)
            && (!options.learn || account.memory.owns(conversationId, checkpoint.id))
            && eligibleCheckpoint(last, {collection, recipient: account.recipient})
            && await verifyRecallSources(last.dependencies, await visibleCatalog())) {
            try {
              const native = await nativeHistory.open(conversationId, checkpoint.generation);
              current.agent = await openAgent({...options, home: native.home, persistent: true,
                resumeThread: checkpoint.id});
              for (const [id, ids] of last.dependencies.contexts) current.sources.set(id, new Set(ids));
              for (const [id, {archivePath, paths, revocations}] of last.dependencies.materials) {
                current.materials.set(id, {archivePath, paths: new Set(paths), revocations: new Map(revocations)});
              }
              current.chatSources = new Set(last.dependencies.conversations);
              current.native = {...native, binding};
              current.usedCollection = last.dependencies.collection;
              current.chatAttachments = last.dependencies.chatAttachments === true;
              current.resumedNative = current.hasHistory = current.nativeSaved = true;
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
        if (options.learn && current.agent) await account.memory.track(conversationId, current.agent.persistentThreadId);
        if (!current.agent && current === connection) current.agent = await openAgent({...options, learn: false});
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
    const sessionOptions = {
      preferredModel: defaultModel,
      onExpired: stopChatgptLogin,
      connect: async ({recipient, ...grant}) => {
        if (closing) throw Error('Die Vorschau wird beendet.');
        endAutomation();
        grant.openIsolated = signal => openIsolatedThread(grant, signal);
        await Promise.all([login?.browser?.close(), files.closeProfileReader()]);
        const memory = nativeHistory && persistentAccountDir && grant.rpc.profile
          ? await openNativeMemory(grant.rpc, recipient) : undefined;
        await memory?.purge(chats.purgedIds()).catch(() => {}); // Retry before learning.
        login = {chatgpt: grant, memory, recipient, id: randomUUID(),
          browser: personal && navigation && authoring && recipient ? createWebBrowser(undefined,
            persistentAccountDir && searchApproval?.website
              ? websiteStore(dirname(persistentAccountDir), recipient, searchApproval) : undefined) : undefined};
        if (personal && navigation && authoring && recipient && media && searchApproval) {
          automationLifetime = new AbortController();
          const {signal} = automationLifetime;
          automation = createAutomationGrants({approval: searchApproval, connectionId: login.id, signal,
            onMediaUncertain: () => stopNativeCapability('media')});
          const remove = searchApproval.onMediaRevoke?.(() => {
            automation?.revoke('media');
            stopNativeCapability('media');
            chatVersion++;
          });
          if (remove) signal.addEventListener('abort', remove, {once: true});
        }
        chatVersion++;
      },
    };
    session = createCodexSession({...sessionOptions, persistentAccountDir,
      async openAccount(options) {
        if (prepareRuntime) {
          runtimeOpening ??= prepareRuntime();
          try {
            ({lessons, binary} = await runtimeOpening);
            prepareRuntime = undefined;
          } finally { runtimeOpening = undefined; }
        }
        // A disconnected session may need one final profile open to clear its keychain grant.
        return openAccount ? openAccount(options) : openCodexAccount({binary, workspace, ...options});
      },
    });
    if (persistentAccountDir) await session.restore();
  }

  async function stopChatgptLogin() {
    endAutomation();
    clearBrowserPreview();
    const browserClosed = login?.browser?.close();
    login = undefined;
    artifactAction?.controller.abort();
    retire(connection);
    chatVersion++;
    await Promise.all([browserClosed, turnReservation?.finished, artifactAction?.done, contextRemoval, collectionChange, workModeChange, ...retired.keys()]);
    await files.closeProfileReader();
  }

  function connectionStatus() {
    if (!session) return {phase: login ? 'connected' : 'disconnected'};
    const status = session.status();
    const model = login?.chatgpt?.model;
    const effort = login?.effort ?? status.models?.find(item => item.slug === model)?.defaultEffort;
    return {...status, model, effort, ...(status.phase === 'connected' && {
      searchAvailable, memoryEnabled: login?.memory?.enabled, memoryConfigured: Boolean(login?.memory?.epoch),
    })};
  }

  async function handleLogin({action, req, json}) {
    if (!session) return json(404, {error: 'Die Testvorschau hat keinen ChatGPT-Login.'});
    try {
      if (action === 'logout') return json(200, await session.disconnect(stopChatgptLogin));
      const body = await readJson(req, 2048);
      if (action === 'login-cancel') {
        await session.cancel(body?.attemptId);
        return json(200, {ok: true});
      }
      const device = personal && body?.type === 'chatgptDeviceCode';
      if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length !== (device ? 1 : 0)) {
        return json(400, {error: 'Wähle das Konto im ChatGPT-Anmeldefenster.'});
      }
      if (closing) return json(409, {error: 'Die Vorschau wird beendet.'});
      return json(200, {authorizationUrl: await session.begin(device ? 'chatgptDeviceCode' : 'chatgpt')});
    } catch (error) {
      return json(409, {error: error.message});
    }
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
            if (/^(audio|video)\//.test(asset.headers['content-type'] ?? asset.headers['Content-Type'])) {
              const {status, headers, body} = mediaByteResponse(asset.bytes, req.headers.range);
              res.writeHead(status, {...asset.headers, ...headers, 'content-length': body.length});
              return res.end(body);
            }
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

  async function requestLessons(req) {
    const selected = req.headers['x-tafelraum-teaching-session'];
    if (selected !== undefined && (typeof selected !== 'string' || !uuid.test(selected) || !lessons.forTeacher)) {
      throw Error('Diese Lehreransicht ist nicht mehr verbunden. Öffne die Stunde erneut.');
    }
    return lessons.forTeacher ? lessons.forTeacher(selected) : lessons;
  }

  async function handleArtifact(action, value, previewSignal, req) {
    if (!materialResults) throw Error('Materialergebnisse sind in dieser Vorschau nicht verfügbar.');
    const {conversationId, artifactId, lessonId} = value;
    if (typeof conversationId !== 'string' || !uuid.test(conversationId)
        || typeof artifactId !== 'string' || !uuid.test(artifactId)) throw Error('Unbekanntes Materialergebnis.');
    const account = login;
    const conversation = chats.get(conversationId);
    const exchange = conversation?.messages.find(message => message.artifacts?.some(item => item.id === artifactId)
      || message.uploads?.some(item => item.id === artifactId));
    const group = exchange?.uploads?.some(item => item.id === artifactId) ? 'uploads' : 'artifacts';
    const artifact = exchange?.[group]?.find(item => item.id === artifactId);
    const dependencies = artifact && resultDependencies(artifact, exchange.dependencies);
    if (!account || !artifact || conversation.status === 'trash' || !['completed', 'interrupted'].includes(exchange.status)
      || exchange.recipient !== account.recipient || !dependencies || !validCollectionDependencies(dependencies)) {
      throw Error('Das Materialergebnis ist für diese Verbindung nicht verfügbar.');
    }
    const verifySources = () => verifyResultSources(conversationId, account, dependencies);

    if (action === 'artifact-open') {
      const version = accessVersion;
      await verifySources();
      const snapshot = await materialResults.open(conversationId, artifact, previewOrigin, value.role, value.embedded === true);
      async function allowed() {
        await verifySources();
        return version === accessVersion && !collectionChange && !contextRemoval && !conversationChange;
      }
      if (!await allowed()) throw Error('Der Quellenzugriff wurde geändert.');
      // A second view of this same offer must not invalidate an active media URL.
      const role = value.embedded === true ? 'workspace' : value.role ?? 'worksheet';
      if ([...browserPreviews.values()].some(view => view.artifactId !== artifactId || view.conversationId !== conversationId)) {
        clearBrowserPreview();
      }
      clearTimeout(browserPreviews.get(role)?.timer);
      const timer = setTimeout(() => browserPreviews.delete(role), 10 * 60_000).unref();
      browserPreviews.set(role, {artifactId, conversationId, snapshot, allowed, timer});
      return {path: snapshot.path, ...(value.embedded === true && {defaultViewport: snapshot.defaultViewport})};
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
    const teacher = await requestLessons(req);
    const receipt = materialAdoption(artifact, lessonId);
    const recover = recoverableMaterial(artifact)
      && (value.recoverMaterial === true || (artifact.kind === 'audio' && value.recoverAudio === true))
      && ['uncertain', 'pending'].includes(receipt?.status);
    if (receipt && receipt.status !== 'confirmed' && !recover) {
      await verifySources();
      if (receipt.lessonId !== lessonId) throw Error('Das Ergebnis ist bereits einer anderen Stunde zugeordnet.');
      return {artifact: projectMaterialResult(artifact, true), alreadyArchived: true, chatVersion};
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
        [group]: current[group].map(item => item.id === artifactId ? recordMaterialAdoption(item, adoption) : item)});
      chatVersion++;
    };

    let reserved;
    try {
      const visible = await verifySources();
      const destination = visible.get(lessonId);
      if (!destination) throw Error('Die Zielstunde ist nicht mehr sichtbar.');
      const basis = resolveLessonMaterialBasis(destination);
      if (recover && (receipt.lessonId !== lessonId
        || (receipt.archivePath && receipt.archivePath !== basis.archivePath))) {
        throw Error('Die Materialzuordnung der Zielstunde wurde gewechselt.');
      }
      const verify = async () => {
        signal.throwIfAborted();
        const active = await teacher.context({signal});
        const current = (await verifySources()).get(lessonId);
        if (!active.ready || active.id !== lessonId || !current
          || !isDeepStrictEqual(resolveLessonMaterialBasis(current), basis)) {
          throw Error('Die Zielstunde oder ihre Materialzuordnung wurde gewechselt.');
        }
        signal.throwIfAborted();
      };
      // Deletion and reimport can reuse the same filename for a different file.
      const available = receipt?.status === 'confirmed' && receipt.references?.length
        && (!receipt.archivePath || receipt.archivePath === basis.archivePath)
        ? await listedMaterialPaths(lessonId, basis.archivePath) : undefined;
      await verify();
      const revoked = await materialRevocations(archiveRoot);
      if (available) {
        const observed = new Map(receipt.revocations);
        if (receipt.references.every(({path}) => available.has(path)
          && revoked.get(archiveMaterialPath(basis.archivePath, path)) === observed.get(path))) {
          return {artifact: projectMaterialResult(artifact, true, false, lessonId), alreadyArchived: true, chatVersion};
        }
      }
      const beforeWrite = async () => {
        await verify();
        if (!reserved) {
          const target = {lessonId, ...(recoverableMaterial(artifact) && {archivePath: basis.archivePath})};
          await update({...target, status: 'pending'});
          reserved = target;
        }
      };
      const references = await materialResults.adopt({conversationId, artifact, lessonId, lessons: teacher, signal, verify,
        beforeWrite, recoveryBasis: basis});
      const revocations = references.map(({path}) => [path, revoked.get(archiveMaterialPath(basis.archivePath, path))])
        .filter(([, token]) => token);
      const adoption = {status: 'confirmed', lessonId, references, archivePath: basis.archivePath, revocations};
      await update(adoption);
      return {artifact: projectMaterialResult({...artifact, adoption}, account === login), alreadyArchived: !reserved, chatVersion};
    } catch (error) {
      if (reserved) await update({...reserved, status: 'uncertain'}).catch(() => {});
      // Child process errors include the full command and private paths.
      if (recoverableMaterial(artifact) && error.cmd) {
        throw Error(reserved ? 'Materialimport nicht bestätigt. Prüfe den Materialbestand.'
          : 'Die Zielstunde konnte nicht geprüft werden.', {cause: error});
      }
      throw error;
    } finally {
      artifactAction = undefined;
      busy = false;
      done();
    }
  }

  function abortOnClose(res, controller) {
    const abort = () => controller.abort();
    res.once('close', abort);
    if (res.destroyed) abort();
    return () => res.off('close', abort);
  }

  async function handleSuggestion({req, res, json}) {
    const current = connection;
    const source = current?.suggestion;
    const {conversationId, turnId} = await readJson(req, 1024);
    const valid = () => suggestionFor(conversationId) === source;
    if (!source || source.used || conversationId !== current.conversationId || turnId !== source.turnId
      || !valid()) return json(200, {});
    // One sample per confirmed turn. Never take a prompt or native ID from the renderer.
    source.used = true;
    const detach = abortOnClose(res, source.controller);
    try {
      if (source.controller.signal.aborted) return;
      const text = await current.agent.suggest(source.nativeId, source.controller.signal);
      const allowed = text && valid() && await checkAccess(current) && valid();
      if (!res.destroyed) return json(200, allowed ? {text} : {});
    } catch {
      if (!res.destroyed) return json(200, {});
    } finally {
      detach();
    }
  }

  async function handleArtifactRequest({action, req, res, json}) {
    const account = login;
    const value = await readJson(req, 2048);
    if (account !== login) return json(409, {error: 'Die ChatGPT-Verbindung wurde geändert.'});
    // A removal followed by a restore can complete while a result
    // verifies a different source. Check the epoch at response time.
    const version = accessVersion;
    const unavailable = () => account !== login || closing || version !== accessVersion ||
      collectionChange || contextRemoval || conversationChange || connectionStatus().phase !== 'connected';
    const controller = action === 'artifact-preview' ? new AbortController() : undefined;
    const detach = controller && abortOnClose(res, controller);
    try {
      if (unavailable()) throw Error('Der Quellenzugriff wird geändert.');
      const result = await handleArtifact(action, value, controller?.signal, req);
      if (controller?.signal.aborted) return;
      if (unavailable()) {
        return json(409, {error: 'Der Quellenzugriff wurde geändert.'});
      }
      return json(200, result);
    } catch (error) {
      if (!controller?.signal.aborted) return json(409, {error: error.message});
    } finally {
      detach?.();
    }
  }

  async function handleTurnControl({action, req, json}) {
    // Capture the intended turn before reading the body. A replacement must
    // never receive a late stop, answer or correction.
    const current = connection;
    const running = liveTurn;
    const startLogin = login;
    const value = await readJson(req, 12 * 1024);
    if (action === 'steer') {
      const {conversationId, turnId, clientMessageId, text} = value;
      if (typeof clientMessageId !== 'string' || !uuid.test(clientMessageId) || typeof text !== 'string'
        || text.length > 2000 || !text.trim()) {
        return json(400, {error: 'Gib einen Hinweis mit bis zu 2000 Zeichen ein.'});
      }
      if (!running || current !== connection || current?.turn !== running || startLogin !== login || running !== liveTurn
        || running.signal.aborted || conversationId !== running.conversationId || turnId !== running.id) {
        return json(409, {error: 'Dieser Auftrag nimmt keine Hinweise mehr an.'});
      }
      const result = await running.submitHint(clientMessageId.toLowerCase(), text.trim());
      if (current !== connection || startLogin !== login || running.revoked || closing) {
        return json(409, {error: 'Die ChatGPT-Verbindung oder der Quellenzugriff wurde geändert.'});
      }
      return json(result.error ? 409 : 200, result);
    }
    if (!running || running.revoked || running !== liveTurn || startLogin !== login
      || value.turnId !== running.id || value.conversationId !== running.conversationId) return json(409, {error: 'Dieser Auftrag ist bereits beendet.'});
    if (action === 'interrupt') running.stopByUser();
    else if (!running.answer(value.requestId, value.value)) return json(409, {error: 'Diese Rückfrage ist bereits beantwortet.'});
    return json(200, {ok: true});
  }

  function projectMaterials({uploads, artifacts, dependencies}, owned, lessonId, collection) {
    const project = (item, available) =>
      projectMaterialResult(item, available, artifactAction?.artifactId === item.id, lessonId);
    return {
      ...(owned && Array.isArray(uploads) && {uploads: uploads.map(item => ({...project(item, true), index: item.index}))}),
      ...(Array.isArray(artifacts) && {artifacts: artifacts.map(item => project(item,
        owned && (!resultDependencies(item, dependencies)?.collection || collection)))}),
    };
  }

  function changedMaterials(detail, from, lessonId, disclose, collection) {
    const changed = item => materialAdoption(item, from) !== materialAdoption(item, lessonId);
    return chats.adoptedRows(detail.id).flatMap(row => {
      if (!row.artifacts?.some(changed) && !row.uploads?.some(changed)) return [];
      const owned = disclose && detail.status !== 'trash' && row.recipient === login?.recipient;
      return [{index: row.index, ...projectMaterials(row, owned, lessonId, collection)}];
    });
  }

  function projectMessages(detail, lessonId, disclose, collection) {
    const canPreview = disclose && connection?.conversationId === detail.id;
    return detail.messages.map(({recipient, dependencies, requestHash, artifacts, uploads, textSources, nativeThread, failure, diagnostics, ...message}) => {
      const owned = disclose && detail.status !== 'trash' && recipient === login?.recipient;
      const effects = message.effects?.map(({requestDigest, ...effect}) =>
        effect.status === 'confirmed' && ['media-speech', 'media-image'].includes(effect.kind)
          && !(canPreview && connection.previews.has(effect.id))
          ? {...effect, previewAvailable: false} : effect);
      if (message.status === 'running') return {...message, effects};
      return {...message, effects,
        ...projectMaterials({uploads, artifacts, dependencies}, owned, lessonId, collection),
      };
    });
  }

  async function verifySettings(account, includeMode) {
    if (includeMode && usesWorkModes && account === login && !collectionChange && !workModeChange) {
      const version = workModeVersion;
      const settings = await files.profileSettings(account.recipient).catch(() => undefined);
      if (settings && version === workModeVersion && !workModeChange && !collectionChange) return {...settings, version};
    }
    // A grant read error must still fail a live source check.
    return {granted: await collectionGranted(account)};
  }

  async function readPollSettings(startLogin, verified) {
    const withMode = () => usesWorkModes && startLogin && startLogin === login && connectionStatus().phase === 'connected';
    if (withMode() && !collectionChange && !workModeChange) {
      const settings = verified || await verifySettings(startLogin, true).catch(() => undefined);
      if (settings?.version === workModeVersion && !workModeChange && !collectionChange && withMode()) {
        return {...settings, workModeError: blockedWorkModes.has(startLogin.recipient)};
      }
    }
    // Preserve independent failure handling and the existing write barriers.
    const granted = startLogin === login && !collectionChange && await collectionGranted(startLogin).catch(() => false);
    let workMode;
    let workModeError;
    if (withMode()) {
      try {
        await workModeChange;
        workMode = await files.getWorkMode(startLogin.recipient);
        workModeError = blockedWorkModes.has(startLogin.recipient);
      } catch { workModeError = true; }
    }
    return {granted, workMode, workModeError};
  }

  async function readChatState(url, json, retry = true) {
    const lessonId = url.searchParams.get('lesson') ?? '';
    if (lessonId.length > 200) return json(400, {error: 'Ungültige Stunde.'});
    await checkArchive();
    await contextRemoval;
    const requestedId = url.searchParams.get('conversationId');
    const id = requestedId || chats.selectedId;
    const startLogin = login;
    const stateVersion = chatVersion;
    const permissionVersion = accessVersion;
    const fresh = url.searchParams.get('version') !== String(stateVersion);
    const from = url.searchParams.get('previousLesson');
    const changedLesson = !fresh && from !== null && from !== lessonId;
    let context;
    let visible;
    if ((fresh || changedLesson) && connectionStatus().phase === 'connected' && lessonId) {
      visible = await visibleCatalog().catch(() => undefined);
      if (visible?.has(lessonId)) {
        const listed = await files.listContext(lessonId);
        visible = await visibleCatalog().catch(() => undefined);
        if (visible?.has(lessonId)) context = listed;
      }
    }
    const current = connection;
    const verified = current?.turn && navigation ? await verifyConnectionSources(current, visible, true) : undefined;
    const {granted, workMode, workModeError} = await readPollSettings(startLogin, verified);
    if (workModeError && startLogin === login) connection?.suggestion?.controller.abort();
    // Never stamp an earlier file list with a later revision. Retry once
    // across a concurrent write. Further changes stay visible to the next poll.
    const accessChanged = permissionVersion !== accessVersion || contextRemoval || startLogin !== login;
    if (retry && (stateVersion !== chatVersion || accessChanged)) return readChatState(url, json, false);
    if (accessChanged) return json(409, {error: 'Der Quellenzugriff hat sich erneut geändert. Lade den Chat neu.'});
    const status = connectionStatus();
    const disclose = status.phase === 'connected';
    const collection = Boolean(granted && disclose && !collectionChange);
    const detail = fresh ? chats.get(id) : chats.version(id);
    if (requestedId && !detail) return json(404, {error: 'Dieses Gespräch ist nicht verfügbar.'});
    const messages = fresh && detail ? projectMessages(detail, lessonId, disclose, collection) : undefined;
    const recovery = disclose && !busy && detail?.status !== 'trash' && canvasUndo.get(startLogin?.id, id);
    return json(200, {lessonId, status, busy, chatVersion: stateVersion,
      ...(recovery && recovery.lessonId === lessonId && {undoEffectId: recovery.effectId}), connectionId: login?.id, automation: disclose ? automation?.status() : undefined, collection, bootstrap: needsInitialLesson,
      ...(disclose && {workMode, ...(workModeError && {workModeError})}),
      conversationId: detail?.id, revision: detail?.revision, draftVersion: detail?.draftVersion,
      suggestionTurnId: disclose ? suggestionFor(id)?.turnId : undefined,
      running: disclose ? liveTurn?.snapshot(id) : undefined,
      ...(fresh ? {conversations: chats.list(), skippedLegacy: chats.skippedLegacy,
        messages, draft: detail?.draft} : {}),
      ...((fresh || changedLesson) && disclose && {context}),
      ...(changedLesson && detail && {materialUpdates: changedMaterials(detail, from, lessonId, disclose, collection)})});
  }

  async function handleLessonContext({action, req, json}) {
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
      if (contextRemoval) return json(409, {error: 'Der Stundenkontext wird geändert.'});
      if (action === 'context-read') {
        const version = accessVersion;
        const file = await files.readContext(lesson.id, value.id);
        await resolveVisible(lesson.id);
        if (startLogin !== login) return json(403, {error: 'Verbinde zuerst den Stundenchat.'});
        if (version !== accessVersion || contextRemoval) {
          return json(409, {error: 'Der Stundenkontext wurde geändert. Prüfe die Datei erneut.'});
        }
        return json(200, file);
      }
      if (typeof value.id !== 'string' || !/^[a-f0-9]{64}$/.test(value.id)) return json(400, {error: 'Unbekannte Kontextdatei.'});
      let settled;
      invalidateAccess();
      contextRemoval = new Promise(resolve => { settled = resolve; });
      try {
        if (artifactAction?.dependencies.contexts.some(([id, known]) => id === lesson.id && known.includes(value.id))) {
          artifactAction.controller.abort();
        }
        // A running read may not have registered its file yet. At rest the
        // tracked IDs include both listed and opened context files.
        const observed = connection?.sources.get(lesson.id);
        if (!navigation || (observed && (busy || observed.has(value.id)))) retire(connection);
        await files.removeContext(lesson.id, value.id);
        chatVersion++;
        return json(200, {ok: true});
      } finally {
        settled();
        contextRemoval = undefined;
      }
    } catch (error) { return json(404, {error: error.message}); }
  }

  // The host checks rights again when a tool observes a new source during
  // an asynchronous check. Only grow the tracked set for this connection.
  function createSourceTracker(current) {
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
    function trackMaterial(id, archivePath, path, revoked = current.materialRevocations.get(archiveMaterialPath(archivePath, path))) {
      if (current !== connection) throw Error('Der Quellenzugriff wurde widerrufen.');
      const tracked = current.materials.get(id)?.paths.has(path);
      if (!mergeMaterialPath(current.materials, id, archivePath, path, revoked ?? undefined)) {
        retire(current);
        throw Error('Eine frühere Materialquelle wurde gewechselt.');
      }
      if (!tracked) current.rightsVersion++;
    }
    function trackDependencies(dependencies) {
      current.usedCollection ||= dependencies.collection;
      for (const id of dependencies.conversations) trackChatSource(id);
      for (const [id, fileIds] of dependencies.contexts) trackContext(id, fileIds);
      for (const [id, {archivePath, paths, revocations}] of dependencies.materials) {
        const recorded = new Map(revocations);
        for (const path of paths) trackMaterial(id, archivePath, path, recorded.get(path) ?? null);
      }
    }
    function trackCanvasMaterials(id, absolutePaths) {
      const lesson = current.visible?.get(id);
      if (!lesson || !Array.isArray(absolutePaths)) return false;
      const own = resolveLessonMaterialBasis(lesson).archivePath;
      const candidates = current.collection
        ? [...current.visible.values()].map(item => [item.id, resolveLessonMaterialBasis(item).archivePath])
        : [];
      const sources = [];
      for (const path of absolutePaths) {
        if (typeof path !== 'string') return false;
        const [sourceId, basis] = path.startsWith(own + '/') ? [id, own]
          : candidates.filter(([, root]) => path.startsWith(root + '/')).sort((a, b) => b[1].length - a[1].length)[0] ?? [];
        if (!basis) return false;
        sources.push([sourceId, basis, path.slice(basis.length + 1)]);
      }
      for (const [sourceId, basis, path] of sources) {
        if (sourceId !== id) current.usedCollection = true;
        trackMaterial(sourceId, basis, path);
      }
      return true;
    }
    // Expose tracked operations to studio tools, never the raw archive file store.
    const studioSources = {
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
      async trackMaterial(id, path) {
        const observed = current.materials.get(id);
        if (observed) return trackMaterial(id, observed.archivePath, path);
        // Confirmed write targets can be observed without gaining read rights.
        const lesson = current.visible?.get(id) ?? (await visibleCatalog()).get(id);
        if (!lesson) throw Error('Die Materialquelle ist nicht mehr sichtbar.');
        trackMaterial(id, resolveLessonMaterialBasis(lesson).archivePath, path);
      },
      trackCatalog: trackLesson,
      authorizeSource(id) {
        if (!current.collection) throw Error('Die Sammlungsfreigabe fehlt.');
        current.usedCollection = true;
        trackLesson(id);
      },
      trackCanvasMaterials,
      restrictCanvasObservation() { current.temporaryRights = true; },
      checkAccess: () => checkAccess(current),
    };
    return {trackLesson, trackChatSource, trackContext, trackDependencies, studioSources};
  }

  async function prepareRecall(conversation, startingLogin, {recall, revision, legacyRecallConfirmed}) {
    if (recall.length && revision !== conversation.revision) {
      return {status: 409, error: 'Das Gespräch wurde geändert. Wähle die früheren Beiträge erneut aus.'};
    }
    const recalled = [];
    const recallAccess = {collection: recall.length > 0 && await collectionGranted(startingLogin)};
    const recallNeedsCollection = recall.some(index => conversation.messages[index]?.dependencies?.collection === true);
    const recallContexts = new Map();
    const recallMaterials = new Map();
    const recallConversations = new Set();
    for (const index of recall) {
      const earlier = conversation.messages[index];
      const origin = conversation.legacyLessonId;
      if (!earlier?.question?.trim() || !earlier.answer?.trim() || earlier.interrupted
        || (earlier.turnId
          ? !eligibleRecall(earlier, recallAccess)
          : !origin || index >= conversation.legacyMessageCount)) {
        return {status: 409, error: 'Dieser Beitrag ist für die aktuelle Verbindung nicht verfügbar.'};
      }
      if (origin && !earlier.turnId) {
        if (legacyRecallConfirmed !== true) {
          return {status: 409, error: 'Bestätige die Übermittlung des alten Beitrags an das verbundene ChatGPT-Konto.'};
        }
        recallContexts.set(origin, recallContexts.get(origin) ?? new Set());
        for (const item of [...(earlier.sources ?? []), ...(earlier.references ?? [])]) {
          if (!item.lessonId) continue;
          recallContexts.set(item.lessonId, recallContexts.get(item.lessonId) ?? new Set());
          if (!item.path) continue;
          const lesson = await resolveVisible(item.lessonId).catch(() => undefined);
          if (!lesson) return {status: 409, error: 'Eine frühere Materialquelle ist nicht sichtbar.'};
          const archivePath = resolveLessonMaterialBasis(lesson).archivePath;
          // Legacy references predate revocation tokens. Never inherit a
          // replacement file's token from another selected exchange.
          if (!mergeMaterialPath(recallMaterials, item.lessonId, archivePath, item.path)) {
            return {status: 409, error: 'Eine frühere Materialquelle wurde gewechselt.'};
          }
        }
      }
      for (const [id, files] of earlier.dependencies?.contexts ?? []) {
        const known = recallContexts.get(id) ?? new Set();
        for (const file of files) known.add(file);
        recallContexts.set(id, known);
      }
      for (const [id, {archivePath, paths, revocations = []}] of earlier.dependencies?.materials ?? []) {
        const expected = new Map(revocations);
        for (const path of paths) {
          if (!mergeMaterialPath(recallMaterials, id, archivePath, path, expected.get(path))) {
            return {status: 409, error: 'Eine frühere Materialquelle wurde gewechselt.'};
          }
        }
      }
      for (const id of earlier.dependencies?.conversations ?? []) recallConversations.add(id);
      recalled.push({question: recalledQuestion(earlier), answer: earlier.answer});
    }
    if (recalled.reduce((size, item) => size + item.question.length + item.answer.length, 0) > 16000) {
      return {status: 400, error: 'Die früheren Beiträge dürfen zusammen höchstens 16000 Zeichen umfassen.'};
    }
    return {recalled, dependencies: {contexts: recallContexts, materials: recallMaterials,
      conversations: recallConversations, collection: recallNeedsCollection}};
  }

  function isCurrentAccount(account, status = connectionStatus()) {
    return account === login && status.phase === 'connected' && !closing;
  }

  async function handleQuota({req, json}) {
    const account = login;
    await readJson(req, 1024);
    if (!personal || !account?.chatgpt || !isCurrentAccount(account)) return json(403, {});
    try {
      const windows = await account.chatgpt.readQuota();
      if (!isCurrentAccount(account)) return json(409, {});
      return json(200, {windows});
    } catch {
      return json(503, {});
    }
  }

  async function handleMemory({req, json}) {
    const account = login;
    const body = await readJson(req, 1024);
    if (!account?.memory || !isCurrentAccount(account)) return json(403, {error: 'Verbinde zuerst den Stundenchat.'});
    const op = body?.op;
    if (!['read', 'enable', 'pause', 'reset'].includes(op) || (op === 'reset' && body.confirmed !== true)) {
      return json(400, {error: 'Ungültige Aktion.'});
    }
    const change = op !== 'read';
    if (change && (busy || enabling || conversationChange || turnReservation)) return json(409, {error: 'Ein Vorgang läuft bereits.'});
    if (change) busy = true;
    try {
      await account.chatgpt.verifyAccount();
      if (change) {
        retire(connection);
        await Promise.all(retired.keys());
        if (!isCurrentAccount(account)) throw Error();
        if (op === 'reset') await account.memory.reset();
        else await account.memory.setEnabled(op === 'enable');
      }
      const result = await account.memory.overview();
      if (!isCurrentAccount(account)) throw Error();
      return json(200, result);
    } catch {
      return json(409, {error: 'Erinnerungen sind gerade nicht verfügbar.'});
    } finally {
      if (change) { busy = false; chatVersion++; }
    }
  }

  async function handleModel({req, json}) {
    if (!session) return json(404, {error: 'Seite nicht gefunden.'});
    const account = login;
    const body = await readJson(req, 2048).catch(() => undefined);
    const {model} = body ?? {};
    const status = connectionStatus();
    if (!isCurrentAccount(account, status)) {
      return json(409, {error: 'Die ChatGPT-Verbindung wurde geändert.'});
    }
    const option = status.models?.find(entry => entry.slug === model);
    const effort = body?.effort === undefined ? option?.defaultEffort : body.effort;
    if (!option || Object.keys(body).some(key => !['model', 'effort'].includes(key))
      || (effort !== undefined && !option.efforts?.includes(effort))) {
      return json(400, {error: 'Dieses Modell steht für das verbundene ChatGPT-Konto nicht zur Auswahl.'});
    }
    if (model === status.model && effort === status.effort) return json(200, {model, effort, chatVersion});
    if (busy || enabling) return json(409, {error: 'Ein Vorgang läuft bereits.'});
    account.effort = effort;
    if (model !== status.model) {
      // Model context belongs to the thread. Service grants belong to the login.
      retire(connection);
      account.chatgpt = {...account.chatgpt, model};
    }
    return json(200, {model, effort, chatVersion: ++chatVersion});
  }

  async function handleAutomation({req, json}) {
    const grants = automation;
    const body = await readJson(req, 2048);
    if (!grants || grants !== automation || closing || connectionStatus().phase !== 'connected') {
      return json(409, {error: 'Die ChatGPT-Verbindung wurde geändert.'});
    }
    const {kind, enabled, action: proof} = body ?? {};
    const fields = ['kind', 'enabled', ...(enabled ? ['action'] : [])];
    if ((!['media', 'search'].includes(kind) && !(enabled && kind === 'image'))
      || typeof enabled !== 'boolean' || Object.keys(body).some(key => !fields.includes(key))) {
      return json(400, {error: 'Ungültige Freigabe.'});
    }
    if (!enabled) {
      grants.revoke(kind);
      stopNativeCapability(kind);
    } else {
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

  async function handleMediaPreview({req, json}) {
    const current = connection;
    const {id, conversationId} = await readJson(req, 2048);
    if (media && current?.agent && current.conversationId === conversationId && typeof id === 'string'
      && current.previews.has(id) && await checkAccess(current)) {
      const preview = await previewMedia(current, id).catch(() => undefined);
      if (preview && await checkAccess(current)) return json(200, preview);
    }
    return json(404, {error: 'Vorschau nicht verfügbar'});
  }

  async function handleWorkMode({req, json}) {
    if (!usesWorkModes) return json(404, {error: 'Seite nicht gefunden.'});
    const account = login;
    const body = await readJson(req, 2048).catch(() => undefined);
    const {mode, expectedMode} = body ?? {};
    if (!workModes.includes(mode) || !workModes.includes(expectedMode)
      || Object.keys(body).some(key => !['mode', 'expectedMode'].includes(key))) {
      return json(400, {error: 'Der Arbeitsmodus wurde nicht gültig ausgewählt.'});
    }
    if (workModeChange) return json(409, {error: 'Der Arbeitsmodus wird bereits geändert.'});
    workModeChange = (async () => {
      try {
        if (!isCurrentAccount(account)) {
          return {error: 'Die ChatGPT-Verbindung wurde geändert.'};
        }
        await checkArchive();
        const previous = await files.getWorkMode(account.recipient);
        if (!isCurrentAccount(account)) {
          return {error: 'Die ChatGPT-Verbindung wurde geändert.'};
        }
        if (previous !== expectedMode) return {error: 'Der Arbeitsmodus wurde zwischenzeitlich geändert.'};
        const difference = workModes.indexOf(mode) - workModes.indexOf(previous);
        if (difference > 0 && busy) return {error: 'Der Auftrag läuft. Wähle den Arbeitsmodus nach Abschluss.'};
        if (difference < 0) {
          ++workModeVersion;
          connection?.suggestion?.controller.abort();
          if (busy) retire(connection);
          blockedWorkModes.add(account.recipient);
        }
        const saved = await files.setWorkMode(account.recipient, mode, previous);
        if (saved === false) return {error: 'Der Arbeitsmodus wurde zwischenzeitlich geändert.'};
        blockedWorkModes.delete(account.recipient);
        if (difference >= 0 && (account !== login || closing)) return {error: 'Die ChatGPT-Verbindung wurde geändert.'};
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

  async function handleCollection({req, json}) {
    const account = login;
    const {granted} = await readJson(req, 2048);
    if (typeof granted !== 'boolean') return json(400, {error: 'Ungültige Sammlungsfreigabe.'});
    if (!isCurrentAccount(account) || !navigation) {
      return json(409, {error: 'Die ChatGPT-Verbindung wurde geändert.'});
    }
    if (collectionChange) return json(409, {error: 'Die Sammlungsfreigabe wird geändert.'});
    invalidateAccess();
    collectionChange = (async () => {
      // Revoke the live generation before waiting on archive persistence.
      if (!granted && artifactAction?.dependencies.collection) artifactAction.controller.abort();
      if (!granted && connection?.collection) retire(connection);
      await checkArchive();
      // Stopping an active native process expires the login. A revocation
      // still belongs to the verified recipient that initiated it.
      if (granted && (account !== login || closing)) return false;
      if (granted && connection && !connection.collection) {
        retire(connection);
        if (account !== login || closing) return false;
      }
      await files.setCollectionGranted(account.recipient, granted);
      chatVersion++;
      return !granted || (account === login && !closing);
    })();
    try {
      if (!await collectionChange) return json(409, {error: 'Die ChatGPT-Verbindung wurde geändert.'});
      return json(200, {collection: granted});
    } finally { collectionChange = undefined; }
  }

  async function handleConversation({req, json}) {
    const change = await readJson(req, 12 * 1024 * 1024);
    const {op, conversationId} = change;
    await checkArchive();
    if (closing) return json(409, {error: 'Die Vorschau wird beendet.'});
    const removesSource = op === 'trash' || op === 'purge';
    const changesStatus = removesSource || op === 'archive' || op === 'restore';
    if (conversationChange || (changesStatus && (artifactAction || conversationId === turnReservation?.conversationId))) {
      return json(409, {error: 'Dieses Gespräch wird gerade bearbeitet.'});
    }
    if (removesSource) invalidateAccess();
    else if (changesStatus || op === 'select' || op === 'create') connection?.suggestion?.controller.abort();
    conversationChange = (async () => {
      const previous = removesSource && chats.version(conversationId);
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
          await login?.memory?.purge([conversationId]);
        }
        const detail = chats.version(op === 'create' || op === 'purge' || op === 'order' ? chats.selectedId : conversationId);
        return json(200, {conversationId: detail?.id, revision: detail?.revision, draftVersion: detail?.draftVersion});
      } catch (error) {
        return json(409, {error: error.message});
      }
    })();
    try { return await conversationChange; }
    finally { conversationChange = undefined; }
  }

  function createTurnResults(current, activeTurn, {
    trackDependencies, effects, diagnostics, writeTurnUpdate, getExchange, rememberWorksheetCopy, conversation, attached,
  }) {
    const startingLogin = current.login;
    const {conversationId} = activeTurn;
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
    // Only direct uploads in this thread. Independent of lesson context and
    // excluded from automatic recall, cross-chat search and material actions.
    const priorText = new Map();
    if (materialResults) {
      for (const message of [...conversation.messages].reverse()) {
        if (message.recipient !== startingLogin.recipient || message.status !== 'completed'
            || !Array.isArray(message.textSources)) continue;
        for (const source of message.textSources) {
          if (source?.type === 'text/plain' && !priorText.has(source.id)
              && !attached.some(item => item.id === source.id)) priorText.set(source.id, source);
        }
      }
    }
    const previousTextAttachments = [...priorText.values()].map(({id, name, size, type}) => ({id, name, size, type}));
    async function readChatText(id, cancellation) {
      const source = priorText.get(id);
      if (!source) return;
      const signal = AbortSignal.any([cancellation, activeTurn.signal]);
      const version = accessVersion;
      await verifyResultTurn(signal, version);
      const file = await materialResults.readTextSource(conversationId, source, signal);
      await verifyResultTurn(signal, version);
      current.chatAttachments = true;
      return file;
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
    function mayReopen({dependencies}) {
      if (dependencies?.shareable !== true || !validCollectionDependencies(dependencies)) return false;
      return current.collection || (!dependencies.collection && dependencies.conversations.length === 0);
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
    async function inspectResult(args, cancellation) {
      if (args.id === undefined) return [{type:'inputText', text:JSON.stringify(await listResults(cancellation, args))}];
      const signal = AbortSignal.any([cancellation, activeTurn.signal]);
      const version = accessVersion;
      await verifyResultTurn(signal, version);
      const candidate = privateResultCandidates().find(({artifact}) => artifact.id === args.id);
      if (!candidate || !mayReopen(candidate)) throw Error(resultUnavailable);
      const {artifact, dependencies} = candidate;
      await verifyResultSources(conversationId, startingLogin, dependencies);
      trackDependencies(dependencies);
      await verifyResultTurn(signal, version);
      const result = await materialResults.inspect(conversationId, artifact, args, signal, current.audioInput);
      await verifyResultSources(conversationId, startingLogin, dependencies);
      await verifyResultTurn(signal, version);
      return result;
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
      if (artifact.kind === 'worksheet') {
        rememberWorksheetCopy(result, artifact, (directory, signal) =>
          materialResults.restoreWorksheetProofs(conversationId, artifact, directory, signal));
      }
      return result;
    }
    async function readReopenedProof(args, cancellation) {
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
    }
    // Internal checkpoints never consume the five explicit teacher-facing offers.
    const offerCount = () => getExchange().artifacts?.filter(item => !item.recovery).length ?? 0;
    async function saveResult(request, cancellation, recovery) {
      if (!recovery && offerCount() >= 5) throw Error('Pro Auftrag sind bis zu fünf Materialergebnisse möglich.');
      const {revisionOf} = request;
      if (revisionOf !== undefined && !reopened.has(revisionOf)) {
        throw Error('Öffne die Ausgangsfassung zuerst in diesem Auftrag.');
      }
      const signal = AbortSignal.any([cancellation, activeTurn.signal]);
      const version = accessVersion;
      await verifyResultTurn(signal, version);
      const artifact = await materialResults.offer(conversationId, request, signal, effects);
      let writing = false;
      let replaced;
      try {
        if (recovery && artifact.mediaEffectId !== recovery.id) throw Error('Die erzeugte Datei wurde verändert.');
        await verifyResultTurn(signal, version);
        const rights = current.rightsVersion;
        await writeTurnUpdate(() => {
          const exchange = getExchange();
          if (!resultTurnActive(signal, version) || rights !== current.rightsVersion
              || exchange.status !== 'running' || (!recovery && offerCount() >= 5)) return false;
          const dependencies = sourceDependencies(current);
          const saved = {...artifact, ...(recovery && {recovery: true}), ...(revisionOf !== undefined && {revisionOf}), dependencies};
          writing = true;
          diagnostics?.offer(artifact.id);
          const artifacts = exchange.artifacts ?? [];
          // An explicit offer of the verified bytes takes over the checkpoint's slot.
          if (!recovery && artifact.mediaEffectId) {
            replaced = artifacts.find(item => item.recovery && item.mediaEffectId === artifact.mediaEffectId);
          }
          return {artifacts: replaced ? artifacts.map(item => item === replaced ? saved : item)
            : [...artifacts, saved], dependencies};
        });
        if (!writing) throw Error('Das Materialergebnis konnte im laufenden Auftrag nicht gesichert werden.');
        if (replaced) await materialResults.discard(conversationId, replaced).catch(() => {});
        await verifyResultTurn(signal, version);
        if (!recovery) activeTurn.recordPreview(artifact.kind);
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
    }
    return {readReopenedProof, inspectResult, listResults, reopenResult, saveResult, previousTextAttachments, readChatText};
  }

  async function handleWebsiteAccess({req, json}) {
    const owner = login;
    const body = await readJson(req, 2048);
    if (!owner?.browser || owner !== login || closing || !personal || !owner.recipient) {
      return json(409, {error: 'Die ChatGPT-Verbindung wurde geändert.'});
    }
    if (busy || turnReservation) return json(409, {error: 'Ein Vorgang läuft bereits.'});
    busy = true;
    try {
      await owner.chatgpt.verifyAccount();
      const origins = await owner.browser.list();
      if (owner !== login || closing) return json(409, {error: 'Die ChatGPT-Verbindung wurde geändert.'});
      if (body?.forget !== undefined) {
        if (!origins.includes(body.forget)) return json(404, {error: 'Website-Zugang nicht gefunden.'});
        await owner.browser.forget(body.forget);
      }
      return json(200, {origins: origins.filter(origin => origin !== body?.forget)});
    } finally { busy = false; }
  }

  async function handleLesson({json, req}) {
    if (personal) return json(404, {error: 'Seite nicht gefunden.'});
    let teacher;
    try {
      teacher = await requestLessons(req);
    } catch (error) {
      return json(200, {ready: false, error: error.message});
    }
    try {
      const active = await teacher.context({open: !busy && needsInitialLesson});
      if (active.ready && active.id !== 'lesson-start') needsInitialLesson = false;
      return json(200, {...active, chatVersion});
    } catch {
      return json(200, {ready: false});
    }
  }

  function parseTurnRequest(action, body) {
    const {
      conversationId, clientTurnId, text, teamwork = false, lessonId, contextLessonId, revision, canvasRevision, recall = [], legacyRecallConfirmed,
      test, browserApps, model: selectedModel, effort: selectedEffort, attachments = [], saved = [], keep = false,
    } = body ?? {};
    if (typeof teamwork !== 'boolean' || (teamwork && !(live && navigation && authoring && action === 'turn'))) {
      return {error: 'Teamarbeit ist für diesen Auftrag nicht verfügbar.'};
    }
    if (canvasRevision !== undefined) return {error: 'Tafelrechte werden über die Arbeitsweise festgelegt.'};
    if ([lessonId, contextLessonId].some(id => id != null && (typeof id !== 'string' || id.length > 200))) {
      return {error: 'Ungültige Stunde.'};
    }
    if (typeof clientTurnId !== 'string' || !uuid.test(clientTurnId) || typeof conversationId !== 'string' || !conversationId) {
      return {error: 'Gespräch und Auftrags-ID werden benötigt.'};
    }
    if (typeof text !== 'string' || !text.trim() || text.length > 2000) return {error: 'Gib einen Auftrag mit bis zu 2000 Zeichen ein.'};
    if (!Array.isArray(attachments) || !Array.isArray(saved) || attachments.length + saved.length > 4
      || saved.some(id => typeof id !== 'string' || !/^[a-f0-9]{64}$/.test(id)) || typeof keep !== 'boolean') {
      return {error: 'Wähle bis zu vier Kontextdateien pro Nachricht.'};
    }
    if (!Array.isArray(recall) || new Set(recall).size !== recall.length
      || recall.some(index => !Number.isSafeInteger(index) || index < 0)) {
      return {error: 'Die Auswahl früherer Gesprächsbeiträge ist ungültig.'};
    }
    let uploads, inputReferences;
    try {
      inputReferences = checkedInputReferences(body.inputReferences);
      if (inputReferences.length && (!navigation || action !== 'turn')) throw Error('Verweise sind hier nicht verfügbar.');
      uploads = attachments.map(attachment);
    }
    catch (error) { return {error: error.message}; }
    // Keep the fingerprint compatible with receipts saved by earlier hosts.
    const turnId = clientTurnId.toLowerCase();
    const requestHash = digest([action, text, lessonId ?? null, uploads.map(({id, name}) => [id, name]),
      saved, keep, contextLessonId ?? null, recall, recall.length ? revision : null, test ?? null,
      ...(selectedModel === undefined ? [] : [selectedModel]), ...(selectedEffort === undefined ? [] : [selectedEffort]),
      ...(teamwork ? [{teamwork}] : []), ...(inputReferences.length ? [inputReferences] : [])]);
    return {conversationId, turnId, requestHash, text, teamwork, lessonId, contextLessonId, revision, recall,
      legacyRecallConfirmed, test, browserApps, selectedModel, selectedEffort, uploads, saved, keep, inputReferences};
  }

  async function saveTurnThread(current, completed) {
    if (!current.native
      || !eligibleCheckpoint(completed, {collection: current.collection, recipient: current.login.recipient})
      || !uuid.test(current.agent.persistentThreadId)) return;
    // A failed snapshot must never turn a completed edit into a retry.
    const saved = !current.agent.save || await current.agent.save().then(() => true, () => false);
    if (saved) return {id: current.agent.persistentThreadId, generation: current.native.generation,
      binding: current.native.binding};
  }

  async function replayTurn({conversationId, requestHash}, startingLogin, previous, pending, json) {
    if (previous && (startingLogin !== login || previous.recipient !== startingLogin.recipient)) {
      return json(409, {error: 'Dieser Auftrag gehört zu einer anderen Verbindung.'});
    }
    if ((previous ?? pending).requestHash !== requestHash) {
      return json(409, {error: 'Diese Auftrags-ID wurde bereits für einen anderen Inhalt verwendet.'});
    }
    const entry = previous ?? await pending.accepted;
    if (!entry || startingLogin !== login) return json(409, {error: 'Der Auftrag konnte nicht angenommen werden.'});
    return json(200, turnResponse(conversationId, entry, chatVersion));
  }

  async function handleTurn({action, req, json}) {
    if (live && action === 'external-check') return json(404, {error: 'Diese Gegenprobe gehört zur Offline-Vorschau.'});
    const startingLogin = login;
    const request = parseTurnRequest(action, await readJson(req, 12 * 1024 * 1024));
    if (request.error) return json(400, request);
    const {conversationId, turnId, requestHash, text, teamwork, lessonId, contextLessonId, revision, recall,
      legacyRecallConfirmed, test, browserApps, selectedModel, selectedEffort, uploads, saved, keep, inputReferences} = request;
    if (!startingLogin || !isCurrentAccount(startingLogin)) {
      return json(409, {error: 'Verbinde zuerst den Stundenchat.'});
    }
    if (!await checkArchive().then(() => true, () => false)) {
      retire(connection);
      return json(409, {error: 'Die Archivwurzel wurde ausgetauscht.'});
    }
    const conversation = chats.get(conversationId);
    if (!conversation || conversation.status === 'trash') return json(409, {error: 'Dieses Gespräch ist nicht verfügbar.'});
    const previous = conversation.messages.find(message => message.turnId === turnId);
    const pending = turnReservation;
    if (previous || (pending?.conversationId === conversationId && pending.turnId === turnId)) {
      return replayTurn(request, startingLogin, previous, pending, json);
    }
    // A new request must reserve the turn synchronously after the last ownership check.
    if (busy || enabling || contextRemoval || collectionChange || workModeChange || conversationChange || startingLogin !== login || closing) {
      return json(409, {error: 'Ein Vorgang läuft bereits oder der Agent startet.'});
    }
    if ((selectedModel !== undefined && selectedModel !== startingLogin.chatgpt?.model)
      || (selectedEffort !== undefined && selectedEffort !== connectionStatus().effort)) {
      return json(409, {error: 'Das ChatGPT-Modell wurde geändert. Prüfe die Auswahl und sende erneut.'});
    }
    connection?.suggestion?.controller.abort();
    busy = true;
    const assignedWorkModeVersion = workModeVersion;
    // Retries wait for the first durable receipt. Shutdown and cleanup must
    // wait for the final write, even if the request was never accepted.
    const acceptance = Promise.withResolvers();
    const completion = Promise.withResolvers();
    turnReservation = {conversationId, turnId, requestHash, accepted: acceptance.promise, finished: completion.promise};
    let current;
    let watch;
    let exchange, diagnostics;
    let phase = 'prepare';
    let failure;
    let accepted = false;
    let turnWritten = Promise.resolve();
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
        const next = {...exchange, ...patch, effects: [...effects.values()], ...steeringFields(),
          ...(diagnostics && {diagnostics: diagnostics.snapshot('running')})};
        await chats.putTurn(conversationId, next);
        exchange = next;
        chatVersion++;
      });
      return turnWritten;
    };
    const recordEffect = effect => canvasUndo.record(startingLogin.id, conversationId, effect,
      receipt => writeTurnUpdate(() => {
        effects.set(receipt.id, receipt);
        diagnostics?.effect(receipt);
        return {dependencies: sourceDependencies(current)};
      }));
    try {
      let workMode;
      if (usesWorkModes) {
        workMode = await files.getWorkMode(startingLogin.recipient).catch(() => undefined);
        if (!workMode || blockedWorkModes.has(startingLogin.recipient)) {
          return respond(409, {error: 'Prüfe den Arbeitsmodus in den Agentenrechten und sende erneut.'});
        }
      }
      let teacher;
      try {
        teacher = await requestLessons(req);
      } catch (error) {
        return respond(409, {error: error.message});
      }
      const active = lessonId ? await teacher.context().catch(() => undefined) : {ready: false};
      if (!active) return respond(409, {error: 'Diese Lehreransicht ist nicht mehr verbunden. Öffne die Stunde erneut.'});
      if (lessonId && (!active.ready || active.id !== lessonId)) {
        return respond(409, {error: 'Die Stunde wurde gewechselt. Prüfe das Ziel und sende erneut.'});
      }
      if ((saved.length || keep) && (!contextLessonId || contextLessonId !== active.id)) {
        return respond(409, {error: 'Wähle die Kontextdateien für die aktuelle Stunde erneut aus.'});
      }
      const selection = await prepareRecall(conversation, startingLogin, {recall, revision, legacyRecallConfirmed});
      if (selection.error) return respond(selection.status, {error: selection.error});
      const {recalled} = selection;
      let attached, inputs;
      try {
        const inputFiles = [...uploads, ...await Promise.all(saved.map(id => files.readContext(contextLessonId, id)))];
        attached = [...new Map(inputFiles.map(file => [file.id, file])).values()];
        if (attached.reduce((size, file) => size + file.size, 0) > 8 * 1024 * 1024) throw Error('Die Anhänge dürfen zusammen höchstens 8 MB belegen.');
        inputs = (await Promise.all(attached.map(file => {
          const lesson = saved.includes(file.id) ? contextLessonId : undefined;
          return attachmentInput(file, {lesson});
        }))).flat();
      } catch (error) { return respond(400, {error: error.message}); }
      if (assignedWorkModeVersion !== workModeVersion) {
        return respond(409, {error: 'Der Arbeitsmodus wurde geändert.'});
      }
      if (startingLogin !== login || contextRemoval || collectionChange || closing
        || (recall.length && chats.get(conversationId)?.revision !== revision)) {
        return respond(409, {error: 'Verbindung oder Gespräch wurden geändert. Prüfe deine Auswahl.'});
      }
      if (recall.length) retire(connection);
      const durable = Boolean(nativeHistory && action === 'turn' && !recall.length);
      current = await connectAgent(conversationId, durable);
      current.turnFinished = completion.promise;
      if (assignedWorkModeVersion !== workModeVersion) {
        retire(current);
        return respond(409, {error: 'Der Arbeitsmodus wurde geändert.'});
      }
      if (startingLogin !== current.login) return respond(409, {error: 'Die ChatGPT-Verbindung wurde geändert.'});
      if (selection.dependencies.collection && !current.collection) {
        return respond(409, {error: 'Die Sammlungsfreigabe dieses Beitrags fehlt.'});
      }
      current.temporaryRights ||= recall.length > 0;
      current.chatAttachments ||= uploads.length > 0 && !keep;
      const {trackLesson, trackChatSource, trackContext, trackDependencies, studioSources} =
        createSourceTracker(current);
      if (navigation && active.id) trackLesson(active.id);
      if (recall.length) trackDependencies(selection.dependencies);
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
          {collection: current.collection, recipient: startingLogin.recipient}, async dependencies => {
            const key = JSON.stringify(dependencies);
            if (!verified.has(key)) {
              visible ??= await visibleCatalog();
              verified.set(key, await verifyRecallSources(dependencies, visible));
            }
            return verified.get(key);
          });
        await conversationChange;
        if (current !== connection) return respond(409, {error: 'Der Quellenzugriff wurde widerrufen.'});
        for (const {dependencies, ...entry} of automatic) {
          if (dependencies) trackDependencies(dependencies);
          recalled.push(entry);
        }
      }
      if (navigation && saved.length) trackContext(contextLessonId, saved);
      let referenced;
      if (inputReferences.length) {
        try {
          referenced = await resolveInputReferences(teacher, inputReferences, active.id, studioSources);
        } catch (error) {
          retire(current);
          return respond(409, {error: error.message});
        }
      }
      if (current !== connection || (navigation && !await checkAccess(current))) {
        return respond(409, {error: 'Der Quellenzugriff wurde widerrufen.'});
      }
      if (personal) {
        const continuation = current.hasHistory ? (current.resumedNative ? 'resumed' : 'warm')
          : recall.length ? 'explicit-text-recall' : recalled.length ? 'automatic-text-recall' : 'fresh';
        diagnostics = startTurnDiagnostics({...diagnosticRelease, kitRevision: lessons.kit?.revision,
          model: current.login.chatgpt?.model, mode: workMode, collection: current.collection,
          nativeGeneration: current.native?.generation, continuation, recalledExchanges: recalled.length});
        current.resumedNative = false;
      }
      exchange = {turnId, requestHash, status: 'running', question: text, answer: '',
        ...(referenced && {inputReferences: referenced}),
        attachments: attached.map(file => file.name), recipient: current.login.recipient, destination: active.id,
        ...(diagnostics && {diagnostics: diagnostics.snapshot('running')})};
      await chats.putTurn(conversationId, exchange);
      current.nativeSaved = false;
      accepted = true;
      acceptance.resolve(exchange);
      chatVersion++;
      activeTurn = liveTurn = current.turn = createLiveTurn(conversationId, text, exchange.attachments, turnId, sendSteering);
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
      async function sendSteering(id, text) {
        const entry = {id, text, status: 'pending'};
        const remember = record => writeTurnUpdate(() => { activeTurn.recordSteering(id, record); });
        try {
          await checkWorkMode(activeTurn.signal);
          const allowed = navigation ? await checkAccess(current) : await checkArchive().then(() => true, () => false);
          if (!allowed || current !== connection || !activeTurn.steerable) return {error: 'Dieser Auftrag nimmt keine Hinweise mehr an.'};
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
      if (materialResults && uploads.length) {
        const snapshots = [], textSources = [];
        for (const [index, file] of attached.entries()) {
          if (!uploads.includes(file)) continue;
          if (file.type === 'text/plain') {
            if (!keep) {
              try {
                textSources.push(await materialResults.preserveTextSource(conversationId, file, activeTurn.signal));
              } catch {
                activeTurn.signal.throwIfAborted();
                logWarning = 'Ein Textanhang konnte nicht für spätere Aufträge in diesem Gespräch gespeichert werden.';
              }
            }
            continue;
          }
          const result = await materialResults.preserveUpload(conversationId, file, activeTurn.signal).catch(() => {
            activeTurn.signal.throwIfAborted();
            logWarning = 'Ein Anhang konnte nicht zur späteren Übernahme im Chat gespeichert werden.';
          });
          if (result) snapshots.push({...result, index, dependencies: {
            contexts: [], materials: [], conversations: [], collection: false, shareable: false, chatAttachments: true,
          }});
        }
        if (snapshots.length || textSources.length) await writeTurnUpdate(() => ({
          ...(snapshots.length && {uploads: snapshots}), ...(textSources.length && {textSources}),
        }));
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
      const scopedLessons = teacher.withWorkspace?.(navigation || live ? current.staging : undefined, {recordEffect}) ?? teacher;
      const target = navigation ? bindLesson(scopedLessons, active.id) : scopedLessons;
      async function searchSavedChats(query, ownConversation, options = {}) {
        if ((!ownConversation && !current.collection) || !await checkAccess(current)) {
          throw Error('Der Zugriff auf gespeicherte Gespräche fehlt.');
        }
        const visible = await visibleCatalog();
        const verified = new Map();
        function readEffects(message, offset) {
          if (!Number.isSafeInteger(offset) || offset < 0) throw Error('Ungültiger Wirkungsbeleg-Offset.');
          const allowed = message.effects.filter(item => ['confirmed', 'uncertain', 'pending'].includes(item.status)
            && (!item.lessonId || (visible.has(item.lessonId) && (current.collection || item.lessonId === active.id))));
          const effects = allowed.slice(offset, offset + 12).map(item => {
            const {kind, lessonId, path, revision, materialVersion: version} = item;
            return {kind, lessonId, status: item.status === 'confirmed' ? 'confirmed' : 'uncertain',
              ...(lessonId && typeof path === 'string' && !/[\\:]/.test(path)
                && path.split('/').every(part => part && part !== '..' && part !== '.') && {path}),
              ...(revision && {revision}),
              ...(typeof version === 'string' && proofVersion.test(version) && {versionAtReceipt: version})};
          });
          return {effects, totalEffects: allowed.length, ...(offset + effects.length < allowed.length
            && {nextEffectOffset: offset + effects.length})};
        }
        const result = await chats.searchCollection(query, async (source, message, index) => {
          const dependencies = message.dependencies;
          if (options.receipts) {
            if (message.recipient !== startingLogin.recipient || dependencies?.shareable !== true
              || !validCollectionDependencies(dependencies) || (!current.collection
                && (dependencies.collection || dependencies.conversations.length
                  || dependencies.contexts.some(([id, ids]) => ids.length && id !== active.id)
                  || dependencies.materials.some(([id]) => id !== active.id)))) return false;
          } else if (ownConversation
            ? !eligibleRecall(message, {collection: current.collection})
            : message.recipient !== current.login.recipient || dependencies?.shareable !== true
              || !validCollectionDependencies(dependencies)) return false;
          if (!await verifyRecallSources(dependencies, visible)) return false;
          verified.set(JSON.stringify([source.id, index]), dependencies);
          return true;
        }, ownConversation ? conversationId : undefined, {...options, readEffects});
        await conversationChange;
        if (!await checkAccess(current)) throw Error('Der Quellenzugriff wurde widerrufen.');
        for (const {id, revision, excerpts} of result.matches) {
          if (chats.version(id)?.revision !== revision) throw Error('Eine Gesprächsquelle wurde geändert.');
          if (!ownConversation) {
            current.usedCollection = true;
            trackChatSource(id);
          }
          for (const {index, effects} of excerpts) {
            const dependencies = verified.get(JSON.stringify([id, index]));
            if (!dependencies) throw Error('Die Gesprächsquelle konnte nicht geprüft werden.');
            trackDependencies(dependencies);
            for (const effect of effects ?? []) {
              if (effect.lessonId) trackLesson(effect.lessonId);
            }
          }
        }
        if (!await checkAccess(current)) throw Error('Der Quellenzugriff wurde widerrufen.');
        return result;
      }
      const scopedChats = {
        searchCurrent: (query, options) => searchSavedChats(query, true, options),
        searchCollection: (query, options) => searchSavedChats(query, false, options),
      };
      const web = searchAvailable && !current.nativeSearch
        ? createSearchTurn({automation, approval: searchApproval, chatgpt: current.login.chatgpt, liveTurn,
          checkAccess: () => checkAccess(current)}) : undefined;
      const {readReopenedProof, inspectResult, listResults, reopenResult, saveResult, previousTextAttachments, readChatText} = createTurnResults(current, activeTurn, {
        trackDependencies, effects, diagnostics, writeTurnUpdate,
        getExchange: () => exchange, conversation, attached,
        rememberWorksheetCopy: (...args) => provider?.rememberWorksheetCopy?.(...args),
      });
      const browserSources = new Map();
      const contextFiles = {
        videoStaging: current.imageInput ? current.staging : undefined,
        audioStaging: current.audioInput ? current.staging : undefined,
        attachmentStaging: navigation && authoring ? current.staging : undefined,
        workMode, checkWorkMode,
        readReopenedProof,
        inspectResult: materialResults ? inspectResult : undefined,
        listResults: materialResults ? listResults : undefined,
        reopenResult: materialResults ? reopenResult : undefined,
        lastCanvasUndo: () => current === connection && startingLogin === login && current.turn === activeTurn
          ? canvasUndo.get(startingLogin.id, conversationId) : undefined,
        offerMaterial: materialResults ? (request, signal) => saveResult(request, signal) : undefined,
        searchWeb: web?.search,
        generatedMedia: media ? path => generatedMediaFile(current, path) : undefined,
        media: media && navigation && authoring ? createMediaTurn({automation, media, chatgpt: current.login.chatgpt, liveTurn, workspace: current.agent.workspace,
          prior: conversation.messages.filter(item => item.recipient === startingLogin.recipient).flatMap(item => item.effects ?? []),
          checkpoint: (effect, file, signal) => saveResult({kind: 'file', title: effect.title,
            files: [{root: current.agent.workspace, path: file.path, packageFolder: false}]}, signal, effect),
          staging: current.staging, previews: current.previews, recordEffect, checkAccess: () => checkAccess(current)}) : undefined,
        ...studioSources,
        discardPending: id => writeTurnUpdate(() => {
          if (effects.get(id)?.status !== 'pending') return false;
          effects.delete(id);
          return {};
        }),
        previousTextAttachments, readChatText,
        attached, liveTurn, personal, recordEffect, collection: current.collection, worksheetHistory: current.worksheetHistory,
        accountSession: live,
        captureCanvas,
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
      const earlier = active.ready ? await lessons.previousMaterial?.() : undefined;
      const {id, title, ready, classId, className, subjectId, subjectName, seriesId, seriesName} = active;
      const activeContext = personal && ready
        ? {id, title, ready, classId, className, subjectId, subjectName, seriesId, seriesName} : active;
      const permissions = personal ? automation?.status() : undefined;
      const context = {active: activeContext, ...(referenced && {references: referenced}),
        ...(previousTextAttachments.length && {previousTextAttachments: previousTextAttachments.slice(0, 4)}),
        ...(current.login.browser ? {connectedApps: connectedApps(browserApps)} : {}), collection: current.collection, workMode, automation: permissions,
        ...(navigation ? {originLessonId: target.originId ?? null, writeTargetId: target.targetId ?? null} : {}), earlier, ...(recalled.length ? {recall: recalled} : {})};
      const log = startLog(record, {model: current.login.chatgpt?.model ?? 'fixture', lessonId: active.id,
        test: ['archive', 'worksheet', 'revision', 'context'].includes(test) ? test : 'interactive'});
      let result;
      phase = 'agent';
      try {
        // Register browser listeners only after preparation has succeeded.
        contextFiles.webBrowser = current.login.browser?.turn({automation: searchAvailable ? automation : undefined, workspace: current.agent.workspace, sources: browserSources, images: current.imageInput, liveTurn, draft: workMode === 'draft',
          checkAccess: () => checkAccess(current)});
        result = action === 'external-check'
        ? {text: 'Externe Gegenprobe archiviert und platziert.', applied: await scopedLessons.place({
          external,
          progress: text => progress.push(text),
        })}
        : await current.agent.turn({
          effort: connectionStatus().effort, conversationId, text, teamwork, log, diagnostics, liveTurn, attachments: inputs, context, author, progress: reportProgress,
          place: (revision, signal) => scopedLessons.place({revision, signal, progress: reportProgress}),
        });
      } catch (error) {
        if (current === connection) throw error;
      } finally {
        try { await contextFiles.webBrowser?.finish(); }
        finally { await activeTurn.finishSteering(); }
        if (current === connection) await log.finish(author, result, active.id).catch(() => { logWarning = 'Laufprotokoll konnte nicht gespeichert werden.'; });
      }
      if (current !== connection || (navigation && !await checkAccess(current))) {
        return respond(409, {error: 'Der Quellenzugriff wurde widerrufen.'});
      }
      phase = 'finalize';
      const destination = active.id;
      const sources = [...(author?.sources?.values() ?? [])];
      const references = [...(author?.references ?? []), ...await installedReferences(teacher, result.applied)];
      const unique = [...new Map(references.map(reference => [
        JSON.stringify([reference.kind, reference.lessonId, reference.path ?? reference.clipId]), reference,
      ])).values()];
      await turnWritten;
      if (current !== connection || (navigation && !await checkAccess(current))) {
        return respond(409, {error: 'Der Quellenzugriff wurde widerrufen.'});
      }
      const interrupted = Boolean(result.interrupted || activeTurn.signal.aborted);
      const completed = {...exchange, ...steeringFields(), answer: [result.text, result.applied?.statusNote, logWarning].filter(Boolean).join('\n'),
        sources, references: unique, progress, interrupted, status: interrupted ? 'interrupted' : 'completed',
        effects: [...effects.values()], dependencies: sourceDependencies(current)};
      const confirmedStop = interrupted && result.nativeInterrupted && activeTurn.stoppedByUser;
      const thread = !interrupted || confirmedStop ? await saveTurnThread(current, completed) : undefined;
      if (current !== connection) throw Error('Der Quellenzugriff wurde widerrufen.');
      // An interrupt can arrive while the native rollout is being copied.
      if (activeTurn.signal.aborted && !confirmedStop) {
        completed.interrupted = true;
        completed.status = 'interrupted';
      } else if (thread) completed.nativeThread = thread;
      if (diagnostics) completed.diagnostics = diagnostics.snapshot(completed.status);
      if (!completed.interrupted) {
        for (const source of result.webSources ?? []) {
          if (!browserSources.has(source.url)) browserSources.set(source.url, source);
        }
        if (web?.sources.size || browserSources.size) {
          completed.webSources = [...new Map([...(web?.sources ?? []), ...browserSources]).values()];
        }
      }
      const {artifacts, discard} = planTurnArtifacts(completed);
      if (artifacts?.length) completed.artifacts = artifacts;
      else delete completed.artifacts;
      await chats.putTurn(conversationId, completed);
      current.nativeSaved = Boolean(completed.nativeThread);
      if (completed.nativeThread) await nativeHistory.prune(conversationId, current.native.generation).catch(() => {});
      exchange = completed;
      // Never delete before the completed turn is durably acknowledged.
      for (const item of discard) {
        await materialResults.discard(conversationId, item).catch(() => {});
      }
      if (current !== connection) return respond(409, {error: 'Der Quellenzugriff wurde widerrufen.'});
      try {
        if (record) await writeFile(join(record, 'turn-' + ++run + '.json'), JSON.stringify({...result, progress, destination,
          conversationId, turnId, sources, toolCalls: author?.toolCalls?.map(call => ['browser', 'import_package'].includes(call.name) ? {...call, args: {}} : call)}, null, 2));
      } catch {
        progress.push('Prüfprotokoll konnte nicht geschrieben werden.');
      }
      if (current !== connection) return respond(409, {error: 'Der Quellenzugriff wurde widerrufen.'});
      const responseData = turnResponse(conversationId, exchange, chatVersion + 1);
      if (!completed.interrupted && completed.nativeThread && result.turnId && current.agent.suggest && !current.temporaryRights) {
        current.suggestion = {turnId, nativeId: result.turnId, version: accessVersion,
          mode: assignedWorkModeVersion, controller: new AbortController()};
        responseData.canSuggest = true;
      }
      return respond(200, responseData);
    } catch (error) {
      // Never persist raw error text, provider payloads, arguments or file paths.
      const code = ['ENOSPC', 'EACCES', 'EIO', 'ECONNRESET', 'ETIMEDOUT',
        'AGENT_TURN_FAILED', 'AGENT_EMPTY_REPLY'].includes(error?.code)
        ? error.code : ['AbortError', 'TimeoutError'].includes(error?.name) ? error.name : 'unexpected';
      failure = {phase, code};
      throw error;
    } finally {
      clearInterval(watch);
      try {
        if (accepted && exchange.status === 'running') {
          await activeTurn.finishSteering();
          await turnWritten.catch(() => {});
          const interrupted = {...exchange, ...steeringFields(), status: 'interrupted', interrupted: true, ...(failure && {failure}),
            ...(diagnostics && {diagnostics: diagnostics.snapshot(failure && !liveTurn?.signal.aborted ? 'failed' : 'interrupted')}),
            effects: [...effects.values()]};
          await chats.putTurn(conversationId, interrupted);
          exchange = interrupted;
        }
      } finally {
        if (current) {
          current.turn = undefined;
          if (current.temporaryRights || current.agent.stopped
            || (!completeExchange(exchange) && !exchange?.nativeThread)) retire(current);
          else if (action === 'turn') current.hasHistory = true;
        }
        liveTurn = undefined;
        if (!accepted) acceptance.resolve();
        completion.resolve();
        turnReservation = undefined;
        chatVersion++;
        busy = false;
      }
      if (response) json(response.status, response.data);
    }
  }

  // The host chooses its session mode once. Offline fixtures can use some
  // actions without a connection header. Always check the current login at dispatch.
  const hasSession = Boolean(session);
  const postActions = {
    quota: {run: handleQuota, bound: true},
    memory: {run: handleMemory, bound: true},
    conversation: {run: handleConversation, bound: false},
    lesson: {run: handleLesson, bound: false},
    turn: {run: handleTurn, bound: hasSession},
    'external-check': {run: handleTurn, bound: false},
    login: {run: handleLogin, bound: false},
    'login-cancel': {run: handleLogin, bound: false},
    logout: {run: handleLogin, bound: hasSession},
    interrupt: {run: handleTurnControl, bound: hasSession},
    answer: {run: handleTurnControl, bound: hasSession},
    steer: {run: handleTurnControl, bound: true},
    reference: {run: handleLessonContext, bound: hasSession},
    'context-read': {run: handleLessonContext, bound: hasSession},
    'context-remove': {run: handleLessonContext, bound: hasSession},
    collection: {run: handleCollection, bound: true},
    'work-mode': {run: handleWorkMode, bound: true},
    automation: {run: handleAutomation, bound: true},
    model: {run: handleModel, bound: true},
    'media-preview': {run: handleMediaPreview, bound: true},
    'artifact-preview': {run: handleArtifactRequest, bound: true},
    'artifact-open': {run: handleArtifactRequest, bound: true},
    'artifact-adopt': {run: handleArtifactRequest, bound: true},
    suggest: {run: handleSuggestion, bound: true},
    'website-access': {run: handleWebsiteAccess, bound: true},
  };

  async function handle(req, res, url) {
    const json = (status, data) => {
      res.writeHead(status, {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'});
      res.end(JSON.stringify(data));
    };
    try {
      const action = url.pathname.slice(lessonChatPrefix.length);
      if (session && req.method === 'GET' && action === 'session') {
        const {phase, detail, model, effort, models, searchAvailable} = connectionStatus();
        return json(200, {phase, detail, model, effort, models, searchAvailable, busy, chatVersion});
      }
      if (req.method === 'GET' && action === 'state' && req.headers['x-tafelraum-agent'] === '1') {
        const after = url.searchParams.get('after');
        if (after && liveTurn && url.searchParams.get('version') === String(chatVersion)
            && (url.searchParams.get('conversationId') || chats.selectedId) === liveTurn.conversationId) {
          const account = login;
          const controller = new AbortController();
          const disconnect = () => controller.abort();
          res.once('close', disconnect);
          try { await liveTurn.waitForUpdate(after, controller.signal); }
          finally { res.off('close', disconnect); }
          if (res.destroyed) return;
          if (closing || account !== login) return json(409, {error: 'Die ChatGPT-Verbindung wurde geändert.'});
        }
        // Recheck the archive, login, grants and live sources after waiting.
        return await readChatState(url, json);
      }
      if (req.method !== 'POST' || !Object.hasOwn(postActions, action)) return json(404, {error: 'Seite nicht gefunden.'});
      if (req.headers.origin !== previewOrigin || req.headers['content-type'] !== 'application/json') {
        return json(403, {error: 'Diese Aktion ist nur aus der lokalen Vorschau möglich.'});
      }
      if (closing) return json(409, {error: 'Die Vorschau wird beendet.'});
      const {run, bound} = postActions[action];
      const connectionId = req.headers['x-tafelraum-chat-connection'];
      const disconnectPending = action === 'logout' && !login && session?.status().canDisconnect && !connectionId;
      if (bound && !disconnectPending && (!login || connectionId !== login.id)) {
        return json(409, {error: 'Die ChatGPT-Verbindung wurde geändert.'});
      }
      return await run({action, req, res, json});
    } catch (error) {
      const status = session?.status();
      if (!res.headersSent && status?.phase === 'error' && !login && status.detail) return json(409, {error: status.detail});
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
      invalidateAccess();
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
    async startFixture(modelEndpoint) {
      retire(connection);
      endAutomation();
      await Promise.all([login?.browser?.close(), files.closeProfileReader()]);
      login = {modelEndpoint, recipient: digest(['fixture', modelEndpoint]), id: randomUUID()};
      chatVersion++;
    },
    async close({logout = false} = {}) {
      closing = true;
      clearBrowserPreview();
      endAutomation();
      artifactAction?.controller.abort();
      retire(connection);
      const browserClosed = login?.browser?.close();
      login = undefined;
      try {
        await Promise.all([turnReservation?.finished, artifactAction?.done, contextRemoval, collectionChange, workModeChange, conversationChange, runtimeOpening, browserClosed, ...retired.keys(), session?.close({logout})]);
      } finally {
        await files.closeProfileReader();
      }
    },
  };
}
