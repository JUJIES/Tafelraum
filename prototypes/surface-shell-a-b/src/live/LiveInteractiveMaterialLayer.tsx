import { useInteractiveHtmlDensity } from "../canvas/useInteractiveHtmlDensity";
import { useInteractiveHtmlInputGate } from "../canvas/useInteractiveHtmlInputGate";
import { MaterialAnnotationText } from "../canvas/MaterialAnnotationText";
import { RoomMaterialStroke } from "./RoomMaterialStroke";
import { t, useUiLocale } from "../i18n";
import {bindRoomWorksheet} from './room-surface';
import {htmlPageProjection} from "../canvas/interactive-html-pages";
import { lazy, memo, Suspense, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { createPortal } from "react-dom";
import { LIMITS, type JsonValue, type LiveInteractiveMaterial, type LiveMaterialAnnotation } from "../../../../shared/live-canvas/protocol";
import type { RoomInteractiveMaterial } from '../canvas/interactive-html-live';
import type { RoomMaterialEdit } from './room-material-state';
import {
  getInteractiveHtmlCoverProjection,
  getInteractiveHtmlAnnotationScrollTranslation,
  getInteractiveHtmlContentProjection,
  getInteractiveHtmlTitlebarProjection,
  interactiveHtmlTitlebarHeight,
  interactiveHtmlCornerRadius,
  normalizeInteractiveHtmlContentZoom,
} from "../canvas/interactive-html-embed";

const AppMirrorSurface=lazy(()=>import("./AppMirrorSurface").then(module=>({default:module.AppMirrorSurface})));

type MaterialProps = {
  api: ExcalidrawImperativeAPI;
  onAction?(material:LiveInteractiveMaterial,edit:RoomMaterialEdit):void;
  inputReady?:boolean;
  playbackOutput?:boolean;
  onReadyChange?(id:string, ready:boolean):void;
};

function MaterialFrame({material,api,onAction,inputReady=true,playbackOutput=false,onReadyChange}:MaterialProps & {material:RoomInteractiveMaterial}) {
  useUiLocale();
  const iframe = useRef<HTMLIFrameElement>(null); const [,render] = useState(0);
  const contentZoom=normalizeInteractiveHtmlContentZoom(material.roomContentZoom??1);
  const [roomScroll,setRoomScroll]=useState({x:0,y:0});
  useEffect(()=>{
    const receive=(event:MessageEvent)=>{
      if(event.source!==iframe.current?.contentWindow||event.data?.type!=='tafelraum:interactive-scroll')return;
      const x=event.data.scrollX,y=event.data.scrollY;
      if([x,y].every(value=>typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<=1_000_000))
        setRoomScroll(previous=>previous.x===x&&previous.y===y?previous:{x,y});
    };
    window.addEventListener('message',receive);return()=>window.removeEventListener('message',receive);
  },[]);
  const state = api.getAppState(), zoom = state.zoom.value;
  const cover = getInteractiveHtmlCoverProjection(material.width*zoom,material.height*zoom,material.cover ?? null);
  const roomEnabled = inputReady && !cover.fullyCovered;
  const [inputError,setInputError]=useState(false);
  const oversized=useRef(false);
  const [receiptVersion,refreshReceipt]=useState(0);
  const synchronized = useRef(false);
  const frameState=useRef<JsonValue|null>(null);
  const [editSource]=useState(()=>`${crypto.randomUUID()}:`);
  const editSequence=useRef(0);
  const appliedThrough=useRef(0);
  useEffect(() => api.onScrollChange(() => render(value => value + 1)),[api]);
  // Moving an annotation replaces the projected frame, not the iframe.
  // Read the latest input gate and baseline without rebinding on each move.
  const receiveState = useEffectEvent((event:MessageEvent) => {
    if (event.source !== iframe.current?.contentWindow || event.data?.type !== 'tafelraum:interactive-state') return;
    let text:string;
    try { text=JSON.stringify(event.data.state); } catch { return; }
    if(typeof text!=="string")return;
    const tooLarge=new TextEncoder().encode(text).byteLength>LIMITS.interactiveStateBytes;
    const wasOversized=oversized.current;
    oversized.current=tooLarge;
    if(tooLarge){setInputError(true);return;}
    if(wasOversized) refreshReceipt(value=>value+1);
    setInputError(false);
    if (!synchronized.current) {
      if (text===stateContent){synchronized.current=true;frameState.current=material.state;}
      else sync();
      return;
    }
    if(event.data.origin==='apply'){
      // The iframe can keep its focused value while applying another field.
      // That receipt updates the local baseline without producing a new edit.
      frameState.current=JSON.parse(text) as JsonValue;
      appliedThrough.current=editSequence.current;
      return;
    }
    const baseline=frameState.current;
    if(roomEnabled&&onAction&&baseline!==null&&text!==JSON.stringify(baseline)){
      const next=JSON.parse(text) as JsonValue;
      // Each action describes the change from what the Room iframe last reported.
      // An older host echo does not change that local editing baseline.
      frameState.current=next;
      onAction(material,{editId:`${editSource}${++editSequence.current}`,state:next,baseState:baseline});
    }
  });
  useEffect(() => {
    window.addEventListener('message',receiveState);
    return () => window.removeEventListener('message',receiveState);
  },[]);
  const sync = () => {if(material.state!==null){
    if(oversized.current) return;
    // The host tags a revision only when it matches the identified Room edit.
    // Reapplying that echo could undo newer typing or seek native media again.
    const echo=material.roomEchoId;
    if(synchronized.current&&echo?.startsWith(editSource)
      &&Number(echo.slice(editSource.length))>appliedThrough.current)return;
    // An authoritative apply can replace any earlier local value in the iframe.
    appliedThrough.current=editSequence.current;
    iframe.current?.contentWindow?.postMessage({type:'tafelraum:interactive-apply',state:material.state,
      ...(synchronized.current?{preserveFocusedValue:true}:{})},'*');
  }};
  // Room frames are structured clones: camera movement gives an unchanged state
  // a new object identity. Reapplying it can pause/restart an HTML player.
  const stateContent=useMemo(()=>JSON.stringify(material.state),[material.state]);
  useEffect(sync,[material.stateRevision,stateContent,receiptVersion]);
  const left = (material.x + state.scrollX) * zoom, top = (material.y + state.scrollY) * zoom;
  const style = {left,top,width:material.width*zoom,height:material.height*zoom,
    "--room-html-titlebar-height": `${getInteractiveHtmlTitlebarProjection(material.height*zoom,zoom,material.roomContentOnly?0:interactiveHtmlTitlebarHeight).viewportHeight}px`,
    "--room-html-radius": `${interactiveHtmlCornerRadius*zoom}px`,
    transform:`rotate(${material.angle}rad)`} as CSSProperties;
  const titlebar=getInteractiveHtmlTitlebarProjection(material.height*zoom,zoom,material.roomContentOnly?0:interactiveHtmlTitlebarHeight);
  const surface = material.roomPageOrientation ? htmlPageProjection(material.width*zoom,material.height*zoom,material.roomPageOrientation)
    : getInteractiveHtmlContentProjection(material.width*zoom,material.height*zoom,zoom,contentZoom,material.roomContentOnly?0:interactiveHtmlTitlebarHeight);
  const surfaceStyle = {opacity:!inputReady?0.55:undefined,top:titlebar.viewportHeight,width:surface.surfaceWidth,height:surface.surfaceHeight,
    transform:`scale(${surface.scale})`} as CSSProperties;
  const source = material.roomSourceUrl ?? '';
  const src=playbackOutput&&material.roomPlayback?`${source}?tafelraum-playback=output`:!material.roomPlayback?`${source}?tafelraum-playback=passive`:source;
  // Returning to a clip can mount a new document with the same material ID.
  // Don't restore its scroll position until the new document is ready.
  const documentKey = material.roomAppChannel ?? src;
  const readyFrame = useRef<number | null>(null);
  useLayoutEffect(() => () => {
    if (readyFrame.current !== null) {
      cancelAnimationFrame(readyFrame.current);
      readyFrame.current = null;
    }
    onReadyChange?.(material.instanceId, false);
  }, [material.instanceId, documentKey, onReadyChange]);
  useInteractiveHtmlDensity(iframe, material.roomAppChannel ? null : src, surface.scale, cover.fullyCovered, left, top);
  const syncInput = useInteractiveHtmlInputGate(iframe, roomEnabled, true,
    material.cover ?? null, material.width*zoom, material.height*zoom, titlebar.viewportHeight, surface.scale);
  useEffect(()=>{
    if(!playbackOutput||cover.fullyCovered||!iframe.current)return;
    return bindRoomWorksheet(iframe.current,src);
  },[playbackOutput,src,cover.fullyCovered]);
  return <div inert={cover.fullyCovered} aria-hidden={cover.fullyCovered || undefined}
    className={`live-interactive-material is-borderless-room${cover.fullyCovered?' is-fully-covered':''}`} style={style} data-room-material-id={material.roomLocalId}>
    <div className="live-interactive-material__visibility" style={{clipPath:cover.clipPath}}>
      <div inert={!roomEnabled} className="live-interactive-material__surface" style={surfaceStyle} aria-busy={!inputReady||undefined}>
        {material.roomAppChannel?<Suspense fallback={null}><AppMirrorSurface channel={material.roomAppChannel} onReady={()=>onReadyChange?.(material.instanceId,true)}/></Suspense>:<iframe ref={iframe} src={src} title={material.title} sandbox="allow-scripts"
          allow={playbackOutput&&material.roomPlayback?'fullscreen *':undefined}
          allowFullScreen={Boolean(playbackOutput&&material.roomPlayback)} referrerPolicy="no-referrer" onLoad={()=>{
          synchronized.current=false;
          frameState.current=null;
          appliedThrough.current=editSequence.current;
          oversized.current=false;setInputError(false);
          syncInput();
          iframe.current?.contentWindow?.postMessage({type:'tafelraum:interactive-room-input'},'*');
          sync();
          if (readyFrame.current !== null) cancelAnimationFrame(readyFrame.current);
          readyFrame.current = requestAnimationFrame(() => {
            readyFrame.current = null;
            onReadyChange?.(material.instanceId, true);
          });
        }}/>}
      </div>
    </div>
    {material.annotations?.length ? <svg className="live-interactive-material__annotations" viewBox={`0 0 ${material.width} ${material.height}`} preserveAspectRatio="none">
      {material.annotations.map((annotation,index) => {
        const anchor=(annotation as LiveMaterialAnnotation & {roomScrollAnchor?:{x:number;y:number}}).roomScrollAnchor;
        const translation=getInteractiveHtmlAnnotationScrollTranslation(anchor,roomScroll,contentZoom,material.roomPageOrientation?surface.scale/zoom:undefined);
        return <g key={annotation.roomObjectId ?? index} transform={`translate(${translation.x} ${translation.y})`}>{annotation.kind === 'stroke' ? <RoomMaterialStroke annotation={annotation} />
        : <foreignObject data-room-text-note={annotation.roomObjectId} style={{pointerEvents:"auto",touchAction:"manipulation"}} x={annotation.x-annotation.width/2} y={annotation.y-annotation.height/2} width={annotation.width} height={annotation.height}
          opacity={annotation.opacity} transform={`rotate(${annotation.angle*180/Math.PI} ${annotation.x} ${annotation.y})`}>
          <MaterialAnnotationText annotation={annotation} formatting={annotation.roomTextFormatting}
            className="live-interactive-material__annotation-text"/>
        </foreignObject>}</g>})}</svg> : null}
    {inputError && createPortal(<div className="live-interactive-material__input-error" role="alert">
      {t("Eingabe zu groß. Bitte kürze den Text, damit das Arbeitsblatt übernommen wird.")}</div>,document.fullscreenElement??document.body)}
  </div>;
}

// MaterialFrame subscribes to the editor camera itself. A teacher viewport
// update would otherwise render each iframe once before and once after fit().
export const LiveInteractiveMaterialLayer = memo(function LiveInteractiveMaterialLayer({materials,...props}:MaterialProps & {materials:RoomInteractiveMaterial[]}) {
  return <div className="live-interactive-material-layer">{materials.map(material => <MaterialFrame key={material.instanceId} material={material} {...props}/>)}</div>;
});
