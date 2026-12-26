import {createHash, randomUUID} from 'node:crypto';
import {readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {AutomationDecision, automationText} from './automation-grants.mjs';
import {bindMaterialDirectory, publishMediaFile, withMaterialSnapshot, withMaterialStaging} from './workspace-material.mjs';
import {MediaDeclined, liveVoices, voices, spokenLine, speechIssue, dialogueLimit, imageSizes, visibleText} from './media-approval.mjs';

const voice = {type: 'string', enum: voices};
const direction = {type: 'string', maxLength: 500};
const tool = (name, description, properties, required = Object.keys(properties)) => ({
  name, description, inputSchema: {type: 'object', properties, required, additionalProperties: false},
});
const speechResult = 'Code Mode success is JSON text. Parse once with JSON.parse(result) for files[i].path. On error read the message, never rerun a paid call to recover paths.';
export const mediaTools = [
  tool('generate_image', 'Generate or edit a PNG in a separate ChatGPT request. Use the imagegen skill for guidance. No CLI or API fallback. Size is a preference. For an edit or visual continuity pass references (up to 4 authorized local PNG/JPEG/WebP paths, maximum 4 MiB each). Without these the image tool sees only your prompt. For cutouts set background="transparent" and check files[].hasTransparentPixels. For scenes omit background. Describe the image in at most 1800 characters. Returns a relative workspace path. Never retry an uncertain charge.', {
    prompt: {type: 'string', maxLength: 1800}, size: {type: 'string', enum: imageSizes},
    references: {type: 'array', maxItems: 4, items: {type: 'string'}},
    background: {type: 'string', enum: ['auto', 'transparent']},
  }, ['prompt', 'size']),
  tool('synthesize_speech', [
    'Prefer GPT-Live-1.2 for new material: German flitz/nuri/juni, UK halo/vesper, US gleam/meridian, Australian pearl/ripple, Irish willow/stone, Indian English aabha. Other voices are legacy Realtime for continuity. Never mix families in one batch. Choose voice and optional direction for pace, emotion, accent, emphasis or pronunciation. Keep notes outside the script. Phrasing and local time stretching affect pace in different ways.',
    'Send strings or {text, voice?, direction?}. Default: 1–6 independent takes. Line settings override defaults.',
    'For dialogue options and listening examples see docs/agent-examples/dialogue/GUIDE.md, including “Listen and edit in context”. Optional dialogue=true: 2–8 turns with at least two voices, Live takes use the previous scripted line as silent context. Legacy dialogues retain per-voice sessions and partner audio.',
    'In dialogue mode give shared direction for the scene and pacing within phrases. Match the requested pace and learner needs. For extra support try calm connected phrasing, clear endings and breathing room after key information. Keep each voice and its profile (accent, age, baseline delivery) constant across revisions. Use profiles keyed by voice. For one independent pickup repeat the original profile in direction. Segment direction can express a pivotal reaction to a cue. Up to 500 characters per note.',
    'Dialogue options include measure_speech for timing, listen_to_audio for clarity and interaction, local edits, and authorized retakes. Check facts and flagged takes, hear transitions if available. Use edit_speech for local pacing and replacement. Before recording revisions preserve unrelated facts and question targets, check dependent answers, clarify conflicts. After recording check the final audio against transcript and key.',
    'Maximum 500 characters per passage and 1800 total. Returns ordered mono PCM16 WAV files at 24 kHz. For extensions reopen or export the original and request only new passages.',
    'Assemble locally and offer the finished file or package with offer_material. Check fidelity and disclose the AI voice. Never retry an uncertain charge.',
    speechResult,
  ].join(' '), {
    voice, direction, dialogue: {type: 'boolean'},
    profiles: {type: 'object', additionalProperties: false, properties: Object.fromEntries(voices.map(name => [name, direction]))},
    segments: {type: 'array', minItems: 1, maxItems: dialogueLimit, items: {anyOf: [
      {type: 'string', maxLength: 500},
      {type: 'object', additionalProperties: false, required: ['text'], properties: {
        text: {type: 'string', maxLength: 500}, voice,
        direction: {...direction, description: 'Dialogue: add a specific reaction to the preceding cue on pivotal lines. Independent take: override default delivery.'},
      }},
    ]}},
  }, ['voice', 'segments']),
  tool('retake_dialogue_line', [
    'Paid alternative for one original dialogue WAV from this turn with automatic speech approval (image-only does not qualify). Useful for unclear words or acting.',
    'Pass its returned path and a revised turn direction. Keep voice, scene and profile. Optional text replaces this line. Recheck dependent cues and worksheet answers.',
    'Compare in context for voice drift. Keep the original if better. Local pitch-preserving tempo editing is another option for rushed phrases.',
    speechResult,
  ].join(' '), {path: {type: 'string'}, direction, text: {type:'string', maxLength:500}}, ['path','direction']),
];
export const isMediaTool = name => mediaTools.some(tool => tool.name === name);

function validate(name, args) {
  function invalid(reason) {
    throw Error('Formatfehler. ' + reason + ' Nichts gesendet.');
  }
  if (name === 'generate_image' && args) {
    if (!imageSizes.includes(args.size)) invalid('Bildgröße muss ' + imageSizes.join(', ') + ' sein.');
    if (!visibleText(args.prompt, 1800)) invalid('Bildbeschreibung benötigt 1–1800 sichtbare Zeichen.');
    if (!Object.keys(args).every(key => ['prompt', 'size', 'background', 'references'].includes(key))) invalid('Prüfe die erlaubten Bildfelder.');
    if (args.references !== undefined) {
      if (!Array.isArray(args.references)) invalid('references erwartet eine Liste.');
      if (args.references.length > 4) invalid(args.references.length + ' Bildvorlagen, maximal 4.');
      const index = args.references.findIndex(path => !visibleText(path, 512) || path.includes('\n'));
      if (index >= 0) invalid('Bildvorlage ' + (index + 1) + ' benötigt einen einzeiligen Pfad mit 1–512 Zeichen.');
    }
    if (![undefined, 'auto', 'transparent'].includes(args.background)) invalid('Prüfe background, erlaubt sind auto oder transparent.');
    return Object.freeze({kind: 'image', prompt: args.prompt, size: args.size, ...(args.references?.length && {references: Object.freeze([...args.references])}),
      ...(args.background === 'transparent' && {background: args.background})});
  }
  if (name === 'synthesize_speech' && args && Object.keys(args).every(key => ['voice', 'segments', 'direction', 'dialogue', 'profiles'].includes(key))) {
    const issue = speechIssue(args);
    if (issue) invalid(issue);
    const segments = args.segments.map(part => typeof part === 'string' ? part : Object.freeze({...part}));
    return Object.freeze({kind: 'speech', voice: args.voice, ...(args.dialogue && {dialogue: true}),
      ...(args.profiles && {profiles: Object.freeze({...args.profiles})}), ...(args.direction && {direction: args.direction}), segments: Object.freeze(segments)});
  }
  invalid('Prüfe Werkzeug und erlaubte Felder.');
}

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const maxBytes = 16 * 1024 * 1024;


function counts(usage) {
  const select = (data, keys) => Object.fromEntries(keys.filter(key => Number.isSafeInteger(data?.[key]) && data[key] >= 0)
    .map(key => [key, data[key]]));
  const result = select(usage, ['input_tokens', 'output_tokens', 'total_tokens']);
  if (Number.isFinite(usage?.seconds) && usage.seconds >= 0) result.seconds = usage.seconds;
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
export function createMediaTurn({media, chatgpt, liveTurn, workspace, staging, previews, recordEffect, checkpoint, checkAccess, prior = [], automation}) {
  const attempted = new Set();
  // Only fully confirmed original dialogues in this turn can supply a cue.
  const originals = new Map();
  async function retake(args, signal) {
    const source = originals.get(args?.path);
    if (!source || !visibleText(args.direction, 500) || Object.keys(args).some(key => !['path', 'direction', 'text'].includes(key))) {
      throw Error('Wähle die Originaldatei aus diesem Dialog und eine neue Sprechregie.');
    }
    const {batch, index, previous} = source;
    const {voice, text: originalText} = spokenLine(batch, index);
    const {text = originalText} = args;
    if (!visibleText(text, 500)) throw Error('Ungültiger Ersatztext.');
    const profile = batch.profiles?.[voice];
    const request = Object.freeze({kind: 'speech', dialogue: true, voice,
      ...(batch.direction && {direction: batch.direction}),
      ...(profile && {profiles: Object.freeze({[voice]: profile})}),
      segments: Object.freeze([Object.freeze({text, direction: args.direction})]),
      retake: Object.freeze({original: source.sha256, cue: previous?.sha256})});
    if (!previous) return {request};
    const partner = spokenLine(batch, index - 1);
    const cue = await withMaterialSnapshot({sourceRoot: workspace, sourcePath: previous.path,
      stagingRoot: staging, maxBytes, timeout: 10000, signal}, async file => {
      const bytes = await readFile(file);
      if (sha256(bytes) !== previous.sha256) throw Error('Die vorherige Dialogaufnahme wurde verändert.');
      if (liveVoices.includes(voice)) return {text: partner.text};
      return {text: partner.text, voice: partner.voice, pcm: bytes.subarray(44)};
    });
    return {request, cue};
  }
  return async (name, args, cancellation) => {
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
    const alternative = name === 'retake_dialogue_line' ? await retake(args, signal) : undefined;
    const spec = alternative?.request ?? validate(name, args);
    // Freeze reference bytes before approval. A workspace change cannot swap them during consent.
    const references = [];
    const inputs = [];
    for (const path of spec.references ?? []) {
      await withMaterialSnapshot({sourceRoot: workspace, sourcePath: path, stagingRoot: staging,
        maxBytes: 4 * 1024 * 1024, timeout: 10000, signal}, async file => {
        const bytes = await readFile(file);
        const type = bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' ? 'png'
          : bytes.subarray(0, 3).toString('hex') === 'ffd8ff' ? 'jpeg'
          : bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP' ? 'webp' : undefined;
        if (!type) throw Error('Bildvorlage ' + (references.length + 1) + ' muss PNG, JPEG oder WebP sein.');
        references.push({path, sha256: sha256(bytes)});
        inputs.push({type: 'image', url: 'data:image/' + type + ';base64,' + bytes.toString('base64')});
      });
    }
    const request = references.length ? {...spec, references} : spec;
    const requestDigest = sha256(JSON.stringify(request));
    const previousUncertain = prior.filter(item => item.status === 'uncertain' && item.requestDigest === requestDigest);
    const previousUncertainCents = previousUncertain.reduce((sum, item) =>
      Number.isSafeInteger(item.estimatedCents) && item.estimatedCents > 0 ? sum + item.estimatedCents : sum, 0);
    const image = request.kind === 'image';
    const units = image ? [JSON.stringify(['image', request.size, automationText(request.prompt), ...references.map(item => item.sha256)])]
      : request.segments.map((_, index) => {
        const {voice, text, direction} = spokenLine(request, index);
        return JSON.stringify(['speech', voice, automationText(text), ...(direction ? [automationText(direction)] : [])]);
      });
    const reservation = automation?.reserveMedia(units, signal, request.kind);
    if (reservation && previousUncertain.length > 0) {
      reservation.finish();
      throw new AutomationDecision('Frühere Kosten für diese Medienanfrage sind unklar. Entscheide vor einer Wiederholung einzeln.');
    }
    if (!reservation) {
      if (alternative) throw new AutomationDecision('Eine zusätzliche Dialogaufnahme im selben Auftrag erfordert die aktive Medienautomatik für Sprache.');
      if (attempted.has(request.kind)) throw Error('Für diesen Auftrag wurde diese Medienaktion schon angefragt. Nicht wiederholen.');
      attempted.add(request.kind);
    } else {
      signal = reservation.signal;
    }
    let uncertain = false;
    let grant;
    try {
      grant = await media.approve({chatgpt, dialogueCue: alternative?.cue, references: inputs, liveTurn, turnId: liveTurn.id, signal, checkAccess, request, previousUncertainCents,
        reservation, previousUncertain: previousUncertain.length > 0})
        .catch(error => {
          if (error instanceof MediaDeclined) {
            throw Error('Die Lehrkraft hat die Medienanfrage abgelehnt. Nichts gesendet. Nicht erneut versuchen.'
              + (image ? '' : ' Aufnahme unverändert lassen. Keine Ersatzstimme oder Wortmontage.'));
          }
          // Keep broker details and credentials private.
          throw Error('Medienanfrage nicht freigegeben. Bestätigung fehlend, abgelaufen oder technisch nicht verfügbar. Nichts gesendet.');
        });
      if (!grant || typeof grant.send !== 'function' || (!reservation && !image && (!Number.isFinite(grant.maximumUsd) || grant.maximumUsd <= 0))) {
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
          ...(!reservation && !image && {estimatedCents: Math.ceil(Math.round(grant.maximumUsd * 100) / count),
            ...(index === 0 && {reservedUsd: grant.maximumUsd})}),
          title: image ? 'Bild' : 'Sprache ' + (index + 1) + '/' + count};
        let pending = false;
        let confirmed = false;
        let sending = false;
        try {
          await recordEffect({...effect, status: 'pending'});
          pending = true;
          const start = performance.now();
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
        } catch (error) {
          // A later receipt failure must still describe the usable files from this batch.
          if (!pending && !files.length) throw error;
          uncertain = !confirmed && (reservation?.started(index) ?? sending);
          if (pending && !confirmed) await recordEffect({...effect, status: 'uncertain'}).catch(() => {});
          const completed = files.length + Number(confirmed);
          const available = files.map((file, i) => (i + 1) + '=' + file.path);
          if (available.length) await verify();
          throw Error('Medienauftrag unterbrochen. ' + completed + ' von ' + count + ' Dateien bestätigt.'
            + (uncertain ? ' Kosten des letzten Schritts unklar. Nicht erneut senden.' : ' Kein weiterer Versand.')
            + (available.length ? ' Im Arbeitsordner: ' + available.join(', ') : ''));
        }
      }
      if (request.dialogue && !alternative) {
        for (const [index, file] of files.entries()) {
          // Live uses the preceding text even for a continued speech by one
          // speaker. Legacy Realtime only uses a different speaker's audio.
          const hasCue = index > 0 && (liveVoices.includes(request.voice)
            || spokenLine(request, index - 1).voice !== spokenLine(request, index).voice);
          originals.set(file.path, {batch: request, index, sha256: file.sha256,
            previous: hasCue ? {path: files[index - 1].path, sha256: files[index - 1].sha256} : undefined});
        }
      }
      return {files};
    } finally {
      grant?.close?.();
      reservation?.finish(uncertain);
    }
  };
}
