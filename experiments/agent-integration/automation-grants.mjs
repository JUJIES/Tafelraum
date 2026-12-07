import {createHash} from 'node:crypto';
import {mediaUnitCents} from './media-approval.mjs';

export const searchRequestLimit = 12;
const minMediaCents = mediaUnitCents('image');
const maxMediaCents = 500;
const protocol = {media: 'media-v1', search: 'search-v1'};
const credentialPattern = /^sk-[a-zA-Z0-9_-]{16,509}$/;
const actionPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

export const automationScope = (kind, connectionId, limit) =>
  JSON.stringify([protocol[kind], 'automation-v1', connectionId, limit]);

export class AutomationDecision extends Error {}

const unitId = unit => createHash('sha256').update(unit).digest('hex');

export function automationText(value) {
  return value.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase();
}

export function createAutomationGrants({approval, connectionId, signal}) {
  const capabilities = new Map(['media', 'search'].map(kind => [kind, {
    used: new Set(), controller: new AbortController(), grant: undefined, pending: undefined,
  }]));

  function revoke(kind) {
    const capability = capabilities.get(kind);
    if (!capability) return;
    const {pending, grant, controller} = capability;
    capability.controller = new AbortController();
    capability.pending = undefined;
    capability.grant = undefined;
    controller.abort();
    pending?.abort();
    if (grant) {
      grant.key = undefined;
      grant.controller.abort();
    }
  }

  signal?.addEventListener('abort', () => {
    for (const kind of capabilities.keys()) revoke(kind);
    for (const capability of capabilities.values()) capability.used.clear();
  }, {once: true});

  return {
    status() {
      return Object.fromEntries([...capabilities].map(([kind, {grant}]) => [kind, {
        enabled: Boolean(grant), remaining: grant?.remaining ?? 0,
        needsDecision: Boolean(grant && (grant.uncertain || grant.remaining < (kind === 'media' ? minMediaCents : 1))),
      }]));
    },

    async enable({kind, action, limitCents}) {
      const capability = capabilities.get(kind);
      const media = kind === 'media';
      const validLimit = media
        ? Number.isSafeInteger(limitCents) && limitCents >= minMediaCents && limitCents <= maxMediaCents
        : limitCents === undefined;
      if (!capability || !validLimit || typeof action !== 'string' || !actionPattern.test(action) || !connectionId
        || signal?.aborted || capability.pending || capability.grant?.active) return false;
      const limit = media ? limitCents : searchRequestLimit;
      const digest = createHash('sha256').update(automationScope(kind, connectionId, limit)).digest('hex');
      const controller = new AbortController();
      capability.pending = controller;
      try {
        const proof = await approval?.confirm(action, digest, controller.signal, protocol[kind]);
        if (signal?.aborted || controller.signal.aborted || capability.pending !== controller
          || (media ? typeof proof !== 'string' || !credentialPattern.test(proof) : proof !== true)) return false;
        revoke(kind);
        capability.grant = {controller: new AbortController(), key: media ? proof : undefined,
          remaining: limit, uncertain: false, active: 0, reserved: new Set()};
        return true;
      } catch {
        return false;
      } finally {
        if (capability.pending === controller) capability.pending = undefined;
      }
    },

    revoke,

    requestSignal(kind, requestSignal) {
      const sessionSignal = capabilities.get(kind).controller.signal;
      return AbortSignal.any(signal ? [requestSignal, sessionSignal, signal] : [requestSignal, sessionSignal]);
    },

    markSent(kind, unit) {
      if (!signal?.aborted) capabilities.get(kind).used.add(unitId(unit));
    },

    reserve(kind, units, unitCost, requestSignal) {
      const capability = capabilities.get(kind);
      const grant = capability.grant;
      if (requestSignal.aborted || signal?.aborted) throw new AutomationDecision('Der Auftrag wurde abgebrochen.');
      if (!grant) {
        if (capability.pending) throw new AutomationDecision('Die automatische Freigabe wird noch geprüft.');
        return;
      }
      if (capability.pending || grant.uncertain) {
        throw new AutomationDecision('Für die automatische Nutzung ist eine neue Entscheidung in den Einstellungen erforderlich.');
      }
      const cost = units.length * unitCost;
      if (cost > grant.remaining) {
        throw new AutomationDecision(kind === 'media'
          ? 'Das verbleibende Medienbudget reicht für diese Anfrage nicht. Prüfe das Budget in den Einstellungen.'
          : 'Das Nutzungslimit der automatischen Websuche ist erreicht. Prüfe die Freigabe in den Einstellungen.');
      }
      const ids = units.map(unitId);
      if (new Set(ids).size !== ids.length || ids.some(id => capability.used.has(id) || grant.reserved.has(id))) {
        throw new AutomationDecision('Ein Teil dieser Anfrage wurde bereits reserviert oder gesendet. Verwende das vorhandene Ergebnis oder entscheide einzeln.');
      }
      grant.remaining -= cost;
      grant.active++;
      for (const id of ids) grant.reserved.add(id);
      const cancellation = AbortSignal.any([requestSignal, grant.controller.signal]);
      let next = 0;
      let finished = false;
      return {
        signal: cancellation,
        begin(index) {
          cancellation.throwIfAborted();
          if (finished || index !== next || index >= ids.length)
            throw new AutomationDecision('Diese automatische Anfrage wurde bereits verarbeitet.');
          next++;
          capability.used.add(ids[index]);
          return grant.key;
        },
        started(index) {
          return index < next;
        },
        finish(uncertain = false) {
          if (finished) return;
          finished = true;
          for (const id of ids) grant.reserved.delete(id);
          grant.remaining += (ids.length - next) * unitCost;
          grant.active--;
          if (uncertain && next > 0 && !grant.uncertain) {
            grant.uncertain = true;
            grant.key = undefined;
            grant.controller.abort();
          }
          if (grant.remaining < minMediaCents && kind === 'media' && grant.active === 0) grant.key = undefined;
        },
      };
    },
  };
}
