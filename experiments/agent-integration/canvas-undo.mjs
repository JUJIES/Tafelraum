// One candidate per host. Only the teacher canvas holds the inverse.
// Never include the session or the undo capability in a stored chat receipt.
export function createCanvasUndo() {
  let latest;
  return {
    async record(connectionId, conversationId, {undo, ...effect}, persist) {
      if (!['canvas', 'placement', 'clip', 'canvasUndo'].includes(effect.kind)) return persist(effect);
      const {id, lessonId, status} = effect;
      if (status === 'pending') latest = {connectionId, conversationId, id, lessonId};
      const entry = latest;
      const matches = entry && entry.id === id && entry.lessonId === lessonId &&
        entry.connectionId === connectionId && entry.conversationId === conversationId;
      if (matches && status === 'uncertain') latest = undefined;
      await persist(effect);
      if (matches && entry === latest && status === 'confirmed' && effect.kind !== 'canvasUndo' &&
        undo?.id && undo.session && undo.revision && undo.revision === effect.revision) {
        entry.proof = Object.freeze({effectId: id, id: undo.id, session: undo.session, revision: undo.revision, lessonId});
      }
    },
    get(connectionId, conversationId) {
      if (connectionId && latest?.connectionId === connectionId && latest.conversationId === conversationId) {
        return latest.proof;
      }
    },
  };
}
