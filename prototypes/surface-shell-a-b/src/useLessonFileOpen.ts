import { packageTooLarge, type OpenedLesson } from "./lesson-transfer";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useRef, useState } from "react";
import { t } from "./i18n";
import type { ImportContext } from "./LessonImportDestination";
import type { LessonTransfer } from "./LessonPackageDialog";

// Listen before draining so a second open during startup cannot be missed.
// Keep the descriptor pending if a manual review started in the meantime.
export function useLessonFileOpen(ready: boolean, context: ImportContext, review: (transfer: LessonTransfer)=>void) {
  const [file,setFile] = useState<OpenedLesson | null>(null);
  const [signal,wake] = useState(0);
  const [opening, setOpening] = useState(false);
  const reading = useRef(false);
  const again = useRef(false);
  useEffect(()=>{
    if (!isTauri()) return;
    let disposed = false;
    const notify = () => { if (!disposed) wake(n=>n+1); };
    const stop = getCurrentWindow().listen("lesson-open", notify).catch(()=>{
      if (!disposed) window.alert(t("Weitere Stundendateien bitte über „Stunde importieren“ öffnen."));
      return undefined;
    });
    // Drain already queued startup documents even if subscribing failed.
    void stop.then(notify);
    return ()=>{
      disposed=true;
      void stop.then(unlisten=>unlisten?.()).catch(()=>{});
    };
  },[]);
  useEffect(()=>{
    if (!ready || !signal || file) return;
    if (reading.current) { again.current=true; return; }
    reading.current=true;
    const delayedStatus = window.setTimeout(()=>setOpening(true),180);
    void invoke<OpenedLesson | null>("next_opened_lesson").then(setFile).catch(error=>{
      window.alert(error==="size" ? packageTooLarge() : t("Die Stundendatei konnte nicht geöffnet werden."));
      if (error==="size" || error==="invalid-document") again.current=true;
    }).finally(()=>{
      window.clearTimeout(delayedStatus);
      setOpening(false);
      reading.current=false;
      if (again.current) { again.current=false; wake(n=>n+1); }
    });
  },[ready,signal,file]);
  useEffect(()=>{
    if (ready && file) {
      review({kind:"import",file,...context});
      setFile(null);
    }
  },[ready,file,context,review]);
  return opening;
}
