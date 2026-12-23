import {htmlSearchText, pdfSearchText} from './document-read.mjs';
import {serverModule} from './host-layout.mjs';

const {normalizeScheduledFor} = await import(serverModule('teaching-agent-protocol.mjs'));
const normalize = text => text.normalize('NFKC').replace(/\u00ad/g, '').replace(/\s+/gu, ' ').trim();

function matchDocument(title, text, phrase, words, pdf, lessonTitle) {
  const name = normalize(title).toLowerCase();
  const body = normalize(text);
  const lower = body.toLowerCase();
  const exact = lower.indexOf(phrase);
  const needsLesson = words.filter(word => !lower.includes(word) && !name.includes(word));
  if (!needsLesson.every(word => lessonTitle.includes(word))) return;
  const term = exact >= 0 ? phrase : words.find(word => lower.includes(word));
  if (!term) return {score: 1, match: needsLesson.length ? 'lesson+name' : 'name'};
  // Keep the heading for short worksheets, even for a match near the end.
  const at = exact >= 0 ? exact : lower.indexOf(term);
  const start = at + term.length <= 300 ? 0 : at - 90;
  const excerpt = body.slice(start, start + 300);
  return {score: exact >= 0 ? 3 : 2, match: needsLesson.length ? 'lesson+text' : 'text', excerpt,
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
    const lessonTitle = normalize(lesson.title ?? '').toLowerCase();
    const titleMatch = words.every(word => lessonTitle.includes(word));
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
        if (read && !titleMatch) {
          try { text = await read(); }
          catch { signal.throwIfAborted(); unavailable++; }
        }
        const hit = titleMatch ? {score: lessonTitle.includes(phrase) ? 3 : 2, match: 'lesson'}
          : matchDocument([source.title, source.path].join(' '), text, phrase, words, pdf, lessonTitle);
        if (hit) hits.push({lesson: lesson.id, source: lesson.breadcrumb ?? lesson.title,
          scheduledFor: lesson.scheduledFor, ...source, ...hit});
      }
    });
    if (next) break;
  }
  return {scanned, unavailable, hasMore: Boolean(next), next, matches: hits.sort((a, b) => b.score - a.score).map(({score, ...hit}) => hit)};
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
