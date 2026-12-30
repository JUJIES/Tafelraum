import {createHash, randomUUID} from 'node:crypto';

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
export const imageSizes = Object.freeze(['1024x1024', '1536x1024', '1024x1536']);
// Local reservation estimates, never provider-enforced dollar limits.
// Up to 1536 output tokens at $64/M plus the bounded script and delivery notes.
const speechSegmentCents = 13;
// Dialogue also bills for partner audio and retained conversation history.
const dialogueSegmentCents = 25;
export const dialogueLimit = 8;
export const legacyVoices = Object.freeze(['alloy', 'ash', 'ballad', 'coral', 'echo', 'sage', 'shimmer', 'verse', 'marin', 'cedar']);

export const liveTimeoutMs = 90000;
export const liveVoices = Object.freeze(['flitz','nuri','juni','halo','vesper','pearl','ripple','willow','stone','gleam','meridian','aabha']);
export const voices = Object.freeze([...liveVoices, ...legacyVoices]);

export function visibleText(value, limit) {
  return typeof value === 'string' && value.length <= limit && value.trim().length > 0
    && value.isWellFormed() && !/[\p{Cc}\p{Cf}]/u.test(value.replaceAll("\n", ""));
}

export function spokenLine(request, index) {
  const part = request.segments[index];
  const text = typeof part === 'string' ? part : part.text;
  const voice = part.voice ?? request.voice;
  if (!request.dialogue) return {text, voice, direction: part.direction ?? request.direction};

  // Resolve each line identically for consent, duplicate checks and dispatch.
  const profile = request.profiles?.[voice];
  const notes = [
    request.direction && 'Scene: ' + request.direction,
    profile && 'Speaker: ' + profile,
    part.direction && 'Turn: ' + part.direction,
  ].filter(Boolean);
  const direction = notes.length > 1 ? notes.join('\n') : part.direction ?? profile ?? request.direction;
  return {text, voice, direction};
}

export function speechIssue(request) {
  const {voice, direction, segments, profiles, dialogue = false} = request;
  if (typeof dialogue !== 'boolean') return 'dialogue erwartet true oder false.';
  if (!voices.includes(voice)) return 'Unbekannte Standardstimme. Wähle eine Stimme aus voice.';
  if (direction !== undefined && !visibleText(direction, 500)) return 'Ungültige Regie (1–500 Zeichen).';
  const limit = dialogue ? dialogueLimit : 6;
  if (!Array.isArray(segments) || !segments.length || segments.length > limit) return 'Erlaubt sind 1–' + limit + ' Segmente.';
  let length = 0;
  for (const [index, part] of segments.entries()) {
    const label = 'Segment ' + (index + 1);
    if (typeof part !== 'string') {
      if (!part || typeof part !== 'object' || Object.keys(part).some(key => !['text', 'voice', 'direction'].includes(key))) {
        return label + ' erwartet Text oder ein Objekt mit text, optional voice und direction.';
      }
      if (part.voice !== undefined && !voices.includes(part.voice)) return label + ' hat eine unbekannte Stimme.';
      if (part.direction !== undefined && !visibleText(part.direction, 500)) return label + ' hat ungültige Regie (1–500 Zeichen).';
    }
    const text = typeof part === 'string' ? part : part.text;
    if (typeof text === 'string' && text.length > 500) return label + ' hat ' + text.length + ' Zeichen, maximal 500.';
    if (!visibleText(text, 500)) return label + ' benötigt sichtbaren Text ohne Steuerzeichen.';
    length += text.length;
  }
  if (segments.some(part => liveVoices.includes(part.voice ?? voice) !== liveVoices.includes(voice))) {
    return 'Live- und bisherige Stimmen in getrennten Aufträgen verwenden.';
  }
  if (length > 1800) return 'Gesamttext hat ' + length + ' Zeichen, maximal 1800.';
  if (!dialogue) return profiles === undefined ? undefined : 'profiles erfordert dialogue=true.';
  const cast = new Set(segments.map(part => part.voice ?? voice));
  if (cast.size < 2) return 'Ein Dialog benötigt mindestens zwei verschiedene Stimmen.';
  if (profiles !== undefined && !(profiles !== null && typeof profiles === 'object'
    && !Array.isArray(profiles) && Object.entries(profiles).every(([name, notes]) =>
      cast.has(name) && visibleText(notes, 500)))) return 'Profile nur für verwendete Stimmen mit je 1–500 Zeichen.';
}

