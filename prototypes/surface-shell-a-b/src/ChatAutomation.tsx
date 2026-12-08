import {useEffect, useRef, useState, type MouseEvent} from 'react';
import {AgentRightRow} from './AgentRightRow';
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
      '[data-grant="' + target.kind + '"] [role="switch"]')?.focus();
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
      chat.setManualRights(true);
    } catch { focus.current = null; setError(t('Freigabe nicht bestätigt. Bitte prüfe den aktuellen Stand.')); }
    finally {
      if (enabled) setWaiting(undefined);
      chat.refresh();
    }
  }
  return <section ref={section} className="chat-automation">
    {(['search', 'media'] as const).map(kind => {
      const {enabled, remaining, needsDecision} = automation[kind];
      const media = kind === 'media';
      const unavailable = !media && chat.status?.searchAvailable === false;
      const help = [
        media ? t('OpenAI erhält Bildbeschreibungen und Sprechtexte über deinen API-Key. Das Budget begrenzt die geschätzten Kosten. Die Abrechnung kann abweichen.')
          : t('OpenAI erhält bis zu 12 vom Assistenten formulierte Suchfragen über deinen ChatGPT-Plan. Sie können Angaben aus dem Gespräch enthalten.'),
        t('Gilt für alle Gespräche bis zum Ausschalten, Trennen oder Neustart. Ohne Freigabe fragt der Assistent einzeln nach.'),
        t('Anfragen können personenbezogene Angaben aus Auftrag, Anhängen, Archiv und früheren Beiträgen enthalten. Nur für freigegebene Inhalte aktivieren.'),
      ].join(' ');
      return <div key={kind} data-grant={kind}>
        <AgentRightRow label={media ? t('Bilder und Sprache automatisch') : t('Websuche automatisch')}
          help={help} checked={enabled} disabled={unavailable || !!waiting || (!enabled && chat.busy)}
          onChange={event => void change(event, kind, !enabled)}>
          <span role="status">{unavailable ? t('Mit diesem Modell nicht verfügbar') : waiting === kind ? t('Warte auf Bestätigung…') : enabled
            ? media ? t('Restbudget {0}', usd(remaining)) : t('Noch {0} Suchfragen', remaining)
            : media ? t('OpenAI · geschätztes Budget') : t('OpenAI · 12 Suchfragen')}</span>
          {media && (!enabled || needsDecision) && <select aria-label={t('Medienbudget')} disabled={!!waiting}
            value={budget} onChange={event => setBudget(Number(event.target.value))}>
            {[25, 50, 100, 200, 500].map(n => <option key={n} value={n}>{usd(n)}</option>)}
          </select>}
        </AgentRightRow>
        {needsDecision && <>
          <p role="status">{t('Pausiert. Prüfe die bisherigen Anfragen vor einer neuen Freigabe.')}</p>
          {enabled && <button className="action-button" type="button" disabled={!!waiting || chat.busy}
            onClick={event => void change(event, kind, true)}>
            {media ? t('Medien bis {0} freigeben', usd(budget)) : t('12 Suchfragen freigeben')}</button>}
        </>}
      </div>;
    })}
    {error && <p role="alert">{error}</p>}
  </section>;
}
