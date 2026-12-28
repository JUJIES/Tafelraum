import {validSentenceRequest, validSentenceResult} from '../../sentence-check-contract.mjs';
import {invoke} from '@tauri-apps/api/core';
import {emitTo,listen} from '@tauri-apps/api/event';
import {aiWindow,hasNativeAi,teacherRequest,type Capability} from '../teacher-ai-action';
import {requestSentenceApproval} from '../SentenceApproval';

const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const roomEvent='tafelraum-sentence-request';
type Message={action:'ask'|'cancel'|'probe'|'ready'|'result';channel:string;instance:string;endpoint:string;id:string;body?:string;result?:unknown;probe?:string};

export function sentenceCheckEndpoint(source:string, origin:string){
  let url:URL;
  try{url=new URL(source,origin);}catch{return null;}
  if(url.origin!==origin)return null;
  const match=/^\/api\/archive\/lessons\/([^/]+)\/materials\/interactive\/([^/]+)\/.+$/.exec(url.pathname)
    ?? /^\/__material\/[a-f0-9]{64}\/([^/]+)\/([^/]+)\/.+$/.exec(url.pathname);
  if(!match)return null;
  return `/api/archive/lessons/${match[1]}/materials/interactive/${match[2]}/sentence-check`;
}

function parseInput(body:unknown){
  if(typeof body!=='string'||new TextEncoder().encode(body).length>4096)return null;
  let data;
  try{data=JSON.parse(body);}catch{return null;}
  if(!validSentenceRequest(data,data?.projectId))return null;
  return {value:data.value,projectId:data.projectId};
}

function feedback(result:unknown){
  if(validSentenceResult(result))return {correct:result.correct,feedback:result.feedback};
}

