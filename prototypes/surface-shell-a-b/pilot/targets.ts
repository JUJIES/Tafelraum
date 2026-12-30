export function toolbarIcons() {
  return Array.from(document.querySelectorAll<HTMLElement>(targets.toolbarItems + ' button[data-tool]'));
}

export function find<T extends HTMLElement = HTMLElement>(selector: string, root: ParentNode = document) {
  return root.querySelector<T>(selector);
}

const panel = '[data-ui="materials"][data-state="open"]';
const chat = '[data-ui="assistant"][data-open="true"]';

// App-owned identifiers survive a translated label, a renamed lesson and a
// different toolbar position. Keep the teaching controls separate from them.
export const targets = {
  side: '#archive-navigation[aria-hidden="false"]',
  archiveToggle: 'button[aria-controls="archive-navigation"]:not([inert]):not([hidden])',
  picker: 'button[aria-controls="class-picker-popover"]',
  classOption: (id: string) => `[data-class-id="${CSS.escape(id)}"]`,
  subject: (id: string) => `[data-subject-id="${CSS.escape(id)}"]`,
  series: (id: string) => `[data-series-id="${CSS.escape(id)}"]`,
  lesson: (id: string) => `[data-lesson-id="${CSS.escape(id)}"]`,
  canvas: '[data-ui="workspace"]',
  engine: '[data-ui="canvas-engine"]',
  frame: (id: string) => `[data-canvas-element-id="${CSS.escape(id)}"] iframe`,
  toolbar: '[data-ui="toolbar"]',
  toolbarItems: '[data-ui="toolbar-items"]',
  marker: '[data-tool="marker"]',
  text: '[data-tool="text"]',
  selection: '[data-tool="selection"]',
  coverFace: (id: string) => `[data-cover-id="${CSS.escape(id)}"] .cover-face`,
  hand: '[data-tool="hand"]',
  fit: '[data-action="fit"]',
  material: 'button[data-chat-archive]',
  panel,
  row: (path: string) => `${panel} [data-material-path="${CSS.escape(path)}"]`,
  materialClose: panel + ' [data-ui="materials-close"]',
  materialThumb: '[data-ui="material-thumb"]',
  materialUsed: '[data-ui="material-used"]',
  materialInsert: '[data-ui="material-insert"]',
  room: '[data-ui="room-start"]',
  roomMenu: '.live-host-trigger.has-session',
  roomPanel: '#live-host-panel',
  roomEnd: '#live-host-panel .live-host-end',
  lessons: 'button[data-ui="lessons"]',
  gear: '[data-ui="settings-toggle"]',
  settings: '[data-ui="settings"]',
  chatAccount: '[data-ui="settings"] [role="switch"][aria-describedby~="chat-account-status"]',
  assistant: 'button[aria-controls="lesson-chat-panel"][aria-expanded="false"]',
  chat,
  history: chat + ' [data-ui="chat-history"]',
  question: chat + ' [data-ui="chat-question"]',
  answer: chat + ' [data-ui="chat-answer"]',
  composer: chat + ' [data-ui="chat-composer"] textarea',
  modelTrigger: chat + ' [data-ui="model-trigger"]',
  modelList: chat + ' [data-ui="model-list"]',
  modelEffort: chat + ' [data-ui="model-effort"]',
  chatClose: chat + ' [data-ui="chat-close"]',
  clipTool: '.live-clip-tool',
  clipLayer: '.clip-layer.is-creating',
  clipNumber: '.clip-frame.is-material .clip-number',
  roomPreview: '[data-guide-target="room-preview"]',
  bar: '[data-guide-control="bar"]',
  pause: '[data-guide-control="pause"]',
  steps: '[data-guide-control="steps"]',
  exit: '[data-guide-control="exit"]',
  identity: '[data-guide-control="identity"]',
} as const;

// Reveal only the clipped portion in the dock. Scrolling the document would
// also move the surrounding practice frame and the teacher window.
export function revealTool(button: HTMLElement) {
  const strip = button.closest<HTMLElement>(targets.toolbarItems);
  if (!strip) return;
  const area = strip.getBoundingClientRect();
  const item = button.getBoundingClientRect();
  const left = Math.min(0, item.left - area.left) || Math.max(0, item.right - area.right);
  const top = Math.min(0, item.top - area.top) || Math.max(0, item.bottom - area.bottom);
  if (left || top) strip.scrollBy({ left, top, behavior: 'instant' });
}
