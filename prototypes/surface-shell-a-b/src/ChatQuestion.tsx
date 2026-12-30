import {useLayoutEffect, useMemo, useState, type MouseEvent} from 'react';
import {t} from './i18n';
import type {ChatRequest} from './lesson-chat-client';
import {withTeacherAiAction} from './teacher-ai-action';

// The card unmounts while reading another conversation. Keep text and the
// submission lock with the request, but never retain approval choices.
export function useQuestionReply(requestKey: string) {
  const answers = useMemo(() => new Map<string, string>(), [requestKey]);
  const [attempt, setAttempt] = useState<{error?: string}>();
  useLayoutEffect(() => setAttempt(undefined), [requestKey]);
  const submitted = !!attempt && !attempt.error;
  async function submit(send: () => Promise<void>, fallback?: string) {
    if (submitted) return;
    const pending = {};
    setAttempt(pending);
    try { await send(); }
    catch (error) {
      setAttempt(current => current === pending ? {error: fallback || (error as Error).message} : current);
    }
  }
  return {answers, submitted, error: attempt?.error, submit};
}

export function TurnQuestion({request, turnId, reply, stopping, isCurrent, onAnswer}: {
  reply: ReturnType<typeof useQuestionReply>;
  request: ChatRequest; turnId: string; stopping: boolean; isCurrent(): boolean; onAnswer(value: object | boolean): Promise<void>;
}) {
  const {answers, submitted, submit} = reply;
  const [remember, setRemember] = useState(false);
  const [password, setPassword] = useState(false);
  const [navigation, setNavigation] = useState(false);
  async function answer(value: object | boolean) {
    if (!stopping) await submit(() => onAnswer(value));
  }
  if (request.kind === 'approval' && (request.search || request.media)) {
    const {media, search} = request;
    const protocol = search ? 'search-v1' : media?.kind === 'image' ? 'image-v1' : 'media-v1';
    async function send(event: MouseEvent<HTMLButtonElement>) {
      if (!event.isTrusted || stopping) return;
      await submit(() => withTeacherAiAction(event.nativeEvent, {
        protocol, scope: JSON.stringify([protocol, turnId, search ?? media]),
        current: isCurrent,
      }, id => onAnswer(search ? {searchAction: id} : {mediaAction: id})), search
        ? 'Die Suchfreigabe konnte nicht bestätigt werden.'
        : 'Die Medienfreigabe konnte nicht bestätigt werden.');
    }
    return <fieldset className="lesson-chat-request lesson-chat-media-request" disabled={submitted || stopping}>
      <legend>{t(request.text)}</legend>
      {search ? <div className="lesson-chat-media-text" tabIndex={0} role="region" aria-label={t('Suchfrage für OpenAI')}>
        <p dir="auto">{search.query}</p>
      </div> : media && <>
        <p>{media.kind === 'image' ? media.background === 'transparent'
          ? t('1 Bild · {0} px · transparenter Hintergrund', media.size.replace('x', ' × '))
          : t('1 Bild · {0} px', media.size.replace('x', ' × '))
          : media.segments.some(part => typeof part !== 'string') ? t('{0} Sprachabschnitte', media.segments.length)
          : media.segments.length === 1 ? t('1 Sprachabschnitt · Stimme {0}', media.voice)
            : t('{0} Sprachabschnitte · Stimme {1}', media.segments.length, media.voice)}</p>
        <p>{media.kind === 'image' ? t('Die Bildgenerierung nutzt deinen ChatGPT-Zugang.')
          : t('OpenAI kann diese Anfrage über deinen API-Key berechnen.')}</p>
        {media.kind === 'speech' && media.dialogue && <p>{media.dialogueContext === 'text'
          ? t('Für jede weitere Stimme wird der vorherige Dialogtext mitgesendet.')
          : t('Im Dialog erhält jede Stimme die vorherige Antwort der anderen Stimme als Ton. Das kann zusätzliche Kosten verursachen.')}</p>}
        {(media.previousUncertain || !!media.previousUncertainCents) && <p>
          {t('Der Anbieter kann frühere Versuche zusätzlich berechnet haben.')}
        </p>}
        <div className="lesson-chat-media-text" tabIndex={0} role="region" aria-label={t('Text für OpenAI')}>
          {media.kind === 'image' ? <>
            {media.references?.map(({path}, index) => <p key={index}>{t('Bildvorlage: {0}', path)}</p>)}
            <p dir="auto">{media.prompt}</p>
          </> : <ol>{media.segments.map((part, index) => {
            const line = typeof part === 'string' ? {text: part} : part;
            const direction = line.direction ?? media.direction;
            return <li key={index}>
              <strong>{line.voice ?? media.voice}</strong>
              {direction && <p dir="auto">{t('Sprechregie: {0}', direction)}</p>}
              <p dir="auto">{line.text}</p>
            </li>;
          })}</ol>}
        </div>
      </>}
      <div className="lesson-chat-approval-actions">
        <button className="action-button" type="button" onClick={() => void answer(false)}>{t('Ablehnen')}</button>
        <button className="action-button" type="button" onClick={event => void send(event)}>{t('Einmal an OpenAI senden')}</button>
      </div>
    </fieldset>;
  }
  if (request.kind === 'approval' && request.website) {
    const site = request.website;
    if (site.kind === 'verify' || site.kind === 'verifyDownload') {
      return <fieldset className="lesson-chat-request lesson-chat-website" disabled={submitted || stopping}>
        <legend>{t('Sicherheitsprüfung im Browser')}</legend>
        <bdi dir="ltr">{site.origin}</bdi>
        <p>{site.kind === 'verifyDownload' ? t('Erledige die Prüfung im selben Tab. Mit „Fortfahren“ übernimmt der Assistent wieder und kann eine heruntergeladene Datei verwenden.') : t('Übernimm kurz die Prüfung im Browser. Mit „Fortfahren“ gibst du den Tab an den Assistenten zurück.')}</p>
        <div className="lesson-chat-approval-actions">
          <button className="action-button" type="button" onClick={() => void answer(false)}>{t('Abbrechen')}</button>
          <button className="action-button" type="button" onClick={() => void answer(true)}>{t('Fortfahren')}</button>
        </div>
      </fieldset>;
    }
    const opening = site.kind === 'open';
    return <fieldset className="lesson-chat-request lesson-chat-website" disabled={submitted || stopping}>
      <legend>{opening ? t('Website öffnen') : t('Auf der Website anmelden')}</legend>
      <bdi dir="ltr">{site.address ?? site.origin}</bdi>
      <p>{opening ? t('Sichtbare Inhalte gehen an ChatGPT. Gespeicherte Zugänge können dich automatisch anmelden.')
        : t('Melde dich im Browser an. Erst fortfahren, wenn die Anmeldung abgeschlossen ist.')}</p>
      {site.navigation && <label><input type="checkbox" checked={navigation} onChange={event => setNavigation(event.target.checked)}/>
        {site.research ? t('Für diesen Auftrag Links, Suche, Filter und das Schließen von Hinweisen auf dieser Website erlauben') : t('Links dieser Website für diesen Auftrag freigeben')}</label>}
      {site.remember && <label><input type="checkbox" checked={remember} onChange={event => setRemember(event.target.checked)}/>
        {t('Angemeldet bleiben')}</label>}
      {site.password && <label><input type="checkbox" checked={password} onChange={event => setPassword(event.target.checked)}/>
        {t('Passwort im macOS-Schlüsselbund speichern')}</label>}
      {password && <p>{t('Der sichere macOS-Dialog öffnet sich nach dem Fortfahren.')}</p>}
      <div className="lesson-chat-approval-actions">
        <button className="action-button" type="button" onClick={() => void answer(false)}>{t('Ablehnen')}</button>
        <button className="action-button" type="button" onClick={() => void answer({approved:true, remember, password, navigation})}>
          {opening ? t('Öffnen') : t('Fortfahren')}</button>
      </div>
    </fieldset>;
  }
  if (request.kind === 'approval') return <fieldset className="lesson-chat-request" disabled={submitted || stopping}>
    <legend>{request.text}</legend>
    <div className="lesson-chat-approval-actions">
      <button className="action-button" type="button" onClick={() => void answer(false)}>{t('Ablehnen')}</button>
      <button className="action-button" type="button" onClick={() => void answer(true)}>{t('Zustimmen')}</button>
    </div>
  </fieldset>;
  return <QuestionForm request={request} answers={answers} disabled={submitted || stopping} answer={answer}/>;
}