// Only the real output layer calls this in Room. Its passive playback query on
// ordinary (non-player) HTML silences audio; it does not identify a preview.
export function bindSentenceCheckFrame(iframe:HTMLIFrameElement,source:string){
  const role=aiWindow(), endpoint=sentenceCheckEndpoint(source,location.origin);
  const room=role==='room-canvas';
  const channel=room?new URL(location.href).searchParams.get('channel')??'':'';
  const instance=room?iframe.closest<HTMLElement>('[data-room-material-id]')?.dataset.roomMaterialId
    :iframe.closest<HTMLElement>('[data-canvas-element-id]')?.dataset.canvasElementId;
  if(!role||!endpoint||!instance||(room&&!uuid.test(channel)))return ()=>{};
  // Room may render its worksheets in the same-origin logical viewport.
  const owner=iframe.ownerDocument;
  if(!owner.defaultView)return ()=>{};
  const view=owner.defaultView;
  const initial=iframe.getAttribute('src');
  if(!initial||iframe.src!==new URL(source,location.origin).href)return ()=>{};
  let disposed=false, last=-Infinity;
  type Pending={id:string;origin:string;controller:AbortController;reply:(result?:unknown)=>void;
    probe:()=>Promise<boolean>;ready:(token:string)=>void};
  let pending:Pending|undefined;
  let packageUrl:string|undefined;
  // Do not trust an opaque sender's claimed URL or the iframe's unchanged src.
  // The desktop server redirects the original entry to a per-session, per-package
  // unguessable path. Resolve it ourselves, never fetch a child-supplied URL.
  async function resolvePackage(signal:AbortSignal){
    if(packageUrl)return packageUrl;
    const response=await fetch(iframe.src,{mode:'same-origin',cache:'no-store',signal});
    await response.body?.cancel();
    const url=new URL(response.url);
    if(!response.ok||!url.pathname.startsWith('/__material/')||
       sentenceCheckEndpoint(url.href,location.origin)!==endpoint)throw Error('Unavailable');
    return packageUrl=url.href;
  }
  const current=()=>!disposed&&iframe.isConnected&&iframe.getAttribute('src')===initial&&
    iframe.getAttribute('sandbox')==='allow-scripts'&&!iframe.closest('[inert],.is-fully-covered,[aria-hidden="true"]')&&
    !iframe.closest<HTMLElement>('.interactive-html-canvas-frame__visibility,.live-interactive-material__visibility')?.style.clipPath&&
    iframe.getClientRects().length>0&&view.getComputedStyle(iframe).visibility==='visible';
  const isOpen=(id:string)=>invoke<boolean>('room_display_transition',{channel:id,action:'isOpen'});
  const send=(message:Message)=>emitTo(room?'main':'room-canvas',roomEvent,message);
  const cancel=()=>pending?.reply();
  // Use an independent deadline for a teacher decision and a longer ceiling
  // including the provider round trip. The sandbox client expires last.
  function start(id:string,origin:string,respond:(result?:unknown)=>void,port?:MessagePort){
    const controller=new AbortController();
    const timer=window.setTimeout(()=>reply(),48000);
    const observer=new MutationObserver(()=>{if(!current())reply();});
    const host=iframe.closest('[data-room-material-id],[data-canvas-element-id]');
    if(host)observer.observe(host,{attributes:true,subtree:true,childList:true,
      attributeFilter:['inert','aria-hidden','src','sandbox','style','class']});
    function reply(result?:unknown){
      if(pending?.controller!==controller)return;
      pending=undefined;
      clearTimeout(timer);
      observer.disconnect();
      controller.abort();
      respond(feedback(result));
    }
    let acknowledge:((token:string,href?:string)=>void)|undefined;
    function probe(){
      if(acknowledge||controller.signal.aborted)return Promise.resolve(false);
      const token=crypto.randomUUID();
      return new Promise<boolean>(resolve=>{
        const abort=()=>finish(false);
        const expiry=window.setTimeout(abort,700);
        controller.signal.addEventListener('abort',abort,{once:true});
        function finish(ok:boolean){
          clearTimeout(expiry);
          controller.signal.removeEventListener('abort',abort);
          acknowledge=undefined;
          resolve(ok&&!controller.signal.aborted&&current());
        }
        acknowledge=(value,href)=>{
          if(value===token)finish(port?Boolean(packageUrl)&&href===packageUrl:true);
        };
        if(port)port.postMessage({type:'probe',probe:token});
        else void send({action:'probe',channel:origin,instance:instance!,endpoint:endpoint!,id,probe:token})
          .catch(()=>finish(false));
      });
    }
    if(port)port.onmessage=({data})=>{
      if(data?.type==='cancel')reply();
      if(data?.type==='ready')acknowledge?.(data.probe,data.href);
    };
    pending={id,origin,controller,reply,probe,ready:(token:string)=>acknowledge?.(token)};
    return pending;
  }

  async function review(body:string,origin:string,id:string,respond:(result?:unknown)=>void,port?:MessagePort){
    const input=parseInput(body);
    if(!input||pending||!current()||performance.now()-last<900){respond();return;}
    last=performance.now();
    const item=start(id,origin,respond,port);
    const signal=item.controller.signal;
    const valid=()=>pending===item&&current()&&!signal.aborted;
    const deadline=window.setTimeout(item.reply,20000);
    try{
      if(!await hasNativeAi()||(origin&&!await isOpen(origin))||!valid())return;
      if(port)await resolvePackage(signal);
      if(!await item.probe()||!valid())return;
      const response=await fetch(endpoint!.slice(0,-'/sentence-check'.length),{signal,cache:'no-store',redirect:'error'});
      if(!response.ok)return;
      const descriptor=await response.json();
      const capability:Capability=descriptor.sentenceCheck;
      if(!valid()||!['tafelraum-v1','video-lab-v1'].includes(capability?.protocol)||capability.projectId!==input.projectId)return;
      const result=await requestSentenceApproval({signal,room:Boolean(origin),value:input.value,capability,
        title:descriptor.title,check:async event=>{
          clearTimeout(deadline);
          if(!await item.probe()||(origin&&!await isOpen(origin)))return;
          if(!valid())return;
          const response=await teacherRequest(event,{method:'POST',url:endpoint!,body,capability,current:valid,
            signal:AbortSignal.any([signal,AbortSignal.timeout(26000)])});
          if(response.ok&&valid())return response.json();
        }});
      if(valid())item.reply(result);
    }catch{ /* Cancellation or unavailable checks never become a learning answer. */ }
    finally{clearTimeout(deadline);item.reply();}
  }

  function receive(event:MessageEvent){
    if(!event.isTrusted||event.origin!=='null'||event.source!==iframe.contentWindow||!current())return;
    if(event.data?.type!=='tafelraum:sentence-check'||event.ports.length!==1)return;
    const port=event.ports[0];
    // A child cannot choose or reuse the Room correlation ID across documents.
    const id=crypto.randomUUID();
    const respond=(result?:unknown)=>{
      port.postMessage({type:'result',...(result&&current()?{result}:{error:true})});
      port.close();
    };
    const bounds=iframe.getBoundingClientRect();
    if(bounds.right<=0||bounds.bottom<=0||bounds.left>=view.innerWidth||bounds.top>=view.innerHeight||
       pending||!owner.hasFocus()||owner.activeElement!==iframe||!view.navigator.userActivation?.isActive){respond();return;}
    let body;
    try{body=JSON.stringify(event.data.request);}catch{respond();return;}
    if(!parseInput(body)){respond();return;}
    if(!room){void review(body,'',id,respond,port);return;}
    const message={channel,instance:instance!,endpoint:endpoint!,id};
    const item=start(id,'',result=>{
      if(!result)void send({...message,action:'cancel'}).catch(()=>{});
      respond(result);
    },port);
    void resolvePackage(item.controller.signal).then(async()=>{
      if(!await item.probe()||pending!==item){item.reply();return;}
      await send({...message,action:'ask',body});
    }).catch(()=>item.reply());
  }

  const listening=listen<Message>(roomEvent,({payload:m})=>{
    if(!m||m.instance!==instance||m.endpoint!==endpoint||typeof m.channel!=='string'||!uuid.test(m.channel)
      ||typeof m.id!=='string'||!uuid.test(m.id)||!current())return;
    const {id,channel:origin}=m;
    if(room){
      if(origin!==channel||pending?.id!==id)return;
      if(m.action==='result')pending.reply(m.result);
      if(m.action==='probe'&&m.probe&&uuid.test(m.probe)){
        const item=pending;
        void item.probe().then(ok=>{
          if(ok&&pending===item)return send({...m,action:'ready'});
          item.reply();
        }).catch(()=>item.reply());
      }
    }else if(m.action==='ask'&&typeof m.body==='string'){
      void review(m.body,origin,id,result=>void send({action:'result',channel:origin,instance,endpoint,id,result}).catch(()=>{}));
    }else if(pending?.origin===origin&&pending.id===id){
      if(m.action==='cancel')cancel();
      if(m.action==='ready'&&m.probe)pending.ready(m.probe);
    }
  },{target:role}).catch(()=>undefined);
  view.addEventListener('message',receive);
  iframe.addEventListener('load',cancel);
  view.addEventListener('pagehide',cancel);
  return ()=>{
    disposed=true;
    cancel();
    view.removeEventListener('message',receive);
    iframe.removeEventListener('load',cancel);
    view.removeEventListener('pagehide',cancel);
    void listening.then(stop=>stop?.()).catch(()=>{});
  };
}
