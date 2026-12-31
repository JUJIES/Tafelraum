import {AgentRightsEntry, chatRecipient} from './AgentRightsDialog';
import {ChevronDown, ChevronRight, Globe, RefreshCw, Smartphone, Trash2} from 'lucide-react';
import QRCode from 'qrcode';
import {useEffect, useLayoutEffect, useRef, useState} from 'react';
import {chatAction, lessonChatMode, useLessonChat, type LessonChat} from './lesson-chat-client';
import {t, uiLanguageTag, useUiLocale} from './i18n';
import {openExternalWebUrl} from './canvas/external-link';

function DeviceLoginQr({url}: {url: string}) {
  const [image, setImage] = useState('');
  useEffect(() => {
    let active = true;
    // Keep the manual link available if local rendering fails.
    void QRCode.toDataURL(url, {scale: 10, margin: 4, errorCorrectionLevel: 'M'})
      .then(data => { if (active) setImage(data); }).catch(() => {});
    return () => { active = false; };
  }, [url]);
  return image ? <img src={image} alt={t('QR-Code zur Geräteanmeldung bei OpenAI')}/> : null;
}

export function LessonChatSettings({chat, onAgentRights}: {
  chat: LessonChat; onAgentRights?(trigger: HTMLButtonElement): void;
}) {
  const locale = useUiLocale();
  const privacyUrl = 'https://github.com/JUJIES/Tafelraum/blob/main/docs/' + (locale === 'de' ? 'CHATGPT.de.md' : 'CHATGPT.md');
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  const [choosing, setChoosing] = useState(false);
  const fixture = lessonChatMode === 'fixture';
  const personal = lessonChatMode === 'personal';
  const phase = chat.status?.phase;
  const pending = phase === 'authorizing';
  const canChoose = personal && !chat.connected && !chat.status?.canDisconnect;
  const showDialog = personal && (pending || (choosing && canChoose && phase !== 'unavailable'));
  useLayoutEffect(() => {
    const element = dialog.current;
    if (showDialog && !element?.open) element?.showModal();
    if (!showDialog) element?.close();
    if (pending || !showDialog) setChoosing(false);
  }, [showDialog, pending]);
  if (!lessonChatMode) return null;
  const device = pending ? chat.status?.device : undefined;
  const status = fixture ? t('Testmodell · Mit synthetischem Archiv verbunden')
    : phase === 'disconnecting' || (working && chat.connected) ? t('Verbindung wird getrennt …')
    : chat.connected ? chatRecipient(chat)
    : phase === 'verifying' ? t('ChatGPT-Plan wird geprüft …')
    : phase === 'authorizing' ? t('Warte auf Zustimmung …')
    : phase === 'unavailable' ? t('Der Assistent ist gerade nicht erreichbar.')
    : chat.status?.detail ? t(chat.status.detail) : '';
  const blocked = lessonChatMode === 'practice' || working || !phase || phase === 'unavailable' || (chat.busy && !chat.connected)
    || phase === 'verifying' || phase === 'disconnecting';
  const actionLabel = chat.connected ? t('ChatGPT trennen') : t('ChatGPT verbinden');

  async function change(action: 'connect' | 'device' | 'cancel' | 'disconnect') {
    setWorking(true);
    setError('');
    try {
      if (action === 'cancel') {
        await chatAction('login-cancel', {attemptId: chat.status?.attemptId});
      } else if (action === 'disconnect') {
        if (chat.status?.memoryConfigured && !window.confirm(t('ChatGPT trennen und die lokalen Codex-Erinnerungen löschen? Deine Gespräche bleiben erhalten.'))) return;
        await chatAction('logout', {}, chat.connected ? chat.connectionId : undefined);
      } else {
        if (personal && phase === 'disabled') await chatAction('enable');
        const {authorizationUrl} = await chatAction<{authorizationUrl?: string}>('login',
          action === 'device' ? {type: 'chatgptDeviceCode'} : {});
        if (!authorizationUrl) return;
        if ('__TAURI_INTERNALS__' in window) await openExternalWebUrl(authorizationUrl);
        else location.assign(authorizationUrl);
      }
    } catch (reason) { setError((reason as Error).message); }
    finally { setWorking(false); chat.refresh(); }
  }

  function openLoginLink(event: React.MouseEvent<HTMLAnchorElement>) {
    if (!('__TAURI_INTERNALS__' in window)) return;
    event.preventDefault();
    void openExternalWebUrl(event.currentTarget.href).catch(reason => setError(reason.message));
  }

  function cancel() {
    if (working) return;
    if (pending && chat.status?.attemptId) void change('cancel');
    else if (!pending) setChoosing(false);
  }

  return <div className="lesson-chat-settings">
    <button className="settings-option lesson-chat-account" type="button" role="switch"
      aria-checked={chat.connected} aria-label={actionLabel} aria-describedby={status ? 'chat-account-status' : undefined}
      title={actionLabel} disabled={fixture || blocked || pending} aria-haspopup={canChoose ? 'dialog' : undefined}
      onClick={() => {
        if (canChoose) { setError(''); setChoosing(true); }
        else void change(chat.connected ? 'disconnect' : 'connect');
      }}>
      <span>ChatGPT{status && <small id="chat-account-status" role="status">{status}</small>}</span>
      <span className="settings-option-switch" aria-hidden="true"><span/></span>
    </button>
    {personal && chat.connected && chat.connectionId && !working &&
      <ChatQuota key={'quota-' + chat.connectionId} connectionId={chat.connectionId} revision={chat.status?.quotaRevision}/>}
    {personal && <dialog ref={dialog} className="lesson-chat-access chat-login" aria-labelledby="chat-login-title"
      aria-describedby={!pending && phase !== 'verifying' ? 'chat-login-privacy' : undefined}
      onKeyDown={event => event.stopPropagation()} onCancel={event => { event.preventDefault(); cancel(); }}>
      <h2 id="chat-login-title">{t('Mit ChatGPT verbinden')}</h2>
      {device ? <div className="lesson-chat-device" role="status">
        <DeviceLoginQr key={device.verificationUrl} url={device.verificationUrl}/>
        <span>{t('Scanne den QR-Code oder öffne den Link. Gib dort den Gerätecode ein.')}</span>
        <a href={device.verificationUrl} target="_blank" rel="noopener noreferrer" onClick={openLoginLink}>{device.verificationUrl}</a>
        <code>{device.userCode}</code>
        <small>{t('Teile den Code mit niemandem.')}</small>
      </div> : pending || phase === 'verifying' ? <p role="status">{status}</p> :
        <div className="chat-login-options">
          <button type="button" disabled={blocked} onClick={() => void change('connect')}>
            <Globe size={32} aria-hidden="true"/>
            <strong>{t('Im Browser anmelden')}</strong>
            <small>{t('Auf diesem Mac fortfahren')}</small>
          </button>
          <button type="button" disabled={blocked} onClick={() => void change('device')}>
            <Smartphone size={32} aria-hidden="true"/>
            <strong>{t('Mit Gerätecode anmelden')}</strong>
            <small>{t('Auf einem anderen Gerät bestätigen')}</small>
          </button>
          <div className="chat-login-notice">
            <p id="chat-login-privacy">
              <strong>{t('Tafelraum ruft deine privaten ChatGPT‑Chats und Erinnerungen nicht ab.')}</strong>{' '}
              {t('Wenn du den Assistenten nutzt, können Nachrichten, Dateien und Unterrichtsinhalte an OpenAI gehen.')}
            </p>
            <a href={privacyUrl} target="_blank" rel="noopener noreferrer" onClick={openLoginLink}>
              <span aria-hidden="true">🔎</span><span>{t('Mehr zum Datenschutz')}</span>
            </a>
          </div>
        </div>}
      {error && <p className="lesson-chat-error" role="alert">{t(error)}</p>}
      <button className="chat-login-cancel" type="button" disabled={working || (pending && !chat.status?.attemptId)}
        onClick={cancel}>{pending ? t('Anmeldung abbrechen') : t('Abbrechen')}</button>
    </dialog>}
    {!personal && pending && chat.status?.attemptId && <button className="settings-option" disabled={working}
      onClick={cancel}>{t('Anmeldung abbrechen')}</button>}
    {!chat.connected && !fixture && chat.status?.canDisconnect && <button className="settings-option"
      type="button" disabled={blocked} onClick={() => void change('disconnect')}>{t('ChatGPT trennen')}</button>}
    {!showDialog && error && t(error) !== status && <p className="lesson-chat-error" role="alert">{t(error)}</p>}
    {chat.connected && onAgentRights && (personal || chat.collection !== undefined) &&
      <AgentRightsEntry chat={chat} settings onOpen={onAgentRights}/>}
    {chat.connected && personal && chat.connectionId &&
      <WebsiteAccess key={chat.connectionId} connectionId={chat.connectionId} busy={chat.busy}/>}
  </div>;
}

