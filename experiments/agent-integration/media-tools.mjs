import {createHash, randomUUID} from 'node:crypto';
import {readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {AutomationDecision, automationText} from './automation-grants.mjs';
import {bindMaterialDirectory, publishMediaFile, withMaterialSnapshot, withMaterialStaging} from './workspace-material.mjs';

const sizes = ['1024x1024', '1536x1024', '1024x1536'];
const voices = ['marin', 'cedar'];
const tool = (name, description, properties, required = Object.keys(properties)) => ({
  name, description, inputSchema: {type: 'object', properties, required, additionalProperties: false},
});
export const mediaTools = [
  tool('generate_image', 'Generate one OpenAI PNG. For isolated worksheet illustrations (freigestellt, ohne Bildkasten), set background="transparent" and describe a complete subject without a backdrop. Check files[].hasTransparentPixels and inspect edges. Use stage_worksheet_pair with local assets. For scenes omit background. Describe the image in at most 1800 characters. Returns a relative workspace path. Never retry an uncertain charge.', {
    prompt: {type: 'string', maxLength: 1800}, size: {type: 'string', enum: sizes},
    background: {type: 'string', enum: ['auto', 'transparent']},
  }, ['prompt', 'size']),
  tool('synthesize_speech', 'Request one batch of 1–6 exact spoken passages, maximum 500 characters each and 1800 total. Returns ordered local mono PCM16 WAV files at 24 kHz. For a longer recording, reopen or export the original and request only the new passages. Assemble locally and offer the finished file or package with offer_material. Check fidelity and disclose the AI voice. Never retry an uncertain charge.', {
    voice: {type: 'string', enum: voices}, segments: {type: 'array', minItems: 1, maxItems: 6, items: {type: 'string', maxLength: 500}},
  }),
];
export const isMediaTool = name => mediaTools.some(tool => tool.name === name);

function validText(value, limit) {
  return typeof value === 'string' && value.trim() && value.length <= limit && value.isWellFormed()
    && !/[\p{Cc}\p{Cf}]/u.test(value.replaceAll('\n', ''));
}

function validate(name, args) {
  if (name === 'generate_image' && sizes.includes(args?.size) && validText(args.prompt, 1800)
    && Object.keys(args).every(key => ['prompt', 'size', 'background'].includes(key))
    && [undefined, 'auto', 'transparent'].includes(args.background)) {
    return Object.freeze({kind: 'image', prompt: args.prompt, size: args.size,
      ...(args.background === 'transparent' && {background: args.background})});
  }
  if (args && typeof args === 'object' && Object.keys(args).length === 2) {
    if (name === 'synthesize_speech' && voices.includes(args.voice) && Array.isArray(args.segments)
      && args.segments.length > 0 && args.segments.length <= 6 && args.segments.every(text => validText(text, 500))
      && args.segments.join('').length <= 1800) {
      return Object.freeze({kind: 'speech', voice: args.voice, segments: Object.freeze([...args.segments])});
    }
  }
  throw Error('Prüfe Text, Umfang und Format der Medienanfrage.');
}

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const maxBytes = 16 * 1024 * 1024;


function counts(usage) {
  const select = (data, keys) => Object.fromEntries(keys.filter(key => Number.isSafeInteger(data?.[key]) && data[key] >= 0)
    .map(key => [key, data[key]]));
  const result = select(usage, ['input_tokens', 'output_tokens', 'total_tokens']);
  for (const key of ['input_token_details', 'output_token_details', 'input_tokens_details', 'output_tokens_details']) {
    if (usage?.[key]) result[key] = select(usage[key], ['audio_tokens', 'text_tokens', 'image_tokens', 'cached_tokens']);
  }
  return result;
}

// A receipt is durable. A file belongs only to this generation and is never
// read back from a path chosen by the model or supplied by the WebView.
export async function previewMedia(current, id) {
  const file = current.previews.get(id);
  if (!file) return;
  return withMaterialSnapshot({sourceRoot: current.agent.workspace, sourcePath: file.path,
    stagingRoot: current.staging, maxBytes, timeout: 10000}, async path => {
    const bytes = await readFile(path);
    if (sha256(bytes) !== file.sha256) return;
    return {type: file.type, data: bytes.toString('base64')};
  });
}

export async function generatedMediaFile(current, path) {
  const match = typeof path === 'string' && /^media-([a-f0-9-]{36})\.(png|wav)$/.exec(path);
  if (!match || current.previews.get(match[1])?.path !== path) return;
  const file = await previewMedia(current, match[1]);
  if (file) return {...file, id: match[1]};
}

// Instantiate once per accepted turn. The host injects a credential broker
// and fixed providers. No argument from the model selects a transport.
export function createMediaTurn({media, liveTurn, workspace, staging, previews, recordEffect, checkpoint, checkAccess, prior = [], automation}) {
  const attempted = new Set();
  return async (name, args, cancellation) => {
    const request = validate(name, args);
    let signal = AbortSignal.any([cancellation, liveTurn.signal]);
    if (automation) signal = automation.requestSignal('media', signal);
    const checkWorkspace = await bindMaterialDirectory(workspace);
    const verify = async () => {
      signal.throwIfAborted();
      if (!await checkAccess()) throw Error('Die Freigabe ist abgelaufen.');
      await checkWorkspace();
      signal.throwIfAborted();
    };
    await verify();
    const requestDigest = sha256(JSON.stringify(request));
    const previousUncertain = prior.filter(item => item.status === 'uncertain' && item.requestDigest === requestDigest);
    const previousUncertainCents = previousUncertain.reduce((sum, item) =>
      Number.isSafeInteger(item.estimatedCents) && item.estimatedCents > 0 ? sum + item.estimatedCents : sum, 0);
    const image = request.kind === 'image';
    const units = image ? [JSON.stringify(['image', request.size, automationText(request.prompt)])]
      : request.segments.map(text => JSON.stringify(['speech', request.voice, automationText(text)]));
    const reservation = automation?.reserveMedia(units, signal);
    if (reservation && previousUncertain.length > 0) {
      reservation.finish();
      throw new AutomationDecision('Frühere Kosten für diese Medienanfrage sind unklar. Entscheide vor einer Wiederholung einzeln.');
    }
    if (!reservation) {
      if (attempted.has(request.kind)) throw Error('Für diesen Auftrag wurde diese Medienaktion schon angefragt. Nicht wiederholen.');
      attempted.add(request.kind);
    } else {
      signal = reservation.signal;
    }
    let uncertain = false;
    try {
      const grant = await media.approve({liveTurn, turnId: liveTurn.id, signal, checkAccess, request, previousUncertainCents,
        reservation, previousUncertain: previousUncertain.length > 0})
        .catch(() => { throw Error('Medienanfrage nicht freigegeben oder KI-Anschluss nicht verfügbar. Nichts gesendet.'); });
      if (!grant || typeof grant.send !== 'function' || (!reservation && (!Number.isFinite(grant.maximumUsd) || grant.maximumUsd <= 0))) {
        throw Error('Keine Medienfreigabe. Es wurde nichts gesendet.');
      }
      if (grant.signal) signal = grant.signal;
      const count = units.length;
      const batchId = randomUUID();
      const files = [];
      for (let index = 0; index < count; index++) {
        await verify();
        const id = randomUUID();
        const effect = {kind: 'media-' + request.kind, id, batchId, index, count, requestDigest,
          ...(!reservation && {estimatedCents: Math.ceil(Math.round(grant.maximumUsd * 100) / count),
            ...(index === 0 && {reservedUsd: grant.maximumUsd})}),
          title: image ? 'Bild' : 'Sprache ' + (index + 1) + '/' + count};
        await recordEffect({...effect, status: 'pending'});
        const start = performance.now();
        let confirmed = false;
        let sending = false;
        try {
          await verify();
          sending = true;
          if (!reservation) automation?.markMediaSent(units[index]);
          const result = await grant.send(index);
          await verify();
          const bytes = image ? result.png : result.wav;
          if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > maxBytes) throw Error();
          const path = 'media-' + id + (image ? '.png' : '.wav');
          await withMaterialStaging('media-', async directory => {
            await writeFile(join(directory, path), bytes, {mode: 0o600, flag: 'wx'});
            await verify();
            await publishMediaFile(directory, path, workspace, checkWorkspace, signal);
          }, staging);
          await verify();
          const file = {path, sha256: sha256(bytes), type: image ? 'image/png' : 'audio/wav',
            ...(image ? {width: result.width, height: result.height,
              ...(request.background && {hasTransparentPixels: result.hasTransparentPixels})} : {
              durationMs: result.durationMs, transcriptCheck: ['match', 'review'].includes(result.transcriptCheck) ? result.transcriptCheck : 'unavailable',
            })};
          await recordEffect({...effect, status: 'confirmed', sha256: file.sha256,
            elapsedMs: Math.round(performance.now() - start), usage: counts(result.usage),
            ...(image ? {} : {durationMs: file.durationMs, transcriptCheck: file.transcriptCheck})});
          confirmed = true;
          signal.throwIfAborted();
          await checkpoint?.(effect, file, signal);
          await verify();
          previews.set(id, file);
          files.push(file);
        } catch {
          uncertain = !confirmed && (reservation?.started(index) ?? sending);
          if (!confirmed) await recordEffect({...effect, status: 'uncertain'}).catch(() => {});
          const completed = files.length + Number(confirmed);
          throw Error('Medienauftrag unterbrochen. ' + completed + ' von ' + count + ' Dateien bestätigt.'
            + (uncertain ? ' Kosten des letzten Schritts unklar. Nicht erneut senden.' : ' Kein weiterer Versand.'));
        }
      }
      return {files};
    } finally {
      reservation?.finish(uncertain);
    }
  };
}
