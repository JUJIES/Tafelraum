import assert from 'node:assert/strict';
import {cp, mkdtemp, mkdir, readFile, readdir, realpath, rename, rm, symlink, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {chromium} from '../../prototypes/surface-shell-a-b/node_modules/playwright/index.mjs';
import {inspectMaterial, runActions} from './material-browser.mjs';
import {withStudioTools} from './studio.mjs';

const entry = 'ui/index.html';
const darwin = {skip: process.platform !== 'darwin'};
const count = {role: 'status'};
const answer = {label: 'Antwort'};

async function fixture(t, html = '<h1>Übung</h1>', files = {}) {
  const parent = await realpath(await mkdtemp(join(tmpdir(), 'material-browser-test-')));
  t.after(() => rm(parent, {recursive: true, force: true}));
  const workspace = join(parent, 'workspace');
  const directory = 'staged/experiment';
  const source = join(workspace, directory);
  await mkdir(join(source, 'ui'), {recursive: true});
  await writeFile(join(source, 'manifest.json'), JSON.stringify({
    id: 'experiment', title: 'Synthetische Übung', format: 'tafelraum-interactive-html', schemaVersion: 1,
    entry, defaultViewport: {width: 500, height: 320},
  }));
  await writeFile(join(source, entry), '<!doctype html><meta charset="utf-8">' + html);
  for (const [file, contents] of Object.entries(files)) await writeFile(join(source, file), contents);
  return {parent, workspace, directory, source};
}

test('runs semantic actions against linked script and stylesheet in a nested digital package', darwin, async t => {
  const {workspace, directory, source} = await fixture(t, `
    <link rel="stylesheet" href="../styles.css">
    <h1>Übung</h1><label>Antwort <input placeholder="Hier"></label>
    <label for="level">Niveau</label><select id="level"><option value="1">Eins</option><option value="2">Zwei</option></select>
    <label><input type="checkbox"> Hinweis</label>
    <button>Prüfen</button><div role="status">Bereit</div>
    <script type="module" src="../lesson.mjs"></script>
  `, {
    'styles.css': 'h1 {color: rgb(1, 2, 3)}',
    'lesson.mjs': `
      import {result} from './feedback.mjs';
      const button = document.querySelector('button');
      const status = document.querySelector('[role=status]');
      button.onclick = () => status.textContent = result(document.querySelector('input').value,
        document.querySelector('select').value, document.querySelector('[type=checkbox]').checked,
        getComputedStyle(document.querySelector('h1')).color);
      window.tafelraumLive = {getState: () => ({}), applyState() {}};
    `,
    'feedback.mjs': 'export const result = (...values) => values.join(" | ");',
  });
  const result = await inspectMaterial({workspace, directory, actions: [
    {type: 'read'}, {type: 'fill', target: answer, value: '38'},
    {type: 'select', target: {label: 'Niveau'}, value: '2'},
    {type: 'check', target: {label: 'Hinweis'}}, {type: 'press', target: {placeholder: 'Hier'}, key: 'End'},
    {type: 'click', target: {role: 'button', name: 'Prüfen'}},
    {type: 'read', target: count}, {type: 'read', target: answer}, {type: 'screenshot'},
  ]});
  assert.deepEqual(result.material, {id: 'experiment', title: 'Synthetische Übung', entry});
  assert.match(result.results[0].text, /Übung/);
  assert.deepEqual(result.results[5], {type: 'click', executed: true});
  assert.equal(result.results[6].text, '38 | 2 | true | rgb(1, 2, 3)');
  assert.equal(result.results[7].value, '38');
  const screenshot = result.results[8].path;
  assert.match(screenshot, /^material-preview-[a-f0-9-]+\.png$/);
  const bytes = await readFile(join(workspace, screenshot));
  assert.equal(bytes.subarray(1, 4).toString(), 'PNG');
  assert.equal(bytes.readUInt32BE(16), 500);
  assert.deepEqual((await readdir(source)).sort(), ['feedback.mjs', 'lesson.mjs', 'manifest.json', 'styles.css', 'ui']);
});

test('reads the remaining browser text and field value by reported offset', darwin, async t => {
  const beginning = 'x'.repeat(12_000);
  const {workspace, directory} = await fixture(t,
    `<p data-testid="long">${beginning}Ende des Texts</p><label for="long-field">Langfeld</label><textarea id="long-field">${beginning}Ende des Felds</textarea>`);
  const result = await inspectMaterial({workspace, directory, actions: [
    {type: 'read', target: {testId: 'long'}},
    {type: 'read', target: {label: 'Langfeld'}},
    {type: 'read', target: {testId: 'long'}, offset: beginning.length},
    {type: 'read', target: {label: 'Langfeld'}, offset: beginning.length},
  ]});
  const [text, field, textEnd, fieldEnd] = result.results;
  assert.equal(text.textCoverage.nextOffset, beginning.length);
  assert.equal(field.valueCoverage.nextOffset, beginning.length);
  assert.equal(textEnd.text, 'Ende des Texts');
  assert.equal(fieldEnd.value, 'Ende des Felds');
  assert.equal(textEnd.textCoverage.nextOffset, undefined);
  assert.equal(fieldEnd.valueCoverage.nextOffset, undefined);
  await assert.rejects(inspectMaterial({workspace, directory, actions: [{type: 'read', offset: -1}]}), /read.offset/);
});

test('denies popup, parent DOM, workspace siblings, network and local-file resources', darwin, async t => {
  const {workspace, directory} = await fixture(t, `
    <button>Isolation prüfen</button><div role="status">Bereit</div>
    <script>
      window.tafelraumLive = {getState: () => ({}), applyState() {}};
      document.querySelector('button').onclick = async () => {
        let parentDenied = false;
        try { void parent.document; } catch { parentDenied = true; }
        const popupDenied = window.open('about:blank') === null;
        const blockedImage = src => new Promise(resolve => {
          const image = new Image();
          image.onload = () => resolve(false);
          image.onerror = () => resolve(true);
          image.src = src;
        });
        const blocked = await Promise.all([
          blockedImage('/secret.svg'), blockedImage('file:///__synthetic_fixture__/secret.svg'),
          blockedImage('http://127.0.0.1:0/pixel.png'), blockedImage('https://outside.invalid/pixel.png')
        ]);
        document.querySelector('[role=status]').textContent = [parentDenied, popupDenied, ...blocked].join(',');
      };
    </script>
  `);
  await writeFile(join(workspace, 'secret.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>');
  const {results} = await inspectMaterial({workspace, directory, actions: [
    {type: 'click', target: {role: 'button', name: 'Isolation prüfen'}},
    {type: 'read', target: {text: 'true,true,true,true,true,true'}},
  ]});
  assert.equal(results[1].text, 'true,true,true,true,true,true');
});

test('rejects invalid packages, traversal and all package symlinks before opening browser', async t => {
  const {workspace, directory, parent, source} = await fixture(t, '<script>window.unvalidated = true;</script>');
  const actions = [{type: 'read'}];
  await assert.rejects(inspectMaterial({workspace, directory, actions}), /tafelraumLive/);
  await assert.rejects(inspectMaterial({workspace, directory: '../other', actions}), /relativ/i);
  await assert.rejects(inspectMaterial({workspace, directory: source, actions}), /relativ/i);
  for (const suffix of [entry, 'manifest.json', 'ui']) {
    await assert.rejects(inspectMaterial({workspace, directory: directory + '/' + suffix, actions}), /Paketordner.*manifest.json/);
  }
  await symlink(join(source, 'ui'), join(workspace, 'shortcut'));
  await assert.rejects(inspectMaterial({workspace, directory: 'shortcut', actions}), /symbolisch/i);
  await symlink(parent, join(source, 'escape'));
  await assert.rejects(inspectMaterial({workspace, directory, actions}), /symbolisch|Paketdatei/i);
});

test('shared actions reject the top page, arbitrary selectors and key shortcuts', darwin, async t => {
  const browser = await chromium.launch({chromiumSandbox: true});
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setContent('<button>Teacher</button><iframe sandbox="allow-scripts" srcdoc="<button>Material</button>"></iframe>');
  const frame = page.frames().find(candidate => candidate.parentFrame());
  await assert.rejects(runActions({page, frame: page.mainFrame(), actions: [{type: 'read'}]}), /eingebettet/);
  await assert.rejects(runActions({page, frame, actions: [{type: 'click', target: {selector: 'button'}}]}), /Materialziel.*button/);
  await assert.rejects(runActions({page, frame, actions: [{type: 'press', target: {role: 'button'}, key: 'Control+L'}]}), /Inhaltstaste/);
  await assert.rejects(runActions({page, frame, actions: [{type: 'screenshot', path: '../escape.png'}]}), /zusätzliche Felder/);
  assert.deepEqual(await runActions({page, frame, actions: [{type: 'read'}]}), [{type: 'read', text: 'Material', textCoverage: {offset: 0, end: 8, totalCharacters: 8}}]);
  await page.locator('iframe').evaluate(element => element.setAttribute('sandbox', 'allow-scripts allow-same-origin'));
  await assert.rejects(runActions({page, frame, actions: [{type: 'read'}]}), /ausschließlich mit allow-scripts/);
});

test('shared actions stop when material controls replace the frame document', darwin, async t => {
  const browser = await chromium.launch({chromiumSandbox: true});
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setContent(`<iframe sandbox="allow-scripts" srcdoc="<a href='about:blank'>Wechseln</a>"></iframe>`);
  const frame = page.frames().find(candidate => candidate.parentFrame());
  await assert.rejects(runActions({page, frame, actions: [
    {type: 'click', target: {role: 'link', name: 'Wechseln'}}, {type: 'read'},
  ]}), /Materialframe wurde während der Prüfung gewechselt/);
});

test('supports material drag gestures and local media', darwin, async t => {
  // A 0.1-second PCM WAV generated for the test. No recorded audio is used.
  const wave = Buffer.alloc(44 + 800);
  wave.write('RIFF', 0);
  wave.writeUInt32LE(wave.length - 8, 4);
  wave.write('WAVEfmt ', 8);
  wave.writeUInt32LE(16, 16);
  wave.writeUInt16LE(1, 20);
  wave.writeUInt16LE(1, 22);
  wave.writeUInt32LE(8000, 24);
  wave.writeUInt32LE(8000, 28);
  wave.writeUInt16LE(1, 32);
  wave.writeUInt16LE(8, 34);
  wave.write('data', 36);
  wave.writeUInt32LE(800, 40);
  wave.fill(128, 44);
  const {workspace, directory} = await fixture(t, `
    <button draggable="true">Karte</button><button>Zielfeld</button>
    <p role="status">Bereit</p><p data-testid="audio">Lädt</p>
    <audio preload="metadata" src="../silent.wav"></audio>
    <script>
      window.tafelraumLive = {getState: () => ({}), applyState() {}};
      const [, destination] = document.querySelectorAll('button');
      destination.ondragover = event => event.preventDefault();
      destination.ondrop = () => document.querySelector('[role=status]').textContent = 'Zugeordnet';
      const audio = document.querySelector('audio');
      audio.onloadedmetadata = () => document.querySelector('[data-testid=audio]').textContent = 'Audio ' + audio.duration;
    </script>
  `, {'silent.wav': wave});
  const {results, load} = await inspectMaterial({workspace, directory, actions: [
    {type: 'drag', target: {role: 'button', name: 'Karte'}, to: {role: 'button', name: 'Zielfeld'}},
    {type: 'read', target: count},
    {type: 'read', target: {text: 'Audio 0.1'}},
  ]});
  assert.equal(load, undefined);
  assert.ok(results.every(item => !item.resourceErrors && !item.missingFiles));
  assert.equal(results[1].text, 'Zugeordnet');
  assert.equal(results[2].text, 'Audio 0.1');
});

test('a replaced workspace cannot redirect screenshot bytes', darwin, async t => {
  const {workspace, parent} = await fixture(t);
  const outside = join(parent, 'outside');
  await mkdir(outside);
  const browser = await chromium.launch({chromiumSandbox: true});
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setContent(`<iframe sandbox="allow-scripts" srcdoc="<button onclick='this.textContent=&quot;Gestartet&quot;'>Start</button><p id='gate'>Warten</p>"></iframe>`);
  const frame = page.frames().find(candidate => candidate.parentFrame());
  const result = runActions({page, frame, workspace, actions: [
    {type: 'click', target: {role: 'button', name: 'Start'}},
    {type: 'read', target: {text: 'Weiter'}}, {type: 'screenshot'},
  ]});
  const rejected = assert.rejects(result, /symbolisch|Materialwurzel|Not a directory/i);
  await frame.getByRole('button', {name: 'Gestartet'}).waitFor();
  await rename(workspace, join(parent, 'original'));
  await symlink(outside, workspace);
  await frame.locator('#gate').evaluate(element => { element.textContent = 'Weiter'; });
  await rejected;
  assert.deepEqual(await readdir(outside), []);
});

test('does not adopt a symlink supplied as the workspace root', darwin, async t => {
  const {workspace, parent, directory} = await fixture(t);
  const alias = join(parent, 'alias');
  await symlink(workspace, alias);
  await assert.rejects(inspectMaterial({workspace: alias, directory, actions: [{type: 'read'}]}), /Symbolische Links/);
});

test('honors an already aborted inspection and does not create screenshots', async t => {
  const {workspace, directory} = await fixture(t);
  const reason = new Error('Test abgebrochen');
  await assert.rejects(inspectMaterial({workspace, directory, actions: [{type: 'screenshot'}],
    signal: AbortSignal.abort(reason)}), error => error === reason);
  assert.deepEqual(await readdir(workspace), ['staged']);
});

test('browser renders verified Kit examples into scratch and detects changes to the chosen package', darwin, async t => {
  const {prepareAgentKit} = await import('../../scripts/prepare-agent-kit.mjs');
  const workspace = await realpath(await mkdtemp(join(tmpdir(), 'reference-view-')));
  t.after(() => rm(workspace, {recursive: true, force: true}));
  const root = join(workspace, 'kit');
  await prepareAgentKit(process.cwd(), root);
  const {revision} = JSON.parse(await readFile(join(root, 'agent-kit.json')));
  const directory = 'docs/agent-references/english-drug-harm-reading';
  const inspect = path => inspectMaterial({workspace, kit: {root, revision}, directory: path,
    actions: [{type: 'screenshot'}]});
  await assert.rejects(inspect('docs/agent-examples/starter-worksheet'), /search_kit.*Referenzordner/);
  const {results, material} = await inspect(directory);
  assert.ok((await readFile(join(workspace, results[0].path))).length > 1000);
  await writeFile(join(root, directory, material.entry), '<html>changed</html>');
  await assert.rejects(inspect(directory), /verändert/);
});

test('reports script errors without leaking exceptions and keeps reads before a failed action', darwin, async t => {
  const {workspace, directory} = await fixture(t, `
    <button>Prüfen</button><button>Zurück</button><div role="status">Bereit</div>
    <script>
      window.tafelraumLive = {getState: () => ({}), applyState() {}};
      document.querySelector('button').onclick = () => { throw Error('PRIVATE_SCRIPT_DETAIL'); };
    </script>`);
  const author = withStudioTools({}, {}, {}, workspace, undefined, {checkAccess: () => true});
  const [response] = await author.call('browser', {target: 'workspace', path: directory, actions: [
    {type: 'click', target: {role: 'button', name: 'Prüfen'}},
    {type: 'read', target: count},
    {type: 'click', target: {role: 'button'}},
    {type: 'read'},
  ]}, new AbortController().signal);
  const result = JSON.parse(response.text);
  assert.equal(author.toolCalls[0].ok, false);
  assert.deepEqual(author.toolCalls[0].browser.actions, ['click', 'read', 'click']);
  assert.equal(result.results.length, 3);
  assert.deepEqual(result.results[0], {type: 'click', executed: true, scriptErrors: 1});
  assert.equal(result.results[1].text, 'Bereit');
  assert.equal(result.results[2].executed, false);
  assert.match(result.results[2].error, /Browseraktion 3.*mehrdeutig.*name/);
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE_SCRIPT_DETAIL/);
});

test('isolated diagnostics start before loading and wait for visible content at the requested size', darwin, async t => {
  const {workspace, directory} = await fixture(t, `
    <button>Prüfen</button><div hidden>Fertig</div>
    <script>
      window.tafelraumLive = {getState: () => ({}), applyState() {}};
      document.querySelector('button').onclick = () => setTimeout(() => {
        document.querySelector('div').hidden = false;
        throw Error('PRIVATE_DELAY');
      }, 150);
      new Image().src = 'assets/' + 'missing.png?private=SECRET';
      throw Error('PRIVATE_START');
    </script>`);
  const viewport = {width: 768, height: 1024};
  const report = await inspectMaterial({workspace, directory, viewport, actions: [
    {type: 'click', target: {role: 'button'}},
    {type: 'wait', target: {text: 'Fertig'}},
    {type: 'read'}, {type: 'screenshot'},
  ]});
  assert.equal(report.load.scriptErrors, 1);
  assert.deepEqual(report.load.missingFiles, ['ui/assets/missing.png']);
  assert.equal(report.results[1].executed, true);
  assert.equal(report.results.slice(0, 2).reduce((n, item) => n + (item.scriptErrors ?? 0), 0), 1);
  assert.match(report.results[2].text, /Fertig/);
  assert.doesNotMatch(JSON.stringify(report), /PRIVATE|SECRET/);
  const png = await readFile(join(workspace, report.results[3].path));
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [768, 1024]);
});

