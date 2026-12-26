import {recordSpeech} from './speech-live.mjs';
import {approveMedia, liveVoices, spokenLine} from './media-approval.mjs';
import {generateImage} from './media-image.mjs';
import {kitRoot, packaged} from './host-layout.mjs';

// The installed kit is verified in prepareRuntime before a turn can reach
// this point. The agent has read-only access. No provider loads model code.
export function personalMedia(approval, imageProvider = generateImage) {
  return {
    async approve(options) {
      const {request, signal, reservation, chatgpt, references, checkAccess} = options;
      const nativeSignal = approval?.mediaSignal?.();
      const requestSignal = reservation?.signal ?? signal;
      const cancellation = nativeSignal ? AbortSignal.any([requestSignal, nativeSignal]) : requestSignal;
      cancellation.throwIfAborted();
      const speech = request.kind === 'speech' ? await import(packaged
        ? new URL('scripts/lesson-realtime.mjs', kitRoot) : '../../scripts/lesson-realtime.mjs') : undefined;
      const live = speech && liveVoices.includes(request.voice);
      const audio = live && await import(packaged
        ? new URL('scripts/lesson-audio.mjs', kitRoot) : '../../scripts/lesson-audio.mjs');
      const manual = reservation ? undefined : await approveMedia({...options, signal: cancellation, approval});
      const dialogue = !live && request.dialogue ? speech.createSpeechDialogue(cancellation, options.dialogueCue) : undefined;
      let next = 0;
      const expires = performance.now() + 8 * 60_000;
      return {
        ...(manual && speech && {maximumUsd: manual.maximumUsd}),
        signal: cancellation,
        close: dialogue?.close,
        async send(index) {
          cancellation.throwIfAborted();
          if (index !== next || index >= (speech ? request.segments.length : 1) || performance.now() >= expires) {
            throw Error('Medienfreigabe verbraucht oder abgelaufen.');
          }
          next++;
          if (!speech) {
            reservation?.begin(index);
            return imageProvider({chatgpt, request, references, signal: cancellation, checkAccess});
          }
          const apiKey = reservation ? reservation.begin(index) : manual.apiKey;
          const {text, voice, direction} = spokenLine(request, index);
          const line = {apiKey, text, voice, direction, signal: cancellation};
          const previous = request.dialogue && index ? spokenLine(request, index - 1).text : options.dialogueCue?.text;
          const {wav, durationMs, usage, transcript} = live
            ? await recordSpeech({...line, previous, waveHeader: audio.waveHeader})
            : await (dialogue ?? speech).synthesizeSpeech(line);
          return {wav, durationMs, usage, transcriptCheck: !transcript ? 'unavailable'
            : speech.speechTranscriptMatches(text, transcript) ? 'match' : 'review'};
        },
      };
    },
  };
}
