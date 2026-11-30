import { useLayoutEffect, useRef, useState } from "react";
import { t } from "../i18n";

export function TextNoteEditor({initial,draft=initial,onDraftChange,onSave,onClose,error,pending=false}:{initial:string;draft?:string;onDraftChange?(value:string):void;onSave(value:string):void;error?:string|null;pending?:boolean;onClose():void}) {
  const dialog=useRef<HTMLDialogElement>(null);
  const input=useRef<HTMLTextAreaElement>(null);
  const [tooLong,setTooLong]=useState(draft.length>50000);
  useLayoutEffect(()=>{
    dialog.current?.showModal();
    input.current?.focus();
    const end=input.current?.value.length??0;
    input.current?.setSelectionRange(end,end);
  },[initial]);
  return <dialog ref={dialog} aria-label={t("Text bearbeiten")} onCancel={onClose}
    onKeyDown={event=>event.stopPropagation()} onPointerDown={event=>event.stopPropagation()}
    style={{border:"1px solid #777",borderRadius:10,padding:16,color:"#171717",background:"white"}}>
    <form onSubmit={event=>{event.preventDefault();const value=input.current!.value;if(value===initial)onClose();else if(!pending && value.length<=50000)onSave(value);}}>
      <label>{t("Text bearbeiten")}<textarea ref={input} defaultValue={draft} readOnly={pending} aria-invalid={tooLong||undefined}
        onChange={event=>{const value=event.currentTarget.value;setTooLong(value.length>50000);onDraftChange?.(value);}}
        style={{display:"block",width:"min(65vw,32rem)",minHeight:"6em",margin:"8px 0",font:"20px/1.4 sans-serif",color:"#171717",caretColor:"#171717",background:"white"}}/></label>
      {tooLong&&<p role="alert">{t("Textnotiz zu lang. Bitte kürze sie auf höchstens 50.000 Zeichen.")}</p>}
      {error&&<p role="alert">{error}</p>}
      <button type="button" onClick={onClose}>{t("Abbrechen")}</button> <button type="submit" disabled={pending||tooLong}>{t("Übernehmen")}</button>
    </form>
  </dialog>;
}