test('rejects invalid inspection options before launching a browser', async () => {
  for (const viewport of [{width: 319, height: 640}, {width: 800, height: 2161}, {width: 800, height: 640, url: 'x'}, null]) {
    await assert.rejects(inspectMaterial({actions: [], viewport}), /viewport/);
  }
  for (const sceneCheckFrom of [0, 1.5, 201]) await assert.rejects(inspectMaterial({actions: [], sceneCheckFrom}), /sceneCheckFrom/);
  await assert.rejects(inspectMaterial({actions: [{type: 'wait'}]}), /Materialziel.*button/);
});

test('the chat browser samples bounded scene ranges and catches transient missing images and reverse failures', darwin, async t => {
  const {createExplanation} = await import('../../scripts/create-explanation.mjs');
  const {workspace} = await fixture(t);
  const source = join(workspace, 'test.js');
  const scenes = Array.from({length: 13}, (_, i) => ({title: 'Test ' + i, text: 'Probe', seconds: 1}));
  await writeFile(source, `
    let last = 0;
    window.lesson = {scenes: /* scenes */${JSON.stringify(scenes)}/* /scenes */, render(stage, index, p) {
      stage.replaceChildren();
      if (index === 1 && p === 0.5) {
        const image = new Image();
        image.src = 'assets/' + 'missing.png';
        stage.append(image);
      }
      const reverse = last > index;
      last = index;
      if (reverse && index === 2) throw Error('PRIVATE_RENDER');
    }};`);
  await createExplanation(source, join(workspace, 'film'), 'Probe');
  const author = withStudioTools({}, {}, {}, workspace, undefined, {checkAccess: () => true});
  const check = async sceneCheckFrom => {
    const [response] = await author.call('browser', {target: 'workspace', path: 'film',
      actions: [], sceneCheckFrom}, new AbortController().signal);
    assert.doesNotMatch(response.text, /PRIVATE_RENDER/);
    return JSON.parse(response.text).sceneCheck;
  };
  const first = await check(1);
  assert.equal(first.samples, 48);
  assert.equal(first.nextScene, 13);
  assert.ok(first.issues.some(item => item.scene === 2 && item.progress === 0.5 && item.decodeErrors === 1
    && item.missingFiles?.includes('assets/missing.png')));
  assert.ok(first.issues.some(item => item.scene === 3 && item.reverse && item.renderFailed));
  assert.deepEqual(await check(first.nextScene), {from: 13, through: 13, total: 13, samples: 4, issues: []});
});

