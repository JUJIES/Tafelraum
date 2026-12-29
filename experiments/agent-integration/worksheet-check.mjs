import {execFile} from 'node:child_process';
import {mkdtemp, realpath, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {promisify} from 'node:util';
import {materialCheckModule, printHostModule} from './host-layout.mjs';
import {launchIsolated, serveSnapshotAsset, verifyWorksheetZoom} from './material-browser.mjs';

const {checkPrintedPdf} = await import(materialCheckModule);
const {printHost} = await import(printHostModule);
const exec = promisify(execFile);
const toolEnv = {PATH: '/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin'};
const origin = 'http://worksheet.tafelraum.invalid';
const prefix = '/package/';
const marker = '[data-tafelraum-page]';
const operationTimeout = 5_000;
const maxImageEdge = 8192;

export async function openScreen(context, directory, manifest) {
  const page = context.pages()[0];
  const entry = prefix + manifest.entry.split('/').map(encodeURIComponent).join('/');
  const files = new Map(manifest.files.map(file => [file.path, file]));
  await context.route('**/*', route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin || request.method() !== 'GET' || !url.pathname.startsWith(prefix)
      || (request.isNavigationRequest() && (url.pathname !== entry || request.frame() !== page.mainFrame()))) {
      return route.abort();
    }
    let file;
    try { file = files.get(decodeURIComponent(url.pathname.slice(prefix.length))); }
    catch { return route.abort(); }
    return file ? serveSnapshotAsset(route, directory, file) : route.abort();
  });
  const errors = [];
  page.on('pageerror', () => { if (!errors.length) errors.push('Das Bildschirm-JavaScript hat einen unbehandelten Fehler gemeldet.'); });
  let failedStylesheet = false;
  page.on('requestfailed', request => {
    if (request.resourceType() === 'stylesheet') failedStylesheet = true;
  });
  // An external stylesheet can arrive after DOMContentLoaded and change the
  // page boundaries between the geometry survey and the screenshot.
  await page.goto(origin + entry, {waitUntil: 'load'});
  const missingStylesheet = await page.evaluate(() => [...document.querySelectorAll('link[rel]')].some(link =>
    link.relList.contains('stylesheet') && !link.relList.contains('alternate') && !link.disabled
    && (!link.media || matchMedia(link.media).matches) && !link.sheet));
  if (failedStylesheet || missingStylesheet) throw Error('Bildschirm: Ein Stylesheet konnte nicht geladen werden.');
  return {page, errors};
}

