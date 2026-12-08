import {useEffect, useRef, useState, type MouseEvent} from 'react';
import {chatAction, type LessonChat} from './lesson-chat-client';
import {withTeacherAiAction} from './teacher-ai-action';
import {t, uiLanguageTag} from './i18n';
import './chat-results.css';

type Kind = 'media' | 'search';
export type AutomationState = Record<Kind, {enabled: boolean; remaining: number; needsDecision: boolean}>;

function usd(cents: number) {
  return new Intl.NumberFormat(uiLanguageTag(), {style: 'currency', currency: 'USD', currencyDisplay: 'code'}).format(cents / 100);
}

export function ChatAutomation({chat}: {chat: LessonChat}) {
  const focus = useRef<{kind: Kind; enabled: boolean} | null>(null);
  const section = useRef<HTMLElement>(null);
  const [budget, setBudget] = useState(100);
  const [waiting, setWaiting] = useState<Kind>();
  const [error, setError] = useState('');
  const {connectionId, automation} = chat;
  useEffect(() => {
    const target = focus.current;
    if (!target || waiting || target.enabled !== automation?.[target.kind].enabled
      || (target.enabled && automation[target.kind].needsDecision)) return;
    focus.current = null;
    if (document.activeElement === document.body) section.current?.querySelector<HTMLButtonElement>(
      '[data-grant="' + target.kind + '"] button:not(:disabled)')?.focus();
  }, [automation, waiting]);
  if (!connectionId || !automation) return null;
  async function change(event: MouseEvent, kind: Kind, enabled: boolean) {
    if (!connectionId || !event.isTrusted) return;
    focus.current = {kind, enabled};
    setError('');
    if (enabled) setWaiting(kind);
    try {
      if (enabled) {
        const protocol = kind === 'media' ? 'media-v1' : 'search-v1';
        await withTeacherAiAction(event.nativeEvent, {
          protocol, scope: JSON.stringify([protocol, 'automation-v1', connectionId, kind === 'media' ? budget : 12]),
          current: () => chat.isCurrent(chat.conversation?.id, connectionId),
        }, action => chatAction('automation', {kind, enabled, action, ...(kind === 'media' && {limitCents: budget})}, connectionId));
      } else await chatAction('automation', {kind, enabled}, connectionId);
    } catch { focus.current = null; setError(t('Freigabe nicht bestätigt. Bitte prüfe den aktuellen Stand.')); }
    finally {
      if (enabled) setWaiting(undefined);
      chat.refresh();
    }
  }
  return <section ref={section} className="chat-automation">
    <h3>{t('Externe Dienste')}</h3>
    <p>{t('Gilt für alle Gespräche bis zum Ausschalten, Trennen oder Neustart. Ohne Freigabe fragt der Assistent einzeln nach.')}</p>
    {(['media', 'search'] as const).map(kind => {
      const {enabled, remaining, needsDecision} = automation[kind];
      const media = kind === 'media';
      return <div key={kind} data-grant={kind}>
        <strong>{media ? t('Bilder und Sprache') : t('Websuche')}</strong>
        <p>{media ? t('OpenAI erhält Bildbeschreibungen und Sprechtexte über deinen API-Key. Das Budget begrenzt die geschätzten Kosten. Die Abrechnung kann abweichen.')
          : t('OpenAI erhält bis zu 12 vom Assistenten formulierte Suchfragen über deinen ChatGPT-Plan. Sie können Angaben aus dem Gespräch enthalten.')}</p>
        <p role="status">{enabled ? (media ? t('Restbudget {0}', usd(remaining)) : t('Noch {0} Suchfragen', remaining))
          : t('Einzeln fragen')}</p>
        {needsDecision && <p>{t('Pausiert. Prüfe die bisherigen Anfragen vor einer neuen Freigabe.')}</p>}
        {(!enabled || needsDecision) && <>
          <p>{t('Anfragen können personenbezogene Angaben aus Auftrag, Anhängen, Archiv und früheren Beiträgen enthalten. Nur für freigegebene Inhalte aktivieren.')}</p>
          {media && <label>{t('Medienbudget')} <select disabled={!!waiting} value={budget} onChange={e => setBudget(Number(e.target.value))}>
            {[25, 50, 100, 200, 500].map(n => <option key={n} value={n}>{usd(n)}</option>)}
          </select></label>}
          <button className="settings-option" type="button" disabled={!!waiting || chat.busy}
            onClick={e => void change(e, kind, true)}>{waiting === kind ? t('Warte auf Bestätigung…') :
              media ? t('Medien bis {0} freigeben', usd(budget)) : t('12 Suchfragen freigeben')}</button>
        </>}
        {enabled && <button className="settings-option" type="button" onClick={e => void change(e, kind, false)}>
          {media ? t('Automatische Medien ausschalten') : t('Automatische Websuche ausschalten')}</button>}
      </div>;
    })}
    {error && <p role="alert">{error}</p>}
  </section>;
}
