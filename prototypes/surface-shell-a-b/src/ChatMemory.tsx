import {Brain, X} from 'lucide-react';
import {useRef, useState} from 'react';
import {chatAction, type LessonChat} from './lesson-chat-client';
import {t, useUiLocale} from './i18n';

type Overview = {enabled: boolean; configured: boolean; preferences: string[]; updated?: string};

export function ChatMemory({chat}: {chat: LessonChat}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [data, setData] = useState<Overview>();
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const locale = useUiLocale();

  async function request(op: 'read' | 'enable' | 'pause' | 'reset') {
    if (pending || (op === 'reset' && !window.confirm(t('Alle Erinnerungen in Tafelraum löschen und das Lernen ausschalten? Deine Gespräche bleiben erhalten.')))) return;
    setPending(true);
    setFailed(false);
    try {
      const result = await chatAction<Overview>('memory', {op, confirmed: op === 'reset'}, chat.connectionId);
      if (dialog.current?.open) setData(result);
    } catch { setFailed(true); }
    finally { setPending(false); if (op !== 'read') chat.refresh(); }
  }

  return <>
    <button type="button" className="action-button icon-only chat-memory-button" aria-haspopup="dialog"
      data-enabled={chat.status?.memoryEnabled} title={t('Erinnerungen')} aria-label={t('Erinnerungen')}
      disabled={pending} onClick={() => { dialog.current?.showModal(); void request('read'); }}>
      <Brain size={19} aria-hidden="true"/>
    </button>
    <dialog ref={dialog} className="lesson-chat-access chat-memory" aria-labelledby="memory-title"
      onKeyDown={event => event.stopPropagation()} onClose={() => setData(undefined)}>
      <div className="agent-rights-header">
        <h2 id="memory-title"><Brain size={19} aria-hidden="true"/>{t('Erinnerungen')}</h2>
        <button type="button" className="action-button icon-only" aria-label={t('Schließen')}
          onClick={() => dialog.current?.close()}><X size={18} aria-hidden="true"/></button>
      </div>
      {failed ? <p role="alert">{t('Erinnerungen sind gerade nicht verfügbar.')}</p> : !data
        ? <p role="status">{t('Wird geladen …')}</p> : <>
          <button type="button" className="settings-option" role="switch" aria-checked={data.enabled}
            disabled={pending || chat.busy} onClick={() => void request(data.enabled ? 'pause' : 'enable')}>
            {t('Aus meiner Arbeit lernen')}<span className="settings-option-switch" aria-hidden="true"><span/></span>
          </button>
          <p>{t('Codex kann Gespräche und Werkzeugergebnisse mit ChatGPT auswerten. Erinnerungen bleiben auf diesem Mac und können in späteren Gesprächen an ChatGPT gehen.')}</p>
          <h3>{t('Gelernte Vorlieben')}</h3>
          {data.preferences.length ? <ul>{data.preferences.map((preference, i) => <li key={i} dir="auto">{preference}</li>)}</ul>
            : <p>{t('Noch keine Vorlieben zusammengefasst. Das kann mehrere Stunden dauern.')}</p>}
          {data.updated && <p>{t('Stand: {0}', new Date(data.updated).toLocaleString(locale, {dateStyle: 'medium', timeStyle: 'short'}))}</p>}
          {data.configured && <>
            <p>{t('Ausschalten pausiert das Lernen und Abrufen. Nach dem Löschen eines Gesprächs kann sich die Übersicht erst später ändern.')}</p>
            <button type="button" className="action-button chat-memory-reset" disabled={pending || chat.busy}
              onClick={() => void request('reset')}>{t('Alle Erinnerungen zurücksetzen')}</button>
          </>}
        </>}
    </dialog>
  </>;
}