test('invalid audio reports a resource failure without exposing the media URL', darwin, async t => {
  const {workspace, directory} = await fixture(t, `
    <audio preload="auto"></audio><output>Start</output>
    <script>
      window.tafelraumLive = {getState: () => ({}), applyState() {}};
      const sound = document.querySelector('audio');
      sound.onerror = () => document.querySelector('output').textContent = 'Geprüft';
      sound.src = '../bad.wav?token=PRIVATE_AUDIO';
    </script>`, {'bad.wav': Buffer.from('not an audio stream')});
  const report = await inspectMaterial({workspace, directory, actions: [{type: 'wait', target: {text: 'Geprüft'}}]});
  assert.doesNotMatch(JSON.stringify(report), /missingFiles/);
  assert.ok(report.load?.resourceErrors || report.results[0].resourceErrors);
  assert.doesNotMatch(JSON.stringify(report), /PRIVATE_AUDIO/);
});

test('replays a correction and reset across sizes with local layout evidence', darwin, async t => {
  const {workspace, directory} = await fixture(t, `
    <label>Antwort<input></label><button>Prüfen</button><button>Reset</button><div role="status">0</div>
    <div style="overflow:hidden;height:12px"><p>Abgeschnitten</p></div>
    <p style="position:absolute;top:735px">Vorhersage</p>
    <style>button:last-of-type{position:absolute;left:300px;top:100px}</style>
    <div style="position:absolute;left:300px;top:100px;width:100px;height:40px;z-index:2"></div>
    <script>
      window.tafelraumLive = {getState: () => ({}), applyState() {}};
      const statusNode = document.querySelector('[role=status]');
      document.querySelector('button').onclick = () => setTimeout(() => {
        statusNode.textContent = document.querySelector('input').value === '24' ? '1' : 'nochmal';
      }, 50);
      document.querySelector('input').onkeydown = event => {
        if (event.key === 'Escape') statusNode.textContent = '0';
      };
    </script>`);
  const viewports = [{width:1280,height:720},{width:1024,height:900},{width:1920,height:1080}];
  const click = {type:'click',target:{role:'button',name:'Prüfen'}};
  const expect = (condition, target, value) => ({type:'expect',condition,target,value});
  const actions = [expect('count',{role:'button'},'2'),expect('visible',answer),expect('enabled',answer),
    expect('hidden',{text:'Ende'}),{type:'fill',target:answer,value:'40'},click,expect('text',count,'nochmal'),
    {type:'fill',target:answer,value:'24'},expect('value',answer,'24'),click,expect('text',count,'1'),
    {type:'press',target:answer,key:'Escape'},expect('text',count,'0')];
  const start = performance.now();
  const author = withStudioTools({}, {}, {}, workspace, undefined, {checkAccess: () => true});
  const [response] = await author.call('browser', {target:'workspace', path:directory, viewports, actions}, new AbortController().signal);
  const report = JSON.parse(response.text);
  assert.equal(author.toolCalls[0].ok, true);
  t.diagnostic('Three sizes with overview: ' + Math.round(performance.now()-start) + ' ms');
  assert.deepEqual(report.runs.map(r=>r.viewport),viewports);
  for (const {results,layout} of report.runs) {
    assert.equal(results.length,actions.length);
    assert.ok(results.every(item=>item.executed), JSON.stringify(results));
    assert.ok(layout.hints.some(h=>h.issues.includes('clipped')));
    assert.ok(layout.hints.some(h=>h.issues.includes('coveredCenter')));
  }
  assert.ok(report.runs[0].layout.scrollY>0);
  assert.equal(report.runs[1].layout.scrollY,0);
  assert.equal((await readFile(join(workspace,report.overview))).readUInt32BE(16),1280);
  if (process.env.MEASURE_VIEWPORTS) {
    const before = performance.now();
    for (const viewport of viewports) await inspectMaterial({workspace,directory,viewport,actions:[...actions,{type:'screenshot'}]});
    t.diagnostic('Separate: ' + Math.round(performance.now()-before) + ' ms');
  }
});

