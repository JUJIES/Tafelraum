import {assessSentence} from './sentence-assessment-core.mjs';
import {sentenceTasks} from './sentence-check-tasks.mjs';
import {validSentenceRequest} from './sentence-check-contract.mjs';

const fail = (status, message) => { throw Object.assign(new Error(message), {status}); };

// One instance per host. The host must atomically consume a single-use teacher
// approval bound to its session, lesson, material and the exact validated input.
// The fourth argument is host context, never part of the HTML request.
export function createDirectSentenceGateway({keyStore, request = fetch, consumeApproval} = {}) {
  let pending = 0;
  return async (capability, data, signal, context) => {
    if (capability?.protocol !== 'tafelraum-v1' || !validSentenceRequest(data, capability.projectId)) {
      fail(400, 'Invalid sentence check.');
    }
    const {projectId, sceneId, questionId, value, assessment} = data;
    const target = sentenceTasks[projectId]?.[sceneId]?.[questionId];
    if (!target || target.family !== assessment.family || target.partOfSpeech !== assessment.partOfSpeech
      || JSON.stringify(target.forms) !== JSON.stringify(assessment.forms)) {
      fail(409, 'The task has changed. Reload the activity.');
    }
    if (pending >= 2) fail(429, 'Two sentences are already being checked. Try again shortly.');
    pending++;
    try {
      signal?.throwIfAborted();
      const input = Object.freeze({projectId, sceneId, questionId, value});
      if (!keyStore || !consumeApproval || await consumeApproval(input, context) !== true) {
        fail(403, 'Teacher approval required.');
      }
      signal?.throwIfAborted();
      const apiKey = await keyStore.read(context);
      signal?.throwIfAborted();
      return await assessSentence({target, value, apiKey, request, signal});
    } finally {
      pending--;
    }
  };
}