// Use the mounted product DOM for print geometry. The screen survey uses the
// same checks inside the original document, where interactive changes can run.
async function survey(page, print, answers) {
  return page.evaluate(async ({marker, print, answers}) => {
    const sections = [...document.querySelectorAll(marker)];
    const visible = element => element instanceof Element && element.checkVisibility({
      checkOpacity: true, checkVisibilityCSS: true,
    });
    const inPage = element => sections.indexOf(element.closest(marker)) + 1;
    const rect = element => {
      const {top, left, bottom, right, width, height} = element.getBoundingClientRect();
      return {top: top + scrollY, bottom: bottom + scrollY, left: left + scrollX, right: right + scrollX, width, height};
    };
    const identify = element => {
      const label = element.id ? '#' + element.id : element.localName;
      return label.slice(0, 100);
    };
    const images = [...document.images].filter(visible);
    // Offscreen pages are part of the proof even when their images are lazy.
    for (const image of images) image.loading = 'eager';
    const [loaded] = await Promise.all([
      Promise.all(images.map(image => image.decode().then(() => true, () => false))),
      document.fonts.ready,
    ]);
    const clipped = new Map();
    const displaced = new Set();
    function checkBounds(element, rectangles, includeElement = false) {
      const number = inPage(element);
      if (clipped.has(number)) return;
      if (print && number) {
        const bounds = sections[number - 1].getBoundingClientRect();
        if ([...rectangles].some(box => box.width && box.height && (box.left < bounds.left - 2 || box.right > bounds.right + 2))) {
          displaced.add(number);
        }
      }
      for (let ancestor = includeElement ? element : element.parentElement; ancestor; ancestor = ancestor.parentElement) {
        const {overflowX, overflowY, display} = getComputedStyle(ancestor);
        const clips = value => value === 'hidden' || value === 'clip' || (print && (value === 'scroll' || value === 'auto'));
        if (display === 'inline' || (!clips(overflowX) && !clips(overflowY))) continue;
        const bounds = ancestor.getBoundingClientRect();
        // Compare transformed boxes in the same CSS coordinate space.
        const scaleX = bounds.width / (ancestor.offsetWidth || bounds.width || 1);
        const scaleY = bounds.height / (ancestor.offsetHeight || bounds.height || 1);
        const left = bounds.left + ancestor.clientLeft * scaleX;
        const top = bounds.top + ancestor.clientTop * scaleY;
        const right = left + ancestor.clientWidth * scaleX;
        const bottom = top + ancestor.clientHeight * scaleY;
        if ([...rectangles].some(box => box.width > 0 && box.height > 0 && (
          (clips(overflowX) && (box.left < left - 1.5 || box.right > right + 1.5)) ||
          (clips(overflowY) && (box.top < top - 1.5 || box.bottom > bottom + 1.5))
        ))) {
          clipped.set(number, identify(ancestor));
          return;
        }
      }
    }
    const text = sections.map(() => []);
    const bodyContent = sections.map(() => false);
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const element = node.parentElement;
      const value = node.textContent.trim();
      if (!value || !visible(element) || element.closest('script, style, textarea, select, option, svg')) continue;
      range.selectNodeContents(node);
      const boxes = range.getClientRects();
      if (boxes.length === 0) continue;
      const number = inPage(element);
      if (number) {
        text[number - 1].push(value.replace(/\s+/g, ' '));
        if (!element.closest('header, footer, h1, h2, h3, h4, h5, h6')) bodyContent[number - 1] = true;
      }
      checkBounds(element, boxes, true);
    }
    const fields = [...document.querySelectorAll('textarea,input,select,[contenteditable]')].filter(visible);
    const content = [...fields, ...images, ...document.querySelectorAll('svg,canvas,video')].filter(visible);
    for (const element of content) {
      // Cropped decoration is common. Keep checking labelled graphics and form controls.
      if (!element.matches('svg[aria-hidden="true"],img[alt=""]')) checkBounds(element, [element.getBoundingClientRect()]);
      const number = inPage(element);
      if (number && !element.closest('header, footer')) bodyContent[number - 1] = true;
    }
    return {
      sections: sections.map((section, index) => ({
        ...rect(section), visible: visible(section), nested: Boolean(section.parentElement.closest(marker)),
        minHeight: parseFloat(getComputedStyle(section).minHeight) || 0,
        text: text[index],
        hasBodyContent: bodyContent[index],
      })),
      width: document.documentElement.scrollWidth,
      height: document.documentElement.scrollHeight,
      clipped: [...clipped], displaced: [...displaced],
      brokenImages: images.filter((_, index) => !loaded[index]).map(image => [inPage(image), identify(image)]),
      samples: answers?.map(({id, value}) => {
        const field = fields.find(element => element.id === id);
        if (!field) return null;
        return {page: inPage(field), box: rect(field),
          changed: (field.isContentEditable ? field.innerText : field.value) !== value,
          scroll: field.scrollWidth > field.clientWidth + 2 || field.scrollHeight > field.clientHeight + 2};
      }),
      defaults: print ? fields.flatMap(element => {
        if (element.isContentEditable && element.innerText.trim()) return [identify(element)];
        if (element.matches('input[type=radio],input[type=checkbox]')) return element.checked ? [identify(element)] : [];
        if (element.matches('textarea,select,input:not([type]),input[type=text],input[type=number],input[type=email],input[type=url],input[type=tel],input[type=search],input[type=password],input[type=date],input[type=time],input[type=datetime-local],input[type=month],input[type=week]')) {
          return String(element.value).trim() ? [identify(element)] : [];
        }
        return [];
      }) : [],
    };
  }, {marker, print, answers});
}

