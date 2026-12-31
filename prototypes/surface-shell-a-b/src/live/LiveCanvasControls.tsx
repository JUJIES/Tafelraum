import { isCalculatorWidget } from "../widgets/calculator/runtime.ts";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { t, useUiLocale } from "../i18n";
import { isWheelWidget } from "../widgets/wheel/runtime.ts";
import { isTimerWidget } from '../widgets/timer';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { CaptureUpdateAction } from "@excalidraw/excalidraw";
import { ClipGlyph } from "../ToolbarIcons";
import { canBeMaterialClipElement, isMaterialClip, type ClipScrollAnchor, type ClipFrame, type PresentationClip } from "../canvas/clip-frames";
import { StudentPreview } from "./StudentPreview";
import { ArrowRightLeft, ChevronDown, Eye, Monitor, MonitorUp, Play, Square, X } from "lucide-react";
import { nativeMacRoom, RoomCanvasHost } from './room-canvas-host';
import { boundedCamera } from "./viewer-camera";
import type { Viewport } from "../../../../shared/live-canvas/protocol";
import "./live-host.css";

export function useLiveCanvas(api: ExcalidrawImperativeAPI | null, lessonId: string, simulateRoom = false) {
  const [room] = useState(() => new RoomCanvasHost());
  const snapshot = useSyncExternalStore(room.subscribe,room.getSnapshot);
  // A guided demo uses the normal clip selection with an in-frame receiver.
  // Never start the external host or discover displays for this session.
  const [rehearsing, setRehearsing] = useState(false);
  const roomState = rehearsing ? {...snapshot, active: true, ready: true} : snapshot;
  const [previewOpen,setPreviewOpen] = useState(false);
  const [creatingClip, setCreatingClip] = useState(false);
  const clipShortcut = useRef<((number: number) => boolean) | null>(null);
  const addSelectedClip = useRef<((number?: number) => boolean) | null>(null);
  useEffect(() => { setCreatingClip(false); }, [lessonId]);
  const [open, setOpen] = useState(false);
  const [pendingLesson, setPendingLesson] = useState<{ title: string; resolve: (value: boolean) => void } | null>(null);
  useEffect(() => {room.attach(api,lessonId);return()=>room.attach(null,lessonId);},[api,lessonId,room]);
  useEffect(() => {const closing=()=>room.stop();window.addEventListener('beforeunload',closing);
    return()=>window.removeEventListener('beforeunload',closing);},[room]);
  const {active, ready, target} = roomState;
  const focusArea = useCallback((bounds: Viewport) => {
      if (!api) return;
      const appState = api.getAppState();
      if (!appState.width || !appState.height) return;
      api.updateScene({
        appState: boundedCamera(appState, bounds, true, 64, 3) as Pick<typeof appState,"scrollX"|"scrollY"|"zoom">,
        captureUpdate: CaptureUpdateAction.NEVER,
      });
  }, [api]);
  return {
    previewOpen, setPreviewOpen, room, roomState, presenting: active, simulateRoom,
    startRoom() {
      if (simulateRoom) setRehearsing(true);
      else void room.start();
    },
    async endRoom() {
      if (!simulateRoom) return room.end();
      room.waitForClip();
      setRehearsing(false);
    },
    open, setOpen, pendingLesson, creatingClip, setCreatingClip,
    materialControls: {
      showWidget: (id:string, title:string) => { if (active) room.showMaterial(id,title); },
      active,
      activeId: target.kind === 'material' ? target.id : null,
      show: (elementId:string) => {
        const element=api?.getSceneElements().find(candidate=>candidate.id===elementId&&!candidate.isDeleted);
        if(!element)return;
        const title=typeof element.customData?.sourceTitle==='string'?element.customData.sourceTitle:t("Material");
        room.showMaterial(elementId,title);
      },
      mediaId:roomState.mediaId,
      fullscreen:{active:roomState.active,id:roomState.mediaFullscreenId,
        change:(elementId:string,active:boolean)=>room.setMediaFullscreen(elementId,active)},
      playback:(elementId:string,playing:boolean,position:number,volume?:number)=>room.playMedia(elementId,playing,position,volume),
    },
    focusArea,
    clipControls: {
      creating: creatingClip, finish: () => setCreatingClip(false),
      created: () => undefined,
      show: (clip: PresentationClip, scrollAnchor?: ClipScrollAnchor) => {
        if (isMaterialClip(clip)) {
          const element = api?.getSceneElements().find(candidate => candidate.id === clip.elementId && canBeMaterialClipElement(candidate));
          if (!element) return;
          const title = isTimerWidget(element) ? 'Timer' : isWheelWidget(element) ? t('Glücksrad') : isCalculatorWidget(element) ? t('Taschenrechner') : typeof element.customData?.sourceTitle === 'string' ? element.customData.sourceTitle : t("Material");
          room.showMaterial(clip.elementId, title, clip.id, clip.number);
        } else room.showClip(clip,scrollAnchor);
      },
      move: (clip: ClipFrame, scrollAnchor?: ClipScrollAnchor) => room.moveClip(clip,scrollAnchor),
      removed: (clip: PresentationClip) => {
        if (isMaterialClip(clip)) {
          if (room.state.target.kind === 'material' && room.state.target.cueId === clip.id) room.waitForClip();
        } else {
          room.removed(clip.id);
        }
      },
      replaced: (clip: PresentationClip) => {
        if (room.state.target.kind === 'clip' && room.state.target.clip.id === clip.id) room.waitForClip();
        if (room.state.target.kind === 'material' && room.state.target.cueId === clip.id) room.waitForClip();
      },
      activeClip: active && target.kind === 'clip' ? target.clip : null,
      activeScrollAnchor: active && target.kind === 'clip' ? target.scrollAnchor ?? null : undefined,
      // A preselected number is highlighted before Room confirms the first frame.
      activeId: target.kind === 'clip' ? target.clip.id : target.kind === 'material' ? target.cueId ?? null : null,
      pending: active && !ready,
      shown: active && ready,
      shownMaterialId: active && ready && target.kind === 'material' ? target.id : null,
      shortcut: clipShortcut, addSelected: addSelectedClip,
    },
    ready: Boolean(api),
    async confirmSourceChange(title: string) {
      if (!room.state.active) return true;
      return new Promise<boolean>((resolve) => setPendingLesson({ title, resolve }));
    },
    resolveSourceChange(accepted: boolean) { pendingLesson?.resolve(accepted); setPendingLesson(null); },
  };
}

