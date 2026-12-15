import {Marked, Renderer} from 'marked';

const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// Only the host's validated HTTPS destinations can turn a label into a link.
// Keep code, raw HTML and unverified links inert. Never load remote images.
export function chatMarkdown(text: string, verified: Set<string>, gallery: Set<string>) {
  const renderer = new Renderer();
  const linked = new Set<string>();
  const address = (href: string) => {
    try { return new URL(href).href; } catch { return ''; }
  };
  renderer.table = function (token) {
    return '<div class="chat-table">' + Renderer.prototype.table.call(this, token) + '</div>';
  };
  renderer.html = ({text}) => escape(text);
  renderer.image = ({text}) => escape(text);
  renderer.paragraph = function (paragraph) {
    let tokens = paragraph.tokens;
    while (tokens.length === 1 && (tokens[0].type === 'strong' || tokens[0].type === 'em')) tokens = tokens[0].tokens ?? [];
    const [only] = tokens;
    if (tokens.length === 1 && only.type === 'link' && gallery.has(address(only.href))
      && /^(?:quelle|source|link|original|(?:material|quelle|original|arbeitsblatt|link)(?: (?:auf|bei) [^\n]{1,60})? (?:öffnen|ansehen|aufrufen)|(?:open|view) (?:source|original|material))$/iu.test(only.text.trim())) return '';
    return Renderer.prototype.paragraph.call(this, paragraph);
  };
  renderer.link = function ({tokens, href}) {
    const label = this.parser.parseInline(tokens);
    const url = address(href);
    if (!verified.has(url) || gallery.has(url) || linked.has(url) || !label.trim()) return label;
    linked.add(url);
    const safe = escape(url).replace(/"/g, '&quot;');
    return '<a href="' + safe + '" title="' + safe + '" target="_blank" rel="noopener noreferrer">' + label + '</a>';
  };
  const markdown = new Marked({renderer, gfm: true});
  return {html: markdown.parse(text, {async:false}), linked};
}

// Keep one semantic table, including the original links and headers. Measure
// the normal layout on available width or chat zoom changes, never on scroll.
export function observeChatTables(answer: HTMLElement) {
  const tables = Array.from(answer.querySelectorAll<HTMLTableElement>('.chat-table > table'));
  if (!tables.length) return;
  let frame = 0;
  function fit() {
    for (const table of tables) {
      const box = table.parentElement;
      if (!box || !box.clientWidth) continue;
      const fontSize = getComputedStyle(table).fontSize;
      if (box.dataset.width === String(box.clientWidth) && box.dataset.fontSize === fontSize) continue;
      box.dataset.fontSize = fontSize;
      box.dataset.width = String(box.clientWidth);
      box.classList.remove('stacked');
      const overflow = box.scrollWidth > box.clientWidth + 1;
      const stack = overflow && box.hasAttribute('data-simple');
      box.classList.toggle('stacked', stack);
      box.classList.toggle('scrollable', overflow && !stack);
      if (overflow && !stack) box.tabIndex = 0;
      else box.removeAttribute('tabindex');
    }
  }
  const observer = new ResizeObserver(() => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(fit);
  });
  for (const table of tables) {
    const box = table.parentElement!;
    // Explicit roles preserve table navigation when rows use flex layout.
    table.setAttribute('role', 'table');
    for (const section of table.children) section.setAttribute('role', 'rowgroup');
    for (const row of table.rows) {
      row.setAttribute('role', 'row');
      for (const cell of row.cells) {
        cell.setAttribute('role', cell.tagName === 'TH' ? 'columnheader' : 'cell');
        if (cell.tagName === 'TH') cell.scope = 'col';
      }
    }
    const headings = Array.from(table.tHead?.rows[0]?.cells ?? [], cell => cell.textContent?.trim() ?? '');
    const rows = Array.from(table.tBodies[0]?.rows ?? []);
    if (headings.length >= 2 && headings.length <= 4 && headings.every(label => label && label.length <= 32)
      && new Set(headings).size === headings.length && rows.length
      && rows.every(row => row.cells.length === headings.length)
      && rows.some(row => Array.from(row.cells).some(cell => (cell.textContent?.length ?? 0) > 16))) {
      box.setAttribute('data-simple', '');
      for (const row of rows) Array.from(row.cells).forEach((cell, index) => {
        if (cell.firstElementChild?.classList.contains('chat-cell-label')) return;
        const label = document.createElement('span');
        label.className = 'chat-cell-label';
        label.setAttribute('aria-hidden', 'true');
        label.textContent = headings[index];
        cell.prepend(label);
      });
    }
    observer.observe(box);
    observer.observe(table);
  }
  fit();
  return () => { observer.disconnect(); cancelAnimationFrame(frame); };
}
