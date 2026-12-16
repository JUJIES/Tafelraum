import {readFile} from 'node:fs/promises';
import {serverModule} from './host-layout.mjs';
import {withMaterialSnapshot} from './workspace-material.mjs';

const {youtubeLink, transcriptName} = await import(serverModule('youtube-link.mjs'));
const timestamp = /^(?:(\d{1,3}):)?(\d{1,2}):([0-5]\d)(?:[.,](\d{1,3}))?(?=\s|$)/;
function time(line) {
  const match = timestamp.exec(line);
  if (!match || (match[1] && +match[2] > 59)) return;
  return {seconds: +(match[1] || 0) * 3600 + +match[2] * 60 + +match[3] + Number('0.' + (match[4] || 0)),
    rest: line.slice(match[0].length).trim()};
}

// Parse cue blocks and the timestamp-on-its-own-line format copied from YouTube.
// Untimed paragraphs stay untimed. Never infer a precise end from the next cue.
function parse(text) {
  const lines = text.split(/\r\n?|\n/, 50001);
  if (lines.length > 50000) throw Error('Bitte das Transkript in kürzere Dateien aufteilen.');
  const vtt = /^WEBVTT\b/.test(lines[0]);
  let metadata = vtt;
  const cues = [];
  let cue;
  for (const [i, raw] of lines.entries()) {
    const line = raw.trim();
    if (!line) { metadata = false; continue; }
    if (vtt && /^(NOTE|STYLE|REGION)\b/.test(line)) metadata = true;
    if (metadata && !line.includes('-->')) continue;
    metadata = false;
    if (vtt && !line.includes('-->') && lines[i + 1]?.includes('-->')) continue;
    if (/^\d+$/.test(line) && lines[i + 1]?.includes('-->')) continue;
    const start = time(line);
    // Within a timed subtitle, a clock time can be part of the spoken text.
    if (start && (cue?.endSeconds === undefined || start.rest.startsWith('-->'))) {
      cue = {startSeconds: start.seconds, text: start.rest};
      if (start.rest.startsWith('-->')) {
        const end = time(start.rest.slice(3).trim());
        if (!end || end.seconds <= start.seconds) throw Error('Ungültige Zeitangabe im Transkript.');
        cue.endSeconds = end.seconds;
        cue.text = '';
      }
      cues.push(cue);
    } else if (cue) {
      cue.text += (cue.text ? ' ' : '') + line;
    } else cues.push({text: line});
  }
  return cues.filter(item => item.text);
}

export async function readTranscript(args, {workspace, stagingRoot, attached, context, defaultLesson, signal}) {
  const {id, lesson, path, url, startSeconds = 0, endSeconds, offset = 0} = args;
  if (Object.keys(args).some(key => !['id','lesson','path','url','startSeconds','endSeconds','offset'].includes(key))
    || [id, path, url, lesson].some(value => value !== undefined && (typeof value !== 'string' || !value.trim()))
    || !(id || url || path) || (path && (lesson || url || id)) || !Number.isSafeInteger(offset) || offset < 0
    || !Number.isFinite(startSeconds) || startSeconds < 0
    || (endSeconds !== undefined && (!Number.isFinite(endSeconds) || endSeconds <= startSeconds))) {
    throw Error('Wähle eine Transkriptquelle und einen gültigen Zeitbereich.');
  }
  const link = url && youtubeLink(url);
  let name, text, fileId;
  if (path) {
    if (!/\.(txt|srt|vtt)$/i.test(path) || !stagingRoot) throw Error('Lokale TXT-, SRT- oder VTT-Datei erforderlich.');
    name = path;
    text = await withMaterialSnapshot({sourceRoot: workspace, sourcePath: path, stagingRoot, signal,
      packageFolder: false, maxBytes: 3 * 1024 * 1024, timeout: 10000}, async source =>
      new TextDecoder('utf-8', {fatal:true}).decode(await readFile(source, {signal})));
  } else {
    const matches = item => id ? item.id === id : item.name === transcriptName(link.videoId);
    let candidates = lesson ? [] : attached.filter(matches);
    if (!candidates.length && (lesson || id || defaultLesson)) {
      candidates = await context(lesson || defaultLesson, async (files, key) => {
        if (id) return [await files.readContext(key, id)];
        const available = (await files.listContext(key)).filter(matches);
        return available.length === 1 ? [await files.readContext(key, available[0].id)] : available;
      });
    }
    if (!candidates.length) return {available:false, url:link.url, reason:'no_attached_or_selected_transcript',
      searchHint:'Web search can look for a public publisher transcript. A description is not a transcript.',
      importHint:'Gespräch verwalten → Transkript einfügen'};
    if (candidates.length > 1) return {available:false, reason:'multiple_versions', ids:candidates.map(item => item.id)};
    const file = candidates[0];
    if (file.type !== 'text/plain') throw Error('Wähle ein Texttranskript.');
    name = file.name;
    fileId = file.id;
    text = Buffer.from(file.data, 'base64').toString('utf8');
  }
  const header = /^YouTube: (https:\/\/www\.youtube\.com\/watch\?v=[\w-]{11})\r?\n/.exec(text);
  if (link && header?.[1] !== link.url) throw Error('Video-ID und Transkript stimmen nicht überein.');
  if (header) text = text.slice(header[0].length);
  if (!text.trim() || text.includes('\0')) throw Error('Kein lesbares Transkript.');
  const cues = parse(text);
  const timed = cues.some(item => item.startSeconds !== undefined);
  const range = args.startSeconds !== undefined || endSeconds !== undefined;
  if (!cues.length || (range && !timed)) throw Error('Keine lesbaren Abschnitte mit Zeitangaben.');
  const selected = range ? cues.filter(item => item.startSeconds !== undefined &&
    (item.endSeconds !== undefined ? item.endSeconds > startSeconds : item.startSeconds >= startSeconds)
    && item.startSeconds < (endSeconds ?? Infinity)) : cues;
  const segments = [];
  const result = {available:true, name, fileId, url:header?.[1], timed, source:'provided transcript, unverified', segments};
  let index = 0;
  let remaining = 12000;
  for (const cue of selected) {
    for (let i = 0; i < cue.text.length; i += 4000) {
      if (index++ < offset) continue;
      const text = cue.text.slice(i, i + 4000);
      if (segments.length >= 100 || text.length > remaining) return {...result, nextOffset:offset + segments.length};
      segments.push({...cue, text});
      remaining -= text.length;
    }
  }
  return result;
}
