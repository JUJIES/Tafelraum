const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const proofVersion = /^[mh]:[a-f0-9]{64}$/;

export function validCollectionDependencies({contexts, materials, conversations, collection} = {}) {
  const nonempty = value => typeof value === 'string' && value.length > 0;
  const validId = id => nonempty(id) && id.length <= 200;
  const validFileId = id => typeof id === 'string' && /^[a-f0-9]{64}$/.test(id);
  const all = (value, check) => Array.isArray(value) && value.every(check);
  const pair = (value, check) => Array.isArray(value) && value.length === 2 && check(...value);
  return typeof collection === 'boolean'
    && all(contexts, value => pair(value, (id, files) => validId(id) && all(files, validFileId)))
    && all(materials, value => pair(value, (id, source) =>
      validId(id) && nonempty(source?.archivePath) && all(source.paths, nonempty)
      && (source.revocations === undefined || all(source.revocations, item =>
        pair(item, (path, token) => source.paths.includes(path) && typeof token === 'string' && uuid.test(token)))
        && new Set(source.revocations.map(([path]) => path)).size === source.revocations.length)))
    && all(conversations, id => typeof id === 'string' && uuid.test(id));
}

export function completeExchange(message) {
  return typeof message?.question === 'string' && typeof message?.answer === 'string'
    && Boolean(message.question.trim() && message.answer.trim())
    && message.status === 'completed' && !message.interrupted;
}

export function eligibleRecall(message, access) {
  return completeExchange(message) && authorizedSources(message, access);
}

export function eligibleCheckpoint(message, access) {
  return (completeExchange(message) || interruptedRequest(message, access)) && authorizedSources(message, access);
}

function interruptedRequest(message, {recipient}) {
  return message?.status === 'interrupted' && message.interrupted === true
    && Boolean(recipient) && message.recipient === recipient
    && typeof message.question === 'string' && Boolean(message.question.trim());
}

function authorizedSources(message, {collection, scope, restrictToLesson}) {
  const dependencies = message?.dependencies;
  if (typeof message?.turnId !== 'string' || !uuid.test(message.turnId)
    || dependencies?.shareable !== true
    || !validCollectionDependencies(dependencies)) return false;
  const destination = message.destination ?? undefined;
  const attachments = message.attachments ?? [];
  const destinationFiles = new Set(dependencies.contexts.filter(([id]) => id === destination).flatMap(([, files]) => files));
  if (!Array.isArray(attachments)
    || (dependencies.chatAttachments !== true && attachments.length > destinationFiles.size)) return false;
  if (collection) return true;
  if (dependencies.collection || dependencies.conversations.length) return false;
  if (!restrictToLesson) return true;
  // Catalogue entries carry visibility only. Reading files outside the
  // implicit start lesson still requires the separate collection grant.
  return dependencies.contexts.every(([id, files]) => !files.length || id === scope)
    && dependencies.materials.every(([id]) => id === scope);
}

// Only native acceptance establishes that a correction was part of this exchange.
// Keep the original question intact in storage and count the full history payload.
export function recalledQuestion(message) {
  const hints = message.steering?.filter(item => item.status === 'accepted') ?? [];
  return [message.question, ...hints.map(item => 'Hinweis während des damaligen Auftrags: ' + item.text)].join('\n');
}

export async function selectAutomaticRecall(conversation, access, verify) {
  const selected = [];
  if (!['active', 'archived'].includes(conversation?.status)) return selected;
  // Reserve room for current inputs, system instructions and tool calls.
  let remaining = 128 * 1024;
  // Only a contiguous tail of interruptions can refer to the current unfinished task.
  let inInterruptedTail = true;
  for (let index = conversation.messages.length - 1; index >= (conversation.legacyMessageCount ?? 0); index--) {
    const message = conversation.messages[index];
    // A missing checkpoint can still leave the original teacher input. Never
    // manufacture an assistant response from interrupted output.
    const inputOnly = inInterruptedTail && interruptedRequest(message, access) && authorizedSources(message, access);
    inInterruptedTail = false;
    if (!inputOnly && !eligibleRecall(message, access)) continue;
    const question = inputOnly ? message.question : recalledQuestion(message);
    const length = Buffer.byteLength(JSON.stringify(inputOnly ? [question] : [question, message.answer]));
    if (length > remaining || !await verify(message.dependencies)) continue;
    inInterruptedTail = inputOnly;
    selected.push(inputOnly ? {question} : {question, answer: message.answer, dependencies: message.dependencies});
    remaining -= length;
    if (remaining === 0) break;
  }
  return selected.reverse();
}
