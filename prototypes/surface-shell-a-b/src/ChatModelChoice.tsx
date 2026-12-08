import {useEffect, useLayoutEffect, useRef, useState} from 'react';
import {Check, ChevronDown, SlidersHorizontal} from 'lucide-react';
import {t} from './i18n';
import type {LessonChat} from './lesson-chat-client';

export function ChatModelChoice({chat, disabled}: {chat: LessonChat; disabled: boolean}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState(false);
  const {model, models = []} = chat.status ?? {};
  const current = models.find(item => item.slug === model);
  const label = current?.label ?? model;
  const locked = disabled || chat.busy || chat.switchingModel || !!chat.pending;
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
  if (!chat.connected || !label) return null;
  if (!current || models.length < 2) return <span className="chat-model-name" title={label}>{label}</span>;
  return <div ref={root} className="chat-model-choice" onKeyDown={event => {
    if (event.key === 'Escape' && open) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      trigger.current?.focus();
    }
  }}>
    <button ref={trigger} type="button" className="action-button chat-model-trigger" aria-expanded={open}
      aria-label={t('Modell auswählen') + ' · ' + label} title={label} disabled={locked}
      onClick={() => { setError(false); setOpen(!open); }}>
      <SlidersHorizontal size={17} aria-hidden="true"/><span>{label}</span><ChevronDown size={13} aria-hidden="true"/>
    </button>
    {open && <div className="chat-model-list" role="group" aria-label={t('Modell auswählen')}>
      {models.map(item => <button key={item.slug} type="button" className="action-button" disabled={locked}
        aria-pressed={model === item.slug} onClick={async () => {
          setError(false);
          try {
            if (model !== item.slug) await chat.changeModel(item.slug);
            setOpen(false);
            trigger.current?.focus();
          } catch { setError(true); }
        }}>
        <bdi>{item.label}</bdi>{model === item.slug && <Check size={16} aria-hidden="true"/>}
      </button>)}
      <small>{t('Beim Wechsel bleibt der Chat erhalten. Das neue Modell startet mit einem leeren Arbeitsbereich.')}</small>
      <small>{t('Websuche ist nur mit GPT-6.2 Sol verfügbar. Beim Wechsel endet die automatische Suchfreigabe.')}</small>
      {error && <small role="alert">{t('Modellwechsel fehlgeschlagen. Prüfe die Verbindung.')}</small>}
    </div>}
  </div>;
}
