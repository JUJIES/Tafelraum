const form = document.querySelector('form');
const prompt = document.querySelector('#prompt');
const send = form.querySelector('button');
const lesson = document.querySelector('#lesson');
const messages = document.querySelector('#messages');

function message(text, user = false) {
  const item = document.createElement('li');
  item.textContent = text;
  if (user) item.dataset.user = '';
  messages.append(item);
  item.scrollIntoView({block: 'nearest'});
  return item;
}

async function refreshLesson() {
  const response = await fetch('lesson', {method: 'POST', headers: {'Content-Type': 'application/json'}});
  const data = await response.json();
  lesson.textContent = data.title ?? 'Öffne die synthetische Unterrichtsstunde in der Lehreransicht.';
  return data.ready === true;
}

const live = document.body.dataset.mode === 'live';
const connection = document.querySelector('#connection');
const login = document.querySelector('#login');
const logout = document.querySelector('#logout');
const consent = document.querySelector('#consent');
let connected = !live;
let lessonReady = false;
let sending = false;
const updateSend = () => { send.disabled = !lessonReady || !connected || sending; };

async function updateSession() {
  const response = await fetch('session');
  const data = await response.json();
  connected = data.phase === 'connected';
  login.hidden = connected;
  logout.hidden = !connected;
  logout.disabled = sending;
  consent.hidden = connected;
  login.disabled = ['verifying', 'disconnecting'].includes(data.phase);
  connection.textContent = connected ? 'ChatGPT-Plan verbunden · ' + data.model
    : data.detail || ({verifying: 'ChatGPT-Abo wird geprüft …', authorizing: 'Warte auf die Zustimmung bei OpenAI …'}[data.phase] ?? 'Mit ChatGPT anmelden');
  updateSend();
}

async function connectionAction(action) {
  const response = await fetch(action, {method: 'POST', headers: {'Content-Type': 'application/json'}});
  const data = await response.json();
  if (!response.ok) throw Error(data.error);
  return data;
}

if (live) {
  document.querySelector('#chatgpt').hidden = false;
  login.addEventListener('click', async () => {
    login.disabled = true;
    try {
      const {authorizationUrl} = await connectionAction('login');
      window.location.assign(authorizationUrl);
    } catch (error) {
      connection.textContent = error.message;
      login.disabled = false;
    }
  });
  logout.addEventListener('click', async () => {
    logout.disabled = true;
    try {
      await connectionAction('logout');
      await updateSession();
    } catch (error) {
      connection.textContent = error.message;
      logout.disabled = false;
    }
  });
  const poll = () => { void updateSession().catch(() => { connection.textContent = 'Die Live-Vorschau ist nicht erreichbar.'; }); };
  poll();
  setInterval(poll, 1700);
}

updateSend();
const waitForLesson = async () => {
  try {
    lessonReady = await refreshLesson();
  } catch {
    lesson.textContent = 'Die Versuchsvorschau ist nicht erreichbar.';
  }
  updateSend();
  if (!lessonReady) setTimeout(waitForLesson, 1100);
};
void waitForLesson();

form.addEventListener('submit', async event => {
  event.preventDefault();
  const text = prompt.value.trim();
  if (!text || send.disabled) return;
  sending = true;
  updateSend();
  message(text, true);
  const pending = message('Auftrag läuft …');
  try {
    const response = await fetch('turn', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({text}),
    });
    const data = await response.json();
    pending.textContent = data.error ?? data.text;
    if (response.ok) prompt.value = '';
  } catch {
    pending.textContent = 'Verbindung zur Versuchsvorschau unterbrochen.';
  } finally {
    sending = false;
    updateSend();
    prompt.focus();
  }
});