test('wrong feedback stops the sequence and preserves observed value', darwin, async t => {
  const options = await fixture(t, '<p role="status">1/5</p><script>window.tafelraumLive={getState:()=>({}),applyState(){}}</script>');
  const report = await inspectMaterial({...options,actions:[{type:'layout'},
    {type:'expect',target:count,condition:'text',value:'2/5'}, {type:'read'}]});
  assert.equal(report.results.length,2);
  assert.equal(report.results[1].executed,false);
  assert.equal(report.results[1].actual,'1/5');
  assert.match(report.failureScreenshot, /^material-preview-.*\.png$/);
});

test('review options are bounded before launch', async () => {
  const v={width:800,height:600};
  for (const viewports of [[v],[v,v,v,v],[v,null],[v,{...v,height:1}]]) {
    await assert.rejects(inspectMaterial({actions:[],viewports}),/viewport/);
  }
  await assert.rejects(inspectMaterial({actions:[],viewports:[v,v],viewport:v}),/viewports/);
  await assert.rejects(inspectMaterial({actions:[{type:'expect',target:answer,condition:'count',value:'-2'}]}),/Erwartung/);
});

test('one failed expectation keeps the other size usable and separates missing assets', darwin, async t => {
  const {workspace, directory} = await fixture(t, `
    <div role="status">Bereit</div>
    <p style="height:1400px">Lesetext mit beabsichtigtem Scrollen</p>
    <script>
      window.tafelraumLive = {getState: () => ({}), applyState() {}};
      if (innerWidth < 700) {
        document.querySelector('[role=status]').textContent = 'Warten';
        new Image().src = 'missing.png';
      }
    </script>`);
  const author = withStudioTools({}, {}, {}, workspace, undefined, {checkAccess: () => true});
  const [response] = await author.call('browser', {target:'workspace', path:directory,
    viewports:[{width:640,height:480},{width:1024,height:768}],
    actions:[{type:'expect',condition:'text',target:count,value:'Bereit'},{type:'read'}]}, new AbortController().signal);
  const {runs:[small, large]} = JSON.parse(response.text);
  assert.equal(author.toolCalls[0].ok, false);
  assert.equal(small.results.length, 1);
  assert.equal(small.results[0].actual, 'Warten');
  assert.match(JSON.stringify(small), /missing\.png/);
  assert.doesNotMatch(JSON.stringify(large), /missing\.png/);
  assert.ok(large.layout.scrollY > 0);
  assert.equal(large.results[1].type, 'read');
});

