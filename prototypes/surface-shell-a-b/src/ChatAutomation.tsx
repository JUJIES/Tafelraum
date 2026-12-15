import {useEffect, useRef, useState, type MouseEvent} from 'react';
import {AgentRightRow} from './AgentRightRow';
import {chatAction, type LessonChat} from './lesson-chat-client';
import {withTeacherAiAction} from './teacher-ai-action';
import {t} from './i18n';
import './chat-results.css';

type Kind = 'media' | 'search';
export type AutomationState = {
  search: {enabled: boolean};
  media: {enabled: boolean; needsDecision: boolean; imageOnly?: boolean};
};

export function ChatAutomation({chat}: {chat: LessonChat}) {
  const focus = useRef<{kind: Kind; enabled: boolean; imageOnly: boolean} | null>(null);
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
      '[data-grant="' + (target.imageOnly ? 'image' : target.kind) + '"] [role="switch"]')?.focus();
  }, [automation, waiting]);
  if (!connectionId || !automation) return null;
  async function change(event: MouseEvent, kind: Kind, enabled: boolean, imageOnly = false) {
    if (!connectionId || !event.isTrusted) return;
    focus.current = {kind, enabled, imageOnly};
    setError('');
    if (enabled) setWaiting(kind);
    try {
      if (enabled) {
        const protocol = imageOnly ? 'image-v1' : kind === 'media' ? 'media-v1' : 'search-v1';
        await withTeacherAiAction(event.nativeEvent, {
          protocol, scope: JSON.stringify([protocol, kind === 'search' ? 'research-v3' : 'automation-v2', connectionId]),
          current: () => chat.isCurrent(chat.conversation?.id, connectionId),
        }, action => chatAction('automation', {kind: imageOnly ? 'image' : kind, enabled, action}, connectionId));
      } else await chatAction('automation', {kind, enabled}, connectionId);
      chat.setManualRights(true);
    } catch { focus.current = null; setError(t('Freigabe nicht bestätigt. Bitte prüfe den aktuellen Stand.')); }
    finally {
      if (enabled) setWaiting(undefined);
      chat.refresh();
    }
  }
  return <section ref={section} className="chat-automation">
    {(['search', 'media', 'image'] as const).map(option => {
      const imageOnly = option === 'image';
      const kind = imageOnly ? 'media' : option;
      const {enabled} = automation[kind];
      const media = kind === 'media';
      if (media && enabled && Boolean(automation.media.imageOnly) !== imageOnly) return null;
      const unavailable = !media && chat.status?.searchAvailable === false;
      const help = [
        imageOnly ? t('Nur Bilder und Vorlagen über ChatGPT. Sprachaufnahmen brauchen weiterhin eine eigene Freigabe.')
          : media ? t('Bilder und Vorlagen nutzen deinen ChatGPT-Zugang. Sprachaufnahmen mit Sprechregie laufen kostenpflichtig über deinen OpenAI-API-Key, ohne Tafelraum-Budgetgrenze.')
          : t('Der Assistent darf ohne Rückfrage über ChatGPT suchen, öffentliche Websites bedienen und PDFs und Bilder vorübergehend herunterladen. Seiteninhalte können an ChatGPT gehen. Gespeicherte Website-Zugänge bleiben separat.'),
        t('Gilt für alle Gespräche bis zum Ausschalten, Trennen oder Neustart. Ohne Freigabe fragt der Assistent einzeln nach.'),
        t('Anfragen können personenbezogene Angaben aus Auftrag, Anhängen, Archiv und früheren Beiträgen enthalten. Nur für freigegebene Inhalte aktivieren.'),
      ].join(' ');
      return <div key={option} data-grant={option}>
        <AgentRightRow label={imageOnly ? t('Nur Bilder automatisch') : media ? t('Bilder und Sprache automatisch') : t('Websuche automatisch')}
          help={help} checked={enabled} disabled={unavailable || !!waiting || (!enabled && chat.busy)}
          onChange={event => void change(event, kind, !enabled, imageOnly)}>
          {unavailable ? <span>{t('Websuche derzeit nicht verfügbar')}</span>
            : waiting === kind ? <span role="status">{t('Warte auf Bestätigung…')}</span>
              : imageOnly ? <span>{t('ChatGPT · ohne API-Key')}</span> : media ? <span>{t('ChatGPT · Sprache per API')}</span> : null}
        </AgentRightRow>
        {media && automation.media.needsDecision && <p role="status">
          {t('Medien pausiert. Prüfe den letzten Versand und schalte die Freigabe bei Bedarf erneut ein.')}
        </p>}
      </div>;
    })}
    {error && <p role="alert">{error}</p>}
  </section>;
}
