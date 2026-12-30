import {createHash,randomUUID,randomBytes} from 'node:crypto';
import {canvasAgentProtocol,readCanvasAgentCommand} from './canvas-agent-protocol.mjs';
import {isLocalAgentRequest,teachingAgentPrefix,teachingAgentProtocol,readTeachingAgentCommand} from './teaching-agent-protocol.mjs';
function reply(res,status,value){res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(value));}
async function body(req){let size=0,parts=[];for await(const chunk of req){size+=chunk.length;if(size>256*1024)throw new Error('Auftrag zu groß.');parts.push(chunk);}return JSON.parse(Buffer.concat(parts).toString());}
/** RAM-only transport. It never reads or writes a lesson or replays delivered work. */
export function createCanvasAgentBroker({now=Date.now,leaseMs=45000,pollMs=20000,prefix='/api/canvas-agent',protocol=canvasAgentProtocol,readCommand=readCanvasAgentCommand}={}){
 const sessions=new Map();
 let closed=false;
 const validId=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
 function current(id){const s=sessions.get(id);if(!s||now()-s.seen>leaseMs){if(s){s.wake?.();sessions.delete(id);}return null;}return s;}
 // Keep full replies for recent lookups. Older IDs stay reserved until this
 // host disconnects, including expired work and reads (which may be retried
 // with a different command). Pending acknowledgements never enter this FIFO.
 function finish(s,job,status,result){
  s.jobs.delete(job.id);
  delete job.command;
  job.status=status;
  job.result=result;
  s.results.set(job.id,job);
  if(s.results.size>256){
   const oldest=s.results.keys().next().value;
   s.results.delete(oldest);
   s.retired.add(oldest);
  }
  // The canvas owns one inverse. A late acknowledgement of an older edit
  // must not replace the proof for a newer confirmed change.
  if(['apply','clip'].includes(job.type)&&result.ok&&result.applied&&result.persisted
     &&typeof result.undo?.id==='string'&&typeof result.undo.revision==='string'
     &&(!s.undo||job.order>s.undo.order)){
   s.undo={order:job.order,id:result.undo.id,revision:result.undo.revision};
  }
 }
 function retired(res){
  return reply(res,410,{code:'result_expired',error:'Das Ergebnis ist nicht mehr verfügbar. Die requestId bleibt gesperrt. Aktuellen Stand mit inspect bzw. context prüfen.'});
 }
 function expireJobs(s){
  for(const job of s.jobs.values()){
   if(job.expiresAt>now()||job.capture)continue;
   if(job.status==='queued'){
    finish(s,job,'expired',{ok:false,applied:false,persisted:false,error:'Auftrag vor Ausführung abgelaufen.'});
   }else if(job.status==='delivered'){
    job.status='unconfirmed';s.needsInspection=job.order;
   }
  }
 }
 async function capture(lessonId, elementId, signal) {
  signal?.throwIfAborted();
  const candidates = [...sessions.keys()].map(current).filter(s => s?.ready && s.lessonId === lessonId);
  if (candidates.length !== 1) throw Error('Für die Aufnahme ist genau eine Lehreransicht der Zielstunde erforderlich.');
  const [s] = candidates;
  if (!s.capture) throw Error('Diese Lehreransicht unterstützt keine native Canvasaufnahme.');
  if ([...s.jobs.values()].some(j => j.status === 'queued' || j.status === 'delivered')) throw Error('Ein Canvasauftrag läuft bereits.');
  const id = randomUUID();
  let resolve;
  const done = new Promise(settle => { resolve = settle; });
  const job = {id, command:{type:'capture',elementId}, status:'queued', expiresAt:now()+10000, capture:resolve};
  const lifetime = AbortSignal.any([AbortSignal.timeout(10000), ...(signal ? [signal] : [])]);
  const abort = () => resolve();
  lifetime.addEventListener('abort',abort,{once:true});
  s.jobs.set(id,job);
  wake(s);
  try {
   const result = await done;
   lifetime.throwIfAborted();
   if (current(s.id) !== s || result?.ok !== true || typeof result.revision !== 'string'
     || typeof result.image !== 'string' || result.image.length > 230000
     || !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(result.image)) {
    throw Error('Die sichtbare Tafel konnte nicht aufgenommen werden.');
   }
   const paths = result.materialPaths;
   const hasSources = Array.isArray(paths) && paths.length <= 160 && paths.every(path =>
    typeof path === 'string' && path.length <= 600 && !/[\\:\0]/.test(path)
    && path.split('/').every(part => part && part !== '.' && part !== '..'));
   return {image:result.image, revision:result.revision, persistent:result.persistent === true && hasSources,
    materialPaths:hasSources ? paths : []};
  } finally {
   lifetime.removeEventListener('abort',abort);
   s.jobs.delete(id);
  }
 }
 function wake(s){s.wake?.();s.wake=null;}
 const middleware=async(req,res,next)=>{
  const url=new URL(req.url??'/','http://local');if(!url.pathname.startsWith(prefix+'/'))return next();
  // Custom header prevents form/opaque-sandbox requests; exact Origin defeats other local ports.
  if(!isLocalAgentRequest(req.headers))return reply(res,403,{error:'Lokaler Agentzugriff nicht erlaubt.'});
  if(closed){res.setHeader('Connection','close');return reply(res,503,{error:'Lehreransicht nicht mehr verbunden.'});}
  try{
   if(url.pathname===prefix+'/sessions'&&req.method==='GET'){
    const entries=[...sessions.keys()].flatMap(id=>{const s=current(id);return s?.ready?[{id,lessonId:s.lessonId,title:s.title,protocol,
      ...(protocol===teachingAgentProtocol?{capabilities:{archiveWorkFinish:true,requestMaterialDeletion:true}}:{})}]:[];});return reply(res,200,{sessions:entries});
   }
   if(url.pathname===prefix+'/hosts'&&req.method==='POST'){
    const b=await body(req);if(!validId(b.lessonId)||typeof b.title!=='string'||b.title.length>300)throw new Error('Ungültige Lehreransicht.');
    for(const key of sessions.keys())current(key);if(sessions.size>=8)return reply(res,429,{error:'Zu viele Lehreransichten.'});
    const id=randomUUID(),token=randomBytes(32).toString('hex');
    sessions.set(id,{id,token,lessonId:b.lessonId,title:b.title,capture:protocol===canvasAgentProtocol&&b.capture===true,
     seen:now(),jobs:new Map(),results:new Map(),retired:new Set(),order:0,needsInspection:0,
     activities:new Map(),wake:null,polling:false,ready:false});
    return reply(res,201,{id,token,protocol});
   }
   const match=new RegExp('^'+prefix+'/sessions/([A-Za-z0-9_-]+)/(?:(poll|jobs|activity)(?:/([A-Za-z0-9_-]+))?)$').exec(url.pathname);
   if(!match)return reply(res,404,{error:'Unbekannter Agentpfad.'});
   const [,sid,kind,jid]=match,s=current(sid);if(!s)return reply(res,409,{error:'Lehreransicht nicht mehr verbunden.',code:'session_expired'});
   expireJobs(s);
   const hostCall=kind==='poll'||req.method==='PUT';
   if(hostCall&&req.headers.authorization!==`Bearer ${s.token}`)return reply(res,403,{error:'Ungültige Lehrerinstanz.'});
   if(kind==='activity'&&!jid&&protocol===teachingAgentProtocol&&req.method==='POST'){
    const notice=readTeachingAgentCommand(await body(req));
    if(notice.type!=='materialActivity')throw new Error('Ungültige Aktivitätsmeldung.');
    // Keep the start and outcome even if a fast import finishes in one poll interval.
    const key=notice.operationId+(notice.phase==='begin'?':begin':':result');
    if(s.activities.size>=64&&!s.activities.has(key))return reply(res,429,{error:'Zu viele Aktivitätsmeldungen.'});
    s.activities.set(key,notice);wake(s);return reply(res,202,{accepted:true});
   }
   if(kind==='poll'&&req.method==='DELETE'){wake(s);sessions.delete(sid);return reply(res,200,{closed:true});}
   if(kind==='poll'&&req.method==='POST'){
    if(s.polling)return reply(res,409,{error:'Lehreransicht wartet bereits.'});s.seen=now();s.polling=true;s.ready=true;
    try{
     if(!s.activities.size&&![...s.jobs.values()].some(j=>j.status==='queued'))await new Promise(resolve=>{const timer=setTimeout(done,pollMs);function disconnected(){s.ready=false;done();}function done(){clearTimeout(timer);res.off('close',disconnected);if(s.wake===done)s.wake=null;resolve();}s.wake=done;res.once('close',disconnected);});
     if(res.destroyed)return;
     if(closed){res.setHeader('Connection','close');return reply(res,200,{job:null});}
     s.seen=now();expireJobs(s);const j=[...s.jobs.values()].find(j=>j.status==='queued');const extra=s.activities.size?{activities:[...s.activities.values()]}:{};s.activities.clear();
     if(!j)return reply(res,200,{job:null,...extra});
     j.status='delivered';
     const {command}=j;
     delete j.command;
     return reply(res,200,{job:{id:j.id,command,expiresAt:j.expiresAt},...extra});
    }finally{s.polling=false;}
   }
   if(kind==='jobs'&&!jid&&req.method==='POST'){
    const b=await body(req);if(!validId(b.requestId)||b.lessonId!==s.lessonId)throw new Error('Eindeutige requestId und passende lessonId erforderlich.');
    if(s.retired.has(b.requestId))return retired(res);
    const command=readCommand(b.command),digest=createHash('sha256').update(JSON.stringify(command)).digest('base64');
    const existing=s.jobs.get(b.requestId)??s.results.get(b.requestId);
    if(existing){
     if(existing.digest!==digest)return reply(res,409,{error:'requestId gehört bereits zu einem anderen Auftrag.'});
     return reply(res,200,{id:existing.id,status:existing.status});
    }
    if(s.needsInspection&&!['inspect','context','refresh'].includes(command.type)){
     return reply(res,409,{error:'Vorheriges Ergebnis unbestätigt. Aktuellen Stand mit inspect bzw. context prüfen, bevor ein neuer Schreibauftrag beginnt.',code:'inspection_required'});
    }
    if(command.type==='undo'&&(s.undo?.id!==command.undoId||s.undo.revision!==command.expectedRevision))
     return reply(res,409,{error:'Keine bestätigte Agentenänderung in dieser Lehreransicht.'});
    if([...s.jobs.values()].some(j=>j.status==='queued'||j.status==='delivered'))return reply(res,409,{error:'Ein Agentauftrag ist noch offen.'});
    const job={id:b.requestId,command,type:command.type,order:++s.order,digest,status:'queued',result:null,expiresAt:now()+30000};s.jobs.set(job.id,job);wake(s);return reply(res,202,{id:job.id,status:job.status});
   }
   if(s.retired.has(jid))return retired(res);
   const job=s.jobs.get(jid)??s.results.get(jid);if(!job)return reply(res,404,{error:'Agentauftrag unbekannt.'});
   if(job.capture&&req.method!=='PUT')return reply(res,404,{error:'Agentauftrag unbekannt.'});
   if(kind==='jobs'&&req.method==='GET')return reply(res,200,{id:job.id,status:job.status,...(job.result?{result:job.result}:{})});
   if(kind==='jobs'&&req.method==='PUT'){
    const awaitingResult=()=>job.status==='delivered'||job.status==='unconfirmed';
    const rejectResult=()=>reply(res,409,{error:'Auftrag wurde nicht zugestellt oder bereits bestätigt.'});
    if(!awaitingResult())return rejectResult();
    const result=await body(req);
    if(!awaitingResult())return rejectResult();
    if(!result||typeof result!=='object')throw new Error('Ungültige Auftragsantwort.');
    if(job.capture){job.status='completed';job.capture(result);return reply(res,200,{received:true});}
    finish(s,job,'completed',result);s.seen=now();
    if(result.ok&&['inspect','context'].includes(job.type)&&job.order>=s.needsInspection)s.needsInspection=0;
    return reply(res,200,{received:true});
   }
   return reply(res,405,{error:'Methode nicht erlaubt.'});
  }catch(e){if(!res.headersSent)reply(res,400,{error:e.message});}
 };
 return {middleware,capture,close(){closed=true;for(const s of sessions.values())wake(s);sessions.clear();}};
}
export function createTeachingAgentBroker(options={}){return createCanvasAgentBroker({...options,prefix:teachingAgentPrefix,protocol:teachingAgentProtocol,readCommand:readTeachingAgentCommand});}
export function canvasAgentPlugin(){let broker;return{name:'tafelraum-canvas-agent',configureServer(server){broker=createCanvasAgentBroker();server.middlewares.use(broker.middleware);server.httpServer?.once('close',()=>broker.close());},configurePreviewServer(server){const b=createCanvasAgentBroker();server.middlewares.use(b.middleware);server.httpServer?.once('close',()=>b.close());}};}

export function teachingAgentPlugin(){return{name:'tafelraum-teaching-agent',configureServer(server){const b=createTeachingAgentBroker();server.middlewares.use(b.middleware);server.httpServer?.once('close',()=>b.close());},configurePreviewServer(server){const b=createTeachingAgentBroker();server.middlewares.use(b.middleware);server.httpServer?.once('close',()=>b.close());}};}
