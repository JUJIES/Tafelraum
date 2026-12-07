// Bind one synthetic QA run to its initial login. A different account must
// never inherit later steps of the same test.
export async function previewConnection(address) {
  const response = await fetch(new URL('state', address), {
    headers: {'X-Tafelraum-Agent': '1'}, redirect: 'error', signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw Error('Verbindung zur Testvorschau fehlgeschlagen.');
  const {connectionId, status} = await response.json();
  if (!connectionId || status?.phase !== 'connected') throw Error('Melde dich in der Testvorschau an.');
  return {'X-Tafelraum-Chat-Connection': connectionId};
}