function verifySections(view, mode, expected) {
  if (!view.sections.length) throw Error(`${mode}: Keine gerenderten data-tafelraum-page-Seiten gefunden.`);
  if (expected !== undefined && view.sections.length !== expected) {
    throw Error(`${mode}: ${view.sections.length} Seitenabschnitte statt ${expected} wie in der Druckvorlage.`);
  }
  for (const [index, section] of view.sections.entries()) {
    if (!section.visible || !section.width || !section.height || section.nested) {
      throw Error(`${mode} Seite ${index + 1}: Der Seitenabschnitt muss sichtbar und eigenständig sein.`);
    }
  }
  const [broken] = view.brokenImages;
  if (broken) throw Error(`${mode} Seite ${broken[0] || '?'}: Bild ${broken[1]} konnte nicht geladen werden.`);
  const [clipped] = view.clipped;
  if (clipped) throw Error(`${mode} Seite ${clipped[0] || '?'}: Inhalt wird bei ${clipped[1]} abgeschnitten. Prüfe Höhe, Breite und overflow.`);
}

function proofFile(id, kind, page) {
  return `${id}-${kind}${page === 1 ? '' : '-' + page}.png`;
}

async function screenProofs(page, view, kind, context) {
  // Shared pages normally run down the document. Include surrounding content
  // and gaps in their captures. For a side-by-side screen layout use section bounds.
  const stacked = view.sections.every((section, index) => !index || section.top >= view.sections[index - 1].bottom - 1);
  const clips = [];
  if (!stacked && kind === 'screen') context.notes.push('Bildschirm: Seiten stehen nebeneinander oder überlappen sich. Die Bilder zeigen die einzelnen Seitenabschnitte.');
  for (const [index, section] of view.sections.entries()) {
    const x = stacked ? 0 : Math.max(0, Math.floor(section.left));
    const y = index || !stacked ? Math.max(0, Math.floor(section.top)) : 0;
    const width = stacked ? view.width : Math.ceil(section.right) - x;
    const bottom = stacked ? view.sections[index + 1]?.top ?? view.height : section.bottom;
    const height = Math.ceil(bottom) - y;
    if (width > maxImageEdge || height > maxImageEdge || width < 1 || height < 1) {
      throw Error(`Bildschirm Seite ${index + 1}: Der Bildausschnitt liegt außerhalb des Renderbudgets (${width} × ${height} Pixel).`);
    }
    const clip = {x, y, width, height};
    clips.push(clip);
    await context.image(kind, index + 1, path => page.screenshot({
      path, fullPage: true, clip, animations: 'disabled', timeout: operationTimeout,
    }));
  }
  return clips;
}

const formFields = 'textarea,input,select,[contenteditable]:not([contenteditable=false])';
const sampleByType = {
  color: '#236fa1', date: '2026-01-15', 'datetime-local': '2026-01-15T12:30', email: 'probe@example.invalid',
  month: '2026-01', tel: '+49 123 456789', time: '12:30', url: 'https://example.invalid/', week: '2026-W03',
};
const excludedTypes = new Set(['button', 'submit', 'reset', 'image', 'hidden', 'file']);
const shortAnswer = 'Kurze Probeantwort';
const longAnswer = 'Eine längere Probeantwort mit mehreren Wörtern und einem vollständigen Satz. Weitere Details ergänzen diese Antwort.';

function answerMap(answers) {
  const values = new Map();
  if (answers === undefined) return values;
  if (!Array.isArray(answers) || !answers.length || answers.length > 24) throw Error('Erwartet werden 1–24 Testantworten.');
  for (const answer of answers) {
    if (typeof answer?.id !== 'string' || !answer.id.trim() || answer.id.length > 100 || values.has(answer.id)
        || typeof answer.value !== 'string' || !answer.value.trim() || answer.value.length > 1000) {
      throw Error('Testantworten benötigen eindeutige Feld-IDs und 1–1000 Zeichen.');
    }
    values.set(answer.id, answer.value);
  }
  return values;
}

