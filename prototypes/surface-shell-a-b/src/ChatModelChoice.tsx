import {useEffect, useLayoutEffect, useRef, useState} from 'react';
import {Check, ChevronDown, SlidersHorizontal} from 'lucide-react';
import {t} from './i18n';
import type {LessonChat} from './lesson-chat-client';

function effortLabel(level: string) {
  switch (level) {
    case 'low': return t('Niedrig');
    case 'medium': return t('Mittel');
    case 'high': return t('Hoch');
    case 'xhigh': return t('Sehr hoch');
    case 'max': return t('Maximal');
    case 'ultra': return 'Ultra';
    case 'persistent': return t('Ausdauernd');
    default: return level;
  }
}

export function ChatModelChoice({chat, disabled}: {chat: LessonChat; disabled: boolean}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState(false);
  const {model, effort, models = []} = chat.practiceModels ?? chat.status ?? {};
  const current = models.find(item => item.slug === model);
  const recommended = models.find(item => item.slug === 'gpt-6.3-astra');
  const label = current?.label ?? model;
  const compact = label?.replace(/^gpt-(\d+\.\d+)[ -](astra|sol)$/i, (_, version, name) =>
    name[0].toUpperCase() + name.slice(1).toLowerCase() + ' ' + version);
  const locked = !chat.practiceModels && (disabled || chat.busy || chat.switchingModel || !!chat.pending);
  useLayoutEffect(() => {
    if (open) root.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus({preventScroll: true});
  }, [open]);
  useEffect(() => {
    if (!open) return;
    function outside(event: Event) {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('focusin', outside);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('focusin', outside);
    };
  }, [open]);
  useEffect(() => { setOpen(false); setError(false); }, [chat.connectionId, model, chat.conversation?.id]);
  if ((!chat.connected && !chat.practiceModels) || !label) return null;
  async function choose(slug: string, level?: string) {
    if (chat.practiceModels) return;
    const currentView = () => chat.isCurrent(chat.conversation?.id, chat.connectionId);
    setError(false);
    try {
      if (model !== slug || (level && effort !== level)) await chat.changeModel(slug, level);
      if (!currentView()) return;
      setOpen(false);
      trigger.current?.focus();
    } catch { if (currentView()) setError(true); }
  }
  if (!current || (models.length < 2 && !current.efforts?.length)) return <span className="chat-model-name" title={label}>{compact}</span>;
  return <div ref={root} className="chat-model-choice" onKeyDown={event => {
    if (event.key === 'Escape' && open) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      trigger.current?.focus();
    }
  }}>
    <button ref={trigger} type="button" data-ui="model-trigger" className="action-button chat-model-trigger" aria-expanded={open}
      aria-label={t('Modell auswählen') + ' · ' + label} title={label} disabled={locked}
      onClick={() => { setError(false); setOpen(!open); }}>
      <SlidersHorizontal size={17} aria-hidden="true"/><span>{compact}</span><ChevronDown size={13} aria-hidden="true"/>
    </button>
    {open && <div data-ui="model-list" className="chat-model-list" role="group" aria-label={t('Modell auswählen')}>
      {!!current.efforts?.length && <label data-ui="model-effort" className="chat-model-effort">
        {t('Denkaufwand')}
        <select value={effort} disabled={locked} onChange={event => void choose(current.slug, event.target.value)}>
          {current.efforts.map(level => <option key={level} value={level}>{effortLabel(level)}</option>)}
        </select>
      </label>}
      {recommended && models.length > 1 && <small>{t('Tafelraum ist für Astra 6.3 optimiert. Manche andere Modelle können zum Beispiel keine Tonaufnahmen anhören.')}</small>}
      {models.map(item => <button key={item.slug} type="button" className="action-button" disabled={locked}
        aria-pressed={model === item.slug} onClick={() => void choose(item.slug)}>
        <span><bdi>{item.label}</bdi>
          {item === recommended && <span className="chat-model-recommended">{t('Empfohlen')}</span>}
        </span>
        {model === item.slug && <Check size={16} aria-hidden="true"/>}
      </button>)}
      <small>{t('Beim Wechsel bleibt der Chat erhalten. Das neue Modell startet mit einem leeren Arbeitsbereich.')}</small>
      {chat.automation?.search.enabled && <small>{t('Die automatische Websuche bleibt beim Modellwechsel freigegeben.')}</small>}
      {error && <small role="alert">{t('Modellwechsel fehlgeschlagen. Prüfe die Verbindung.')}</small>}
    </div>}
  </div>;
}
