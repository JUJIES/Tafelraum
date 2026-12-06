import { t, useUiLocale } from "../i18n";
import {useEffect,useRef,useState} from 'react';
import {Replayer} from 'rrweb';
import 'rrweb/dist/style.css';
import './app-mirror.css';
import {readAppViewEvents,type AppViewEvent} from '../canvas/embedded-app-mirror';
const leaseInterval=1500;
const disconnectAfter=4000;
type Replay={player:Replayer;node:HTMLDivElement;observer:MutationObserver|null;ready:boolean};
/** Local visual replica. rrweb's nested frame has scripts/forms disabled; the provider never runs here. */
export function AppMirrorSurface({channel:token,onReady}:{channel:string;onReady():void}){
  useUiLocale();
 const root=useRef<HTMLDivElement>(null),ready=useRef(onReady);ready.current=onReady;
 const [status,setStatus]=useState(t("Wird verbunden"));
 useEffect(()=>{
  if(!root.current||!/^[a-f0-9-]{36}$/.test(token))return;
  const channel=new BroadcastChannel(`tafelraum-app-view:${token}`),viewer=crypto.randomUUID();
  let current:Replay|null=null,retired:Replay|null=null,meta:AppViewEvent|null=null;
  let epoch=-1,sequence=0,last=Date.now(),disposed=false,hasBaseline=false;
  function drop(replay:Replay|null){replay?.observer?.disconnect();replay?.player.destroy();replay?.node.remove();}
  function reset(){drop(current);drop(retired);current=null;retired=null;meta=null;epoch=-1;sequence=0;hasBaseline=false;}
  function showConfirmedReplay(replay:Replay){
   if(replay.node.style.visibility!=='visible'||Date.now()-last>disconnectAfter)return;
   setStatus('');
   if(!replay.ready){replay.ready=true;ready.current();}
  }
  function begin(){
   // Full snapshots bound rrweb's own event history too. Swap only after the new DOM is complete.
   drop(retired);retired=current;
   const node=document.createElement('div');Object.assign(node.style,{position:'absolute',inset:'0',visibility:'hidden'});root.current!.append(node);
   const player=new Replayer([],{root:node,liveMode:true,mouseTail:false,triggerFocus:false,showWarning:false,
     insertStyleRules:['html{pointer-events:none!important}'],UNSAFE_replayCanvas:false});
   const replay:Replay={player,node,observer:null,ready:false};current=replay;
   player.iframe.tabIndex=-1;
   player.iframe.setAttribute('allow',"autoplay 'none'; camera 'none'; microphone 'none'");
   player.on('fullsnapshot-rebuilded',()=>{
    if(disposed||current!==replay||!hasBaseline)return;
    const doc=player.iframe.contentDocument;
    const silence=()=>doc?.querySelectorAll('audio,video').forEach(node=>{const media=node as HTMLMediaElement;media.muted=true;media.autoplay=false;media.pause();});
    silence();if(doc){replay.observer=new MutationObserver(silence);replay.observer.observe(doc,{childList:true,subtree:true});}
    node.style.visibility='visible';drop(retired);retired=null;showConfirmedReplay(replay);
   });
   player.startLive(Date.now()-120);
  }
  channel.onmessage=({data})=>{
   if(disposed||!data)return;
   if(data.kind==='closed'){reset();setStatus("Verbindung unterbrochen");return;}
   if(!['snapshot','events'].includes(data.kind)||!Number.isSafeInteger(data.epoch)||data.epoch<0||!Number.isSafeInteger(data.sequence)||data.sequence<1)return;
   const snapshot=data.kind==='snapshot';
   const sameEpoch=epoch===data.epoch;
   if(data.epoch<epoch||(sameEpoch&&data.sequence<sequence))return;
   const events=readAppViewEvents(data.events,snapshot);if(!events)return;
   const latestMeta=[...events].reverse().find(event=>event.type===4);
   const full=events.map(event=>event.type).lastIndexOf(2);
   if(snapshot){
    if(full<0||!latestMeta)return;
    if(sameEpoch&&data.sequence===sequence&&hasBaseline&&current){
     last=Date.now();showConfirmedReplay(current);return;
    }
   }else if(sameEpoch){
    if(data.sequence===sequence)return;
    if(sequence&&data.sequence!==sequence+1){
     reset();epoch=data.epoch;sequence=data.sequence;
     setStatus("Verbindung unterbrochen");channel.postMessage({kind:'request',viewer});return;
    }
   }
   if(!sameEpoch||snapshot){meta=null;hasBaseline=false;}
   epoch=data.epoch;sequence=data.sequence;
   if(latestMeta)meta=latestMeta;
   let apply=events;
   if(full>=0){if(!meta)return;begin();hasBaseline=true;apply=[meta,...events.slice(full)];}
   if(!hasBaseline||!current)return;
   last=Date.now();showConfirmedReplay(current);
   for(const event of apply)current.player.addEvent(event as Parameters<Replayer['addEvent']>[0]);
  };
  channel.postMessage({kind:'request',viewer});
  const timer=setInterval(()=>{
   channel.postMessage({kind:'lease',viewer});
   const idle=Date.now()-last;
   if(idle>disconnectAfter)setStatus("Verbindung unterbrochen");
   // Leases have no reply. Probe the publisher before an idle replay expires.
   if(idle>=disconnectAfter-leaseInterval)channel.postMessage({kind:'request',viewer});
  },leaseInterval);
  return()=>{disposed=true;clearInterval(timer);channel.postMessage({kind:'release',viewer});channel.close();reset();};
 },[token]);
 return <div className="app-mirror-surface" aria-label={t("Eingebettete App in der Raumansicht")}><div ref={root}/>{status&&<div className="app-mirror-status" role="status">{t(status)}</div>}</div>;
}
