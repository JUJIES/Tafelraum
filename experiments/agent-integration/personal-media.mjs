import {approveMedia} from './media-approval.mjs';
import {generateImage} from './media-image.mjs';
import {kitRoot, packaged} from './host-layout.mjs';

// The installed kit is verified in prepareRuntime before a turn can reach
// this point. The agent has read-only access. No provider loads model code.
export function personalMedia(approval) {
  return {
    async approve(options) {
      const {request, signal, reservation, estimatedCents} = options;
      const nativeSignal = approval?.mediaSignal?.();
      const requestSignal = reservation?.signal ?? signal;
      const cancellation = nativeSignal ? AbortSignal.any([requestSignal, nativeSignal]) : requestSignal;
      cancellation.throwIfAborted();
      const speech = request.kind === 'speech' ? await import(packaged
        ? new URL('scripts/lesson-realtime.mjs', kitRoot) : '../../scripts/lesson-realtime.mjs') : undefined;
      const manual = reservation ? undefined : await approveMedia({...options, signal: cancellation, approval});
      const maximumUsd = manual?.maximumUsd ?? estimatedCents / 100;
      let next = 0;
      const expires = performance.now() + 8 * 60_000;
      return {
        maximumUsd,
        signal: cancellation,
        async send(index) {
          cancellation.throwIfAborted();
          if (index !== next || index >= (speech ? request.segments.length : 1) || performance.now() >= expires) {
            throw Error('Medienfreigabe verbraucht oder abgelaufen.');
          }
          next++;
          const apiKey = reservation ? reservation.begin(index) : manual.apiKey;
          if (!speech) return generateImage({apiKey, signal: cancellation, prompt: request.prompt, size: request.size});
          const text = request.segments[index];
          const {wav, durationMs, usage, transcript} = await speech.synthesizeSpeech({apiKey, text, voice: request.voice, signal: cancellation});
          return {wav, durationMs, usage, transcriptCheck: !transcript ? 'unavailable'
            : speech.speechTranscriptMatches(text, transcript) ? 'match' : 'review'};
        },
      };
    },
  };
}