export function LiveClipTool({ live, iconOnly = false }: {live: ReturnType<typeof useLiveCanvas>; iconOnly?: boolean}) {
  useUiLocale();
  return <button type="button" className="tool-button live-clip-tool" data-hint={live.creatingClip ? t("Material antippen oder Ausschnitt aufziehen") : undefined} aria-label={t("Clip aufnehmen")} aria-keyshortcuts="C" aria-pressed={live.creatingClip} disabled={!live.ready}
    onClick={() => live.setCreatingClip(!live.creatingClip)}>
    <ClipGlyph/>{!iconOnly && <span className="tool-button-label">{t("Clip aufnehmen")}</span>}
  </button>;
}

function RoomPreview({room,screen,onFocus,onClose}:{room:RoomCanvasHost;screen:{width:number;height:number}|null;onFocus:(bounds:Viewport)=>void;onClose:()=>void}){
  const preview=useSyncExternalStore(room.subscribePreview,room.getPreviewSnapshot);
  return <StudentPreview screen={screen} preview={preview} pointer={room.previewPointer} onFocus={onFocus} onClose={onClose}/>;
}

export function LiveCanvasControls({ live }: { live: ReturnType<typeof useLiveCanvas> }) {
  useUiLocale();
  const { room, roomState } = live;
  const panelRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  type Inventory={boardBlockedChannel?:string;disconnectedChannel?:string;pair:string;mirrorRoute?:[string,string];devices:{id:string;name:string;nativeID?:number}[];selected:string};
  const [inventory,setInventory]=useState<Inventory|null>(null);
  const [choice,setChoice]=useState<{pair:string;id:string}|null>(null);
  useEffect(()=>{
    if(live.simulateRoom || !nativeMacRoom())return;
    let disposed=false, revision=0;
    let timer:ReturnType<typeof setTimeout>;
    const refresh=async(previousMissing?:string)=>{
      if(disposed)return;
      const current=++revision;
      try{
        const result=await invoke<Inventory>('room_display_inventory');
        if(!disposed && revision===current && result){
          setInventory(result);
          if(result.disconnectedChannel){
            if(result.disconnectedChannel===previousMissing)void room.stopDisconnected(previousMissing);
            else timer=setTimeout(()=>void refresh(result.disconnectedChannel),1500);
          }
          setChoice(old=>old?.pair===result.pair ? old : null);
        }
      }catch{if(!disposed && current===revision)setInventory(null);}
    };
    const unlisten=listen('room-displays-changed',()=>{
      if(disposed)return;
      revision++;clearTimeout(timer);timer=setTimeout(()=>void refresh(),250);
    });
    void unlisten.then(()=>refresh(),()=>refresh());
    return ()=>{disposed=true;clearTimeout(timer);void unlisten.then(stop=>stop(),()=>{});};
  },[live.open,room,roomState.active,roomState.startup,room.canMirror,roomState.ready,roomState.error]);
  const blockedChannel=room.boardBlocked(inventory?.boardBlockedChannel) ? inventory?.boardBlockedChannel : undefined;
  const boardDialog=useRef<HTMLDialogElement>(null);
  const notified=useRef<string | undefined>(undefined);
  const [settingsFailed,setSettingsFailed]=useState(false);
  useEffect(()=>{
    if(!blockedChannel){boardDialog.current?.close();setSettingsFailed(false);return;}
    if(roomState.ready && !live.pendingLesson && notified.current!==blockedChannel){
      notified.current=blockedChannel;
      live.setOpen(false);
      boardDialog.current?.showModal();
    }
  },[blockedChannel,roomState.ready,live.pendingLesson,live.setOpen]);
  async function openSettings(){
    const dialog=boardDialog.current;
    const opened=await room.openBoardSettings();
    if(!dialog?.open || !room.boardBlocked(blockedChannel))return;
    if(opened)dialog.close();
    else setSettingsFailed(true);
  }
  const selectedDisplay=choice?.pair===inventory?.pair && choice ? choice.id : inventory?.selected??'';
  const route=inventory?.mirrorRoute;
  const routeName=(id:string)=>inventory?.devices.find(device=>String(device.nativeID)===id)?.name;
  const mirrorAvailable=room.canMirror && roomState.ready && !!route;
  const mirrorLabel=route && inventory?.devices.length===3
    ? t("Beenden und {0} auf {1} spiegeln",routeName(route[0])??'',routeName(route[1])??'')
    : t("Beenden und Monitor spiegeln");
  const startRoom=()=>{
    room.displaySelection=choice && choice.pair===inventory?.pair ? [choice.pair,choice.id] : null;
    setChoice(null);
    live.startRoom();
  };
  const showPresentationMenu = live.presenting || Boolean(roomState.error) || roomState.startup === "failed" || (nativeMacRoom() && (!inventory || inventory.devices.length >= 2));
  const {target} = roomState;
  const targetLabel=target.kind==='clip' ? `Clip ${target.clip.number}`
    :target.kind==='material'?(target.number ? t("Clip {0} · {1}", target.number, target.title) : t("Material · {0}", target.title)):target.kind==='waiting'?t("Clip auswählen"):'Canvas';
  const targetModeLabel = target.kind === 'material' ? (target.number ? `Clip ${target.number}` : t("Material")) : targetLabel;
  const roomStartupLabel=roomState.startup==='waiting'?t("Wird vorbereitet …"):roomState.startup==='failed'?t("Nicht bereit"):null;
  const roomLabel=blockedChannel ? t("Touchboard gesperrt") : roomStartupLabel??targetModeLabel;
  const roomError=roomState.startup==='failed'?"Room Canvas konnte nicht starten.":roomState.error;
  // A failed player cannot recover through its normal controls alone.
  useEffect(()=>{
    if(roomState.active&&roomState.mediaError)live.setOpen(true);
  },[roomState.active,roomState.mediaError,live.setOpen]);
  const hasTarget=target.kind!=='waiting'&&(target.kind!=='canvas'||roomState.active);
  useEffect(() => {
    if (!live.open) return;
    const close = (event: PointerEvent) => {
      if (event.target instanceof Node && !panelRef.current?.contains(event.target) && !triggerRef.current?.contains(event.target)) live.setOpen(false);
    };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape" && !live.pendingLesson) { live.setOpen(false); triggerRef.current?.focus(); } };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", close); document.removeEventListener("keydown", escape); };
  }, [live.open, live.pendingLesson, live.setOpen]);
  useEffect(() => {
    if (live.pendingLesson) dialogRef.current?.showModal(); else dialogRef.current?.close();
  }, [live.pendingLesson]);
  return <>
    {live.previewOpen && <RoomPreview room={room} screen={roomState.screen} onFocus={live.focusArea} onClose={()=>live.setPreviewOpen(false)}/>}
    {!live.presenting&&<button type="button" data-ui="room-start" className="live-host-trigger" disabled={!live.ready} onClick={startRoom}
      aria-label={t("Raumansicht starten")} title={t("Raumansicht starten")}><Monitor aria-hidden="true"/><span className="live-host-title">{t("Raumansicht starten")}</span></button>}
    {showPresentationMenu && <button ref={triggerRef} type="button" className={`live-host-trigger ${live.presenting ? "has-session" : ""} ${roomState.ready ? "is-live" : ""}`} aria-expanded={live.open} aria-controls="live-host-panel" title={t("Präsentieren")}
      aria-label={live.presenting ? `Room Canvas, ${blockedChannel ? roomLabel : roomStartupLabel??targetLabel}` : t("Präsentieren")}
      disabled={!live.ready}
      onClick={() => live.setOpen(!live.open)}>
      {live.presenting ? <><Monitor aria-hidden="true"/><span className="live-host-title">{t("Raumansicht")}</span></> : <ChevronDown aria-hidden="true"/>}
      {live.presenting && <span className="live-host-mode" data-mode={roomStartupLabel?'canvas':target.kind} data-empty={!!blockedChannel||roomState.startup==='failed'}>{roomLabel}</span>}
    </button>}
    {hasTarget&&<button type="button" className="live-target-clear" aria-label={t("Inhalt ausblenden")} title={t("Inhalt ausblenden")} onClick={()=>room.waitForClip()}><X aria-hidden="true"/></button>}
    {showPresentationMenu && live.open && <div id="live-host-panel" ref={panelRef} className="live-host-panel" role="region" aria-label={t("Präsentieren")}>
      <div className="live-host-heading"><h2>{t("Präsentieren")}</h2><button className="live-host-icon dialog-close" aria-label={t("Schließen")} onClick={() => { live.setOpen(false); triggerRef.current?.focus(); }}><X/></button></div>
      {blockedChannel&&<button type="button" className="live-host-copy live-host-recall" onClick={()=>{
        live.setOpen(false);
        boardDialog.current?.showModal();
      }}>{t("Touchboard freigeben")}</button>}
      {!roomState.active&&nativeMacRoom()&&inventory && inventory.devices.length>=2&&
        <label className="live-host-copy">{t("Bildschirm für die Klasse")}
          <select value={selectedDisplay} onChange={event=>setChoice({pair:inventory.pair,id:event.target.value})}>
            <option value="">{t("Beim Start auswählen")}</option>
            {inventory.devices.map((device,i)=><option key={device.id} value={device.id}>{i+1} · {device.name}</option>)}
          </select>
        </label>}
      {roomState.ready&&nativeMacRoom()&&!room.canMirror&&<p className="live-host-muted" role="status">{t("Raumfenster manuell platzieren.")}</p>}
      {roomState.ready&&nativeMacRoom()&&<button className="live-host-copy live-host-recall" onClick={()=>void room.chooseDisplay()}><ArrowRightLeft aria-hidden="true"/>{t("Bildschirm wechseln")}</button>}
      {roomState.ready&&target.kind==='waiting'&&<p className="live-host-muted">{t("Raumansicht bereit · Clip zum Zeigen anklicken")}</p>}
      {roomState.ready&&target.kind!=='canvas'&&<button className="live-host-copy" onClick={()=>room.setCanvas()}>{t("Tafelfläche live zeigen")}</button>}
      {roomState.active&&<button className="live-host-copy live-host-recall" onClick={()=>void room.showWindow()}><MonitorUp aria-hidden="true"/>{t("Fenster anzeigen")}</button>}
      <div className="live-host-footer">
        {!roomState.active&&<button className="live-host-primary live-host-session-action" disabled={!live.ready} onClick={startRoom}><Play aria-hidden="true"/>{t(nativeMacRoom()&&inventory&&!inventory.pair?"Im Fenster starten":"Starten")}</button>}
        {roomState.active&&<button className="live-host-end live-host-session-action" onClick={()=>{void (mirrorAvailable ? room.endAndMirror(route) : live.endRoom()).then(()=>{if(!room.state.error)live.setOpen(false);});}}><Square aria-hidden="true"/>{mirrorAvailable ? mirrorLabel : t("Beenden")}</button>}
        {roomState.active&&<button className="live-host-copy live-preview-toggle" aria-pressed={live.previewOpen} onClick={()=>{live.setPreviewOpen(!live.previewOpen);live.setOpen(false);}}><Eye/>{t("Raumvorschau")}</button>}
      </div>
      {roomError&&<div className="live-host-error" role="alert">{t(roomError)}
        {!roomError.includes('wurde entfernt')&&<button onClick={() => room.canRetryMirroring ? void room.retryMirroring() : void room.retry()}>{t(room.canRetryMirroring||room.retryCloseLabel?"Beenden und Monitor spiegeln":"Erneut versuchen")}</button>}
      </div>}
    </div>}
    <dialog ref={boardDialog} className="live-switch-dialog live-board-dialog" aria-labelledby="board-title" aria-describedby="board-message">
      <h2 id="board-title">{t("Touchboard gesperrt")}</h2>
      <p id="board-message">{t("Damit du vorne schreiben und am Pult weiterarbeiten kannst, erlaube Tafelraum die Eingabeüberwachung in macOS.")}</p>
      {settingsFailed&&<p role="alert">{t("Systemeinstellungen → Datenschutz & Sicherheit → Eingabeüberwachung")}</p>}
      <div>
        <button type="button" className="live-host-primary" disabled={!roomState.ready} onClick={openSettings}>{t("Eingabeüberwachung öffnen")}</button>
        <button type="button" onClick={()=>boardDialog.current?.close()}>{t("Ohne Touch fortfahren")}</button>
      </div>
    </dialog>
    <dialog ref={dialogRef} className="live-switch-dialog" onCancel={(event) => { event.preventDefault(); live.resolveSourceChange(false); }}>
      <h2>{t("Neue Stunde zeigen?")}</h2>
      <p>{live.pendingLesson?.title}</p>
      <div><button autoFocus onClick={() => live.resolveSourceChange(false)}>{t("Abbrechen")}</button><button className="live-host-primary" onClick={() => live.resolveSourceChange(true)}>{t("Stunde zeigen")}</button></div>
    </dialog>
  </>;
}