test('reports declared density and rejects controls in passive layers', darwin, async t => {
  const {workspace, directory, source} = await fixture(t, '<div data-tafelraum-paint>2:30</div>');
  const file = join(source, 'manifest.json');
  const manifest = JSON.parse(await readFile(file, 'utf8'));
  await writeFile(file, JSON.stringify({...manifest, displayDensity: 'v1'}));
  const inspect = () => inspectMaterial({workspace, directory, actions: [{type: 'read'}]});
  assert.equal((await inspect()).material.displayDensity, 'v1');
  await writeFile(join(source, entry), '<div data-tafelraum-paint><button>Start</button></div>');
  await assert.rejects(inspect, /passiv/);
});

test('checks canvas containment and the real redraw function', darwin, async t => {
  const {workspace, directory, source} = await fixture(t);
  const file = join(source, 'manifest.json');
  const manifest = JSON.parse(await readFile(file, 'utf8'));
  await writeFile(file, JSON.stringify({...manifest, displayDensity: 'v1'}));
  const inspect = () => inspectMaterial({workspace, directory, actions: [{type: 'read'}]});
  const render = (html, redraw) => writeFile(join(source, entry), html + `<script>
    window.tafelraumDisplay={redraw:${redraw}};
    window.tafelraumLive={getState(){return {}},applyState(){}};
  </script>`);
  const layer = '<div data-tafelraum-paint><canvas></canvas></div>';
  await render(layer, 'false');
  await assert.rejects(inspect, /redraw/);
  await render('<div data-tafelraum-paint></div><canvas></canvas>', 'd=>paint(d)');
  await assert.rejects(inspect, /passive Zeichenebene/);
  await render(layer, 'd=>document.querySelector("canvas").width=300*d');
  assert.equal((await inspect()).material.displayDensity, 'v1');
});

