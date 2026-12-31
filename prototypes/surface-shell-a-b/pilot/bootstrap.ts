import { parseUiLocale, uiLocaleStorageKey } from '../src/i18n/locale';

// The pilot runs at disposable loopback origins. Ports may be reused after a
// restart. Do not let the teacher shell read a previous origin's browser data.
function memoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() {
      return values.size;
    },
    key: (index: number) => Array.from(values.keys())[index] ?? null,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(String(key), String(value));
    },
    removeItem: (key: string) => {
      values.delete(key);
    },
    clear: () => values.clear(),
  };
}

async function prepareFrame() {
  const options = new URLSearchParams(location.search);
  const host = options.get('host');
  if (
    !options.get('session') ||
    (host && (window.parent === window || new URL(host).origin === location.origin)) ||
    (!host && window.parent !== window)
  )
    throw Error('Invalid practice frame');

  Object.defineProperties(window, {
    localStorage: { value: memoryStorage() },
    sessionStorage: { value: memoryStorage() },
  });

  if (host) localStorage.setItem(uiLocaleStorageKey, parseUiLocale(options.get('locale')));

  // Preserve native transactions and upgrade handling, but only expose the
  // disposable practice database to the canvas. Never delete a teacher DB.
  const factory = window.indexedDB;
  const practiceDB = 'tafelraum-practice-canvas-v1';
  await new Promise<void>((resolve, reject) => {
    const reset = factory.deleteDatabase(practiceDB);
    reset.onsuccess = () => resolve();
    reset.onblocked = reset.onerror = () => reject(Error('Practice storage unavailable'));
  });
  const canvasName = (name: string) => {
    if (name !== 'tafelraum-surface-lab') throw Error('Unexpected practice database');
    return practiceDB;
  };
  Object.defineProperty(window, 'indexedDB', {
    value: {
      open: (name: string, version?: number) => factory.open(canvasName(name), version),
      deleteDatabase: (name: string) => factory.deleteDatabase(canvasName(name)),
      cmp: factory.cmp.bind(factory),
    },
  });
  window.addEventListener('pagehide', () => factory.deleteDatabase(practiceDB), { once: true });
}

void prepareFrame()
  .then(() => import('./guide'))
  .catch((error) => {
    console.error(error);
    const host = new URLSearchParams(location.search).get('host');
    if (host && window.parent !== window) window.parent.postMessage('failed', host);
    else document.body.textContent = 'Die Lektionsvorschau konnte nicht starten.';
  });