export function LessonChatLabSettings() {
  const chat = useLessonChat('');
  return <main className="lesson-chat-lab-settings">
    <h1>{t('Einstellungen')}</h1>
    <LessonChatSettings chat={chat}/>
  </main>;
}

type QuotaWindow = {remaining: number; minutes: number | null; reset: number | null};

function quotaLabel(minutes: number | null) {
  if (!minutes) return t('Limit');
  if (minutes === 10080) return t('Woche');
  if (minutes > 1440 && minutes % 1440 === 0) return t('{0} Tage', minutes / 1440);
  if (minutes % 60 === 0) return t('{0} Std.', minutes / 60);
  return t('{0} Min.', minutes);
}

function ChatQuota({connectionId, revision}: {connectionId: string; revision?: number}) {
  useUiLocale();
  const [expanded, setExpanded] = useState(false);
  const [windows, setWindows] = useState<QuotaWindow[]>();
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    let timer: number | undefined;
    setWindows(undefined);
    void chatAction<{windows: QuotaWindow[]}>('quota', {}, connectionId, controller.signal).then(result => {
      if (controller.signal.aborted) return;
      const now = Date.now();
      const available = result.windows.filter(w => !w.reset || w.reset > now);
      setWindows(available);
      const reset = Math.min(...available.map(w => w.reset ?? Infinity));
      if (Number.isFinite(reset)) {
        timer = window.setTimeout(() => setRefresh(n => n + 1), Math.min(reset - now + 1000, 2147483647));
      }
    }).catch(() => { if (!controller.signal.aborted) setWindows([]); });
    return () => { controller.abort(); clearTimeout(timer); };
  }, [connectionId, revision, refresh]);

  const label = t('Codex-Kontingent aktualisieren');
  const locale = uiLanguageTag();
  const resets = windows?.filter(w => w.reset !== null);
  return <div className="chat-quota">
    <button className="settings-option quota-summary" type="button" aria-expanded={expanded}
      onClick={() => setExpanded(open => !open)}>
      <span role="status">
        <span className="quota-label">{t('Codex · verbleibend')}</span>
        {!windows ? <span>{t('Wird geladen …')}</span> : !windows.length ? <span>{t('Derzeit nicht verfügbar')}</span>
          : windows.map(({minutes, remaining}, index) =>
            <span className="quota-row" key={index} data-level={remaining < 10 ? 'danger' : remaining <= 30 ? 'warning' : 'success'}>
              <span>{quotaLabel(minutes)}</span>
              <span className="quota-track" aria-hidden="true"><span style={{width: remaining + '%'}}/></span>
              <strong>{(remaining / 100).toLocaleString(locale, {style: 'percent', maximumFractionDigits: 1})}</strong>
            </span>)}
      </span>
      {expanded ? <ChevronDown size={20} aria-hidden="true"/> : <ChevronRight size={20} aria-hidden="true"/>}
    </button>
    {expanded && <div className="quota-details">
      {!!resets?.length && <div className="quota-times">
        <strong>{t('Erneuerung')}</strong>
        {resets.map(({minutes, reset}, index) => <div key={index}>
          <span>{quotaLabel(minutes)}</span>
          <time>{new Date(reset!).toLocaleString(locale, {dateStyle: 'medium', timeStyle: 'short'})}</time>
        </div>)}
      </div>}
      <button className="settings-option" type="button" disabled={!windows} aria-label={label} title={label}
        onClick={() => setRefresh(n => n + 1)}>{t('Aktualisieren')}<RefreshCw size={17} aria-hidden="true"/></button>
    </div>}
  </div>;
}

