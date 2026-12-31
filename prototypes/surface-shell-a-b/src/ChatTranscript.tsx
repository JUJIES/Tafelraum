import {useLayoutEffect, useRef, useState} from 'react';
import {ExternalLink} from 'lucide-react';
import {transcriptName, youtubeLink} from '../youtube-link.mjs';
import {openExternalWebUrl} from './canvas/external-link';
import {t} from './i18n';

function video(value: string) {
  try { return youtubeLink(value); } catch { return undefined; }
}

export function draftVideo(text: string) {
  const links = new Set((text.match(/https?:\/\/[^\s<>]+/gi) ?? [])
    .map(value => video(value.replace(/[.,;:!?)\]]+$/, ''))?.url).filter(Boolean));
  return links.size === 1 ? [...links][0] : undefined;
}

export function ChatTranscript({url, initial, attach, close, error}: {
  url?: string; initial: string; error?: string; attach(file: File): Promise<boolean | undefined>; close(): void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const submitting = useRef(false);
  const [pending, setPending] = useState(false);
  const [link, setLink] = useState(url ?? '');
  const [text, setText] = useState(initial);
  const [failed, setFailed] = useState(false);
  const source = video(link);
  const invalid = !!link.trim() && !source;
  const content = (source ? 'YouTube: ' + source.url + '\n' : '') + text.trim();
  const tooLarge = content.length > 3 * 1024 * 1024 || new Blob([content]).size > 3 * 1024 * 1024;
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return <dialog ref={ref} className="interactive-reset-dialog chat-transcript" aria-labelledby="transcript-title"
    onKeyDown={event => event.stopPropagation()} onCancel={event => {
      if (submitting.current) event.preventDefault();
      else close();
    }}>
    <form onSubmit={async event => {
      event.preventDefault();
      if (submitting.current || invalid || tooLarge || !text.trim()) return;
      submitting.current = true;
      setPending(true);
      try {
        const file = new File([content], source ? transcriptName(source.videoId) : 'Transkript.txt', {type:'text/plain'});
        if (await attach(file) && ref.current?.open) close();
      } finally {
        submitting.current = false;
        setPending(false);
      }
    }}>
      <h2 id="transcript-title">{t('Transkript einfügen')}</h2>
      <label>{t('YouTube-Link (optional)')}
        <input type="url" value={link} readOnly={pending} placeholder="https://youtu.be/…" aria-invalid={invalid}
          onChange={event => {setLink(event.target.value); setFailed(false);}}/>
      </label>
      {invalid && <span role="alert">{t('Bitte einen gültigen YouTube-Link einfügen.')}</span>}
      {source && <button className="action-button" type="button" onClick={() =>
        void openExternalWebUrl(source.url).catch(() => setFailed(true))}>
        <ExternalLink size={16}/>{t('Auf YouTube öffnen')}</button>}
      {failed && <span role="alert">{t('Link konnte nicht geöffnet werden.')}</span>}
      <label>{t('Transkript mit oder ohne Zeitangaben')}
        <textarea value={text} readOnly={pending} autoFocus rows={7} onChange={event => setText(event.target.value)}
          placeholder={t('Bei YouTube unter „Transkript anzeigen“ den verfügbaren Text kopieren und hier einfügen.')}/>
      </label>
      {error && <span role="alert">{t(error)}</span>}
      {tooLarge && <span role="alert">{t('Anhänge dürfen jeweils höchstens 3 MB groß sein.')}</span>}
      <div className="interactive-reset-dialog__actions">
        <button type="button" disabled={pending} onClick={close}>{t('Abbrechen')}</button>
        <button type="submit" className="is-primary" disabled={pending || invalid || tooLarge || !text.trim()}>{t('Anhängen')}</button>
      </div>
    </form>
  </dialog>;
}
