import { ExpiredTransfer, exportFile, inspectLesson, releaseOpenedLesson, type OpenedLesson, renewalInterval, requestPackage } from "./lesson-transfer";
import { initialDestination, LessonImportDestination, readyToImport, suggestedTitle,
  type Destination, type Hints, type ImportContext } from "./LessonImportDestination";
import { PackagePreview, type PreviewItem } from "./LessonPackagePreview";
import { Share, ChevronDown, Presentation, Film, MousePointerClick, FileText, Image, Headphones, Video, Link2 } from "lucide-react";
import { isTauri } from "@tauri-apps/api/core";
import { useEffect, useImperativeHandle, useMemo, useRef, useState, type Ref } from "react";
import { LoadStatus } from "./MaterialLoadStatus";
import { useLessonFileOpen } from "./useLessonFileOpen";
import { t, uiLanguageTag } from "./i18n";
import "./lesson-package.css";

export type LessonTransfer = { kind:"export"; id:string; ids?:string[]; titles?:string[] } |
  ({ kind:"import"; file:File | OpenedLesson } & ImportContext);
function fileSize(bytes:number) {
  const [unit,scale]=bytes>=1_000_000_000 ? ["GB",1_000_000_000] as const :
    bytes>=1_000_000 ? ["MB",1_000_000] as const :
    bytes>=1000 ? ["KB",1000] as const : ["B",1] as const;
  return (bytes/scale).toLocaleString(uiLanguageTag(),{maximumFractionDigits:1})+" "+unit;
}
const categories = [
  ["board", Presentation, "Tafelbild", "Tafelbild"],
  ["clips", Film, "Präsentationsclip", "Präsentationsclips"],
  ["interactive", MousePointerClick, "Interaktives Material", "Interaktive Materialien"],
  ["pdf", FileText, "PDF", "PDFs"],
  ["image", Image, "Bild", "Bilder"],
  ["audio", Headphones, "Audiodatei", "Audiodateien"],
  ["video", Video, "Video", "Videos"],
  ["links", Link2, "Externer Link", "Externe Links"],
] as const;

type Review = { lessons?: {title:string;bytes:number;empty:boolean;counts:Record<string,number>;unplaced:number}[]; hints?:Hints; counts:Record<string,number>; sharedShelf?:boolean; items:PreviewItem[]; links:string[]; empty:boolean; openedCovers:boolean; ticket:string; title:string; html:number; bytes?:number; collection?:boolean; };

// Own the review lifecycle independently of the archive tree and board.
// The picker, desktop open and external drops all enter the same dialog.
export function LessonPackageReview({ref,available,context,beforeTransfer,imported}:{
  ref:Ref<(request:LessonTransfer)=>void>;
  available:boolean;
  context:ImportContext;
  beforeTransfer(request:LessonTransfer):Promise<void>;
  imported(id:string,collection:boolean):Promise<boolean>;
}) {
  const [transfer,setTransfer]=useState<LessonTransfer|null>(null);
  useImperativeHandle(ref,()=>request=>setTransfer(current=>current ?? request),[]);
  // Keep the native handle across ticket renewal and re-inspection, until the review closes.
  useEffect(()=>()=>{
    if (transfer?.kind==="import") releaseOpenedLesson(transfer.file);
  },[transfer]);
  const opening = useLessonFileOpen(available && !transfer,context,setTransfer);
  if (opening && available && !transfer) {
    return <LoadStatus name={t("Stunde importieren")} detail={t("Datei wird vorbereitet …")} />;
  }
  return transfer && <LessonPackageDialog transfer={transfer} close={()=>setTransfer(null)}
    beforeTransfer={()=>beforeTransfer(transfer)} imported={imported}/>;
}