test('native A4 charts need no wrapper and existing v1 pages keep their geometry check', darwin, async t => {
  const plot = '<svg width="100" height="40"><text y="20">Zeit</text></svg>';
  const sheet = body => '<main data-tafelraum-page>' + body + '<textarea>Antwort</textarea></main>';
  const {workspace, directory, source} = await fixture(t, sheet(plot));
  const inspect = verifyZoom => inspectMaterial({workspace, directory, verifyZoom, actions:[{type:'read'}]});
  await inspect(false);
  await inspect(true);
  const path = join(source, 'manifest.json');
  const manifest = JSON.parse(await readFile(path));
  await writeFile(path, JSON.stringify({...manifest, displayDensity:'v1'}));
  const marked = sheet('<div data-tafelraum-paint>' + plot + '</div>');
  const write = html => writeFile(join(source, entry), '<!doctype html><meta charset="utf-8">' + html);
  await write('<style>[data-tafelraum-paint]{width:100px;height:40px}</style>' + marked);
  await assert.rejects(inspect(true), /Zoomprüfung.*Geometrie/);
  const css = '<style>main{width:480px}svg,textarea{display:block}textarea{width:250px;height:60px}:root[data-tafelraum-density="2"] main{zoom:2;transform:scale(.5);transform-origin:0 0}' +
    ':root[data-tafelraum-density="2"] main [data-tafelraum-paint]{zoom:1;transform:none}</style>';
  await write(css + marked);
  await inspect(true);
  await write(css + '<style>html[data-tafelraum-density="2"] textarea{display:none}</style>' + marked);
  await assert.rejects(inspect(true), /Zoomprüfung.*Geometrie/);
});

