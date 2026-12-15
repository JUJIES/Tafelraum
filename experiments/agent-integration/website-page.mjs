import {webURL} from './browser-network.mjs';

function filteredAddress(url, file) {
  if (!url || url.search || url.hash) return;
  let path;
  try { path = decodeURIComponent(url.pathname); } catch { return; }
  // Base64url storage identifiers may carry one or two padding characters.
  if (file) path = path.replace(/(\/[a-zA-Z0-9_-]{16,})={1,2}(?=\/|$)/g, '$1');
  if (/[@=;?#\\\s]|(?:^|\/)(?:login|logout|auth|oauth2?|token|reset|invite|callback|verify|session)(?:\/|$)/i.test(path)) return;
  if (!file && /(?:^|\/)download(?:\/|$)|[a-z0-9_-]{48,}/i.test(path)) return;
  return url.href;
}

export const cleanSource = url => filteredAddress(url, false);
// An observed file anchor may use an opaque storage key. Never publish it.
export function fileAddress(url, observed = true) {
  if (url?.search && [...url.searchParams.keys()].every(key => /^utm_(source|medium|campaign|term|content)$/i.test(key))) {
    // Drop attribution only. Never send a query or discard functional parameters.
    url = new URL(url);
    url.search = '';
  }
  return filteredAddress(url, observed);
}

// Discard navigation state and signed parameters. Prefer a publisher's
// same-origin canonical URL, otherwise keep only an identifiable document path.
export async function pageSource(page, current) {
  const safe = url => url?.origin === current.origin ? cleanSource(url) : undefined;
  if (!current.search && !current.hash) return safe(current);
  if ([...current.searchParams.keys()].some(key => /token|password|secret|code|session|auth|signature|key/i.test(key))) return;
  const canonical = await page.locator('head link[rel~="canonical"]').first().evaluateAll(nodes => nodes[0]?.href);
  const declared = safe(webURL(canonical));
  if (declared && new URL(declared).pathname !== '/') return declared;
  if (/^(?:[?&#]|.*[?&#])(?:[^=&]*token|password|secret|code|session|auth|signature|key)=/i.test(current.href)) return;
  const path = current.pathname.split('/').filter(Boolean);
  if (path.length < 2 || !/[a-z0-9]/i.test(path.at(-1))) return;
  return safe(webURL(current.origin + current.pathname));
}

export const refPattern = /\[ref=((?:f\d+)?e\d+)\]/;
export const label = line => line.trim().replace(/^(?:- )?generic \[ref=\w+\]: /, 'text ').replace(/ \[ref=[a-z0-9]+\].*$/, '').replace(/^- /, '')
  .replace(/ \[active\]/g, '').replace(/[\p{C}]/gu, ' ').slice(0, 180);
// Some cards put a transparent click target next to their title and image.
// Keep the real target ref. Neighbouring text describes it, never grants access.
export async function snapshotOf(page) {
  const snapshot = await page.locator('body').ariaSnapshot({mode: 'ai'});
  const rows = snapshot.split('\n');
  const result = [];
  const parents = [];
  for (const [i, row] of rows.entries()) {
    const depth = row.search(/\S/);
    if (depth < 0) continue;
    while (parents.length && parents.at(-1).depth >= depth) parents.pop();
    const line = row.trim();
    if (/^- generic \[ref=\w+\](?: \[[^\]]+\])*:?$/.test(line) && line.includes('[cursor=pointer]')) {
      const parent = parents.at(-1);
      const names = [];
      for (let j = Math.max(parent ? parent.index + 1 : i, i - 8); j < Math.min(rows.length, i + 12); j++) {
        if (j > i && rows[j].search(/\S/) <= (parent?.depth ?? depth - 1)) break;
        const name = rows[j].match(/(?:- (?:img|heading|link) "([^"]+)"|\]: (.+)$)/);
        if (name) names.push(name[1] || name[2]);
      }
      const context = [...new Set(names)].join(' · ').replace(/[\p{C}\[\]]/gu, ' ').slice(0, 130);
      result.push('- clickable ' + JSON.stringify(context || 'unlabelled') + ' ' + line.match(refPattern)[0]);
    } else if (!/^- (?:\/url:|generic(?: \[[^\]]+\])*:?$)/.test(line)) {
      result.push(line.replace(/ \[cursor=pointer\]/g, ''));
    }
    if (line.endsWith(':')) parents.push({depth, index: i});
  }
  return result.join('\n');
}

export function filterRows(snapshot, find, around = 0) {
  if (!find) return snapshot;
  const needles = [find].flat().map(term => term.toLowerCase());
  const lines = snapshot.split('\n');
  const keep = new Set();
  for (const [index, line] of lines.entries()) {
    const normalized = line.toLowerCase();
    if (!needles.some(needle => normalized.includes(needle))) continue;
    for (let i = Math.max(0, index - around); i <= Math.min(lines.length - 1, index + around); i++) keep.add(i);
  }
  return [...keep].map(i => lines[i]).join('\n');
}

export function changes(previous, current) {
  if (previous === undefined) return current;
  const before = new Set(previous.split('\n'));
  const after = new Set(current.split('\n'));
  const removed = [...before].filter(line => !after.has(line)).length;
  return [removed + ' removed', ...[...after].filter(line => !before.has(line))].join('\n');
}

export async function readingText(page, ref) {
  const root = ref ? page.locator('aria-ref=' + ref) : page.locator('body');
  return root.evaluate((el, scoped) => {
    const visible = node => node.checkVisibility({checkVisibilityCSS:true, checkOpacity:true});
    const candidates = scoped ? [] : [...el.querySelectorAll('main, [role=main], article')].filter(visible);
    const target = candidates.sort((a,b) => b.innerText.length - a.innerText.length)[0] || el;
    if (!visible(target)) return '';
    const walker = document.createTreeWalker(target, NodeFilter.SHOW_TEXT);
    const parts = [];
    let last;
    let length = 0;
    for (let n = walker.nextNode(); n && length < 500000; n = walker.nextNode()) {
      const parent = n.parentElement;
      const text = n.textContent.trim();
      if (!text || parent.closest('script,style,noscript,nav,form,button,textarea,select,[hidden],[aria-hidden=true]') || !visible(parent)) continue;
      const block = parent.closest('p,li,h1,h2,h3,h4,h5,h6,div,tr,section');
      parts.push(block === last ? ' ' : '\n', text);
      last = block;
      length += text.length;
    }
    return parts.join('').trim().slice(0, 500000);
  }, Boolean(ref));
}
// Keep only complete labels in the reference table, even when a page
// boundary intersects an accessibility-tree line.
export function readSection(snapshot, refs, offset, find, around) {
  snapshot = filterRows(snapshot, find, around);
  const end = offset + 12000;
  const boundary = snapshot.lastIndexOf('\n', end);
  const next = snapshot.length <= end ? snapshot.length : boundary > offset ? boundary + 1 : end;
  const part = snapshot.slice(offset, next);
  const start = offset ? snapshot.lastIndexOf('\n', offset - 1) + 1 : 0;
  for (const [index, line] of part.split('\n').entries()) {
    const match = line.match(refPattern);
    if (match) refs.set(match[1], label(index === 0 ? snapshot.slice(start, offset) + line : line));
  }
  return part + (next < snapshot.length ? '\nnext offset ' + next : '');
}

// Link navigation follows checked destinations directly, without running click handlers.
export async function navigationLink(item, origin) {
  const href = await item.evaluate(el => {
    const a = el.closest('a[href]');
    return a && !a.hasAttribute('download') && !a.hasAttribute('onclick') && !a.hasAttribute('ping')
      && (!a.role || a.role === 'link') ? a.href : null;
  });
  const url = webURL(href);
  if (!url || (origin && url.origin !== origin) || /download|export|delete|remove|logout|subscribe|checkout|payment|confirm|action=|token=|password|auth=|\.pdf\b/i.test(decodeURIComponent(href))) return;
  return href;
}

// Only a conventional single same-origin login form is eligible. No page
// password values are read. Unsupported sign-ins stay with the teacher.
export async function signInForm(page, origin) {
  const url = webURL(page.url());
  if (url?.origin !== origin) return;
  const form = page.locator('form:visible').filter({has: page.locator('input[type=password]:visible')});
  if (await form.count() !== 1) return;
  const user = form.locator('input:is([type=email],[type=text],:not([type])):visible,select:visible');
  const password = form.locator('input[type=password]:visible');
  const submit = form.locator('button[type=submit]:visible,button:not([type]):visible,input[type=submit]:visible');
  if (await user.count() !== 1 || await password.count() !== 1 || await submit.count() !== 1) return;
  if (await password.getAttribute('autocomplete') === 'new-password') return;
  // Do not allow the browser to put credentials in the address or history.
  const method = await form.evaluate(el => el.method.toLowerCase());
  if (method !== 'post' || await submit.getAttribute('formmethod') !== null) return;
  const action = webURL(await form.evaluate(el => el.action));
  if (action?.origin !== origin || await submit.getAttribute('formaction') !== null) return;
  const dropdown = await user.evaluate(el => el.tagName === 'SELECT');
  return {user, password, submit, dropdown, identity: JSON.stringify([origin, url.pathname, action.pathname, dropdown,
    await user.getAttribute('name'), await password.getAttribute('name'), await submit.innerText()])};
}

// Retain the full snapshot locally. Prioritize controls and newly opened
// panels over repeated result images, decorative text and footer navigation.
export function overview(snapshot) {
  if (snapshot.length <= 4800) return snapshot;
  const rows = snapshot.split('\n');
  const picked = new Set();
  let budget = 4500;
  for (const match of [
    /^- '?(?:dialog|alertdialog|alert|searchbox|textbox|button|combobox|checkbox)\b/,
    /^- '?(?:clickable|heading)\b/,
    /^- '?link "/,
    /^- '?(?:paragraph|img)\b/,
    /./,
  ]) {
    const matches = rows.map((row,i) => match.test(row) ? i : -1).filter(i => i >= 0);
    // Keep trailing controls reachable even in long, repetitive result sets.
    for (const i of [...matches.slice(-3), ...matches]) {
      if (picked.has(i) || rows[i].length + 1 > budget) continue;
      picked.add(i);
      budget -= rows[i].length + 1;
    }
  }
  return ['Compact overview · find searches all rows · full=true for unfiltered paging',
    ...[...picked].sort((a,b) => a-b).map(i => rows[i])].join('\n');
}

// A narrow subset of controls for a teacher-authorized research session.
// Inspect live DOM semantics as well as the accessible name. Unknown actions
// use the existing confirmation path. DOM semantics cannot prove server intent.
export async function researchControl(item, type, name) {
  return item.evaluate((el, {type, name}) => {
    const control = el.closest('button,input,select,[role=button],[role=tab],[role=option],[role=checkbox],[role=radio]');
    if (window !== window.top || !control || control.closest('a,[contenteditable],[download],[formaction],[formmethod],[onclick]')) return false;
    const form = control.form ?? control.closest('form');
    if (form && (form.method !== 'get' || new URL(form.action).origin !== location.origin ||
      form.querySelector('input[type=password],input[type=file],textarea,[contenteditable]'))) return false;
    const submitters = form ? [...form.elements].filter(node => ['submit','image'].includes(node.type)) : [];
    if (submitters.some(node => node.matches('[formaction],[formmethod],[onclick]'))) return false;
    const identity = [name, control.id, control.name, control.title, control.getAttribute('aria-label'),
      control.getAttribute('data-action'), form?.getAttribute('action'),
      ...submitters.flatMap(node => [node.innerText, node.value, node.getAttribute('aria-label')])].join(' ');
    if (/delete|remove|löschen|entfernen|download|herunterlad|export|kaufen|abonni|checkout|payment|bestell|pay|purchase|save|speicher|publish|senden|send|logout|abmelden|konto|password|passwort|unsubscribe|confirm|bestätig|teilen|share|submitOrder/i.test(identity)) return false;
    const search = control.matches('input[type=search],[role=searchbox]') ||
      /\b(search|suche|suchen|durchsuchen|recherche|filtern?)\b/i.test(identity) ||
      !!control.closest('search,[role=search]');
    if (type === 'fill' || type === 'enter') {
      return search && control.matches('input') && ['text','search'].includes(control.type)
        && !control.readOnly && (!form || !form.querySelector('input:not([type=hidden]):not([type=search]):not([type=text]):not([type=submit])'));
    }
    const filter = control.closest('search,[role=search],[aria-label*="filter" i],[class*="filter" i],[id*="filter" i]');
    if (type === 'select') return control.matches('select') && !!filter && !form?.querySelector('input[type=hidden]');
    if (type !== 'click' || (control.form && control.type === 'submit' && !search)) return false;
    if (filter && !form && control.matches('input[type=checkbox],input[type=radio],[role=option],[role=checkbox],[role=radio]')) return true;
    if (filter && !form && control.matches('button,[role=button]') &&
      (control.hasAttribute('aria-expanded') || control.matches('[aria-haspopup=listbox],[aria-haspopup=menu]') ||
        control.closest('[class*="dropdown" i],[class*="accordion" i],[class*="select" i]'))) return true;
    if (control.matches('[role=tab][aria-controls]')) return true;
    if (!control.matches('button,[role=button],input[type=submit]')) return false;
    if (search && form?.querySelector('input[type=search],[role=searchbox]')) return true;
    const title = (control.getAttribute('aria-label') || control.innerText || control.title || '').trim();
    if (/^(ablehnen|alle ablehnen|nur notwendige|reject( all)?|decline( all)?|necessary only)$/i.test(title)) {
      const banner = control.closest('[role=dialog],dialog,[id*="cookie" i],[class*="cookie" i],[aria-label*="cookie" i]');
      return !!banner && /cookie|consent/i.test(banner.id + ' ' + banner.innerText + ' ' + banner.className);
    }
    if (/^(schließen|schliessen|close|dismiss|fenster schließen|close dialog)$/i.test(title)) {
      return !form && !!control.closest('dialog,[role=dialog],[role=alertdialog],[aria-modal=true],[role=alert],[class*="modal" i],[class*="dialog" i],[class*="overlay" i],[class*="popover" i],[class*="banner" i], [class*="toast" i]');
    }
    return /^(preview|vorschau|vorschau öffnen|show preview)$/i.test(title)
      && !form && control.hasAttribute('aria-controls');
  }, {type, name});
}

export function downloadControl(item, name) {
  return item.evaluate((el, name) => {
    const control = el.closest('button,a,[role=button],input[type=button]');
    if (window !== window.top || !control || control.closest('[contenteditable],[formaction],[formmethod]')
        || (control.form && control.type === 'submit')) return false;
    const identity = [name, control.innerText, control.title, control.getAttribute('aria-label'),
      control.getAttribute('data-action')].join(' ');
    return (control.hasAttribute('download') || /download|herunterlad|runterlad|télécharger|descargar/i.test(identity))
      && !/delete|remove|löschen|entfernen|kaufen|abonni|checkout|payment|bestell|pay|purchase|subscribe|publish|senden|send|logout|abmelden|password|passwort|confirm|bestätig/i.test(identity);
  }, name);
}
