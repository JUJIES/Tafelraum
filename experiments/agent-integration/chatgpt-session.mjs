import {createHash, randomBytes, randomUUID, timingSafeEqual} from 'node:crypto';

const issuer = 'https://auth.openai.com';
const resource = 'https://api.openai.com/v1';
const consentScope = 'chatgpt.tokens.use.direct';
const initialClient = 'dynamic_agent_client';
const requestTimeout = 20_000;
const terminalRefreshErrors = new Set([
  'invalid_grant', 'invalid_refresh_token', 'token_expired', 'refresh_token_expired',
  'refresh_token_invalidated', 'refresh_token_reused',
]);

export const chatgptRenewalUnavailable = 'Die ChatGPT-Verbindung konnte gerade nicht erneuert werden. Versuche es gleich erneut.';
const chatgptRenewalRequired = 'Die ChatGPT-Anmeldung ist abgelaufen. Verbinde ChatGPT erneut.';

function renewAfter(token) {
  const lifetime = Number.isFinite(token.expires_in) && token.expires_in > 0 ? token.expires_in * 1000 : 3600_000;
  const refreshAt = Date.now() + lifetime - Math.min(60_000, lifetime / 10);
  return Number.isFinite(token.earliest_refresh_at) ? Math.max(refreshAt, token.earliest_refresh_at * 1000) : refreshAt;
}

const recipientOf = subject => createHash('sha256')
  .update(JSON.stringify(['tafelraum/lesson-chat/recipient/v1', issuer, subject])).digest('hex');

const secret = () => randomBytes(32).toString('base64url');

function sameSecret(left, right) {
  return typeof left === 'string' && typeof right === 'string' && left.length === right.length
    && Buffer.byteLength(left) === Buffer.byteLength(right)
    && timingSafeEqual(Buffer.from(left), Buffer.from(right));
}

function serviceError(label, status, value) {
  const code = value?.error?.code ?? value?.error;
  const hint = typeof code === 'string' && /^[a-z0-9_]{1,80}$/i.test(code) ? ' (' + code + ')' : '';
  return Error(label + ' · HTTP ' + status + hint);
}

