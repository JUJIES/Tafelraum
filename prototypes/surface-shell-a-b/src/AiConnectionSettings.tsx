import { t, useUiLocale } from './i18n';
import {KeyRound, X} from 'lucide-react';
import {useEffect, useRef, useState} from 'react';
import {teacherRequest} from './teacher-ai-action';

export function AiConnectionSettings(){
  useUiLocale();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const pending = useRef<AbortController|null>(null);
  const [configured,setConfigured] = useState<boolean|null>(null);
  const [entered,setEntered] = useState(false);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState(false);
  useEffect(()=>()=>pending.current?.abort(),[]);
  function reset(){
    if(input.current) input.current.value='';
    setEntered(false);
  }
  function close(){
    pending.current?.abort();
    pending.current=null;
    setBusy(false);
    reset();
    dialog.current?.close();
  }
  async function action(event:Event, method:'GET'|'PUT'|'DELETE'){
    if(pending.current || !event.isTrusted) return;
    const controller = new AbortController();
    pending.current=controller;
    const body = method==='PUT' ? JSON.stringify({key:input.current?.value.trim()}) : undefined;
    reset();
    setBusy(true);
    setError(false);
    try{
      const response = await teacherRequest(event,{method,url:'/api/settings/sentence-check',body,
        signal:AbortSignal.any([controller.signal,AbortSignal.timeout(20000)])});
      const data = await response.json();
      if(!response.ok || data.supported!==true || typeof data.configured!=='boolean') throw Error();
      if(!controller.signal.aborted) setConfigured(data.configured);
    }catch{
      if(!controller.signal.aborted) setError(true);
    }finally{
      if(pending.current===controller){pending.current=null;setBusy(false);}
    }
  }
  return <>
    <button className="settings-option" type="button" aria-haspopup="dialog" onClick={e=>{
      setConfigured(null);dialog.current?.showModal();void action(e.nativeEvent,'GET');
    }}><span>{t("KI-Anschluss")}</span><KeyRound size={21} aria-hidden="true"/></button>
    <dialog className="shortcut-help sentence-key-dialog" ref={dialog} aria-labelledby="sentence-key-title"
      onCancel={e=>{e.preventDefault();close();}} onKeyDown={e=>e.stopPropagation()}>
      <header><h2 id="sentence-key-title">{t("KI-Anschluss")}</h2>
        <button className="action-button icon-only" type="button" aria-label={t("KI-Anschluss schließen")} onClick={close}><X size={22}/></button>
      </header>
      <div className="sentence-key-form">
        <div role="status">{busy?t("Wird geprüft …"):configured===null?'':configured?t("Hinterlegt"):t("Nicht hinterlegt")}</div>
        <label htmlFor="sentence-api-key">{t("OpenAI-API-Key")}</label>
        <input ref={input} id="sentence-api-key" type="password" autoComplete="off" spellCheck={false} maxLength={512}
          onChange={e=>setEntered(Boolean(e.target.value.trim()))} disabled={busy||configured===null}
          placeholder={configured?t("Neuen Key eingeben"):'sk-…'}/>
        <p>{t("Im macOS-Schlüsselbund gespeichert. Freigegebene KI-Funktionen senden ihre Eingaben an OpenAI.")}</p>
        {error&&<div role="alert">{t("Der Anschluss ist nicht erreichbar.")}</div>}
        <footer>
          <button className="action-button" type="button" disabled={busy||!configured}
            onClick={e=>void action(e.nativeEvent,'DELETE')}>{t("Entfernen")}</button>
          <button className="action-button" type="button" disabled={busy||!entered}
            onClick={e=>void action(e.nativeEvent,'PUT')}>{t("Speichern")}</button>
        </footer>
      </div>
    </dialog>
  </>;
}
