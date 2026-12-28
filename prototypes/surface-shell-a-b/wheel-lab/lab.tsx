import {useState,useSyncExternalStore} from 'react';
import {createRoot} from 'react-dom/client';
import {Dices,Moon,Sun,Timer} from 'lucide-react';
import {WheelFace} from '../src/widgets/wheel/WheelFace';
import {WheelRuntime} from '../src/widgets/wheel/runtime';
import {TimerFace} from '../src/widgets/TimerFace';
import {TimerRuntime} from '../src/widgets/timer';
import {TimerSound} from '../src/widgets/timer-sound';
import '../src/widgets/timer-widget.css';
import './style.css';

const timerSound=new TimerSound();
const clock=new TimerRuntime({onPrepareSound:preview=>void timerSound.activate(preview),onAlarm:()=>timerSound.play(),onTick:()=>timerSound.tick()});
clock.reconcile([{id:'demo',durationSeconds:300,soundEnabled:true,tickEnabled:false}]);
function TimerExample(){
  const [state]=useSyncExternalStore(clock.subscribe,clock.getSnapshot);
  return <div className="timer-widget is-jade example">
    <TimerFace jade widget={{...state,x:0,y:0,width:300,height:354,angle:0,version:1}}
      disabled={false} configurationDisabled={false} onAction={(id,a,r)=>clock.apply(id,a,r)}/>
  </div>;
}
const runtime=new WheelRuntime(()=>{},()=>matchMedia('(prefers-reduced-motion: reduce)').matches);
runtime.reconcile([{id:'demo',type:'rectangle',customData:{surfaceKind:'wheel-widget'}}]);
function App(){
  const [light,setLight]=useState(false),[compare,setCompare]=useState(false);
  const [widget]=useSyncExternalStore(runtime.subscribe,runtime.getSnapshot);
  return <main data-theme={light?'light':'dark'}>
    <div className="wrap">
      <nav><strong><Dices/>Tafelraum</strong><div className="tools">
        <button aria-pressed={compare} onClick={()=>setCompare(!compare)}><Timer size={18}/>{compare?'Nur Glücksrad':'Mit Timer'}</button>
        <button title={light?'Dunkle Tafel':'Helle Tafel'} onClick={()=>setLight(!light)}>{light?<Moon/>:<Sun/>}</button>
      </div></nav>
      <h1>Glücksrad</h1>
      <div className={'layout'+(compare?' compare':'')}>
        <article className="board">
          <WheelFace teacher widget={widget} onAction={(id,action,revision)=>runtime.apply(id,action,revision)}/>
        </article>
        <article className="board companion" hidden={!compare}><TimerExample/></article>
      </div>
    </div>
  </main>;
}
createRoot(document.getElementById('root')!).render(<App/>);