export function createChatgptSession({origin, hostId, savedAccounts = [], saveRegistration, clientName, verifyIdToken, fetchRequest = fetch, connect, onProbe, requestedModel, onExpired}) {
  const redirectUri = origin + '/auth/callback';
  let attempt;
  let recovery;
  const registrations = new Map(savedAccounts.filter(entry => entry
    && /^[a-f0-9-]{36}$/i.test(entry.id) && /^[a-f0-9]{64}$/.test(entry.recipient)
    && /^[a-zA-Z0-9._-]{1,200}$/.test(entry.clientId) && entry.clientId !== initialClient
    && Number.isSafeInteger(entry.number) && entry.number > 0).map(entry => [entry.id, entry]));
  let credentials;
  let activating;
  let disconnecting;
  let phase = 'disconnected';
  let detail = '';
  let model;
  let models;

  function status() {
    const pending = attempt ?? recovery;
    if (pending && pending.expires <= Date.now()) {
      attempt = undefined;
      recovery = undefined;
      phase = 'disconnected';
      detail = 'Die Anmeldung ist abgelaufen. Starte sie erneut.';
    }
    const accounts = [...registrations.values()].map(({id, number, email}) => ({id, number, email}));
    return {phase, detail, model, models, accounts, activeAccountId: credentials?.accountId, retryId: recovery?.id};
  }

  function begin(accountId) {
    if (['verifying', 'connected', 'disconnecting'].includes(phase)) throw Error('Eine ChatGPT-Sitzung ist bereits aktiv.');
    const registration = accountId === undefined ? undefined : registrations.get(accountId);
    if (accountId !== undefined && !registration) throw Error('Das gewählte ChatGPT-Konto ist nicht mehr verfügbar.');
    recovery = undefined;
    return authorize(registration, registration?.clientId ?? initialClient);
  }

  function retry(retryId, cancel = false) {
    status();
    if (!recovery || retryId !== recovery.id) throw Error('Dieser Anmeldeversuch ist nicht mehr verfügbar.');
    const {registration, clientId} = recovery;
    recovery = undefined;
    if (!cancel) return authorize(registration, clientId);
    phase = 'disconnected';
    detail = '';
  }

  function authorize(registration, clientId) {
    attempt = {registration, clientId, state: secret(), nonce: secret(), verifier: secret(), expires: Date.now() + 10 * 60_000};
    phase = 'authorizing';
    detail = '';
    const url = new URL(issuer + '/api/accounts/authorize');
    url.search = new URLSearchParams({
      client_id: clientId,
      ...(clientId === initialClient ? {agent_name_hint: clientName} : {}),
      ...(registration?.email ? {login_hint: registration.email} : {}),
      ext_agent_host_id: hostId,
      response_type: 'code',
      redirect_uri: redirectUri,
      scope: 'openid profile email offline_access resource.invoke ' + consentScope,
      resource,
      state: attempt.state,
      nonce: attempt.nonce,
      code_challenge_method: 'S256',
      code_challenge: createHash('sha256').update(attempt.verifier).digest('base64url'),
    }).toString();
    return url.href;
  }

  function accept(params) {
    if (!attempt || attempt.expires <= Date.now() || !sameSecret(params.get('state'), attempt.state)) return false;
    const pending = attempt;
    attempt = undefined;
    if (params.get('error')) {
      phase = 'disconnected';
      detail = 'Die ChatGPT-Freigabe wurde nicht erteilt.';
      return true;
    }
    const code = params.get('code');
    const callbackClient = params.get('client_id');
    const clientId = pending.clientId === initialClient ? callbackClient : pending.clientId;
    if (!code || !clientId || !/^[a-zA-Z0-9._-]{1,200}$/.test(clientId) || clientId === initialClient
      || (callbackClient !== null && callbackClient !== clientId)
      || (!pending.registration && [...registrations.values()].some(entry => entry.clientId === clientId))) {
      phase = 'error';
      detail = 'OpenAI hat keine gültige Client-Registrierung zurückgegeben.';
      return true;
    }
    phase = 'verifying';
    activating = activate({code, clientId, pending});
    return true;
  }

  async function activate({code, clientId, pending}) {
    let candidate;
    try {
      const result = await fetchRequest(issuer + '/api/accounts/oauth/token', {
        method: 'POST',
        body: new URLSearchParams({
          grant_type: 'authorization_code', client_id: clientId, code,
          code_verifier: pending.verifier, redirect_uri: redirectUri, resource,
        }),
        redirect: 'error',
        signal: AbortSignal.timeout(requestTimeout),
      });
      const token = await result.json().catch(() => undefined);
      if (!result.ok) {
        if ((token?.error?.code ?? token?.error) === 'invalid_grant' && pending.expires > Date.now()) {
          recovery = {id: secret(), registration: pending.registration, clientId, expires: pending.expires};
          phase = 'error';
          detail = 'Der ChatGPT-Anmeldecode ist ungültig. Wiederhole den Anmeldeversuch.';
          return;
        }
        throw serviceError('OpenAI-Codeaustausch fehlgeschlagen', result.status, token);
      }
      if (typeof token?.access_token !== 'string' || typeof token?.id_token !== 'string'
        || typeof token?.refresh_token !== 'string' || token.token_type?.toLowerCase() !== 'bearer') {
        throw Error('OpenAI hat keine vollständige OAuth-Sitzung erteilt.');
      }
      candidate = {accessToken: token.access_token, refreshToken: token.refresh_token, clientId, renewAfter: renewAfter(token)};
      let identity;
      try {
        identity = await verifyIdToken(token.id_token, clientId);
      } catch {
        throw Error('OpenAI-ID-Token konnte nicht bestätigt werden.');
      }
      if (!sameSecret(identity.nonce, pending.nonce) || (identity.azp !== undefined && identity.azp !== clientId)
        || typeof identity.sub !== 'string' || !identity.sub
        || (pending.registration && recipientOf(identity.sub) !== pending.registration.recipient)) {
        throw Error('Die OpenAI-Identität passt nicht zur Anmeldung.');
      }
      const email = identity.email_verified === true && typeof identity.email === 'string'
        && /^[^\s\p{C}]{1,254}$/u.test(identity.email) ? identity.email : undefined;
      const registration = {...(pending.registration ?? {id: randomUUID(), number: registrations.size + 1}),
        clientId, recipient: recipientOf(identity.sub), email};
      const granted = typeof token.scope === 'string' ? token.scope.split(/\s+/) : [];
      if (!granted.includes(consentScope) || !granted.includes('resource.invoke')) {
        throw Error('Der ChatGPT-Plan wurde für diese Anwendung nicht freigegeben.');
      }
      const {listed, selected} = await loadModelCatalog(candidate.accessToken, fetchRequest, requestedModel);
      const proof = await verifyPlan(candidate.accessToken, fetchRequest, selected);
      await onProbe(proof);
      if (saveRegistration) {
        const previous = [...registrations.values()].filter(entry => entry.id !== registration.id);
        await saveRegistration({hostId, accounts: [registration, ...previous].slice(0, 20)});
      }
      await connect({getAccessToken: () => accessToken(candidate), model: proof.model, recipient: registration.recipient});
      registrations.set(registration.id, registration);
      candidate.accountId = registration.id;
      credentials = candidate;
      model = proof.model;
      models = listed;
      phase = 'connected';
    } catch (error) {
      if (candidate) await revoke(candidate).catch(() => {});
      phase = 'error';
      detail = error instanceof Error ? error.message : 'Die ChatGPT-Anmeldung konnte nicht bestätigt werden.';
    }
  }

  async function accessToken(current) {
    if (current !== credentials || phase !== 'connected') throw Error(chatgptRenewalRequired);
    if (Date.now() >= current.renewAfter) {
      current.refreshing ??= refresh(current).finally(() => { current.refreshing = undefined; });
      await current.refreshing;
    }
    if (current !== credentials || phase !== 'connected') throw Error(chatgptRenewalRequired);
    return current.accessToken;
  }

  async function refresh(current) {
    let response, token;
    try {
      response = await fetchRequest(issuer + '/api/accounts/oauth/token', {
        method: 'POST',
        body: new URLSearchParams({
          grant_type: 'refresh_token', client_id: current.clientId, refresh_token: current.refreshToken, resource,
        }),
        redirect: 'error',
        signal: AbortSignal.timeout(requestTimeout),
      });
      token = await response.json();
    } catch {
      throw Error(chatgptRenewalUnavailable);
    }
    const error = token?.error?.code ?? token?.error;
    const validTokens = typeof token?.access_token === 'string' && token.access_token
      && typeof token?.refresh_token === 'string' && token.refresh_token && token.token_type?.toLowerCase() === 'bearer';
    const scopes = typeof token?.scope === 'string' ? token.scope.split(/\s+/) : undefined;
    if (response.ok && validTokens) {
      // Save the rotation even if sign-out began while renewal was in flight.
      current.refreshToken = token.refresh_token;
      if (!scopes || (scopes.includes(consentScope) && scopes.includes('resource.invoke'))) {
        current.accessToken = token.access_token;
        current.renewAfter = renewAfter(token);
        return;
      }
    }
    if ((response.ok && validTokens) || terminalRefreshErrors.has(error) || error === 'invalid_client') {
      if (current === credentials) {
        credentials = undefined;
        model = undefined;
        models = undefined;
        phase = 'error';
        detail = chatgptRenewalRequired;
        onExpired?.();
        if (response.ok && validTokens) await revoke(current).catch(() => {});
      }
      throw Error(chatgptRenewalRequired);
    }
    throw Error(chatgptRenewalUnavailable);
  }

  async function revoke(session) {
    const response = await fetchRequest(issuer + '/api/accounts/oauth/revoke', {
      method: 'POST',
      body: new URLSearchParams({
        token: session.refreshToken, token_type_hint: 'refresh_token', client_id: session.clientId,
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(7000),
    });
    if (!response.ok) throw Error('OpenAI hat den Widerruf nicht bestätigt.');
  }

  async function finishDisconnect(current, stopLocal) {
    // The host invalidates local access synchronously when cleanup begins.
    // A slow task teardown must not delay starting the remote revocation.
    const local = (async () => stopLocal?.())();
    const remote = current && (current.refreshing
      ? current.refreshing.catch(() => {}).then(() => revoke(current))
      : revoke(current));
    const revoked = remote?.then(() => true, () => false) ?? true;
    try {
      await local;
    } finally {
      if (!await revoked) detail = 'Lokal getrennt. Prüfe den Widerruf in den ChatGPT-Einstellungen.';
      phase = 'disconnected';
      disconnecting = undefined;
    }
    return status();
  }

  function disconnect(stopLocal) {
    if (disconnecting) return disconnecting;
    if (phase === 'verifying') throw Error('Die Anmeldung wird noch geprüft.');
    const current = credentials;
    attempt = undefined;
    recovery = undefined;
    credentials = undefined;
    model = undefined;
    models = undefined;
    phase = 'disconnecting';
    detail = '';
    disconnecting = finishDisconnect(current, stopLocal);
    return disconnecting;
  }

  return {status, begin, retry, accept, disconnect, async close() {
    await activating;
    await disconnect();
  }};
}

async function loadModelCatalog(accessToken, fetchRequest, requestedModel) {
  const headers = {Authorization: 'Bearer ' + accessToken};
  const get = await fetchRequest(resource + '/models', {
    headers, redirect: 'error', signal: AbortSignal.timeout(requestTimeout),
  });
  const catalog = await get.json().catch(() => undefined);
  if (!get.ok) throw serviceError('ChatGPT-Modellliste fehlgeschlagen', get.status, catalog);
  const entries = new Map();
  for (const entry of Array.isArray(catalog?.models) ? catalog.models : []) {
    if (entry?.visibility !== 'list' || typeof entry.slug !== 'string'
      || !/^gpt-[a-zA-Z0-9._-]{1,80}$/.test(entry.slug) || entries.has(entry.slug)) continue;
    const label = typeof entry.display_name === 'string' ? entry.display_name.trim() : '';
    entries.set(entry.slug, Object.freeze({slug: entry.slug,
      label: label && label.length <= 100 && !/\p{C}/u.test(label) ? label : entry.slug}));
  }
  const listed = Object.freeze([...entries.values()]);
  const selected = requestedModel
    ? listed.find(entry => entry.slug === requestedModel)
    : listed.find(entry => entry.slug === 'gpt-6.1-sol') ?? listed.find(entry => /-sol(?:$|-)/.test(entry.slug)) ?? listed[0];
  if (requestedModel && !selected) throw Error(`Das ChatGPT-Abo stellt ${requestedModel} für diese Integration nicht bereit.`);
  if (!selected) throw Error('Dieses Konto liefert kein gelistetes GPT-Modell für die Abonutzung.');
  return {listed, selected: selected.slug};
}

async function verifyPlan(accessToken, fetchRequest, model) {
  const headers = {Authorization: 'Bearer ' + accessToken};
  const marker = 'TAFELRAUM-' + randomUUID();
  const response = await fetchRequest(resource + '/responses', {
    method: 'POST',
    headers: {...headers, 'Content-Type': 'application/json'},
    body: JSON.stringify({
      model,
      input: [{role: 'user', content: 'Antworte ausschließlich mit dieser Prüfkennung: ' + marker}],
      store: false, stream: true,
    }),
    redirect: 'error',
    signal: AbortSignal.timeout(45_000),
  });
  if (!response.ok) throw serviceError('ChatGPT-Abo-Aufruf fehlgeschlagen', response.status, await response.json().catch(() => undefined));
  if (!response.body) throw Error('OpenAI hat keinen Antwortstream geliefert.');
  let buffer = '';
  let answer = '';
  for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
    buffer += chunk;
    if (buffer.length > 200_000 || answer.length > 10_000) throw Error('Die Prüfantwort ist länger als erwartet.');
    const events = buffer.split(/\r?\n\r?\n/);
    buffer = events.pop();
    for (const lines of events) {
      const data = lines.split(/\r?\n/).filter(line => line.startsWith('data:')).map(line => line.slice(5)).join('\n').trim();
      if (!data || data === '[DONE]') continue;
      const event = JSON.parse(data);
      if (event.type === 'response.output_text.delta') answer += event.delta;
      if (event.type === 'response.failed' || event.type === 'error') {
        const code = event.response?.error?.code ?? event.code;
        const safe = typeof code === 'string' && /^[a-z0-9_]{1,80}$/i.test(code) ? ' (' + code + ')' : '';
        throw Error('Der ChatGPT-Abo-Aufruf wurde abgelehnt' + safe + '.');
      }
      if (event.type === 'response.incomplete') throw Error('OpenAI hat die Prüfantwort nicht abgeschlossen.');
      if (event.type === 'response.completed') {
        if (!answer.includes(marker)) throw Error('Die Live-Antwort enthält die Prüfkennung nicht.');
        return {model, markerMatched: true, terminalEvent: event.type};
      }
    }
  }
  throw Error('Der ChatGPT-Stream endete ohne Abschlussbestätigung.');
}
