import {htmlSearchText, pdfSearchText} from './document-read.mjs';

import {serverModule} from './host-layout.mjs';

const {normalizeScheduledFor} = await import(serverModule('teaching-agent-protocol.mjs'));
const normalize = text => text.normalize('NFKC').replace(/\u00ad/g, '').replace(/\s+/gu, ' ').trim();

function matchDocument(title, text, phrase, words, pdf) {
  const name = normalize(title).toLowerCase();
  const body = normalize(text);
  const lower = body.toLowerCase();
  const exact = lower.indexOf(phrase);
  if (exact < 0 && !words.every(word => lower.includes(word) || name.includes(word))) return;
  const at = exact >= 0 ? exact : words.map(word => lower.indexOf(word)).find(index => index >= 0);
  if (at === undefined) return {score: 1, match: 'name'};
  const start = Math.max(0, at - 90);
  const excerpt = body.slice(start, start + 300);
  return {score: exact >= 0 ? 3 : 2, match: 'text', excerpt,
    ...(pdf && {page: pageAt(text, at)})};
}

function pageAt(text, at) {
  const pages = text.split('\f');
  for (const [i, page] of pages.entries()) {
    const length = normalize(page).toLowerCase().length;
    if (at < length) return i + 1;
    if (length) at -= length + 1;
  }
  return pages.length;
}

// The caller owns catalogue selection and authorization. Never accept a file
// path from a query or cursor. Rebuild a bounded page from current listings.
export async function searchMaterials(args, {catalog, visit, signal}) {
  const {query, after} = args;
  const from = normalizeScheduledFor(args.from), to = normalizeScheduledFor(args.to);
  if (typeof query !== 'string' || !query.trim() || query.length > 160 || (from && to && from > to)) {
    throw Error('Gib Suchwörter und optional einen Zeitraum im Format JJJJ-MM-TT an.');
  }
  const phrase = normalize(query).toLowerCase();
  if (!phrase) throw Error('Suchwort fehlt.');
  const words = [...new Set(phrase.split(' '))];
  const lessons = (await catalog()).filter(item => (!args.lesson || args.lesson === item.id)
    && (!from || item.scheduledFor >= from) && (!to || item.scheduledFor && item.scheduledFor <= to));
  const first = after ? lessons.findIndex(item => item.id === after.id) : 0;
  if (first < 0 || (after && (!Number.isSafeInteger(after.index) || after.index < 0))) throw Error('Starte die Suche erneut.');
  const hits = [];
  let scanned = 0, unavailable = 0, next;
  for (let i = first; i < lessons.length; i++) {
    const lesson = lessons[i];
    if (i - first >= 16) { next = {id: lesson.id, index: 0}; break; }
    await visit(lesson, async (entries, track) => {
      const start = i === first && after ? after.index : 0;
      if (start > entries.length) throw Error('Materialliste geändert. Starte die Suche erneut.');
      for (let j = start; j < entries.length; j++) {
        signal.throwIfAborted();
        if (hits.length >= 10 || scanned >= 40) { next = {id: lesson.id, index: j}; break; }
        const {read, pdf, ...source} = entries[j];
        if (source.path) await track(source);
        scanned++;
        let text = '';
        if (read) {
          try { text = await read(); }
          catch { signal.throwIfAborted(); unavailable++; }
        }
        const hit = matchDocument([source.title, source.path].join(' '), text, phrase, words, pdf);
        if (hit) hits.push({lesson: lesson.id, source: lesson.breadcrumb ?? lesson.title,
          scheduledFor: lesson.scheduledFor, ...source, ...hit});
      }
    });
    if (next) break;
  }
  return {scanned, unavailable, next, matches: hits.sort((a, b) => b.score - a.score).map(({score, ...hit}) => hit)};
}

export function contextDocument(file, load, signal) {
  const pdf = file.type === 'application/pdf';
  return {id: file.id, title: file.name, pdf, async read() {
    const bytes = Buffer.from((await load()).data, 'base64');
    if (pdf) return pdfSearchText(bytes, signal);
    const text = bytes.toString('utf8');
    return /\.html$/i.test(file.name) ? htmlSearchText(text) : text;
  }};
}