function QuestionForm({request, answers, disabled, answer}: {
  request: Extract<ChatRequest, {kind: 'questions'}>; answers: Map<string, string>;
  disabled: boolean; answer(value: object): Promise<void>;
}) {
  return <form className="lesson-chat-request" onSubmit={event => {
    event.preventDefault();
    void answer(Object.fromEntries(new FormData(event.currentTarget)));
  }}>
    <fieldset disabled={disabled}>
      {request.questions.map((question, index) => <label key={question.id}>
        {question.question}
        {question.options?.length && !question.isOther ? <select name={question.id} required
          defaultValue={answers.get(question.id) ?? ''} onChange={event => answers.set(question.id, event.currentTarget.value)}>
          <option value="" disabled>{t('Antwort wählen')}</option>
          {question.options.map(option => <option key={option.label} value={option.label}>{option.label} · {option.description}</option>)}
        </select> : <>
          <input name={question.id} required maxLength={2000} list={'lesson-chat-question-' + index}
            defaultValue={answers.get(question.id) ?? ''} onChange={event => answers.set(question.id, event.currentTarget.value)}/>
          <datalist id={'lesson-chat-question-' + index}>
            {question.options?.map(option => <option key={option.label} value={option.label}>{option.description}</option>)}
          </datalist>
        </>}
      </label>)}
      <div className="lesson-chat-approval-actions">
        <button type="submit" className="action-button">{t('Antwort senden')}</button>
      </div>
    </fieldset>
  </form>;
}