async function exerciseFields(page, notes, answers) {
  const fields = await page.locator(formFields).all();
  let filled = 0;
  let candidates = 0;
  let locked = 0;
  for (const field of fields) {
    const meta = await field.evaluate(element => ({
      type: element.localName === 'input' ? element.type : element.localName,
      label: (element.getAttribute('aria-label') || element.id || element.getAttribute('name') || element.localName).slice(0, 100),
      id: element.id,
      required: element.required || element.getAttribute('aria-required') === 'true',
      maxLength: element.maxLength,
      inputMode: element.inputMode,
      // Let the browser resolve bounds and step without changing the source field.
      numeric: (() => {
        if (element.type !== 'number') return;
        const probe = element.cloneNode();
        for (const candidate of ['42', element.min, element.max, '0', '-1']) {
          probe.value = candidate;
          if (!probe.value || !probe.validity.valid) continue;
          const values = [probe.value];
          if (probe.step !== 'any') {
            probe.stepUp();
            if (probe.validity.valid && probe.value !== values[0]) values.push(probe.value);
          }
          return values;
        }
      })(),
      // Assign a locator for actual rendered controls without relying on HTML ids.
      editable: element.isContentEditable,
      page: [...document.querySelectorAll('[data-tafelraum-page]')].indexOf(element.closest('[data-tafelraum-page]')) + 1,
    }));
    if (excludedTypes.has(meta.type)) continue;
    candidates++;
    if (!await field.isVisible()) {
      if (meta.required) notes.push(`Seite ${meta.page || '?'}: Pflichtfeld „${meta.label}“ im Ausgangszustand verborgen. Prüfe den zugehörigen Bedienweg im Browser.`);
      continue;
    }
    const timeout = {timeout: 1_500};
    try {
      if (!(await field.isEditable())) {
        if (meta.required) throw Error('Pflichtfeld ist deaktiviert oder schreibgeschützt.');
        locked++;
        continue;
      }
      await field.click({...timeout, trial: true});
      if (meta.type === 'checkbox' || meta.type === 'radio') {
        const checked = meta.type === 'radio' || !(await field.isChecked());
        await field.setChecked(checked, timeout);
        if (await field.isChecked() !== checked) throw Error('Die Auswahl wurde nicht übernommen.');
      } else if (meta.type === 'select') {
        const option = await field.locator('option:not(:disabled)').evaluateAll(options => (
          options.find(option => !option.selected)?.index ?? options[0]?.index
        ));
        if (option === undefined || !(await field.selectOption({index: option}, timeout)).length) {
          throw Error('Kein Eintrag lässt sich auswählen.');
        }
      } else {
        const text = meta.type === 'textarea' || meta.editable || ['text', 'search', 'password'].includes(meta.type);
        const digits = text && ['numeric', 'decimal'].includes(meta.inputMode);
        const samples = meta.numeric ?? (digits ? ['42', '17'] : text ? [shortAnswer, longAnswer] : [sampleByType[meta.type] ?? '0']);
        if (answers.has(meta.id) && text) {
          samples.push(answers.get(meta.id));
          answers.delete(meta.id);
        }
        for (const sample of samples) {
          const value = meta.maxLength >= 0 ? sample.slice(0, meta.maxLength) : sample;
          if (!value) throw Error('Das Feld erlaubt keine Eingabe.');
          if (meta.type === 'range') {
            await field.focus(timeout);
            const before = await field.inputValue(timeout);
            await field.press('End', timeout);
            if (await field.inputValue(timeout) === before) await field.press('Home', timeout);
            if (await field.inputValue(timeout) === before) throw Error('Der Regler hat keinen veränderbaren Wert.');
          } else {
            await field.fill(value, timeout);
            await field.blur(timeout);
            const result = await field.evaluate(element => element.isContentEditable ? element.innerText : element.value);
            if (!result) throw Error('Die Testantwort wurde nicht übernommen.');
            if (meta.type === 'number' && Number(result) !== Number(value)) {
              throw Error('Der eingegebene Zahlenwert wurde verändert.');
            }
            if (text && result.trim() !== value.trim()) {
              const normalized = result.trim().toLowerCase();
              const expected = value.trim().toLowerCase();
              if (!normalized.includes(expected)) throw Error('Die Testantwort blieb nicht vollständig im Feld erhalten.');
              if (sample === samples[0]) notes.push(normalized === expected
                ? `Feld „${meta.label}“ ändert die Groß- und Kleinschreibung. Prüfe die beabsichtigte Formatierung.`
                : `Feld „${meta.label}“ ergänzt die Eingabe. Prüfe die beabsichtigte Formatierung.`);
            }
          }
        }
      }
      filled++;
    } catch (error) {
      const reason = error.name === 'TimeoutError' ? 'Das Feld ist verdeckt oder konnte nicht bedient werden.' : error.message.split('\n')[0];
      throw Error(`Bildschirm Seite ${meta.page || '?'}: Feld „${meta.label}“: ${reason}`, {cause: error});
    }
  }
  if (answers.size) notes.push('Keine bearbeitbaren Textfelder für Testantworten: ' + [...answers.keys()].join(', '));
  if (locked) notes.push(`${locked} sichtbare optionale Felder sind deaktiviert oder schreibgeschützt.`);
  return {filled, candidates};
}

