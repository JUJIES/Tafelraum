import { RoomMaterialStroke } from "./RoomMaterialStroke";
import { t, useUiLocale } from "../i18n";
import type {RoomVideoStatus} from './room-video-status';
import { useLayoutEffect, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Volume2 } from 'lucide-react';
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import { pigmentDuration } from "../canvas/pigment-renderer";
import { FrostedCover } from "../canvas/FrostedCover";
import { getInteractiveHtmlCoverProjection } from '../canvas/interactive-html-embed';
import { getYouTubeEmbedUrl } from '../canvas/youtube-embed';
import { roomMediaPosition, type RoomMedia } from './room-media';
import { getYouTubeCurrentTimeFromMessage } from '../canvas/youtube-embed';
import './room-media.css';

function formatTime(value:number) {
  const seconds=Math.floor(Math.max(0,value));
  return `${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`;
}

export function RoomMediaLayer({media,api,onReady,onError,output=false,onStatus}:{media:RoomMedia;api:ExcalidrawImperativeAPI;onReady?():void;onError?(message:string):void;output?:boolean;onStatus?(status:RoomVideoStatus,sequence:number):void}) {
  useUiLocale();
  const video=useRef<HTMLVideoElement>(null);
  const iframe=useRef<HTMLIFrameElement>(null);
  const [loaded,setLoaded]=useState(false);
  const [loadError,setLoadError]=useState<string|null>(null);
  const errorCallback=useRef(onError);errorCallback.current=onError;
  const readyRef=useRef(false);
  const [,refresh]=useState(0);
  const appliedSequence=useRef(0),initialized=useRef(false),requestedPlaying=useRef(false);
  // One retry per mounted source. Keep commands queued until loadeddata.
  const retried=useRef(false);
  const retryTimer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
  useEffect(()=>{
    retried.current=false;
    return ()=>clearTimeout(retryTimer.current);
  },[media.sourceUrl,media.attempt]);
  const videoFailed=(player:HTMLVideoElement)=>{
    if(!initialized.current&&!retried.current){
      retried.current=true;
      retryTimer.current=setTimeout(()=>{
        if(video.current===player&&player.error&&!readyRef.current)player.load();
      },400);
      return;
    }
    const message=t("Video konnte im Raumfenster nicht geladen werden.");
    setLoadError(message);
    errorCallback.current?.(message);
  };
  const youtubeStatus=useRef<RoomVideoStatus>({playing:false,position:0,duration:0,volume:1});
  const youtubeOrigin='https://www.youtube-nocookie.com';
  const youtubeUrl=useMemo(()=>{
    if(!media.videoId)return '';
    const url=new URL(getYouTubeEmbedUrl(media.videoId,window.location.origin));
    url.searchParams.set('controls','0');
    url.searchParams.set('mute','1');
    return url.href;
  },[media.videoId]);
  useEffect(()=>api.onScrollChange(()=>refresh(value=>value+1)),[api]);
  useEffect(()=>{setLoaded(false);setLoadError(null);readyRef.current=false;},[media.id,media.sourceUrl,media.videoId,media.attempt]);
  useEffect(()=>{
    if(media.kind!=='youtube'||loaded)return;
    const timer=setTimeout(()=>{
      if(readyRef.current)return;
      const message=t("YouTube konnte im Raumfenster nicht geladen werden.");
      setLoadError(message);errorCallback.current?.(message);
    },8000);
    return()=>clearTimeout(timer);
  },[media.kind,media.id,media.attempt,loaded]);
  useEffect(()=>{if(!output||media.kind==='audio')onReady?.();},[media.id,media.kind,onReady]);
  useEffect(()=>{
    if(media.kind!=='youtube')return;
    const receive=(event:MessageEvent)=>{
      if(event.source!==iframe.current?.contentWindow
        ||(event.origin!==youtubeOrigin&&event.origin!=='https://www.youtube.com'))return;
      let payload:unknown=event.data;
      if(typeof payload==='string'){
        try{payload=JSON.parse(payload) as unknown;}catch{return;}
      }
      if(!payload||typeof payload!=='object'||!('event' in payload)
        ||!['onReady','infoDelivery'].includes(String(payload.event)))return;
      if(!readyRef.current){readyRef.current=true;setLoadError(null);setLoaded(true);onReady?.();}
      const currentTime=getYouTubeCurrentTimeFromMessage(payload);
      const info=(payload as {info?:{playerState?:number;duration?:number;volume?:number}}).info;
      if(output&&initialized.current&&currentTime!==null&&info){
        youtubeStatus.current={position:currentTime,duration:Number.isFinite(info.duration)?info.duration!:youtubeStatus.current.duration,
          playing:typeof info.playerState==='number'?info.playerState===1:youtubeStatus.current.playing,volume:typeof info.volume==='number'?info.volume/100:youtubeStatus.current.volume};
        onStatus?.(youtubeStatus.current,appliedSequence.current);
      }
    };
    window.addEventListener('message',receive);return()=>window.removeEventListener('message',receive);
  },[media.kind,media.videoId,onReady,output,onStatus]);
  const sendYouTube=(func:string,args:unknown[]=[])=>iframe.current?.contentWindow?.postMessage(
    JSON.stringify({event:'command',func,args}),youtubeOrigin);
  useEffect(()=>{
    if(!output||!loaded)return;
    const player=video.current;
    const play=()=>{
      requestedPlaying.current=true;
      if(media.kind==='youtube'){sendYouTube('unMute');sendYouTube('playVideo');return;}
      if(player?.ended)player.currentTime=0;
      if(player?.paused)void player.play().then(()=>{
        if(!requestedPlaying.current||video.current!==player)player.pause();
      }).catch(error=>{
        if(!requestedPlaying.current||video.current!==player)return;
        errorCallback.current?.(error?.name==='NotAllowedError'
          ?t("Wiedergabe blockiert. Klicke einmal ins Raumfenster und dann hier auf „Abspielen“.")
          :t("Wiedergabe blockiert. Bitte erneut auf Abspielen klicken."));
      });
    };
    const pause=()=>{requestedPlaying.current=false;if(media.kind==='youtube')sendYouTube('pauseVideo');else player?.pause();};
    const seek=(position:number)=>{if(media.kind==='youtube')sendYouTube('seekTo',[position,true]);else if(player)player.currentTime=position;};
    const volume=(value:number)=>{if(media.kind==='youtube')sendYouTube('setVolume',[value*100]);else if(player)player.volume=value;};
    const commands=media.commands;
    const initializing=!initialized.current;
    const pendingValue=<T,>(entry:{sequence:number;value:T}|undefined)=>
      entry&&entry.sequence>appliedSequence.current?entry.value:undefined;
    // The local file has not played while loading. Do not skip its opening frames.
    const initialPosition=media.kind==='video'?media.position:roomMediaPosition(media);
    const position=pendingValue(commands?.position)??(initializing?initialPosition:undefined);
    const gain=pendingValue(commands?.volume)??(initializing?media.volume??1:undefined);
    const playing=pendingValue(commands?.playing)??(initializing?media.playing:undefined);
    initialized.current=true;
    appliedSequence.current=Math.max(appliedSequence.current,commands?.sequence??0,initializing?media.commandSequence??0:0);

    const paused=media.suspended||playing===false;
    // Seeking a cued YouTube video can start it. Keep a paused seek silent.
    if(paused&&media.kind==='youtube')sendYouTube('mute');
    if(gain!==undefined)volume(gain);
    if(position!==undefined)seek(position);
    if(paused)pause();
    else if(playing===true)play();
  },[media.id,media.kind,media.commands,media.suspended,loaded,output]);
  const statusCallback=useRef(onStatus);statusCallback.current=onStatus;
  useEffect(()=>{
    if(!output||media.kind!=='video')return;
    const send=()=>{const player=video.current;if(player&&initialized.current)statusCallback.current?.({playing:!player.paused&&!player.ended,position:player.currentTime,duration:Number.isFinite(player.duration)?player.duration:0,volume:player.volume},appliedSequence.current);};
    const currentPlayer=video.current;const timer=setInterval(send,100);send();return()=>{clearInterval(timer);requestedPlaying.current=false;currentPlayer?.pause();};
  },[output,media.kind,media.id]);
  const state=api.getAppState(),zoom=state.zoom.value;
  const docked=media.outsideTarget&&media.kind==='youtube';
  const hidden=media.outsideTarget&&!docked;
  const width=media.width*zoom,height=media.height*zoom;
  const style={left:(media.x+state.scrollX)*zoom,top:(media.y+state.scrollY)*zoom,width,height,
    '--room-media-zoom':zoom,
    transform:`rotate(${media.angle}rad)`} as CSSProperties;
  const cover=getInteractiveHtmlCoverProjection(width,height,media.cover??null);
  return <div className={`room-media${docked?' is-docked':''}${hidden?' is-offscreen':''}${!docked&&!media.glass&&cover.fullyCovered?' is-fully-covered':''}`}
    style={docked?undefined:style} aria-hidden={hidden||undefined} aria-label={media.title}>
    <div className="room-media__visibility" style={docked||media.glass?undefined:{clipPath:cover.clipPath}}>
      {!output&&media.kind!=='audio'&&<div className="room-media__audio"><strong>{media.title}</strong><span>{t("Wiedergabe im Room")}</span></div>}
      {output&&media.kind==='video'&&<video ref={video} src={media.sourceUrl} muted={!output} playsInline preload="auto"
        onLoadedData={()=>{if(!readyRef.current){readyRef.current=true;setLoaded(true);onReady?.();}}}
        onError={event=>videoFailed(event.currentTarget)}/>}
      {output&&media.kind==='youtube'&&<iframe ref={iframe} src={youtubeUrl} title={media.title}
        allow="autoplay; encrypted-media; picture-in-picture"
        onLoad={()=>iframe.current?.contentWindow?.postMessage(JSON.stringify({event:'listening',id:media.id}),youtubeOrigin)}/>}
      {media.kind==='audio'&&<div className="room-media__audio"><Volume2 aria-hidden="true"/>
        <strong>{media.title}</strong><span>{formatTime(roomMediaPosition(media))}</span></div>}
      {loadError&&<div className="room-media__error" role="alert">{t(loadError)}</div>}
    </div>
    {!docked&&media.annotations.length>0&&<svg className="room-media__annotations" viewBox={`0 0 ${media.width} ${media.height}`} preserveAspectRatio="none">
      {media.annotations.map((annotation,index)=>annotation.kind==='stroke'
        ? <RoomMaterialStroke key={index} annotation={annotation} />
        :<foreignObject key={index} x={annotation.x-annotation.width/2} y={annotation.y-annotation.height/2}
          width={annotation.width} height={annotation.height} opacity={annotation.opacity}
          transform={`rotate(${annotation.angle*180/Math.PI} ${annotation.x} ${annotation.y})`}>
          <div className="room-media__annotation-text" style={{color:annotation.color,fontSize:annotation.fontSize,
            lineHeight:annotation.lineHeight,textAlign:annotation.textAlign}}>{annotation.text}</div>
        </foreignObject>)}</svg>}
    {!docked && media.annotations.map((note,index) => note.roomGlass &&
      <FrostedCover key={index} width={note.width*zoom} height={note.height*zoom}
        style={{left:note.x*zoom, top:note.y*zoom, zIndex:3, transform:`translate(-50%, -50%) rotate(${note.angle}rad)`}}/>)}
    {!docked && !hidden && <RoomMediaCover key={media.id} media={media} width={width} height={height}/>}
  </div>;
}

function RoomMediaCover({media,width,height}: {media: RoomMedia; width: number; height: number}) {
  const previous = useRef<RoomMedia["cover"]>(undefined);
  const [leaving,setLeaving] = useState<RoomMedia["cover"]>();
  // Keep the same video decoder alive while the last pigment settles.
  const covered = Boolean(media.cover);
  useLayoutEffect(() => {
    if (covered) {
      previous.current = media.pigment ? media.cover : undefined;
      setLeaving(undefined);
    } else if (previous.current && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setLeaving(previous.current);
      const timer = window.setTimeout(() => setLeaving(undefined),pigmentDuration.reveal);
      return () => window.clearTimeout(timer);
    }
  },[covered,media.cover,media.pigment]);
  const rect = media.cover ?? leaving;
  if (!rect || (covered && !media.glass)) return null;
  return <FrostedCover transition={covered ? undefined : "reveal"}
    pigment={media.pigment || !covered ? {rect, angle:media.angle,videoId:media.id} : undefined}
    width={width*rect.width} height={height*rect.height}
    style={{left:width*rect.x,top:height*rect.y,zIndex:3}}/>;
}
