import {createHash, randomUUID} from 'node:crypto';

const protocol = 'media-v1';
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const sizes = ['1024x1024', '1536x1024', '1024x1536'];
// Local reservation estimates, never provider-enforced dollar limits.
const imageCents = 7;
const speechSegmentCents = 11;
const voices = ['marin', 'cedar'];

function visibleText(value, limit) {
  return typeof value === 'string' && value.length <= limit && value.trim().length > 0
    && value.isWellFormed() && !/[\p{Cc}\p{Cf}]/u.test(value.replaceAll("\n", ""));
}

function describe(request, previousUncertainCents, previousUncertain) {
  const risk = previousUncertainCents > 0 ? {previousUncertainCents} : previousUncertain ? {previousUncertain: true} : {};
  if (request?.kind === 'image' && sizes.includes(request.size)
    && [undefined, 'transparent'].includes(request.background) && visibleText(request.prompt, 1800)) {
    return {scopeId: randomUUID(), kind: 'image', size: request.size, prompt: request.prompt,
      ...(request.background && {background: request.background}), estimatedCents: imageCents, ...risk};
  }
  if (request?.kind === 'speech' && voices.includes(request.voice) && Array.isArray(request.segments)) {
    const segments = [...request.segments];
    if (segments.length >= 1 && segments.length <= 6 && segments.every(text => visibleText(text, 500))
      && segments.reduce((length, text) => length + text.length, 0) <= 1800) {
      return {scopeId: randomUUID(), kind: 'speech', voice: request.voice, segments, estimatedCents: speechSegmentCents * segments.length, ...risk};
    }
  }
  throw Error('Die Medienanfrage ist ungültig.');
}

// Both the HTTP answer and the separate, one-use native response are required.
// maximumUsd is a conservative reservation, based on fixed request limits.
export async function approveMedia({approval, liveTurn, signal, turnId, checkAccess, request, previousUncertainCents = 0, previousUncertain = false}) {
  if (typeof approval?.confirm !== 'function' || typeof turnId !== 'string' || turnId !== liveTurn?.id) {
    throw Error('Der geschützte Medienzugang ist nicht verfügbar.');
  }
  if (!Number.isSafeInteger(previousUncertainCents) || previousUncertainCents < 0) {
    throw Error('Die Medienkosten konnten nicht ermittelt werden.');
  }
  const media = describe(request, previousUncertainCents, previousUncertain);
  const digest = createHash('sha256').update(JSON.stringify([protocol, turnId, media])).digest('hex');
  const current = async () => !signal?.aborted && !liveTurn.signal?.aborted && !liveTurn.revoked
    && await checkAccess() === true && !signal?.aborted && !liveTurn.signal?.aborted && !liveTurn.revoked;
  if (!await current()) throw Error('Der Medienzugang ist abgelaufen.');
  const result = await liveTurn.ask({kind: 'approval', text: 'Medien an OpenAI senden?', media});
  if (typeof result?.mediaAction !== 'string' || !uuid.test(result.mediaAction)) {
    throw Error('Der Medienauftrag wurde nicht freigegeben.');
  }
  if (!await current()) throw Error('Der Medienzugang ist abgelaufen.');
  const apiKey = await approval.confirm(result.mediaAction, digest, signal ?? liveTurn.signal, protocol);
  if (!await current()) throw Error('Der Medienzugang ist abgelaufen.');
  if (typeof apiKey !== 'string' || !/^sk-[a-zA-Z0-9_-]{16,509}$/.test(apiKey)) {
    throw Error('Die native Medienfreigabe oder der KI-Anschluss fehlt.');
  }
  return {apiKey, maximumUsd: media.estimatedCents / 100};
}
