import assert from 'node:assert/strict';
import {cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {playwrightModule} from './host-layout.mjs';
import {checkWorksheet, openScreen} from './worksheet-check.mjs';
import {compilePrintHost} from '../../scripts/worksheet-print-browser-host.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const css = `
@page{size:A4;margin:10mm 13mm}
html,body{margin:0}
.sheet{box-sizing:border-box;width:210mm;min-height:297mm;padding:10mm 13mm}
h1{margin-top:0}
textarea{display:block;width:100%;height:100px;box-sizing:border-box}
@media print{
  .sheet{width:184mm;min-height:0;padding:0;break-after:page}
  .sheet:last-child{break-after:auto}
}`;

const section = inner => '<main class="sheet" data-tafelraum-page>' + inner + '</main>';
const task = '<h1>Beobachten</h1><label for="observation">Deine Beobachtung</label><textarea id="observation" required></textarea>';
const continuation = '<h1>Auswerten</h1><p>Begründe das Ergebnis mit zwei Kriterien.</p>';

test('worksheet check uses the real kit CLI, product print host and Poppler', async t => {
  const temp = await mkdtemp(join(tmpdir(), 'worksheet-check-test-'));
  t.after(() => rm(temp, {recursive: true, force: true}));
  const {chromium} = await import(playwrightModule);
  const browser = await chromium.launch({chromiumSandbox: true});
  t.after(() => browser.close());
  const printScript = await compilePrintHost();

  async function fixture(id, body, {style = '', orientation = 'portrait', script, assets: resources = {}} = {}) {
    const path = join(temp, id);
    const assets = join(temp, id + '-proof');
    await Promise.all([mkdir(join(path, 'pages'), {recursive: true}), mkdir(assets)]);
    await Promise.all([
      writeFile(join(path, 'manifest.json'), JSON.stringify({
        format: 'tafelraum-interactive-html', schemaVersion: 1, id, title: id, entry: 'pages/worksheet.html',
        defaultViewport: {width: 794, height: 1123},
        print: {entry: 'pages/worksheet.html', mode: 'template', page: 'A4', layout: 'shared-pages', orientation},
      })),
      writeFile(join(path, 'pages/worksheet.html'), '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="../styles.css">'
        + (script ? '<script defer src="../behavior.js"></script>' : '') + '<body>' + body + '</body>'),
      writeFile(join(path, 'styles.css'), css + style),
      ...Object.entries(resources).map(([name, value]) => writeFile(join(path, name), value)),
      ...(script ? [writeFile(join(path, 'behavior.js'), 'window.tafelraumLive = {getState() {}, applyState() {}};\n' + script)] : []),
    ]);
    return {path, assets, browser, printScript, root, nodeBinary: process.execPath, role: 'worksheet'};
  }

  await t.test('accepts native SVG on a printed page with editable fields and rejects an unmarked canvas', async () => {
    const native = await fixture('native-chart', section(task + '<svg width="100" height="60"><text y="20">Zeit</text></svg>'));
    const proof = await checkWorksheet(native);
    assert.equal(proof.actualPages, 1);
    assert.ok(proof.exercised);
    const raster = await fixture('raster-chart', section(task + '<canvas width="100" height="60"></canvas>'));
    await assert.rejects(checkWorksheet(raster), /Zoomprüfung.*v1/);
  });

  await t.test('measures styled screen pages when CSS arrives after DOMContentLoaded', async () => {
    const {path} = await fixture('late-screen-css', section(task) + section(continuation));
    const context = await browser.newContext({viewport: {width: 794, height: 1123}});
    try {
      const page = await context.newPage();
      const manifest = {entry: 'pages/worksheet.html', files: [
        {path: 'pages/worksheet.html', mimeType: 'text/html'}, {path: 'styles.css', mimeType: 'text/css'},
      ]};
      let releaseCss;
      const cssGate = new Promise(resolve => { releaseCss = resolve; });
      await page.route('**/styles.css', async route => {
        await cssGate;
        await route.fallback();
      });
      const parsed = page.waitForEvent('domcontentloaded');
      let cssReleased = false;
      let openedBeforeCss;
      const opened = openScreen(context, path, manifest).then(() => { openedBeforeCss = !cssReleased; });
      try {
        await parsed;
        assert.equal(await page.evaluate(() => document.styleSheets.length), 0);
      } finally {
        cssReleased = true;
        releaseCss();
        await opened;
      }
      assert.equal(openedBeforeCss, false, 'Screen opened before the stylesheet was released');
      const top = await page.locator('[data-tafelraum-page]').nth(1).evaluate(element => element.getBoundingClientRect().top);
      assert.ok(top > 1120, 'Page 2 must start after the entire styled first A4 section');

      await page.unroute('**/styles.css');
      await assert.rejects(openScreen(context, path, {...manifest, files: manifest.files.slice(0, 1)}),
        /Bildschirm: Ein Stylesheet konnte nicht geladen werden/);
    } finally { await context.close(); }
  });

  await t.test('renders all pages independently, keeps filled evidence separate, leaves source unchanged', async () => {
    const options = await fixture('two-pages', section(task + '<img alt="Strecke" src="../figure.svg" loading="lazy">' + '<p id="status"></p>') + section(continuation), {
      script: 'document.querySelector("textarea").addEventListener("input", event => { document.querySelector("#status").textContent = event.currentTarget.value.length; });',
      assets: {'figure.svg': '<svg xmlns="http://www.w3.org/2000/svg" width="50" height="30"><path d="M2 25h45v-20" fill="none" stroke="black"/></svg>'},
    });
    const source = join(options.path, 'pages/worksheet.html');
    const before = await readFile(source);
    const report = await checkWorksheet(options);
    assert.equal(report.plannedPages, 2);
    assert.equal(report.actualPages, 2);
    assert.deepEqual(report.images.map(({kind, page}) => [kind, page]), [
      ['print', 1], ['print', 2], ['screen', 1], ['screen', 2], ['filled', 1], ['filled', 2],
    ]);
    assert.deepEqual(await readdir(options.assets), [
      'two-pages-filled-2.png', 'two-pages-filled.png', 'two-pages-print-2.png',
      'two-pages-print.png', 'two-pages-screen-2.png', 'two-pages-screen.png',
    ]);
    assert.notDeepEqual(await readFile(join(options.assets, 'two-pages-screen.png')), await readFile(join(options.assets, 'two-pages-filled.png')));
    assert.deepEqual(await readFile(source), before);

    const solution = await fixture('one-page', section('<h1>Lösung</h1><textarea readonly>Eine Musterantwort</textarea>'));
    const key = await checkWorksheet({...solution, role: 'solution'});
    assert.equal(key.plannedPages, 1);
    assert.equal(key.actualPages, 1);
    assert.deepEqual(key.images.map(({kind, page}) => [kind, page]), [['print', 1], ['screen', 1]]);
    const evidence = process.env.TAFELRAUM_WORKSHEET_TEST_EVIDENCE;
    if (evidence) {
      await cp(options.assets, evidence, {recursive: true});
      await cp(solution.assets, evidence, {recursive: true});
      await writeFile(join(evidence, 'reports.json'), JSON.stringify({worksheet: report, solution: key}, null, 2) + '\n');
    }
  });

  await t.test('accepts a field-free worksheet and checks landscape dimensions', async () => {
    const options = await fixture('landscape', section(continuation), {
      orientation: 'landscape',
      style: '@page{size:A4 landscape;margin:10mm 13mm}.sheet{width:297mm;min-height:210mm}@media print{.sheet{width:271mm;min-height:0}}',
    });
    assert.equal((await checkWorksheet(options)).actualPages, 1);
  });

  await t.test('notes print-only loss with unchanged count and supplies the affected images', async () => {
    const options = await fixture('hidden-task', section(task) + section('<h1>Auswerten</h1><p class="task">Begründe deine Wahl.</p>'), {
      style: '@media print{.task{display:none}}',
    });
    const report = await checkWorksheet(options);
    assert.equal(report.actualPages, 2);
    assert.match(report.notes.join('\n'), /Seite 2: Bildschirmtext fehlt/);
    assert.ok(report.images.some(image => image.kind === 'print' && image.page === 2));
  });

  await t.test('checks a realistic answer on screen separately from the blank print template', async () => {
    const options = await fixture('worked-answer', section(task), {
      style: 'textarea{height:30px}@media print{textarea{color:transparent}}',
    });
    const answer = {id:'observation',value:'6 km / 15 km/h = 0,4 h\n0,4 h = 24 min\n24 min + 5 min = 29 min'};
    await assert.rejects(checkWorksheet({...options,testAnswers:[answer,answer]}), /eindeutige/);
    const report = await checkWorksheet({...options,testAnswers:[answer]});
    assert.equal(report.actualPages,1);
    assert.ok(report.images.some(image => image.kind === 'filled' && image.attention));
    assert.match(report.notes.join(' '), /Scrollraum.*Browserdruck.*crop/);
    assert.doesNotMatch(report.notes.join(' '), /6 km/);
    assert.doesNotMatch(await readFile(join(options.path,'pages/worksheet.html'),'utf8'), /6 km/);
  });

  await t.test('operates optional native selection fields without carrying the test values to print', async () => {
    const options = await fixture('choices', section('<h1>Wähle passende Aussagen</h1>'
      + '<label><input type="checkbox">Erste Aussage</label>'
      + '<label><input type="radio" name="choice">Zweite Aussage</label>'
      + '<label>Eintrag<select><option value="">Wählen</option><option value="yes">Ja</option></select></label>'));
    const report = await checkWorksheet(options);
    assert.ok(report.images.some(image => image.kind === 'filled' && image.page === 1));
    assert.equal(report.exercised, 3);
    assert.deepEqual(report.notes, []);
  });

  await t.test('separates static solutions, locked controls and intentionally blank print fields', async () => {
    const key = await checkWorksheet({...await fixture('static-key', section(continuation)), role: 'solution'});
    assert.equal(key.exercised, 0);
    assert.doesNotMatch(key.notes.join(' '), /kein Feld/);
    const locked = await checkWorksheet({...await fixture('locked-key', section(continuation +
      '<textarea readonly aria-label="Hinweis"></textarea>')), role: 'solution'});
    assert.equal(locked.exercised, 0);
    assert.match(locked.notes.join(' '), /schreibgeschützt.*kein Feld/);
    const blank = await checkWorksheet({...await fixture('blank-print', section(task), {
      style: '@media print{textarea{color:transparent}}',
    }), testAnswers: [{id: 'observation', value: 'Eine kurze Probe'}]});
    assert.equal(blank.exercised, 1);
    assert.match(blank.notes.join(' '), /Nur im Browserdruck ausgeblendet: observation/);
    assert.doesNotMatch(blank.notes.join(' '), /crop|Eine kurze Probe/);
  });

  await t.test('distinguishes hidden steps, case formatting and decoration from lost input and displaced tasks', async () => {
    const options = await fixture('steps', section(task +
      '<button id="show">Weiter</button><div hidden><textarea required></textarea></div>' +
      '<figure style="overflow:hidden;width:60px;height:50px"><svg aria-hidden="true" width="100" height="80"></svg></figure>') +
      section(continuation), {
      script: 'document.querySelector("#show").onclick = e => e.target.nextElementSibling.hidden = false;' +
        'document.querySelector("textarea").oninput = e => e.target.value = e.target.value.toUpperCase();',
      style: '@media print{p{transform:translateX(300mm)}}',
    });
    const {notes} = await checkWorksheet(options);
    assert.ok(notes.some(note => note.includes('verborgen')));
    assert.ok(notes.some(note => note.includes('Groß- und Kleinschreibung')));
    assert.ok(notes.some(note => note.includes('Druck Seite 2') && note.includes('außerhalb')));
  });

  await t.test('warns about a partially cut sentence and retains answers with a unit', async () => {
    const {notes} = await checkWorksheet(await fixture('partial', section(task) + section(continuation), {
      script: 'document.querySelector("textarea").onblur = e => e.target.value += " kg";',
      style: '@media print{p{white-space:nowrap;transform:translateX(165mm)}}',
    }));
    assert.ok(notes.some(note => note.includes('ergänzt die Eingabe')));
    assert.ok(notes.some(note => note.includes('Druck Seite 2') && note.includes('außerhalb')));
  });

  await t.test('warns about a near-full print minimum without imposing a page limit', async () => {
    const report = await checkWorksheet(await fixture('tall', section(task) + section(continuation), {
      style: '@media print{.sheet{min-height:275mm}}',
    }));
    assert.equal(report.actualPages, 2);
    assert.ok(report.notes.some(note => note.includes('Mindesthöhe')));
  });

  await t.test('uses digits for numeric text and honours native bounds and steps', async () => {
    const report = await checkWorksheet(await fixture('digits', section(
      '<label>Code <input type="text" inputmode="numeric" pattern="[0-9]+" maxlength="5" required></label>' +
      '<label>Wert <input type="number" min="-5" max="-1" step="0.5" required></label>'), {
      script: 'document.querySelector("input").oninput = e => e.target.value = e.target.value.replace(/[^0-9]/g, "");',
    }));
    assert.equal(report.actualPages, 1);
  });

  const failureCases = [
    ['lost-number', section('<label>Messwert <input type="number" min="1" max="99" required></label>'),
      {script: 'document.querySelector("input").onblur = e => e.target.value = "2";'}, /Zahlenwert wurde verändert/],
    ['unplanned-break', section(task + '<p style="break-before:page">Isolierte Fortsetzung</p>'), {}, /2 statt 1 Seiten/],
    ['blank-page', section(task) + section(''), {style: '@media print{.sheet{min-height:30mm}}'}, /page-2: Leere Seite/],
    ['clipped-text', section('<h1>Aufgabe</h1><div id="crop" style="height:4px;overflow:hidden">Abgeschnittener Auftrag</div>'), {}, /Druck Seite 1: Inhalt wird bei #crop abgeschnitten/],
    ['prefilled', section(task.replace('required>', 'required>Musterantwort')), {}, /Vorgefüllte Antwortfelder/],
    ['blocked-field', section(task.replace(' required', ' required disabled')), {}, /Pflichtfeld.*deaktiviert/],
    ['covered-field', section(task + '<div style="position:fixed;inset:0"></div>'), {}, /Feld .*verdeckt/],
    ['dropped-input', section(task), {script: 'document.querySelector("textarea").addEventListener("input", event => { event.currentTarget.value = ""; });'}, /Testantwort wurde nicht übernommen/],
    ['missing-asset', section(task + '<img src="absent.png">'), {}, /Bild img konnte nicht geladen werden/],
    ['wrong-paper', section(continuation), {
      style: '@page{size:letter !important}',
    }, /Papierformat weicht von A4 ab/],
  ];
  for (const [id, body, config, reason] of failureCases) {
    await t.test(id, async () => {
      const fixtureOptions = await fixture(id, body, config);
      await assert.rejects(checkWorksheet(fixtureOptions), reason);
      assert.deepEqual(await readdir(fixtureOptions.assets), []);
    });
  }

  await t.test('aborted check keeps the reason and creates no proof files', async () => {
    const options = await fixture('aborted', section(task));
    await assert.rejects(checkWorksheet({...options, signal: AbortSignal.abort(Error('Cancelled check'))}), /Cancelled check/);
    assert.deepEqual(await readdir(options.assets), []);
  });
});
