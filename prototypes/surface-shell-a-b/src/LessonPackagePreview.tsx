import { requestPackage } from "./lesson-transfer";
import { exportToCanvas, getCommonBounds, restoreElements } from "@excalidraw/excalidraw";
import type { BinaryFiles } from "@excalidraw/excalidraw/types";
import { ExternalLink, Maximize2, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { t } from "./i18n";
import { isMaterialClip, resolveAreaClip, restoreAreaClip } from "./canvas/clip-frames";
import type { StoredCanvasSnapshot } from "./canvas/canvas-persistence";
import { openExternalWebUrl } from "./canvas/external-link";
import { lessonInteractiveMaterialUrl } from "./lesson-materials";
import { renderPdfMaterialPreview } from "./material-import";

export type PreviewItem = { kind:string; label:string; path:string; entry?:string; url?:string };
type PreviewTicket = {id:string;child?:number};
type Props = {kind:string; items:PreviewItem[]; links:string[]; ticket:PreviewTicket};

function preview(ticket:PreviewTicket,index:number,signal:AbortSignal,run=false) {
  return requestPackage("preview",ticket.id,JSON.stringify({child:ticket.child,index,run,allowHtml:run}),signal);
}

function Lightbox({title,close,children}:{title:string;close():void;children:ReactNode}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const node=dialog.current!;
    node.showModal();
    return ()=>node.close();
  },[]);
  return <dialog ref={dialog} className="lesson-package package-lightbox" aria-label={title}
    onCancel={event=>{event.stopPropagation();event.preventDefault();close();}}>
    <header><strong>{title}</strong><button type="button" aria-label={t("Schließen")} onClick={close}><X size={20}/></button></header>
    {children}
  </dialog>;
}

// Render only the template scene. Never mount a live editor or replay a media
// frame in a board thumbnail. Clip crops share the same bounded raster.
type Rect = {x:number;y:number;width:number;height:number};
type Picture = {title:string;src:string;layers:(Rect & {url:string})[]};

function Poster({picture}:{picture:Picture}) {
  const box=useRef<HTMLSpanElement>(null);
  const [size,setSize]=useState(0);
  useEffect(()=>{
    const observer=new ResizeObserver(([entry])=>setSize(entry.contentRect.width));
    observer.observe(box.current!);
    return ()=>observer.disconnect();
  },[]);
  return <span className="package-poster">
    <span ref={box} inert>
      <img alt={picture.title} src={picture.src}/>
      {size>0 && picture.layers.map(({url,x,y,width,height},i)=>
        <iframe key={i} src={url} title={picture.title} sandbox="" loading="lazy"
          referrerPolicy="no-referrer" tabIndex={-1} aria-hidden="true"
          style={{left:x*100+"%",top:y*100+"%",width:800,height:800*height/width,
            transform:"scale("+size*width/800+")"}}/>)}
    </span>
  </span>;
}

