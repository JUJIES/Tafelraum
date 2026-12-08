const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const proofVersion = /^[mh]:[a-f0-9]{64}$/;
export const proofKind = version => version[0];

export function validCollectionDependencies({contexts, materials, conversations, collection} = {}) {
  const nonempty = value => typeof value === 'string' && value.length > 0;
  const validId = id => nonempty(id) && id.length <= 200;
  const validFileId = id => typeof id === 'string' && /^[a-f0-9]{64}$/.test(id);
  const all = (value, check) => Array.isArray(value) && value.every(check);
  const pair = (value, check) => Array.isArray(value) && value.length === 2 && check(...value);
  return typeof collection === 'boolean'
    && all(contexts, value => pair(value, (id, files) => validId(id) && all(files, validFileId)))
    && all(materials, value => pair(value, (id, source) => {
      if (!validId(id) || !nonempty(source?.archivePath) || !all(source.paths, nonempty)
        || !all(source.versions, item => pair(item, (path, version) => nonempty(path)
          && typeof version === 'string' && proofVersion.test(version)))) return false;
      const paths = new Set(source.paths);
      return new Set(source.versions.map(([path]) => path)).size === paths.size
        && new Set(source.versions.map(([path, version]) => JSON.stringify([path, proofKind(version)]))).size === source.versions.length
        && source.versions.every(([path]) => paths.has(path));
    }))
    && all(conversations, id => typeof id === 'string' && uuid.test(id));
}

export function completeExchange(message) {
  return typeof message?.question === 'string' && typeof message?.answer === 'string'
    && Boolean(message.question.trim() && message.answer.trim())
    && message.status === 'completed' && !message.interrupted;
}

export function eligibleRecall(message, {recipient, collection, scope, restrictToLesson}) {
  const dependencies = message?.dependencies;
  if (!recipient || message?.recipient !== recipient || typeof message.turnId !== 'string' || !uuid.test(message.turnId)
    || !completeExchange(message) || dependencies?.shareable !== true
    || !validCollectionDependencies(dependencies)) return false;
  const destination = message.destination ?? undefined;
  const attachments = message.attachments ?? [];
  const destinationFiles = new Set(dependencies.contexts.filter(([id]) => id === destination).flatMap(([, files]) => files));
  if (!Array.isArray(attachments) || attachments.length > destinationFiles.size) return false;
  if (collection) return true;
  if (dependencies.collection || dependencies.conversations.length) return false;
  if (!restrictToLesson) return true;
  // Catalogue entries carry visibility only. Reading files outside the
  // implicit start lesson still requires the separate collection grant.
  return destination === scope
    && dependencies.contexts.every(([id, files]) => !files.length || id === scope)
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
  let remaining = 16000;
  for (let index = conversation.messages.length - 1; index >= (conversation.legacyMessageCount ?? 0); index--) {
    const message = conversation.messages[index];
    if (!eligibleRecall(message, access)) continue;
    const question = recalledQuestion(message);
    const length = question.length + message.answer.length;
    if (length > remaining || !await verify(message.dependencies)) continue;
    selected.push({question, answer: message.answer, dependencies: message.dependencies});
    remaining -= length;
    if (selected.length === 4 || remaining === 0) break;
  }
  return selected.reverse();
}
