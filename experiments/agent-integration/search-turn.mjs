import {createHash, randomUUID} from 'node:crypto';
import {automationText} from './automation-grants.mjs';
import {searchWeb, validWebQuery} from './web-search.mjs';

// Keep the plan grant in the host. The query is not chat context or a local URL to fetch.
export function createSearchTurn({chatgpt, liveTurn, checkAccess, fetchRequest = fetch, approval, automation}) {
  const sources = new Map();
  const asked = new Set();

  async function approveQuery(query, signal, current) {
    if (asked.has(query)) throw Error('Diese Suchfrage wurde bereits gestellt. Verwende das vorhandene Ergebnis.');
    asked.add(query);
    const search = {scopeId: randomUUID(), query};
    const digest = createHash('sha256').update(JSON.stringify(['search-v1', liveTurn.id, search])).digest('hex');
    const answer = await liveTurn.ask({kind: 'approval', search,
      text: 'Diese Frage zur Websuche an OpenAI senden? Die Suche nutzt deinen ChatGPT-Plan.'});
    const action = answer?.searchAction;
    if (typeof action !== 'string' || !await current()
      || await approval?.confirm(action, digest, signal, 'search-v1') !== true || !await current()) {
      throw Error('Diese Websuche wurde nicht freigegeben.');
    }
  }

  async function search(args, cancellation) {
    const query = args?.query;
    if (!validWebQuery(query) || Object.keys(args).length !== 1) throw Error('Die öffentliche Suchfrage ist ungültig.');
    let signal = AbortSignal.any([liveTurn.signal, cancellation]);
    if (automation) signal = automation.requestSignal('search', signal);
    const current = async () => !signal.aborted && !liveTurn.revoked && await checkAccess() === true
      && !signal.aborted && !liveTurn.revoked;
    if (!await current()) throw Error('Der Zugriff ist abgelaufen.');
    const unit = automationText(query);
    const reservation = automation?.reserve('search', [unit], 1, signal);
    if (reservation) signal = reservation.signal;

    let uncertain = false;
    try {
      if (!reservation) await approveQuery(query, signal, current);
      const result = await searchWeb({query, chatgpt, checkAccess: current, signal, fetchRequest: (url, options) => {
        options.signal.throwIfAborted();
        if (reservation) reservation.begin(0);
        else automation?.markSent('search', unit);
        return fetchRequest(url, options);
      }});
      if (!await current()) throw Error('Der Zugriff ist abgelaufen.');
      for (const source of result.sources) sources.set(source.url, source);
      return result;
    } catch (error) {
      uncertain = true;
      throw error;
    } finally {
      reservation?.finish(uncertain);
    }
  }
  return {search, sources};
}