test('the shipped A4 starter passes the worksheet gate', darwin, async t => {
  const {workspace} = await fixture(t);
  await cp('docs/agent-examples/starter-chart', join(workspace, 'starter-chart'), {recursive:true});
  await inspectMaterial({workspace, directory:'starter-chart', verifyZoom:true, actions:[{type:'read'}]});
});

test('fresh digital HTML needs no density declaration and legacy viewports still check canvas buffers', darwin, async t => {
  const {workspace, directory, source} = await fixture(t);
  const check = () => inspectMaterial({workspace, directory, verifyZoom:true, actions:[{type:'read'}]});
  await check();
  await writeFile(join(source, entry), '<!doctype html><canvas></canvas>');
  await assert.rejects(check(), /Zoomprüfung.*v1/);
  const path = join(source, 'manifest.json');
  await writeFile(path, JSON.stringify({...JSON.parse(await readFile(path)), displayDensity:'v1'}));
  const html = `<!doctype html><style>button,input{box-sizing:border-box;width:120px;height:40px;vertical-align:top}</style><div data-tafelraum-surface><div data-tafelraum-paint style="width:160px;height:80px">
    <canvas width="160" height="80" style="width:160px;height:80px"></canvas></div>
    <input value="72"><button>Start</button></div><script>
    window.tafelraumLive={getState(){return {}},applyState(){}};
    window.tafelraumDisplay={redraw(d){const c=document.querySelector('canvas');c.width=160*d;c.height=80*d}};
    </script>`;
  await writeFile(join(source, entry), html);
  await check();
  await writeFile(join(source, entry), html.replace('160*d', '160'));
  await assert.rejects(check(), /Canvas-Puffer/);
  await writeFile(join(source, entry), html + '<button>Outside</button>');
  await assert.rejects(check(), /innerhalb/);
});

