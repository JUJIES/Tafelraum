import {createHash, randomUUID} from 'node:crypto';
import {searchWeb, validWebQuery} from './web-search.mjs';

// Keep the isolated Codex session in the host. The query is not chat context or a local URL to fetch.
export function createSearchTurn({chatgpt, liveTurn, checkAccess, approval, automation}) {
  const sources = new Map();
  const asked = new Map();

  async function approveQuery(query, signal, current) {
    if (asked.has(query)) throw Error(asked.get(query));
    asked.set(query, 'Diese Suchfrage wurde bereits gestellt. Es liegt kein bestätigtes Ergebnis vor.');
    const search = {scopeId: randomUUID(), query};
    const digest = createHash('sha256').update(JSON.stringify(['search-v1', liveTurn.id, search])).digest('hex');
    const answer = await liveTurn.ask({kind: 'approval', search,
      text: 'Diese Frage zur Websuche an OpenAI senden? Die Suche nutzt deinen ChatGPT-Plan.'}, {signal});
    const action = answer?.searchAction;
    if (typeof action !== 'string' || !await current()
      || await approval?.confirm(action, digest, signal, 'search-v1') !== true || !await current()) {
      asked.set(query, 'Diese Websuche wurde nicht freigegeben.');
      throw Error(asked.get(query));
    }
  }

  async function search(args, cancellation) {
    const query = args?.query;
    if (!validWebQuery(query) || Object.keys(args).length !== 1) throw Error('Die öffentliche Suchfrage ist ungültig.');
    const active = AbortSignal.any([liveTurn.signal, cancellation]);
    const signal = automation?.requestSignal('search', active) ?? active;
    const current = async () => !signal.aborted && !liveTurn.revoked && await checkAccess() === true
      && !signal.aborted && !liveTurn.revoked;
    if (!await current()) throw Error('Der Zugriff ist abgelaufen.');
    if (!automation?.allowsSearch()) await approveQuery(query, signal, current);
    const result = await searchWeb({query, chatgpt, checkAccess: current, signal});
    if (!await current()) throw Error('Der Zugriff ist abgelaufen.');
    for (const source of result.sources) sources.set(source.url, source);
    if (asked.has(query)) asked.set(query, 'Diese Suchfrage wurde bereits gestellt. Verwende das vorhandene Ergebnis.');
    return result;
  }
  return {search, sources};
}