function WebsiteAccess({connectionId, busy}: {connectionId: string; busy: boolean}) {
  const [origins, setOrigins] = useState<string[]>();
  const [working, setWorking] = useState(false);
  const [confirm, setConfirm] = useState('');
  const [failed, setFailed] = useState(false);

  async function load(forget?: string) {
    setFailed(false);
    setWorking(true);
    try {
      const result = await chatAction<{origins: string[]}>('website-access', {forget}, connectionId);
      setOrigins(result.origins);
      setConfirm('');
    } catch { setFailed(true); }
    finally { setWorking(false); }
  }
  return <>
    <button className="settings-option" type="button" aria-expanded={Boolean(origins)} disabled={working || busy}
      onClick={() => {setConfirm(''); setFailed(false); if (origins) setOrigins(undefined); else void load();}}>
      <span>{t('Website-Zugänge')}</span>{origins ? <ChevronDown size={20}/> : <ChevronRight size={20}/>}
    </button>
    {origins && <div className="lesson-chat-websites">
      {!origins.length && <p>{t('Keine Website-Zugänge gespeichert.')}</p>}
      {origins.map(origin => <div key={origin}>
        <button type="button" className="settings-option" disabled={working || busy}
          aria-label={t('Zugang entfernen') + ' · ' + origin} onClick={() => setConfirm(origin)}>
          <bdi dir="ltr">{origin.slice(8)}</bdi><Trash2 size={16} aria-hidden="true"/>
        </button>
        {confirm === origin && <>
          <p>{t('Gespeicherte Sitzung und Passwort für diese Website auf diesem Mac entfernen?')}</p>
          <div className="lesson-chat-approval-actions">
            <button type="button" className="dialog-action" onClick={() => setConfirm('')}>{t('Abbrechen')}</button>
            <button type="button" className="dialog-action is-danger" disabled={working || busy} onClick={() => void load(origin)}>{t('Entfernen')}</button>
          </div>
        </>}
      </div>)}
    </div>}
    {failed && <p className="lesson-chat-error" role="alert">{t('Website-Zugänge sind gerade nicht verfügbar.')}</p>}
  </>;
}
