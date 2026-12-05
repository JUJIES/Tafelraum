import {invoke} from '@tauri-apps/api/core';
import {KeyRound} from 'lucide-react';
import {useRef, useState} from 'react';
import {t, useUiLocale} from './i18n';
import {aiWindow} from './teacher-ai-action';

// The native dialog owns status, secure input, replacement and removal.
// Even a stale webview never contains a credential or a destination for it.
export function AiConnectionSettings(){
  useUiLocale();
  const pending=useRef(false);
  const [unavailable,setUnavailable]=useState(false);
  async function open(event:Event){
    if(pending.current||!event.isTrusted||!navigator.userActivation?.isActive||
      !document.hasFocus()||aiWindow()!=='main')return;
    pending.current=true;
    setUnavailable(false);
    try { await invoke<void>('manage_ai_connection'); }
    catch { setUnavailable(true); }
    finally { pending.current=false; }
  }
  return <>
    <button className="settings-option" type="button" aria-haspopup="dialog" onClick={e=>void open(e.nativeEvent)}>
      <span>{t("KI-Anschluss")}</span><KeyRound size={21} aria-hidden="true"/>
    </button>
    {unavailable&&<div role="alert">{t("Der Anschluss ist nicht erreichbar.")}</div>}
  </>;
}