function LessonPackageDialog({transfer, beforeTransfer, imported, close}: {
  transfer:LessonTransfer;
  beforeTransfer():Promise<void>;
  imported(id:string, collection:boolean):Promise<boolean>;
  close():void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [expanded,setExpanded] = useState<number>();
  const saving = useRef<AbortController | null>(null);
  useEffect(()=>()=>saving.current?.abort(),[]);
  const [review,setReview] = useState<Review>();
  const [title,setTitle] = useState("");
  const [edited,setEdited] = useState(false);
  const [destination,setDestination] = useState<Destination>();
  const [saved,setSaved]=useState<{lessonId:string;title:string;repairPending?:boolean;alreadySaved?:boolean}>();
  const [error,setError] = useState("");
  const [action,setAction] = useState<"submit" | "share">();
  const busy = action !== undefined;
  const [loaded,setLoaded] = useState(0);
  const [expired,setExpired] = useState(false);
  const [attempt,setAttempt] = useState(0);
  const importing = transfer.kind==="import";
  useEffect(()=>{
    const dialog = ref.current!;
    const origin = !importing && document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog.showModal();
    const controller = new AbortController();
    let ticket = "", renewal:number|undefined;
    setLoaded(0);
    setExpired(false);
    setReview(undefined);
    setExpanded(undefined);
    setError("");
    const cancel = () => { if (ticket) void requestPackage("cancel",ticket).catch(()=>{}); };
    async function prepare() {
      await beforeTransfer();
      if (controller.signal.aborted) return;
      const preview:Review = importing
        ? await inspectLesson(transfer.file,controller.signal,setLoaded)
        : transfer.ids ? await (await requestPackage("selection","",JSON.stringify(transfer.ids),controller.signal,transfer.titles)).json()
        : await (await requestPackage("export",transfer.id,undefined,controller.signal)).json();
      ticket = preview.ticket;
      if (controller.signal.aborted) return cancel();
      // Confirm receipt before exposing a ticket. Lost responses expire quickly.
      try { await requestPackage("renew",ticket,undefined,controller.signal); }
      catch (error) { cancel(); throw error; }
      if (controller.signal.aborted) return cancel();
      renewal = window.setInterval(()=>{ void requestPackage("renew",ticket,undefined,controller.signal).catch(e=>{
        if (controller.signal.aborted) return;
        if (e instanceof ExpiredTransfer) {
          window.clearInterval(renewal);
          setExpired(true);
        }
        setError(e.message);
      }); }, renewalInterval);
      if (importing && destination) return setReview(preview);
      let name = preview.title;
      if (importing) {
        const target=initialDestination(transfer,preview.hints ?? {});
        setDestination(target);
        name=suggestedTitle(transfer.classes,target,preview.title);
      }
      setTitle(name);
      setReview(preview);
    }
    void prepare().catch(e=>{ if (!controller.signal.aborted) setError(e.message); });
    return ()=>{ controller.abort(); window.clearInterval(renewal); dialog.close(); cancel();
      if (origin?.isConnected) origin.focus({preventScroll:true}); };
  },[transfer,attempt]);

  const invalid=importing && (!destination || !readyToImport(transfer.classes,destination) ||
    !title.trim());

  const alternative=importing && edited && destination ? suggestedTitle(transfer.classes,destination,title.trim()) : title.trim();
  const canShare = !importing && isTauri() && /Macintosh|Mac OS X/.test(navigator.userAgent);
  const canCancel = !busy || (!importing && !isTauri());
  function cancelDialog() {
    if (!canCancel) return;
    saving.current?.abort();
    close();
  }
  async function submit(shareButton?: HTMLButtonElement) {
    if (!review || saving.current || busy || invalid || (expired && !saved)) return;
    const controller = new AbortController();
    saving.current = controller;
    setAction(shareButton ? "share" : "submit");
    setError("");
    try {
      if (importing) {
        await beforeTransfer();
        const result = saved && !saved.repairPending ? saved : await (await requestPackage("commit",review.ticket,
          JSON.stringify({title,destination}))).json();
        setSaved(result);
        if (result.repairPending || (result.alreadySaved && !saved)) return;
        if (!await imported(result.lessonId,Boolean(review.collection))) return;
      } else if (!await exportFile(review, shareButton,controller.signal)) return;
      close();
    } catch (e) {
      if (controller.signal.aborted) return;
      if (e instanceof ExpiredTransfer) setExpired(true);
      setError(e instanceof Error ? e.message : t("Übertragung fehlgeschlagen."));
    }
    finally { saving.current = null; setAction(undefined); }
  }
  if (saved) return <dialog className="lesson-package" ref={ref} aria-labelledby="package-heading"
    onKeyDown={event=>event.stopPropagation()}
    onCancel={event=>{event.preventDefault(); cancelDialog();}}>
    <h2 id="package-heading">{t("Stunde gespeichert")}</h2>
    <strong>{saved.title}</strong>
    {!saved.alreadySaved && destination && <p>{Object.values(destination).map(item=>item.label).join(" → ")}</p>}
    {saved.repairPending && <p role="alert">{t("Die Stunde ist gespeichert. Einige Archivdateien müssen noch aktualisiert werden.")}</p>}
    {error && <p role="alert">{error}</p>}
    <footer>
      <button disabled={busy} onClick={close}>{t("Schließen")}</button>
      <button className="primary" disabled={busy} onClick={()=>void submit()}>{saved.repairPending ? t("Aktualisieren") : t("Stunde öffnen")}</button>
    </footer>
  </dialog>;
  return <dialog className="lesson-package" ref={ref} aria-labelledby="package-heading"
    onKeyDown={event=>event.stopPropagation()}
    onCancel={event=>{event.preventDefault(); cancelDialog();}}>
    <h2 id="package-heading">{importing?t("Stunde importieren"):transfer.ids?t("Stunden exportieren"):t("Stunde exportieren")}
      {importing && <small className="package-size">{fileSize(transfer.file.size)}</small>}</h2>
    {review ? <>
      {importing ? <>
        <label>{t("Stundentitel")}<input type="text" maxLength={80} value={title}
          disabled={busy} onChange={event=>{setEdited(true);setTitle(event.target.value);}}/></label>
        {alternative!==title.trim() && <div className="package-note">
          {t("Diesen Titel gibt es in der Reihe schon.")} <button type="button" disabled={busy}
            onClick={()=>setTitle(alternative)}>{t("„{0}“ verwenden",alternative)}</button>
        </div>}
        {destination && <LessonImportDestination classes={transfer.classes} value={destination}
          disabled={busy} change={next=>{
            setDestination(next);
            if(!edited) setTitle(suggestedTitle(transfer.classes,next,review.title));
          }}/>}
      </> : <strong>{review.title} · {fileSize(review.bytes ?? 0)}</strong>}
      {review.lessons && <>
        <p>{t("{0} Stunden als einzelne .tafelraum-Dateien im ZIP",review.lessons.length)}</p>
        <ol className="package-selection">{review.lessons.map((lesson,index) => <li key={index}>
          <button type="button" className="package-category" aria-expanded={expanded===index}
            disabled={lesson.empty} onClick={()=>setExpanded(expanded===index ? undefined : index)}>
            <span><bdi>{lesson.title}</bdi>
              <small>{lesson.empty ? t("Leer") : categories.flatMap(([kind,,one,many])=>{
                const n=lesson.counts[kind];
                return n ? [n+" "+t(n===1 ? one : many)] : [];
              }).join(" · ")}</small>
              {expanded!==index && lesson.unplaced>0 && <small>{t("Nur in der Ablage: {0}",lesson.unplaced)}</small>}
            </span>
            <strong>{fileSize(lesson.bytes)}</strong>{!lesson.empty && <ChevronDown size={16} aria-hidden="true"/>}
          </button>
          {expanded===index && !lesson.empty && <ChildContents ticket={review.ticket} child={index}/>}
        </li>)}</ol>
      </>}
      {!review.lessons && !review.empty && <PackageContents review={review} ticket={review.ticket}/>}
      {review.sharedShelf && <p className="package-note">{t("Aus der gemeinsamen Ablage kommen nur Materialien auf der Tafel mit.")}</p>}
      {review.openedCovers && <p>{t("Gespeicherte Abdeckungen können geöffnet sein. Bitte Lösungen prüfen.")}</p>}
      {review.empty && <p role="alert">{t("Diese Stunde enthält weder Tafelinhalt noch Material.")}</p>}
      {!importing && <p className="package-note">{t("Prüfe vor dem Teilen persönliche Daten, Lösungen und Nutzungsrechte. Private Notizen, Glücksradlisten und HTML-Eingaben bleiben hier.")}</p>}
    </> : !error && <Preparation loaded={loaded}
      size={importing && "nativeId" in transfer.file ? transfer.file.size : undefined} />}
    {error && <p role="alert">{error}</p>}
    <footer>
      <button disabled={!canCancel} onClick={cancelDialog}>{t("Abbrechen")}</button>
      {importing && (expired || (!review && error)) &&
        <button className="primary" disabled={busy} onClick={()=>setAttempt(a=>a+1)}>{t("Erneut prüfen")}</button>}
      {!importing && error && <button disabled={busy} onClick={()=>setAttempt(a=>a+1)}>{t("Erneut vorbereiten")}</button>}
      {review && !expired && canShare && <button type="button" className="package-share" disabled={busy}
        onClick={event=>void submit(event.currentTarget)}>
        <Share size={18} aria-hidden="true"/>{t("Teilen …")}
      </button>}
      {review && !expired && <button className="primary" disabled={busy || invalid}
        onClick={()=>void submit()}>{action==="submit"?t("Bitte warten …"):importing?t("Als Kopie importieren"):t("Datei speichern")}</button>}
    </footer>
  </dialog>;
}

function Preparation({loaded,size}:{loaded:number;size?:number}) {
  const [show,setShow] = useState(false);
  useEffect(()=>{
    const timer=window.setTimeout(()=>setShow(true),180);
    return ()=>window.clearTimeout(timer);
  },[]);
  const checking = size && loaded>=size;
  return <div className="package-preparation">
    <p role="status">{checking ? t("Stunde wird geprüft …") : t("Datei wird vorbereitet …")}</p>
    {size && <div>
      {show && !checking && <>
        <progress aria-label={t("Stunde importieren")} value={loaded} max={size}/>
        <span>{Math.floor(100*loaded/size)} %</span>
      </>}
    </div>}
  </div>;
}

type Contents = Pick<Review,"items"|"links"|"counts"> & {unplaced?:string[]};

function ChildContents({ticket,child}:{ticket:string;child:number}) {
  const [details,setDetails] = useState<Contents>();
  const [failed,setFailed] = useState(false);
  useEffect(()=>{
    const controller = new AbortController();
    requestPackage("preview",ticket,JSON.stringify({child,details:true}),controller.signal)
      .then(response=>response.json()).then(data=>{if (!controller.signal.aborted) setDetails(data);})
      .catch(()=>{if (!controller.signal.aborted) setFailed(true);});
    return ()=>controller.abort();
  },[ticket,child]);
  if (failed) return <p role="alert">{t("Vorschau nicht verfügbar")}</p>;
  if (!details) return <p role="status">{t("Bitte warten …")}</p>;
  return <>
    {!!details.unplaced?.length && <p className="package-note">{t("Nur in der Ablage: {0}",details.unplaced.join(", "))}</p>}
    <PackageContents review={details} ticket={ticket} child={child}/>
  </>;
}

function PackageContents({review,ticket,child}:{review:Contents;ticket:string;child?:number}) {
  const [expanded,setExpanded] = useState<string>();
  const source = useMemo(()=>({id:ticket,child}),[ticket,child]);
  return <ul className="package-contents">
        {categories.map(([kind,Icon,one,many])=>{
          const count = review.counts[kind];
          const open = expanded===kind;
          return count ? <li key={kind}>
            <button type="button" className="package-category" aria-expanded={open}
              onClick={()=>setExpanded(open ? undefined : kind)}>
              <Icon aria-hidden="true" size={19} strokeWidth={1.8}/>
              <span>{t(count===1 ? one : many)}</span>
              <strong>{count}</strong>
              <ChevronDown aria-hidden="true" size={16}/>
            </button>
            {open && <PackagePreview kind={kind} items={review.items} links={review.links}
              ticket={source}/>}
          </li> : null;
        })}
      </ul>;
}