async function boardPictures(ticket:PreviewTicket,clips:boolean,items:PreviewItem[],signal:AbortSignal) {
  const {scene,files}:{scene:StoredCanvasSnapshot;files:BinaryFiles} =
    await (await preview(ticket,-1,signal)).json();
  const elements=restoreElements(scene.elements,null).filter(e=>!e.isDeleted);
  if (!elements.length) throw new Error("empty");
  const [x,y,right,bottom]=getCommonBounds(elements);
  const width=Math.max(1,right-x),height=Math.max(1,bottom-y);
  const canvas=await exportToCanvas({elements,files,exportPadding:0,maxWidthOrHeight:2048,
    appState:{exportBackground:true,viewBackgroundColor:"#fffaf1",exportWithDarkMode:false}});
  signal.throwIfAborted();
  const sx=canvas.width/width,sy=canvas.height/height;
  const ctx=canvas.getContext("2d")!;
  ctx.resetTransform();
  const frames:(Rect & {url:string})[]=[];
  const covered=new Set(elements.filter(e=>e.customData?.role==="image-cover").map(e=>e.customData?.imageId));
  for(const e of elements) {
    const title=e.customData?.sourceTitle;
    if (typeof title!=="string" || !["interactive-html","video","audio","youtube"].includes(String(e.customData?.materialKind))) continue;
    if(e.customData?.materialKind==="interactive-html" && frames.length<8 && !covered.has(e.id)
      && !e.angle && e.width>0 && e.height>0 && e.height/e.width<8) {
      const index=items.findIndex(item=>item.kind==="interactive" && item.path==="interaktiv/"+e.customData?.interactiveHtmlId);
      if(index>=0) {
        try {
          const {handle}=await (await preview(ticket,index,signal)).json();
          const url=lessonInteractiveMaterialUrl(handle,String(e.customData.interactiveHtmlId),items[index].entry!);
          frames.push({x:e.x,y:e.y,width:e.width,height:e.height,url});
          continue;
        } catch {signal.throwIfAborted();}
      }
    }
    const w=e.width*sx,h=e.height*sy;
    ctx.fillStyle="#615951";
    ctx.font="600 "+Math.max(8,Math.min(32,w/14,h/4))+"px sans-serif";
    ctx.textAlign="center";
    ctx.fillText(title,(e.x-x)*sx+w/2,(e.y-y)*sy+h/2,w*.9);
  }
  function layers(rect:Rect) {
    return frames.filter(f=>f.x>=rect.x-1 && f.y>=rect.y-1 && f.x+f.width<=rect.x+rect.width+1 &&
      f.y+f.height<=rect.y+rect.height+1).map(f=>({
        url:f.url,x:(f.x-rect.x)/rect.width,y:(f.y-rect.y)/rect.height,width:f.width/rect.width,height:f.height/rect.width,
      }));
  }
  if(!clips) return [{title:t("Tafelbild"),src:canvas.toDataURL(),layers:layers({x,y,width,height})}];
  return [...(scene.clips ?? [])].sort((a,b)=>a.number-b.number).map(clip=>{
    const rect=isMaterialClip(clip) ? elements.find(e=>e.id===clip.elementId) :
      resolveAreaClip(restoreAreaClip(clip,elements),elements) ?? clip;
    const title=t("Clip {0}",clip.number);
    if (!rect || rect.width<=0 || rect.height<=0) return {title,src:"",layers:[]};
    const tile=document.createElement("canvas");
    const scale=640/Math.max(rect.width,rect.height);
    tile.width=Math.max(1,Math.round(rect.width*scale));
    tile.height=Math.max(1,Math.round(rect.height*scale));
    const context=tile.getContext("2d")!;
    context.fillStyle="#fffaf1";
    context.fillRect(0,0,tile.width,tile.height);
    context.drawImage(canvas,(rect.x-x)*sx,(rect.y-y)*sy,rect.width*sx,rect.height*sy,0,0,tile.width,tile.height);
    return {title,layers:layers(rect),src:tile.toDataURL("image/jpeg",.88)};
  });
}

function BoardPictures({ticket,kind,items}:Pick<Props,"ticket"|"kind"|"items">) {
  const [pictures,setPictures]=useState<Picture[]>();
  const [selected,select]=useState<number>();
  useEffect(()=>{
    const controller=new AbortController();
    boardPictures(ticket,kind==="clips",items,controller.signal).then(setPictures).catch(()=>setPictures([]));
    return ()=>controller.abort();
  },[ticket,kind,items]);
  if(!pictures) return <p role="status">{t("Vorschau wird geladen…")}</p>;
  if(!pictures.length) return <p>{t("Vorschau nicht verfügbar")}</p>;
  return <div className={"package-pictures "+kind}>
    {pictures.map(({title,src},index)=><button type="button" key={title} disabled={!src} onClick={()=>select(index)}>
      {src && <Poster picture={pictures[index]}/>}
      <span>{title} <Maximize2 size={14}/></span>
    </button>)}
    {selected!==undefined && <Lightbox title={pictures[selected].title} close={()=>select(undefined)}>
      <Poster picture={pictures[selected]}/>
    </Lightbox>}
  </div>;
}

