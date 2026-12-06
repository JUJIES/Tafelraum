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

send.disabled = true;
const waitForLesson = async () => {
  try {
    send.disabled = !await refreshLesson();
  } catch {
    lesson.textContent = 'Die Versuchsvorschau ist nicht erreichbar.';
  }
  if (send.disabled) setTimeout(waitForLesson, 1100);
};
void waitForLesson();

form.addEventListener('submit', async event => {
  event.preventDefault();
  const text = prompt.value.trim();
  if (!text || send.disabled) return;
  send.disabled = true;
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
    send.disabled = false;
    prompt.focus();
  }
});
