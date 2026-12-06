const byId = id => document.getElementById(id);
const form = document.querySelector('form');
const prompt = byId('prompt');
const send = form.querySelector('button');
const live = document.body.dataset.mode === 'live';
const drafts = new Map();
let connected = !live;
let active;
let sending = false;
let checking = false;
let busy = false;
let version = -1;

function updateSend() {
  send.disabled = !connected || !active?.ready || sending || busy || !prompt.value.trim();
}

async function post(action, data = {}) {
  const response = await fetch(action, {
    method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(data),
  });
  const result = await response.json();
  if (!response.ok) throw Error(result.error ?? 'Verbindung zur Vorschau unterbrochen.');
  return result;
}

function message(text, user = false, sources = []) {
  const item = document.createElement('li');
  item.textContent = text;
  if (user) item.dataset.user = '';
  if (sources.length) {
    const details = document.createElement('details');
    const summary = document.createElement('summary');
    summary.textContent = sources.length === 1 ? 'Quelle anzeigen' : sources.length + ' Quellen anzeigen';
    details.append(summary);
    for (const source of sources) {
      const line = document.createElement('p');
      line.textContent = source.lesson + ' · ' + source.title;
      details.append(line);
    }
    item.append(details);
  }
  byId('messages').append(item);
  byId('empty').hidden = true;
  byId('scroll').scrollTop = byId('scroll').scrollHeight;
}

function renderLesson(data) {
  if (active?.id !== data.id) {
    if (active) drafts.set(active.id, prompt.value);
    prompt.value = drafts.get(data.id) ?? (!active && !live ? prompt.value : '');
    byId('status').textContent = '';
  }
  active = data;
  version = data.chatVersion;
  byId('lesson').textContent = data.title;
  byId('series').textContent = [data.className, data.subjectName, data.seriesName].filter(Boolean).join(' · ');
  byId('messages').replaceChildren();
  byId('empty').hidden = false;
  for (const {question, answer, sources} of data.messages) {
    message(question, true);
    message(answer, false, sources);
  }
  updateSend();
}

function updateAccount(data) {
  const wasConnected = connected;
  connected = data.phase === 'connected';
  if (wasConnected !== connected) {
    byId('account').open = !connected;
    if (!connected) {
      drafts.clear();
      prompt.value = '';
      byId('messages').replaceChildren();
    }
  }
  byId('login').hidden = connected;
  byId('logout').hidden = !connected;
  byId('logout').disabled = sending || data.busy;
  byId('consent').hidden = connected;
  byId('login').disabled = ['verifying', 'disconnecting'].includes(data.phase);
  byId('connection').textContent = connected ? 'ChatGPT · ' + data.model
    : data.detail || ({verifying: 'ChatGPT-Abo wird geprüft …', authorizing: 'Warte auf Zustimmung …'}[data.phase] ?? 'Mit ChatGPT anmelden');
  busy = data.busy;
}

async function sync() {
  if (checking || sending) return;
  checking = true;
  try {
    const session = live ? await (await fetch('session')).json() : undefined;
    if (sending) return;
    if (live) updateAccount(session);
    if (busy) {
      byId('status').textContent = 'Auftrag läuft …';
      return;
    }
    const {sessions} = await (await fetch('/api/canvas-agent/sessions', {headers: {'X-Tafelraum-Agent': '1'}})).json();
    if (sending) return;
    if (sessions.length !== 1) {
      if (active) active.ready = false;
      byId('status').textContent = sessions.length ? 'Bitte nur eine Lehreransicht öffnen.' : 'Stunde wird geladen …';
      return;
    }
    if (active?.ready && sessions[0].lessonId === active.id && (!live || session.chatVersion === version)) return;
    const data = await post('lesson');
    if (!sending && data.ready) {
      renderLesson(data);
      byId('status').textContent = '';
    }
  } catch (error) {
    if (active) active.ready = false;
    byId('status').textContent = error.message;
  } finally {
    checking = false;
    updateSend();
  }
}

if (live) {
  byId('chatgpt').hidden = false;
  byId('login').onclick = async () => {
    byId('login').disabled = true;
    try {
      window.location.assign((await post('login')).authorizationUrl);
    } catch (error) {
      byId('status').textContent = error.message;
      byId('login').disabled = false;
    }
  };
  byId('logout').onclick = async () => {
    try { updateAccount(await post('logout')); }
    catch (error) { byId('status').textContent = error.message; }
    updateSend();
  };
} else {
  drafts.set('lesson-start', 'Erstelle ein Arbeitsblatt und platziere es auf dem Canvas.');
  prompt.value = 'Erstelle ein Arbeitsblatt und platziere es auf dem Canvas.';
}

function showChat(open) {
  byId('panel').hidden = !open;
  byId('open').hidden = open;
  byId('open').setAttribute('aria-expanded', String(open));
  (open ? connected ? prompt : byId('login') : byId('open')).focus();
}
byId('open').onclick = () => showChat(true);
byId('hide').onclick = () => showChat(false);
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !byId('panel').hidden) showChat(false);
});
prompt.oninput = updateSend;
prompt.onkeydown = event => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    if (!send.disabled) form.requestSubmit();
  }
};

form.onsubmit = async event => {
  event.preventDefault();
  const text = prompt.value.trim();
  if (!text || send.disabled) return;
  const lessonId = active.id;
  sending = true;
  prompt.readOnly = true;
  byId('logout').disabled = true;
  updateSend();
  message(text, true);
  byId('status').textContent = 'Auftrag läuft …';
  try {
    const result = await post('turn', {text, lessonId});
    prompt.value = '';
    drafts.delete(lessonId);
    const data = await post('lesson');
    if (data.ready) {
      renderLesson(data);
      byId('status').textContent = data.id === result.destination ? '' : 'Antwort in der beauftragten Stunde gespeichert.';
    }
  } catch (error) {
    byId('messages').lastElementChild?.remove();
    byId('status').textContent = error.message;
  } finally {
    sending = false;
    prompt.readOnly = false;
    byId('logout').disabled = false;
    updateSend();
    if (!byId('panel').hidden) prompt.focus();
  }
};
void sync();
setInterval(sync, 1800);