function Material({ticket,item,index}:{ticket:PreviewTicket;item:PreviewItem;index:number}) {
  const [large,setLarge]=useState(false);
  const [source,setSource]=useState<{src:string;active:boolean}>();
  const [failed,setFailed]=useState(false);
  const html=item.kind==="interactive";
  const media=item.kind==="audio" || item.kind==="video";
  const active=large && html;
  const src=source?.active===active ? source.src : "";
  const loadMedia=media && large;
  useEffect(()=>{
    if(media && !loadMedia) return;
    const controller=new AbortController();
    const {signal}=controller;
    let url="";
    async function load() {
      const response=await preview(ticket,index,signal,active);
      if(html) {
        const {handle}=await response.json();
        return lessonInteractiveMaterialUrl(handle,item.path.split("/").at(-1)!,item.entry!);
      }
      if(item.kind==="pdf") return (await renderPdfMaterialPreview(await response.arrayBuffer(),signal)).src;
      const blob=await response.blob();
      signal.throwIfAborted();
      return url=URL.createObjectURL(blob);
    }
    setSource(undefined);
    setFailed(false);
    void load().then(value=>{if(!signal.aborted)setSource({src:value,active});}).catch(()=>{if(!signal.aborted)setFailed(true);});
    return ()=>{controller.abort();if(url)URL.revokeObjectURL(url);};
  },[ticket,item,index,active,media,loadMedia,html]);
  const name=item.path.split("/").at(-1);
  const content=failed ? <span>{t("Vorschau nicht verfügbar")}</span> :
    !src ? <span role="status">{t("Vorschau wird geladen…")}</span> :
    html ? <iframe key={src} title={item.label} src={src} sandbox={active ? "allow-scripts" : ""}
      referrerPolicy="no-referrer" tabIndex={active ? 0 : -1}/> :
    item.kind==="audio" ? <audio controls src={src}/> :
    item.kind==="video" ? <video controls src={src}/> : <img alt={item.label} src={src}/>;
  return <>
    <button type="button" className="package-material" onClick={()=>setLarge(true)}>
      {!media && <span className="package-thumb" inert aria-hidden="true">{!large && content}</span>}
      <span>{item.label}{!html && name!==item.label && <small>{name}</small>}
        <small>{html ? t("Ausprobieren") : item.kind==="pdf" ? t("Erste Seite") : t("Vorschau ansehen")}</small>
      </span>
      <Maximize2 size={16}/>
    </button>
    {large && <Lightbox title={item.label} close={()=>setLarge(false)}>{content}</Lightbox>}
  </>;
}

export function PackagePreview({kind,items,links,ticket}:Props) {
  const [limit,setLimit]=useState(4);
  const [failed,setFailed]=useState(false);
  if(kind==="board" || kind==="clips") return <BoardPictures ticket={ticket} kind={kind} items={items}/>;
  if(kind==="links") return <>
    {links.map(url=>{
      const label=items.find(item=>item.url===url)?.label;
      const content=<><span>{label && <strong>{label}</strong>}<bdi>{url}</bdi></span><ExternalLink size={16}/></>;
      return <a key={url} className="package-link" href={url} target="_blank" rel="noopener noreferrer"
        onClick={event=>{
          if ("__TAURI_INTERNALS__" in window) {
            event.preventDefault();
            void openExternalWebUrl(url).catch(()=>setFailed(true));
          }
        }}>{content}</a>;
    })}
    {failed && <p role="alert">{t("Dieser Link kann nicht geöffnet werden.")}</p>}
  </>;
  const group=items.map((item,index)=>({item,index})).filter(({item})=>item.kind===kind);
  return <div className="package-group">
    {group.slice(0,limit).map(({item,index})=><Material key={index} {...{item,index,ticket}}/>)}
    {group.length>limit && <button type="button" onClick={()=>setLimit(n=>n+4)}>{t("Mehr anzeigen")}</button>}
  </div>;
}
