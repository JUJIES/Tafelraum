import {useEffect, useRef, useState, type RefObject} from 'react';
import {Mic} from 'lucide-react';
import {t, useUiLocale} from './i18n';

export function ChatDictation({input, disabled, preview}: {preview?: boolean; input: RefObject<HTMLTextAreaElement | null>; disabled: boolean}) {
  useUiLocale();
  const [available, setAvailable] = useState(false);
  const [failed, setFailed] = useState(false);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const readAvailability = () => setAvailable(document.documentElement.hasAttribute('data-native-chat-dictation'));
    const showFailure = (event: Event) => {
      if (event.target === button.current) setFailed(true);
    };
    const clearFailure = () => setFailed(false);
    readAvailability();
    document.addEventListener('tafelraum:native-chat-dictation-ready', readAvailability);
    document.addEventListener('tafelraum:native-chat-dictation-failed', showFailure);
    document.addEventListener('focusin', clearFailure);
    document.addEventListener('input', clearFailure);
    return () => {
      document.removeEventListener('tafelraum:native-chat-dictation-ready', readAvailability);
      document.removeEventListener('tafelraum:native-chat-dictation-failed', showFailure);
      document.removeEventListener('focusin', clearFailure);
      document.removeEventListener('input', clearFailure);
    };
  }, []);

  if (!available && !preview) return null;
  const label = t('Diktieren');
  return <>
    <button ref={button} className="action-button icon-only chat-dictation" type="button" disabled={preview || disabled}
      onMouseDown={event => {
        if (event.button === 0) event.preventDefault();
      }}
      aria-label={label} title={label} onClick={event => {
        if (!event.nativeEvent.isTrusted) return;
        setFailed(false);
        input.current?.focus({preventScroll: true});
      }}>
      <Mic size={20} aria-hidden="true"/>
    </button>
    {failed && <small className="lesson-chat-error" role="status">
      {t('Diktat konnte nicht gestartet werden. Verwende den macOS-Diktierkurzbefehl.')}
    </small>}
  </>;
}