export function validSpeech(request) {
  return !speechIssue(request);
}

function describe(request, previousUncertainCents, previousUncertain) {
  const risk = previousUncertainCents > 0 ? {previousUncertainCents} : previousUncertain ? {previousUncertain: true} : {};
  if (request?.kind === 'image' && imageSizes.includes(request.size)
    && [undefined, 'transparent'].includes(request.background) && visibleText(request.prompt, 1800)) {
    return {scopeId: randomUUID(), kind: 'image', size: request.size, prompt: request.prompt,
      ...(request.background && {background: request.background}), ...(request.references && {references: request.references}), ...risk};
  }
  if (request?.kind === 'speech' && validSpeech(request)) {
    // The existing approval UI displays a line direction OR the default.
    // Present the effective notes whenever a profile or layering is involved.
    const live = liveVoices.includes(request.voice);
    // 90 seconds at five cents per active minute, rounded up per line.
    const cents = live ? Math.ceil(liveTimeoutMs / 60000 * 5) : request.dialogue ? dialogueSegmentCents : speechSegmentCents;
    const layered = request.dialogue && (request.profiles || (request.direction && request.segments.some(part => part.direction)));
    const segments = layered ? request.segments.map((_, index) => spokenLine(request, index)) : request.segments;
    return {scopeId: randomUUID(), kind: 'speech', voice: request.voice, segments,
      ...(!layered && request.direction && {direction: request.direction}), ...(request.dialogue && {dialogue: true}),
      ...(live && request.dialogue && {dialogueContext: 'text'}),
      estimatedCents: cents * request.segments.length, ...risk};
  }
  throw Error('Die Medienanfrage ist ungültig.');
}

// Only the explicit decline button signals a teacher decision. Expiry,
// malformed answers and missing native proof must never be attributed to it.
export class MediaDeclined extends Error {
  constructor() { super('Medienauftrag abgelehnt und nicht freigegeben.'); }
}

// Both the HTTP answer and the separate, one-use native response are required.
// Only paid speech needs a dollar estimate and the native Keychain exchange.
export async function approveMedia({approval, liveTurn, signal, turnId, checkAccess, request, previousUncertainCents = 0, previousUncertain = false}) {
  if (typeof approval?.confirm !== 'function' || typeof turnId !== 'string' || turnId !== liveTurn?.id) {
    throw Error('Der geschützte Medienzugang ist nicht verfügbar.');
  }
  if (!Number.isSafeInteger(previousUncertainCents) || previousUncertainCents < 0) {
    throw Error('Die Medienkosten konnten nicht ermittelt werden.');
  }
  const media = describe(request, previousUncertainCents, previousUncertain);
  const protocol = media.kind === 'image' ? 'image-v1' : 'media-v1';
  const digest = createHash('sha256').update(JSON.stringify([protocol, turnId, media])).digest('hex');
  const current = async () => !signal?.aborted && !liveTurn.signal?.aborted && !liveTurn.revoked
    && await checkAccess() === true && !signal?.aborted && !liveTurn.signal?.aborted && !liveTurn.revoked;
  if (!await current()) throw Error('Der Medienzugang ist abgelaufen.');
  const result = await liveTurn.ask({kind: 'approval', text: 'Medien an OpenAI senden?', media}, {signal});
  if (result === false) throw new MediaDeclined();
  if (typeof result?.mediaAction !== 'string' || !uuid.test(result.mediaAction)) {
    throw Error('Der Medienauftrag wurde nicht freigegeben.');
  }
  if (!await current()) throw Error('Der Medienzugang ist abgelaufen.');
  const proof = await approval.confirm(result.mediaAction, digest, signal ?? liveTurn.signal, protocol);
  if (!await current()) throw Error('Der Medienzugang ist abgelaufen.');
  if (media.kind === 'image') {
    if (proof !== true) throw Error('Die native Medienfreigabe fehlt.');
    return {};
  }
  const apiKey = proof;
  if (typeof apiKey !== 'string' || !/^sk-[a-zA-Z0-9_-]{16,509}$/.test(apiKey)) {
    throw Error('Die native Medienfreigabe oder die Medien-API fehlt.');
  }
  return {apiKey, maximumUsd: media.estimatedCents / 100};
}
