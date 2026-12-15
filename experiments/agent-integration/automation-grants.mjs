import {createHash} from 'node:crypto';
const protocol = {image: 'image-v1', media: 'media-v1', search: 'search-v1'};
const credentialPattern = /^sk-[a-zA-Z0-9_-]{16,509}$/;
const actionPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

export const automationScope = (kind, connectionId) =>
  JSON.stringify([protocol[kind], kind === 'search' ? 'research-v3' : 'automation-v2', connectionId]);

export class AutomationDecision extends Error {}

const unitId = unit => createHash('sha256').update(unit).digest('hex');

export function automationText(value) {
  return value.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase();
}

export function createAutomationGrants({approval, connectionId, signal, onMediaUncertain}) {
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
      const media = capabilities.get('media').grant;
      return {
        search: {enabled: Boolean(capabilities.get('search').grant)},
        media: {enabled: Boolean(media), ...(media?.imageOnly && {imageOnly: true}), needsDecision: Boolean(media?.uncertain)},
      };
    },

    async enable({kind: scope, action}) {
      const imageOnly = scope === 'image';
      const kind = imageOnly ? 'media' : scope;
      const capability = capabilities.get(kind);
      const needsKey = scope === 'media';
      if (!capability || typeof action !== 'string' || !actionPattern.test(action) || !connectionId
        || signal?.aborted || capability.pending) return false;
      const digest = createHash('sha256').update(automationScope(scope, connectionId)).digest('hex');
      const controller = new AbortController();
      capability.pending = controller;
      try {
        const proof = await approval?.confirm(action, digest, controller.signal, protocol[scope]);
        if (signal?.aborted || controller.signal.aborted || capability.pending !== controller
          || (needsKey ? typeof proof !== 'string' || !credentialPattern.test(proof) : proof !== true)) return false;
        revoke(kind);
        capability.grant = {controller: new AbortController(), imageOnly, key: needsKey ? proof : undefined,
          uncertain: false, reserved: new Set()};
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

    markMediaSent(unit) {
      if (!signal?.aborted) capabilities.get('media').used.add(unitId(unit));
    },

    allowsSearch() {
      const capability = capabilities.get('search');
      if (capability.pending) throw new AutomationDecision('Die automatische Freigabe wird noch geprüft.');
      return Boolean(capability.grant);
    },

    reserveMedia(units, requestSignal, kind) {
      const capability = capabilities.get('media');
      const grant = capability.grant;
      if (requestSignal.aborted || signal?.aborted) throw new AutomationDecision('Der Auftrag wurde abgebrochen.');
      if (!grant) {
        if (capability.pending) throw new AutomationDecision('Die automatische Freigabe wird noch geprüft.');
        return;
      }
      if (capability.pending || grant.uncertain) {
        throw new AutomationDecision('Für die automatische Nutzung ist eine neue Entscheidung in den Einstellungen erforderlich.');
      }
      if (grant.imageOnly && kind !== 'image') return;
      const ids = units.map(unitId);
      if (new Set(ids).size !== ids.length || ids.some(id => capability.used.has(id) || grant.reserved.has(id))) {
        throw new AutomationDecision('Ein Teil dieser Anfrage wurde bereits reserviert oder gesendet. Verwende das vorhandene Ergebnis oder entscheide einzeln.');
      }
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
          if (uncertain && next > 0 && !grant.uncertain) {
            grant.uncertain = true;
            grant.key = undefined;
            grant.controller.abort();
            if (grant === capability.grant) onMediaUncertain?.();
          }
        },
      };
    },
  };
}
