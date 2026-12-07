import {approveMedia} from './media-approval.mjs';
import {generateImage} from './media-image.mjs';
import {kitRoot, packaged} from './host-layout.mjs';

// The installed kit is verified in prepareRuntime before a turn can reach
// this point. The agent has read-only access. No provider loads model code.
export function personalMedia(approval) {
  return {
    async approve(options) {
      const {request, signal} = options;
      const speech = request.kind === 'speech' ? await import(packaged
        ? new URL('scripts/lesson-realtime.mjs', kitRoot) : '../../scripts/lesson-realtime.mjs') : undefined;
      const {apiKey, maximumUsd} = await approveMedia({...options, approval});
      let next = 0;
      const expires = performance.now() + 8 * 60_000;
      return {
        maximumUsd,
        async send(index) {
          signal.throwIfAborted();
          if (index !== next || index >= (speech ? request.segments.length : 1) || performance.now() >= expires) {
            throw Error('Medienfreigabe verbraucht oder abgelaufen.');
          }
          next++;
          if (!speech) return generateImage({apiKey, signal, prompt: request.prompt, size: request.size});
          const text = request.segments[index];
          const {wav, durationMs, usage, transcript} = await speech.synthesizeSpeech({apiKey, text, voice: request.voice, signal});
          return {wav, durationMs, usage, transcriptCheck: !transcript ? 'unavailable'
            : speech.speechTranscriptMatches(text, transcript) ? 'match' : 'review'};
        },
      };
    },
  };
}
