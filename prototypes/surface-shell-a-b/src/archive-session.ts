// The first archive keeps the previous installation's draft and IDB keys.
export const session =
  typeof document === 'undefined'
    ? undefined
    : document.querySelector<HTMLMetaElement>('meta[name="tafelraum-session"]')?.content;
export const archiveId = session?.split('.')[0];
export const archiveKey = (key: string) =>
  !archiveId || archiveId === 'main' ? key : 'archive:' + archiveId + ':' + key;

if (session) {
  const send = window.fetch.bind(window);
  window.fetch = (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input), location.href);
    if (url.origin !== location.origin || !url.pathname.startsWith('/api/')) return send(input, init);
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    headers.set('X-Tafelraum-Session', session);
    return send(input, { ...init, headers });
  };
}

// Only the ephemeral generation goes into URLs. Never persist it in a scene.
export function materialUrl(url: string) {
  return session ? url + (url.includes('?') ? '&' : '?') + 'trSession=' + session.split('.')[1] : url;
}