// The regular PDF remains the blank template. Only probe print CSS on the
// disposable browser page after its filled screen capture.
async function reviewAnswers(page, testAnswers, fields, clips, notes, focus) {
  const ids = testAnswers.map(a => a.id);
  await page.emulateMedia({media:'print'});
  const hidden = await page.evaluate(ids => ids.map(id => {
    const field = document.getElementById(id);
    if (!field) return true;
    const style = getComputedStyle(field);
    return !field.getClientRects().length || style.visibility !== 'visible' || style.opacity === '0'
      || style.color.endsWith(', 0)') || style.webkitTextFillColor.endsWith(', 0)');
  }), ids);
  const printOnly = [];
  for (const [i, field] of fields.entries()) {
    if (!field || !field.page) continue;
    if (!field.changed && !field.scroll) {
      if (hidden[i]) printOnly.push(ids[i]);
      continue;
    }
    const clip = clips[field.page - 1];
    const x = Math.max(0, Math.floor(field.box.left) - clip.x - 6);
    const y = Math.max(0, Math.floor(field.box.top) - clip.y - 6);
    const width = Math.min(clip.width - x, Math.ceil(field.box.right) - clip.x - x + 6);
    const height = Math.min(clip.height - y, Math.ceil(field.box.bottom) - clip.y - y + 6);
    const issues = [];
    if (field.changed) issues.push('Testantwort verändert oder gekürzt');
    if (field.scroll) issues.push('Feldinhalt braucht Scrollraum');
    focus.filled ??= field.page;
    if (hidden[i]) issues.push('Feld im Browserdruck ausgeblendet, Leervorlage kann beabsichtigt sein');
    notes.push('Seite ' + field.page + ', ' + ids[i] + ': ' + issues.join(' · ')
      + (width > 0 && height > 0 ? '. worksheet-filled crop ' + JSON.stringify({x, y, width, height}) : ''));
  }
  if (printOnly.length) notes.push('Nur im Browserdruck ausgeblendet: ' + printOnly.join(', ') + '. Leervorlage am Druckbild prüfen.');
}

