import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { Maximize2, Minimize2, Sun, Moon, Timer, Play, RotateCcw, Activity, Sparkles } from 'lucide-react';
import { TimerFace } from '../src/widgets/TimerFace';
import { TimerRuntime, type TimerState } from '../src/widgets/timer';
import { timerDialLabels, timerDialPoint, timerDialStops } from '../src/widgets/timer-dial';
import { TimerSound } from '../src/widgets/timer-sound';
import '../src/widgets/timer-widget.css';
import './lab.css';
import { standard, Workshop, type Profile } from './workshop';
import { Digits } from './digits';
import './workshop.css';
import { attachMaterial } from './material';

const sound = new TimerSound();
const clock = new TimerRuntime({onPrepareSound: preview => void sound.activate(preview), onAlarm: () => sound.play(), onTick: () => sound.tick()});
const id = 'study';
clock.reconcile([{id, durationSeconds: 300, soundEnabled: true, tickEnabled: false}]);
const styles = ['Precision','Liquid Jade','Ambient','Jade Precision'];
const descriptions = ['Feine Skala · Keramik','Fließendes Glas · Lichtreflexe','Weiches Licht · Transparenz','Glasring · Eingelassenes Zifferblatt'];

// TimerFace removes its interactive stops immediately on start. Only their
// ink lingers, without focusable controls or a second hit target.
function FadingScale({seconds}:{seconds:number}) {
  return <div className="outgoing" aria-hidden="true">
    {timerDialStops.map((value,i)=>{
      const point=timerDialPoint(i/10,122);
      return <span key={value} className="timer-widget__stop" data-active={value===seconds}
        style={{left:point.x,top:point.y,'--delay':(10-i)*.055} as React.CSSProperties}>{timerDialLabels[i]}</span>;
    })}
  </div>;
}

function Study({index, state, solo, expand, light, shader,profile,update}: {
  profile:Profile;update:(p:Profile)=>void;index:number; state:TimerState; solo:boolean; expand:()=>void; light:boolean; shader:boolean;
}) {
  const hybrid=index===3;
  const settings=useRef(profile);
  const panel = useRef<HTMLDivElement>(null);
  const surface = useRef<HTMLCanvasElement>(null);
  const stats = useRef<HTMLSpanElement>(null);
  const [available, setAvailable] = useState(false);
  useLayoutEffect(()=>{
    settings.current=profile;
    surface.current?.dispatchEvent(new Event('designchange'));
  },[profile]);
  useEffect(() => {
    if (!shader) { setAvailable(false); return; }
    return attachMaterial(panel.current!, surface.current!, index, light, setAvailable, stats.current!,settings,()=>clock.get(id)!);
  }, [shader, index, light, solo]);
  return <>
  <article className={'study v'+index} ref={panel}>
    {!hybrid && <header>
      <div><h2><i>{'ABCD'[index]}</i>{styles[index]}</h2><p>{descriptions[index]}</p></div>
      <button title={solo?'Zur Übersicht':styles[index]+' vergrößern'} onClick={expand}>
        {solo?<Minimize2/>:<Maximize2/>}
      </button>
    </header>}
    <div className="stage">
      <div data-controls={hybrid?profile.controls:undefined} className={'timer-widget '+(shader && available?'gpu ':'')+state.status}>
        <canvas aria-hidden="true" ref={surface} width="600" height="584"/>
        {state.status==='running' && <FadingScale seconds={state.durationSeconds}/>}
        {hybrid && state.status==='running' && profile.digits!=='Ruhig' && <Digits panel={panel} mode={profile.digits}/>}
        <TimerFace widget={{...state,x:0,y:0,width:300,height:354,angle:0,version:1}}
          disabled={false} configurationDisabled={false}
          onAction={(key,action,revision)=>clock.apply(key,action,revision)}/>
      </div>
    </div>
    {hybrid && <div className="trials">{[5,10,30].map(n=>
      <button key={n} onClick={()=>demo(n)}><Play size={13} fill="currentColor"/>{n} s testen</button>)}</div>}
    <footer><span>{shader && available?'WebGL 2':shader?'SVG · WebGL nicht verfügbar':'SVG'}</span>
      <span ref={stats} hidden={!available || !shader}/></footer>
  </article>
  {hybrid && <Workshop profile={profile} update={update} gpu={available&&shader}/>}
  </>
}

function demo(seconds:number){
  clock.apply(id,{type:'reset'});
  clock.apply(id,{type:'duration',seconds});
  clock.apply(id,{type:'start'});
}
function Lab(){
  const [profile,setProfile]=useState(standard);
  const [state] = useSyncExternalStore(clock.subscribe,clock.getSnapshot);
  const [focus,setFocus] = useState(3);
  const [light,setLight] = useState(false);
  const [shader,setShader] = useState(true);
  useEffect(()=>{
    function key(e:KeyboardEvent){
      if(e.target instanceof HTMLInputElement || (e.target instanceof Element && e.target.closest("form")) || e.defaultPrevented) return;
      if(e.key==='Escape') setFocus(-1);
      if(['1','2','3','4'].includes(e.key) && !e.metaKey && !e.ctrlKey && !e.altKey) setFocus(+e.key-1);
    }
    window.addEventListener('keydown',key);
    return ()=>window.removeEventListener('keydown',key);
  },[]);
  return <main className={light?'light':''}>
    <div className="wrap">
      <nav><strong><Timer/> Tafelraum</strong>
        <div className="switches">
          <button aria-pressed={shader} onClick={()=>setShader(!shader)}><Sparkles/> Shader <b/></button>
          <button title={light?'Dunkle Tafel':'Helle Tafel'} onClick={()=>setLight(!light)}>{light?<Moon/>:<Sun/>}</button>
        </div>
      </nav>
      <section className="intro">
        <h1>{focus===3?'Jade Precision':'Timervergleich'} {focus===3&&<sup>V2</sup>}</h1>
        {focus!==3 && <div className="tools">
          <button title="Alle zurücksetzen" onClick={()=>clock.apply(id,{type:'reset'})}><RotateCcw/></button>
          <button className="demo" onClick={()=>demo(10)}><Play size={16} fill="currentColor"/> 10 s testen</button>
        </div>}
        {focus===3 && <button className="back" onClick={()=>setFocus(-1)}>Varianten vergleichen</button>}
      </section>
      {focus!==3 && <div className="tabs">{['Vergleich',...styles].map((s,i)=>
        <button key={s} aria-pressed={focus===i-1} onClick={()=>setFocus(i-1)}>{s}</button>)}</div>}
      <div className={focus<0?'grid':focus===3?'grid studio':'grid solo'}>
        {styles.map((name,i)=>(focus<0?i<3:focus===i)?<Study key={name} profile={profile} update={setProfile} index={i} state={state}
          solo={focus>=0} expand={()=>setFocus(focus===i?-1:i)} shader={shader} light={light}/>:null)}
      </div>
      <aside><Activity/> Zieh am Ring oder tippe zum Bearbeiten auf die Zeit.</aside>
    </div>
  </main>
}
createRoot(document.getElementById('root')!).render(<Lab/>);
