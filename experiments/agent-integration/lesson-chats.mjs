import {createHash, randomUUID} from 'node:crypto';
import {checkedInputReferences} from './lesson-references.mjs';
import {attachment} from './lesson-files.mjs';
import {textSection} from './document-read.mjs';
import {diagnosticTurnLimit} from './turn-diagnostics.mjs';

const defaultTitle = 'Neues Gespräch';
const statuses = ['active', 'archived', 'trash'];
const turnStatuses = ['running', 'completed', 'interrupted'];
const sha256 = /^[a-f0-9]{64}$/;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function stableId(name) {
  const hash = createHash('sha256').update('tafelraum/conversations/v2/' + name).digest('hex');
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-8${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}

const fold = text => text.toLocaleLowerCase('de');
const matchesText = (text, needle) => fold(text).includes(needle);
const acceptedHints = message => (message.steering ?? []).filter(item => item.status === 'accepted')
  .map(item => item.text).join('\n');

function excerpt(text, needle, limit) {
  const offset = Math.max(0, fold(text).indexOf(needle) - 100);
  if (!offset && text.length <= limit) return {text};
  return {text: (offset ? '…' : '') + text.slice(offset, offset + limit) + (offset + limit < text.length ? '…' : ''),
    coverage: {offset, end: Math.min(offset + limit, text.length), totalCharacters: text.length}};
}

function excerptTurn(message, index, needle) {
  const result = {index, turnId: message.turnId};
  for (const [field, text, limit] of [
    ['question', message.question, 400], ['answer', message.answer, 900], ['steering', acceptedHints(message), 500],
  ]) {
    if (!text && field === 'steering') continue;
    const part = excerpt(text, needle, limit);
    result[field] = part.text;
    if (part.coverage) (result.coverage ??= {})[field] = part.coverage;
  }
  return result;
}

function checkCursor(cursor) {
  if (cursor && (typeof cursor.id !== 'string' || !Number.isSafeInteger(cursor.index) || cursor.index < 0)) {
    throw Error('Verwende die Gesprächs-ID und den Beitragsindex aus dem Suchergebnis.');
  }
}

// Keep the existing per-conversation and response bounds. Inspect one
// additional authorized hit to distinguish a complete page from a partial one.
function searchPage() {
  const matches = [];
  let last;
  let next;
  let remaining = 16_000;
  return {matches, get next() { return next; }, append(info, item) {
    let group = matches.at(-1);
    const newGroup = group?.id !== info.id;
    const length = JSON.stringify(item).length;
    if (last && ((newGroup ? matches.length >= 5 : group.excerpts.length >= 3) || length > remaining)) {
      next = last;
      return false;
    }
    if (newGroup) {
      group = {...info, excerpts: []};
      matches.push(group);
    }
    group.excerpts.push(item);
    remaining -= length;
    last = {id: info.id, index: item.index};
    return true;
  }};
}

function newConversation(id, now = new Date().toISOString()) {
  return {schemaVersion: 2, id, revision: 0, draftVersion: 0, title: defaultTitle,
    status: 'active', createdAt: now, updatedAt: now, messages: [], draft: null};
}

function isExchange(message) {
  return isText(message?.question) && isText(message.answer) && validList(message.steering, entry =>
    isText(entry?.id) && uuid.test(entry.id)
    && isText(entry.text) && entry.text.length <= 2000 && Boolean(entry.text.trim())
    && ['pending', 'accepted', 'uncertain'].includes(entry.status))
    && (!message.steering || new Set(message.steering.map(entry => entry.id)).size === message.steering.length);
}

function validList(value, validate) {
  return value === undefined || (Array.isArray(value) && value.every(validate));
}

const isText = value => typeof value === 'string';
const hasSource = value => isText(value?.lessonId) && isText(value.title);
const isReference = value => hasSource(value) && (value.kind === 'lesson'
  || (value.kind === 'material' && isText(value.path)) || (value.kind === 'clip' && isText(value.clipId)));

function isLegacyExchange(message) {
  return isExchange(message) && ['turnId', 'requestHash', 'recipient', 'dependencies', 'effects', 'status', 'steering', 'diagnostics']
    .every(field => !Object.hasOwn(message, field))
    && validList(message.attachments, isText) && validList(message.progress, isText)
    && validList(message.references, isReference)
    && validList(message.sources, source => hasSource(source) && isText(source.lesson)
      && (source.path === undefined || isText(source.path)))
    && (message.interrupted === undefined || typeof message.interrupted === 'boolean');
}

function ownerIsAlive(owner, storeId) {
  if (!owner || owner.storeId !== storeId || !Number.isSafeInteger(owner.pid) || owner.pid < 1) return false;
  try {
    process.kill(owner.pid, 0);
    return true;
  } catch (error) {
    // Lack of permission is not evidence that the owner exited.
    if (error.code !== 'ESRCH') return true;
    return false;
  }
}

function checkedRecord(id, record) {
  if (record?.schemaVersion !== 2 || record.id !== id) throw Error('Ungültiger privater Gesprächsdatensatz.');
  if (record.status === 'purged') return record;
  if (!statuses.includes(record.status) || typeof record.title !== 'string'
      || !Number.isSafeInteger(record.revision) || record.revision < 0
      || !Number.isSafeInteger(record.draftVersion) || record.draftVersion < 0
      || !Array.isArray(record.messages) || !record.messages.every(isExchange)
      || (Object.hasOwn(record, 'legacyLessonId') && (typeof record.legacyLessonId !== 'string'
        || stableId(createHash('sha256').update(record.legacyLessonId).digest('hex')) !== id
        || !Number.isSafeInteger(record.legacyMessageCount) || record.legacyMessageCount < 1
        || record.legacyMessageCount > record.messages.length
        || !record.messages.slice(0, record.legacyMessageCount).every(isLegacyExchange)))) {
    throw Error('Ungültiger privater Gesprächsdatensatz.');
  }
  return record;
}

function byActivity(field) {
  return (a, b) => {
    const first = Date.parse(a[field]);
    const second = Date.parse(b[field]);
    if (Number.isFinite(first) && Number.isFinite(second) && first !== second) return second - first;
    if (Number.isFinite(first) !== Number.isFinite(second)) return Number.isFinite(first) ? -1 : 1;
    return a.id.localeCompare(b.id);
  };
}

function stale() {
  return Object.assign(Error('Das Gespräch wurde inzwischen geändert. Lade es erneut.'), {status: 409});
}

function checkedDraft(draft) {
  if (draft === null) return null;
  const {text, attachments, saved, keep, contextLessonId, recall, clientTurnId} = draft ?? {};
  if (typeof text !== 'string' || text.length > 2000 || !Array.isArray(attachments) || !Array.isArray(saved)
      || attachments.length + saved.length > 4 || !saved.every(id => typeof id === 'string' && sha256.test(id))
      || typeof keep !== 'boolean'
      || (contextLessonId !== undefined && (typeof contextLessonId !== 'string' || !contextLessonId || contextLessonId.length > 1024))
      || (recall !== undefined && (!Array.isArray(recall) || new Set(recall).size !== recall.length
        || !recall.every(index => Number.isSafeInteger(index) && index >= 0)))
      || (clientTurnId !== undefined && (typeof clientTurnId !== 'string' || !uuid.test(clientTurnId)))) {
    throw Error('Ungültiger Gesprächsentwurf.');
  }
  const inputReferences = checkedInputReferences(draft.inputReferences);
  return {text, ...(inputReferences.length && {inputReferences}), attachments: attachments.map(file => {
    const {name, type, data} = attachment(file);
    return {name, type, data};
  }), saved: [...saved], keep,
  ...(contextLessonId !== undefined ? {contextLessonId} : {}),
  ...(recall !== undefined ? {recall: [...recall]} : {}),
  ...(clientTurnId !== undefined ? {clientTurnId} : {})};
}

function settleReceipts(entries) {
  return entries.map(entry => entry.status === 'pending' ? {...entry, status: 'uncertain'} : entry);
}

// Only a running turn can still receive confirmation. Use the same rule for
// normal completion, explicit interruption and recovery after process loss.
function settleTurn(exchange, status = exchange.status) {
  if (status === 'running') return exchange;
  return {...exchange, status, ...(status === 'interrupted' && {interrupted: true}),
    ...(exchange.effects && {effects: settleReceipts(exchange.effects)}),
    ...(exchange.steering && {steering: settleReceipts(exchange.steering)})};
}

export async function createConversations(files) {
  const records = new Map((await files.conversations()).map(([id, record]) => [id, checkedRecord(id, record)]));
  let {selection, order} = await files.conversationView();
  let pending = Promise.resolve();
  let skippedLegacy = 0;
  const owner = {pid: process.pid, id: randomUUID(), storeId: files.conversationStoreId};

  const serialize = operation => {
    const run = pending.then(operation);
    pending = run.catch(() => {});
    return run;
  };

  async function write(record, previous, options) {
    const result = await files.writeConversation(record, previous, options);
    if (!result.conflict) {
      records.set(record.id, record);
    } else if (result.record) {
      records.set(record.id, checkedRecord(record.id, result.record));
    } else {
      records.delete(record.id);
    }
    return !result.conflict;
  }

  for (const [key, history] of await files.legacyHistories()) {
    const id = stableId(key);
    if (records.has(id)) continue; // An existing tombstone also owns this address.
    if (!history || !history.messages.every(isLegacyExchange)) {
      skippedLegacy++;
      continue;
    }
    if (!history.messages.length) continue;
    // The old folder identifies the on-disk origin, not a confirmed teaching
    // source. In the absence of a catalogue, import all V1 records as archived.
    const updatedAt = typeof history.updatedAt === 'string' && Number.isFinite(Date.parse(history.updatedAt))
      ? history.updatedAt : null;
    const title = questionTitle(history.messages[0].question) || 'Früherer Stundenchat';
    await write({...newConversation(id, null), title, status: 'archived', updatedAt,
      legacyLessonId: history.lessonId, legacyUpdatedAt: updatedAt, legacyMessageCount: history.messages.length,
      messages: history.messages});
  }
  if (!records.size && !await write(newConversation(randomUUID()), undefined, {initial: true})) {
    for (const [id, record] of await files.conversations()) records.set(id, checkedRecord(id, record));
  }

  for (const record of records.values()) {
    if (!record.messages?.some(message => message.turnId && message.status === 'running')
        || ownerIsAlive(record.runningOwner, owner.storeId)) continue;
    const {runningOwner, ...recovered} = record;
    await write({...recovered, revision: record.revision + 1,
      messages: record.messages.map(message => message.turnId && message.status === 'running' ? settleTurn(message, 'interrupted') : message)}, record);
  }

  function get(id) {
    const record = records.get(id);
    return record?.status === 'purged' ? undefined : record;
  }

  // Polling an unchanged conversation must not clone its history or attachment bytes.
  function version(id) {
    const record = get(id);
    if (record) return {id, revision: record.revision, draftVersion: record.draftVersion, status: record.status};
  }

  function list(manual = true) {
    // Stable sort leaves new conversations above the ordered rows, newest first.
    const rank = new Map((manual ? order : []).map((id, index) => [id, index]));
    return [...records.values()].filter(record => statuses.includes(record.status)).sort(byActivity('updatedAt'))
      .sort((a, b) => (rank.get(a.id) ?? -1) - (rank.get(b.id) ?? -1))
      .map(({id, title, revision, status, createdAt, updatedAt, legacyLessonId}) =>
        ({id, title, revision, status, createdAt, updatedAt, ...(legacyLessonId !== undefined && {legacyLessonId})}));
  }

  function selectedId() {
    if (get(selection)) return selection;
    const available = list(false);
    return available.find(record => record.status === 'active')?.id
      ?? available.find(record => record.status === 'archived')?.id;
  }

  async function select(id) {
    await files.selectConversation(id);
    selection = id;
  }

  const change = input => serialize(async () => {
    const {op, conversationId, revision, title, confirmed, draft, draftVersion} = input;
    if (op === 'order') {
      const {ids, previous} = input;
      const visible = list().filter(item => item.status !== 'trash');
      const requested = new Set(Array.isArray(ids) ? ids : []);
      if (!Array.isArray(previous) || previous.length !== visible.length || !Array.isArray(ids)
        || ids.length !== visible.length || visible.some(({id}, i) => previous[i] !== id || !requested.has(id))) throw stale();
      if (!await files.orderConversations(order, ids)) throw stale();
      order = [...ids];
      return selectedId();
    }
    if (op === 'create') {
      const record = newConversation(randomUUID());
      if (title !== undefined) {
        record.title = checkedTitle(title);
        record.customTitle = true;
      }
      if (!await write(record)) throw stale();
      await select(record.id);
      return record.id;
    }
    const record = get(conversationId);
    if (!record && op === 'purge' && confirmed === true && records.get(conversationId)?.status === 'purged') return selectedId();
    if (!record) throw stale();
    if (op === 'select') {
      await select(record.id);
      return record.id;
    }

    const next = {...record};
    if (op === 'draft') {
      if (record.draftVersion !== draftVersion) throw stale();
      if (record.status === 'trash') throw Error('Im Papierkorb kann kein Entwurf gespeichert werden.');
      next.draft = checkedDraft(draft);
      next.draftVersion++;
    } else {
      if (record.revision !== revision) throw stale();
      const statusChange = ['archive', 'restore', 'trash', 'purge'].includes(op);
      if (statusChange && record.messages.some(message => message.turnId && message.status === 'running')) {
        throw stale();
      }
      switch (op) {
        case 'rename':
          next.title = checkedTitle(title);
          next.customTitle = true;
          break;
        case 'archive':
          if (record.status !== 'active') throw stale();
          next.status = 'archived';
          break;
        case 'restore':
          if (record.status === 'active') throw stale();
          next.status = record.status === 'trash' && record.statusBeforeTrash === 'archived' ? 'archived' : 'active';
          delete next.statusBeforeTrash;
          break;
        case 'trash':
          if (record.status === 'trash') throw stale();
          next.statusBeforeTrash = record.status;
          next.status = 'trash';
          break;
        case 'purge':
          if (record.status !== 'trash' || confirmed !== true) throw Error('Bestätige die endgültige Löschung im Papierkorb.');
          if (!await write({schemaVersion: 2, id: record.id, status: 'purged'}, record)) throw stale();
          return selectedId();
        default:
          throw Error('Unbekannte Gesprächsoperation.');
      }
      next.revision++;
      next.updatedAt = new Date().toISOString();
    }
    if (!await write(next, record)) throw stale();
    return record.id;
  });

  const putTurn = (conversationId, exchange) => serialize(async () => {
    const record = get(conversationId);
    if (!record || record.status === 'trash') throw stale();
    if (!isExchange(exchange) || typeof exchange.turnId !== 'string' || !exchange.turnId
        || typeof exchange.requestHash !== 'string' || !exchange.requestHash || !turnStatuses.includes(exchange.status)) {
      throw Error('Ungültiger Gesprächsauftrag.');
    }
    const index = record.messages.findIndex(message => message.turnId === exchange.turnId);
    const previous = record.messages[index];
    const runningIndex = record.messages.findIndex(message => message.turnId && message.status === 'running');
    if (runningIndex !== -1 && (record.runningOwner?.id !== owner.id || runningIndex !== index)) throw stale();
    if (previous && (previous.requestHash !== exchange.requestHash
        || (previous.status !== 'running' && exchange.status === 'running'))) throw stale();
    const messages = [...record.messages];
    const next = structuredClone(settleTurn(exchange));
    if (index < 0) messages.push(next);
    else messages[index] = next;
    if (next.diagnostics && !previous) {
      let retained = 0;
      for (let i = messages.length - 1; i >= 0; i--) {
        if (!messages[i].diagnostics || ++retained <= diagnosticTurnLimit) continue;
        const {diagnostics, ...older} = messages[i];
        messages[i] = older;
      }
    }
    const nextRecord = {...record, messages, revision: record.revision + 1, updatedAt: new Date().toISOString()};
    if (!record.messages.length && record.title === defaultTitle && !record.customTitle) {
      nextRecord.title = conversationTitle(exchange.question) || defaultTitle;
    }
    if (next.status === 'running') nextRecord.runningOwner = owner;
    else delete nextRecord.runningOwner;
    if (!await write(nextRecord, record)) {
      throw stale();
    }
  });

  async function searchCollection(query, canRead, conversationId, {after, passage, receipts, readEffects} = {}) {
    if (typeof query !== 'string' || query.length > 200) throw Error('Gib einen Suchtext mit bis zu 200 Zeichen ein.');
    if (typeof canRead !== 'function') throw Error('Für die Sammlungssuche fehlt die Quellenprüfung.');
    checkCursor(after ?? passage);
    const needle = fold(query.trim());
    const knownIds = conversationId ? [conversationId] : [...records.keys()];
    const candidates = (knownIds.length ? await files.readConversations(knownIds) : [])
      .map(([id, record]) => checkedRecord(id, record))
      .filter(record => record.status === 'active' || record.status === 'archived')
      .sort(byActivity('updatedAt'));
    const page = searchPage();
    let waiting = Boolean(after);
    outer: for (const record of candidates) {
      for (let index = record.messages.length - 1; index >= (record.legacyMessageCount ?? 0); index--) {
        if (waiting) {
          if (record.id === after.id && index === after.index) waiting = false;
          continue;
        }
        const message = record.messages[index];
        const {question, answer} = message;
        if (!message.turnId) continue;
        if (passage && (passage.id !== record.id || passage.index !== index)) continue;
        if (receipts) {
          if (!['completed', 'interrupted'].includes(message.status) || !message.effects?.length
            || !matchesText(question, needle)) continue;
        } else if (message.status !== 'completed' || message.interrupted || !question.trim() || !answer.trim() ||
          (!passage && ![question, answer, acceptedHints(message)].some(text => matchesText(text, needle)))) continue;
        if (await canRead(record, message, index) !== true) continue;

        const info = {id: record.id, revision: record.revision};
        if (receipts) {
          const details = await readEffects(message, passage?.offset ?? 0);
          if (!details.effects.length) continue;
          if (!page.append(info, {index, turnId: message.turnId, status: message.status,
            ...details}) || passage) break outer;
        } else if (passage) {
          const field = passage.field;
          if (!['question', 'answer', 'steering'].includes(field)) throw Error('Wähle question, answer oder steering.');
          const text = field === 'steering' ? acceptedHints(message) : message[field];
          page.append(info, {index, turnId: message.turnId, passage: {...textSection(text, passage.offset), field}});
          break outer;
        } else if (!page.append(info, excerptTurn(message, index, needle))) break outer;
      }
    }
    if (waiting || (passage && !page.matches.length)) throw Error('Der Gesprächsausschnitt wurde geändert oder ist nicht verfügbar.');

    if (page.matches.length) {
      const latest = new Map(await files.readConversations(page.matches.map(({id}) => id)));
      for (const {id, revision} of page.matches) {
        const record = latest.has(id) && checkedRecord(id, latest.get(id));
        if (!record || record.revision !== revision || record.status === 'trash' || record.status === 'purged') {
          throw Error('Eine Gesprächsquelle wurde während der Suche geändert.');
        }
      }
    }
    return {scope: conversationId ? 'conversation' : 'collection', corpus: 'v2',
      ...(receipts ? {receipts: true} : {}), truncated: Boolean(page.next), next: page.next, matches: page.matches};
  }

  return {list, version, get: id => structuredClone(get(id)), get selectedId() { return selectedId(); },
    // A different board only changes the projection of adopted materials.
    // Keep message text, draft files and native thread data out of this read.
    adoptedRows(id) {
      return structuredClone(get(id)?.messages.flatMap(({status, recipient, dependencies, artifacts, uploads}, index) =>
        status !== 'running' && (artifacts?.some(item => item.adoption) || uploads?.some(item => item.adoption))
          ? [{index, recipient, dependencies, artifacts, uploads}] : []) ?? []);
    },
    nativeState(id) {
      const last = get(id)?.messages.at(-1);
      return {inFlight: last?.status === 'running', generation: last?.nativeThread?.generation};
    },
    purgedIds: () => [...records.values()].filter(record => record.status === 'purged').map(record => record.id),
    skippedLegacy, change, putTurn, searchCollection};
}

function questionTitle(question) {
  return question.trim().replace(/\s+/g, ' ').slice(0, 100);
}

// Name new conversations locally on first send. Keep the original question
// in the exchange and the historic import policy in questionTitle.
function conversationTitle(question) {
  const text = question.trim().replace(/\s+/gu, ' ');
  const topic = text.match(/\b(?:zum Thema|Thema:|on the topic of|topic:)\s+(.+)/iu)?.[1]
    ?? text.match(/(?:^|\s)(?:Arbeitsblatt|Übung|Unterrichtsstunde|Quiz|worksheet|exercise|lesson)\s+(?:über|zum|zur|zu|on|about)\s+(.+)/iu)?.[1];
  const subject = topic?.match(/^[„“"«]([^“”"»]+)[“”"»]/u)?.[1]
    ?? topic?.split(/[,;!?]|\.(?: |$)| (?:mit|für|with|for|ein(?:e|en)? (?:Arbeitsblatt|Quiz|Übung|Stunde)|an? (?:worksheet|quiz|exercise|lesson)) /iu)[0].trim();
  const title = subject || text.replace(/^(?:bitte |please )?(?:erstelle?|mache?|gestalte|plane|create|make|prepare) (?:mir |me )?(?:bitte )?(?:ein(?:e|en)? |an? )?(?=\S)/iu, '');
  const chars = Array.from(title);
  if (chars.length <= 42) return title;
  const prefix = chars.slice(0, 41).join('');
  return (/\s/u.test(chars[41]) ? prefix.trimEnd() : prefix.replace(/\s+\S*$/u, '') || prefix) + '…';
}

function checkedTitle(title) {
  if (typeof title !== 'string' || !title.trim() || title.length > 200) throw Error('Gib einen Gesprächstitel mit bis zu 200 Zeichen ein.');
  return title.trim();
}