export async function checkWorksheet({browser, printScript, root, nodeBinary, path, assets, role, testAnswers, signal}) {
  const answers = answerMap(testAnswers);
  const focus = {};
  if (role !== 'worksheet' && role !== 'solution') throw Error('Ungültige Rolle für die Arbeitsblattprüfung.');
  const deadline = AbortSignal.timeout(90_000);
  const active = signal ? AbortSignal.any([signal, deadline]) : deadline;
  const command = {env: toolEnv, signal: active, timeout: 15_000};
  const notes = [];
  const images = [];
  const created = new Set();
  const temporary = await mkdtemp(join(await realpath(tmpdir()), 'tafelraum-worksheet-'));
  let context;
  let printer;
  let succeeded = false;
  const close = () => Promise.allSettled([context?.close(), printer?.page.close()]);
  const report = {notes, async image(kind, number, render) {
    active.throwIfAborted();
    const file = proofFile(manifest.id, kind, number);
    const target = join(assets, file);
    created.add(target);
    await render(target);
    images.push({file, kind, page: number});
  }};
  let manifest;
  active.addEventListener('abort', close, {once: true});
  try {
    active.throwIfAborted();
    const {stdout} = await exec(nodeBinary, [
      join(root, 'scripts/check-interactive-material.mjs'), '--source-dir', path, '--require-print', '--list-files',
    ], command);
    manifest = JSON.parse(stdout);
    active.throwIfAborted();
    printer = await printHost(browser, printScript);
    printer.page.setDefaultTimeout(operationTimeout);
    await printer.page.emulateMedia({media: 'print'});
    await printer.mount(path, manifest, false, manifest.files);
    const print = await survey(printer.page, true);
    verifySections(print, 'Druck');
    for (const n of print.displaced) notes.push(`Druck Seite ${n}: Inhalt liegt seitlich außerhalb des Seitenabschnitts. Prüfe, ob er auf dem Druckbild fehlt.`);
    const plannedPages = print.sections.length;
    // A tall minimum can move a footer onto a separate page in native WebKit
    // even when the Chromium PDF matches the planned page count.
    const paperHeight = (manifest.print.orientation === 'landscape' ? 210 : 297) * 96 / 25.4;
    const tall = print.sections.flatMap((section, i) => section.minHeight >= paperHeight * 0.9 ? [i + 1] : []);
    if (tall.length) notes.push(`Druck Seite ${tall.join(', ')}: Die Mindesthöhe füllt fast die ganze Seite. Prüfe den Umbruch auf dem Mac und lasse bei Bedarf die Höhe im Druckstil vom Inhalt bestimmen.`);
    for (const [index, section] of print.sections.entries()) {
      if (!section.hasBodyContent) notes.push(`Druck Seite ${index + 1}: Kein Aufgabentext, sichtbares Feld oder Medieninhalt erfasst. Prüfe, ob die Seite so gewollt ist.`);
    }
    if (role === 'worksheet' && print.defaults.length) {
      throw Error(`Druck: Vorgefüllte Antwortfelder in der leeren Fassung (${print.defaults.join(', ')}).`);
    }

    const pdf = join(temporary, 'proof.pdf');
    await printer.render(pdf);
    const margins = await checkPrintedPdf(pdf, plannedPages, manifest.print.orientation, command);
    for (let number = 1; number <= margins.length; number++) {
      const {bottom} = margins[number - 1];
      if (bottom < 11) {
        focus.print ??= number;
        notes.push('Druck Seite ' + number + ': Unterer Rand ' + bottom + ' mm. Prüfe den Abstand zum Seitenende.');
      }
      await report.image('print', number, path => exec('pdftoppm', [
        '-f', String(number), '-l', String(number), '-r', '90', '-singlefile', '-png', pdf, path.slice(0, -4),
      ], command));
    }

    // Editable packages can execute scripts. Use the same offline OS profile
    // and sandboxed response policy as the material inspector.
    context = await launchIsolated(temporary, path, manifest.defaultViewport);
    active.throwIfAborted();
    context.setDefaultTimeout(operationTimeout);
    const {page, errors} = await openScreen(context, path, manifest);
    await verifyWorksheetZoom(page, manifest);
    const screen = await survey(page, false);
    verifySections(screen, 'Bildschirm', plannedPages);
    for (const [index, section] of screen.sections.entries()) {
      const printed = new Set(print.sections[index].text);
      if (section.text.some(text => !printed.has(text))) {
        focus.print = index + 1;
        notes.push(`Seite ${index + 1}: Bildschirmtext fehlt in der Druckansicht. Prüfe die beiden Bilder auf beabsichtigte Unterschiede.`);
      }
    }
    await screenProofs(page, screen, 'screen', report);
    const {filled: exercised, candidates} = await exerciseFields(page, notes, answers);
    if (exercised) {
      const filled = await survey(page, false, testAnswers);
      verifySections(filled, 'Bildschirm mit Testantwort', plannedPages);
      const clips = await screenProofs(page, filled, 'filled', report);
      if (testAnswers) await reviewAnswers(page, testAnswers, filled.samples, clips, notes, focus);
    } else if (role === 'worksheet' || candidates) {
      notes.push('Im geöffneten Bildschirmzustand war kein Feld für Testantworten bedienbar.');
    }
    if (errors.length) throw Error(errors[0]);
    active.throwIfAborted();
    succeeded = true;
    for (const image of images) {
      if (image.page === focus[image.kind]) image.attention = true;
    }
    return {plannedPages, actualPages: margins.length, images, notes, exercised};
  } catch (error) {
    if (signal?.aborted) signal.throwIfAborted();
    const label = role === 'worksheet' ? 'Arbeitsblatt' : 'Lösung';
    const reason = deadline.aborted ? 'Zeitbudget für die technische Prüfung überschritten.' :
      error.stderr?.match(/^Error: (.*)$/m)?.[1] || error.message;
    throw Error(`${label}: ${reason}`, {cause: error});
  } finally {
    active.removeEventListener('abort', close);
    await close();
    if (!succeeded) await Promise.all([...created].map(path => rm(path, {force: true})));
    await rm(temporary, {recursive: true, force: true});
  }
}
