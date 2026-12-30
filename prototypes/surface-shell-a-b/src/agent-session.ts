import {useEffect, useState} from 'react';
import {t} from './i18n/translate.ts';

// One teacher shell per document. Standalone chat clients never register
// a teacher. Once registered, a disconnected shell must never select a peer.
let teacher: string | null | undefined;

export function bindTeachingSession(id: string | null) {
  teacher = id;
}

export function teachingSessionHeaders(action: string): Record<string, string> {
  if (teacher === undefined || !['turn', 'artifact-adopt', 'lesson'].includes(action)) return {};
  if (!teacher) throw Error(t('Diese Lehreransicht ist noch nicht verbunden. Versuche es gleich erneut.'));
  return {'X-Tafelraum-Teaching-Session': teacher};
}

// A restored document needs new hosts because pagehide releases both leases.
export function useAgentPageGeneration() {
  const [generation, setGeneration] = useState(0);
  useEffect(() => {
    const resume = (event: PageTransitionEvent) => {
      if (event.persisted) setGeneration(value => value + 1);
    };
    window.addEventListener('pageshow', resume);
    return () => window.removeEventListener('pageshow', resume);
  }, []);
  return generation;
}

/** Release a local host even when React never unmounts before a document reload. */
export function releaseAgentSession(prefix:string,session:{id:string;token:string}){
  void fetch(prefix+'/sessions/'+session.id+'/poll',{
    method:'DELETE',keepalive:true,
    headers:{'X-Tafelraum-Agent':'1',Authorization:'Bearer '+session.token},
  }).then(response => {
    // The host has closed the session. Release the unused acknowledgement
    // stream so repeated lesson switches do not retain network buffers.
    return response.body?.cancel();
  }).catch(()=>{});
}