test('the digital starter passes the digital offer gate', darwin, async t => {
  const {workspace} = await fixture(t);
  await cp('docs/agent-examples/starter-interactive', join(workspace,'starter-interactive'), {recursive:true});
  await inspectMaterial({workspace,directory:'starter-interactive',verifyZoom:true,actions:[{type:'read'}]});
});

test('Mac viewport sizing restrictions apply only to opt-in surfaces', darwin, async t => {
  const {workspace, directory, source} = await fixture(t);
  const check = () => inspectMaterial({workspace, directory, verifyZoom:true, actions:[{type:'read'}]});
  await writeFile(join(source, entry), '<!doctype html><main style="padding-top:4vh">Quiz</main>');
  await check();
  const path = join(source, 'manifest.json');
  await writeFile(path, JSON.stringify({...JSON.parse(await readFile(path)), displayDensity:'v1'}));
  const html = '<!doctype html><style>body{--tafelraum-height:100dvh}main{padding-top:4vh}</style>' +
    '<div data-tafelraum-surface><main>Quiz</main></div>';
  await writeFile(join(source, entry), html);
  await assert.rejects(check(), /Mac-Zoom/);
  await writeFile(join(source, entry), html.replace('4vh', 'calc(.04 * var(--tafelraum-height))'));
  await check();
});

test('only the canvas needs a passive layer, including on an A4 sheet with native SVG', darwin, async t => {
  const {workspace, directory, source} = await fixture(t);
  const check = () => inspectMaterial({workspace, directory, verifyZoom:true, actions:[{type:'read'}]});
  const path = join(source, 'manifest.json');
  await writeFile(path, JSON.stringify({...JSON.parse(await readFile(path)), displayDensity:'v1'}));
  const html = `<!doctype html><main data-tafelraum-page>
    <svg width="100" height="40"><text y="20">Zeit</text></svg>
    <div style="width:160px;height:80px;position:relative">
      <div data-tafelraum-paint style="position:absolute;width:160px;height:80px">
        <canvas style="width:160px;height:80px"></canvas></div></div>
    <input value="72"></main><script>
    window.tafelraumLive={getState(){return {}},applyState(){}};
    window.tafelraumDisplay={redraw(d){
      const c=document.querySelector('canvas');
      c.width=160*d; c.height=80*d;
      c.getContext('2d').fillRect(0,0,80*d,40*d);
    }};
    window.tafelraumDisplay.redraw(1);
    </script>`;
  await writeFile(join(source, entry), html);
  await check();
  await writeFile(join(source, entry), html.replace("c.getContext", "if(d===1)c.getContext"));
  await assert.rejects(check(), /Canvas ist .* leer/);
  await writeFile(join(source, entry), html.replace('c.width=160*d;', "if(d===2)document.querySelector('input').value='';c.width=160*d;"));
  await assert.rejects(check(), /Eingaben/);
});
