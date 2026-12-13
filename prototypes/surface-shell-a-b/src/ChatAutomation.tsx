import {useEffect, useRef, useState, type MouseEvent} from 'react';
import {AgentRightRow} from './AgentRightRow';
import {chatAction, type LessonChat} from './lesson-chat-client';
import {withTeacherAiAction} from './teacher-ai-action';
import {t} from './i18n';
import './chat-results.css';

type Kind = 'media' | 'search';
export type AutomationState = {
  search: {enabled: boolean};
  media: {enabled: boolean; needsDecision: boolean};
};

export function ChatAutomation({chat}: {chat: LessonChat}) {
  const focus = useRef<{kind: Kind; enabled: boolean} | null>(null);
  const section = useRef<HTMLElement>(null);
  const [waiting, setWaiting] = useState<Kind>();
  const [error, setError] = useState('');
  const {connectionId, automation} = chat;
  useEffect(() => {
    const target = focus.current;
    if (!target || waiting || target.enabled !== automation?.[target.kind].enabled
      || (target.enabled && target.kind === 'media' && automation.media.needsDecision)) return;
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
          protocol, scope: JSON.stringify([protocol, 'automation-v2', connectionId]),
          current: () => chat.isCurrent(chat.conversation?.id, connectionId),
        }, action => chatAction('automation', {kind, enabled, action}, connectionId));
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
      const {enabled} = automation[kind];
      const media = kind === 'media';
      const unavailable = !media && chat.status?.searchAvailable === false;
      const help = [
        media ? t('Bilder und Vorlagen nutzen deinen ChatGPT-Zugang. Sprachaufnahmen mit Sprechregie laufen kostenpflichtig über deinen OpenAI-API-Key, ohne Tafelraum-Budgetgrenze.')
          : t('Der Assistent kann ohne Rückfrage über deinen ChatGPT-Plan suchen. Die Suchfragen können Angaben aus dem Gespräch enthalten.'),
        t('Gilt für alle Gespräche bis zum Ausschalten, Trennen oder Neustart. Ohne Freigabe fragt der Assistent einzeln nach.'),
        t('Anfragen können personenbezogene Angaben aus Auftrag, Anhängen, Archiv und früheren Beiträgen enthalten. Nur für freigegebene Inhalte aktivieren.'),
      ].join(' ');
      return <div key={kind} data-grant={kind}>
        <AgentRightRow label={media ? t('Bilder und Sprache automatisch') : t('Websuche automatisch')}
          help={help} checked={enabled} disabled={unavailable || !!waiting || (!enabled && chat.busy)}
          onChange={event => void change(event, kind, !enabled)}>
          {unavailable ? <span>{t('Websuche derzeit nicht verfügbar')}</span>
            : waiting === kind ? <span role="status">{t('Warte auf Bestätigung…')}</span>
              : media ? <span>{t('ChatGPT · Sprache per API')}</span> : null}
        </AgentRightRow>
        {media && automation.media.needsDecision && <p role="status">
          {t('Medien pausiert. Prüfe den letzten Versand und schalte die Freigabe bei Bedarf erneut ein.')}
        </p>}
      </div>;
    })}
    {error && <p role="alert">{error}</p>}
  </section>;
}
