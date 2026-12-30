// Bind one synthetic QA run to its initial login. A different account must
// never inherit later steps of the same test.
export async function previewConnection(address, {fixture = false} = {}) {
  const response = await fetch(new URL('state', address), {
    headers: {'X-Tafelraum-Agent': '1'}, redirect: 'error', signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw Error('Verbindung zur Testvorschau fehlgeschlagen.');
  const {connectionId, conversationId, status, busy} = await response.json();
  if ((!fixture && !connectionId) || status?.phase !== 'connected') throw Error('Melde dich in der Testvorschau an.');
  if (!conversationId) throw Error('Wähle ein Gespräch in der Testvorschau.');
  if (!fixture && (busy || !status.model || !status.models?.some(entry => entry.slug === status.model))) {
    throw Error('Die Testvorschau braucht eine freie Sitzung mit einem verfügbaren Modell.');
  }
  return {conversationId, model: status.model, headers: fixture ? {} : {'X-Tafelraum-Chat-Connection': connectionId}};
}
