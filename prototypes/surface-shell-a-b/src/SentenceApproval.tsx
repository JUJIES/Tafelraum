import {createRoot} from 'react-dom/client';
import {useState} from 'react';
import {t, useUiLocale} from './i18n';
import type {Capability} from './teacher-ai-action';
import './sentence-approval.css';

type Proposal = {
  title:string;
  value:string;
  capability:Capability;
  room:boolean;
  signal:AbortSignal;
  check:(event:Event)=>Promise<unknown>;
};

let showing=false;
function Approval({proposal, finish}:{proposal:Proposal; finish:(result?:unknown)=>void}){
  const english = useUiLocale()==='en';
  const [busy,setBusy] = useState(false);
  const provider = proposal.capability.protocol==='video-lab-v1' ? 'Video Lab' : 'OpenAI';
  return <section className="sentence-approval" role="region" aria-labelledby="sentence-approval-title"
    onKeyDown={event=>{event.stopPropagation();if(event.key==='Escape') finish();}}>
    <h2 id="sentence-approval-title" aria-live="polite">
      {english?'Review sentence':'Satz prüfen'} · {proposal.room?'Room Canvas':(english?'Teacher':'Lehreransicht')}
    </h2>
    <div className="sentence-approval-source">{proposal.title}</div>
    <blockquote dir="auto">{proposal.value}</blockquote>
    <p>{english ? `Sending this text to ${provider} may incur charges.` : `Das Senden dieses Textes an ${provider} kann Kosten verursachen.`}</p>
    <footer>
      <button className="action-button" type="button" onClick={()=>finish()}>{t("Abbrechen")}</button>
      <button className="action-button" type="button" disabled={busy} onClick={event=>{
        if(!event.isTrusted||busy||proposal.signal.aborted)return;
        setBusy(true);
        void proposal.check(event.nativeEvent).then(finish,()=>finish());
      }}>{busy?t("Wird geprüft …"):english?'Send once':'Einmal senden'}</button>
    </footer>
  </section>;
}

// One non-modal proposal; never queue requests or take focus from the canvas.
export function requestSentenceApproval(proposal:Proposal):Promise<unknown>{
  if(showing || proposal.signal.aborted || document.querySelector('dialog[open]'))return Promise.resolve(undefined);
  showing=true;
  const node=document.body.appendChild(document.createElement('div'));
  const root=createRoot(node);
  return new Promise(resolve=>{
    let done=false;
    const cancel=()=>finish();
    function finish(result?:unknown){
      if(done)return;
      done=true;
      showing=false;
      proposal.signal.removeEventListener('abort',cancel);
      node.remove();
      queueMicrotask(()=>root.unmount());
      resolve(result);
    }
    proposal.signal.addEventListener('abort',cancel,{once:true});
    root.render(<Approval proposal={proposal} finish={finish}/>);
  });
}
