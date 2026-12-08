import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {build} from 'vite';
import {chromium, webkit} from 'playwright';

const url = 'http://127.0.0.1:49317/';
const bridge = await readFile(new URL('./src-tauri/src/chat_dictation.js', import.meta.url), 'utf8');
const fixture = fileURLToPath(new URL('./chat-dictation-test.tsx', import.meta.url));
const app = (await build({
  configFile: false,
  logLevel: 'error',
  build: {write: false, rollupOptions: {input: fixture, output: {format: 'iife'}}},
  plugins: [{name: 'dictation-test', resolveId: id => id === fixture ? id : undefined, load: id => id === fixture ? `
    import React from 'react';
    import {createRoot} from 'react-dom/client';
    import {useRef, useState} from 'react';
    import {ChatDictation} from './src/ChatDictation';
    function Composer() {
      const field = useRef<HTMLTextAreaElement>(null);
      const [text, setText] = useState('Entwurf');
      const [disabled, setDisabled] = useState(false);
      return <form className="lesson-chat-composer" onSubmit={event => {
        event.preventDefault();
        document.body.dataset.submitted = 'true';
      }}>
        <textarea ref={field} value={text} onChange={event => setText(event.target.value)} />
        <ChatDictation input={field} disabled={disabled}/>
        <button type="button" onClick={() => setDisabled(true)}>Bearbeitung sperren</button>
      </form>;
    }
    createRoot(document.getElementById('root')!).render(<Composer/>);
  ` : undefined}],
})).output[0].code;

for (const [name, engine] of Object.entries({chromium, webkit})) {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage();
    await page.route(url, route => route.fulfill({contentType: 'text/html', body: '<div id="root"></div>'}));
    await page.goto(url);
    await page.addScriptTag({content: app});
    const field = page.locator('textarea');
    await field.waitFor();
    const mic = page.getByRole('button', {name: 'Diktieren'});
    assert.equal(await mic.count(), 0, 'Browser ohne native Brücke');

    await page.evaluate(() => {
      Object.defineProperty(window, 'webkit', {configurable: true, value: {
        messageHandlers: {tafelraumChatDictation: {postMessage: request => {
          document.body.dataset.calls = String(Number(document.body.dataset.calls || 0) + 1);
          document.body.dataset.fieldFocused = String(document.activeElement instanceof HTMLTextAreaElement);
          return Promise.resolve(request === 'start' && document.body.dataset.reject !== 'true');
        }}},
      }});
    });
    await page.addScriptTag({content: bridge});
    await mic.waitFor();
    await mic.evaluate(button => button.click());
    assert.equal(await page.locator('body').getAttribute('data-calls'), null, 'Synthetischer DOM-Klick');
    await mic.click();
    assert.equal(await page.locator('body').getAttribute('data-calls'), '1');
    assert.equal(await page.locator('body').getAttribute('data-field-focused'), 'true');
    assert.equal(await field.inputValue(), 'Entwurf');
    assert.equal(await page.locator('body').getAttribute('data-submitted'), null);

    await page.locator('body').evaluate(body => { body.dataset.reject = 'true'; });
    await mic.focus();
    await mic.press('Space');
    await page.getByRole('status').getByText(/Diktat konnte nicht gestartet/).waitFor();
    assert.equal(await page.locator('body').getAttribute('data-calls'), '2');
    assert.equal(await page.locator('body').getAttribute('data-field-focused'), 'true');

    await field.fill('Diktat als Entwurf');
    await page.getByRole('status').waitFor({state: 'hidden'});
    await page.getByRole('button', {name: 'Bearbeitung sperren'}).click();
    assert.equal(await mic.isDisabled(), true);
    assert.equal(await page.locator('body').getAttribute('data-calls'), '2');
    console.log(`${name}: availability, trusted pointer and keyboard clicks, focus, fallback and disabled state`);
  } finally {
    await browser.close();
  }
}
