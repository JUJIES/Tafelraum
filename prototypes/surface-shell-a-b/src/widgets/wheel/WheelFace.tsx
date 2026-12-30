import {useEffect,useLayoutEffect,useRef,useState,useId} from 'react';
import {Check,ChevronDown,ListMinus,SquarePen,Plus,Repeat,RotateCcw,Shuffle,Volume2,VolumeX,X} from 'lucide-react';
import {t,useUiLocale} from '../../i18n';
import {afterRemoval,available,holdMs,shrinkMs,spinPool,defaultNames,validEntries,type WheelAction,type WheelState} from './runtime';
import '../widget-actions.css';
import './wheel.css';
import {createGpu} from './gpu';
import {Fluid} from './fluid';
import {jadeDensity,paintJade} from '../timer-jade';
import {arm,mod,peg,pivot,rail,roll,sectorPath,SpinClock,studCount,tau,tip} from './wheel';
function presets(){return {
  Namen:defaultNames,
  Gruppen:Array.from({length:6},(_,i)=>t('Gruppe {0}',i+1)),
  Aufgaben:['Erklären','Beispiel','Skizzieren','Vergleichen','Begründen','Schätzen'].map(key=>t(key)),
  Zahlen:Array.from({length:12},(_,i)=>String(i+1)),
}}
const palette=['#24675d','#274648','#325963','#263e4d','#394e61','#253f47','#315956','#233f3a'];
const color=(i:number)=>palette[i%palette.length];
const reduce=matchMedia('(prefers-reduced-motion: reduce)');
let audio:AudioContext|undefined;
function enableClicks(){
  try{
    audio??=new AudioContext();
    void audio.resume().catch(()=>{});
  }catch{ /* The visual mechanism also works without sound. */ }
}
function tick(final=false,delay=0){
  if(audio?.state!=='running')return;
  const start=audio.currentTime+delay, impact=audio.createOscillator(), gain=audio.createGain();
  impact.type='triangle';
  impact.frequency.setValueAtTime(final?870:2190,start);
  impact.frequency.exponentialRampToValueAtTime(final?320:640,start+.022);
  gain.gain.setValueAtTime(final?.11:.075,start);
  gain.gain.exponentialRampToValueAtTime(.0001,start+(final?.09:.019));
  impact.connect(gain);gain.connect(audio.destination);
  impact.start(start);impact.stop(start+.1);
}
const point=(angle:number,r:number)=>[r*Math.sin(angle),-r*Math.cos(angle)];

type Props = {
  widget: WheelState;
  scale?: number;
  teacher: boolean;
  onAction?(id:string,action:WheelAction,revision:number):boolean;
};
export function WheelFace({widget,teacher,onAction,scale=1}:Props){
  useUiLocale();
  const uid=useId();
  const samples=presets();
  const {names,once,sound,draw}=widget;
  const preset=Object.keys(samples).find(k=>samples[k as keyof typeof samples].join('\n')===names.join('\n'))??'Eigene Liste';
  const [draft,setDraft]=useState<string|null>(null);
  const [completed,setCompleted]=useState<number|null>(null);
  const [removed,setRemoved]=useState<number|null>(null);
  const busy=!!draw && completed!==draw.started;
  const winner=busy?null:draw?.index??null;
  const closing=once && !!draw && removed!==draw.started;
  const pool=available(widget);
  const slots=closing?spinPool(widget):pool;
  const sectors=useRef<SVGGElement>(null);
  const submit=(action:WheelAction)=>onAction?.(widget.id,action,widget.revision);
  const host=useRef<HTMLDivElement>(null),rotor=useRef<SVGSVGElement>(null),pin=useRef<SVGGElement>(null);
  const labels=useRef<SVGGElement>(null);
  const marks=useRef<SVGGElement>(null);
  const angle=useRef(0),frame=useRef(0),bright=useRef(false),enabled=useRef(sound);
  const count=Math.max(1,slots.length), slice=tau/count, editing=draft!==null;
  const studs=studCount(count);
  const finished=!busy && pool.length===0;
  const disabled=busy||closing||editing||!onAction;
  const entries=draft?.split(/\r?\n/).map(x=>x.trim()).filter(Boolean)??[];
  const valid=validEntries(entries);
  const compact=names.length>10 && !names.every(name=>/^\d{1,2}$/.test(name));
  const [custom,setCustom]=useState<string[]>(preset==='Eigene Liste'?names:[]);
  const [listKey,setListKey]=useState(preset);
  const [single,setSingle]=useState(once);
  const input=useRef<HTMLTextAreaElement>(null);
  const editButton=useRef<HTMLButtonElement>(null);
  enabled.current=teacher&&sound;
  const [fluid]=useState(()=>new Fluid(createGpu));
  const ambient=useRef(0);
  // The wheel displays 220 units of the ring across its 380px disk.
  const density=jadeDensity(scale*380/220);
  const visibleRing=useRef(false);
  const ringDensity=useRef(2);
  useLayoutEffect(()=>{
    ringDensity.current=density;
    if(visibleRing.current)paintRing();
  },[density]);
  const [canvas]=useState(()=>fluid.gpu?.surface??document.createElement('canvas'));
  useLayoutEffect(()=>{
    if(!fluid.gpu){canvas.width=600;canvas.height=584}
    canvas.dataset.flow=fluid.gpu?'gpu':'cpu';
    host.current!.append(canvas);
    const lost=()=>{canvas.hidden=true;};
    canvas.addEventListener('webglcontextlost',lost);
    return ()=>{
      canvas.removeEventListener('webglcontextlost',lost);
      canvas.remove();
      // React can immediately reattach the same surface in Strict Mode.
      queueMicrotask(()=>{if(!canvas.isConnected)fluid.gpu?.dispose();});
    };
  },[canvas,fluid]);
  function paint(value:number,flash=0){
    angle.current=value;
    rotor.current!.style.transform='rotate('+value+'rad)';
    const nodes=labels.current!.children;
    for(let i=0;i<nodes.length;i++){
      const [x,y]=point(value+i*slice,count>16?132:115);
      nodes[i].setAttribute('transform','translate('+x+' '+y+')');
    }
    paintRing(flash);
  }
  function paintRing(flash=0){
    const pixels=visibleRing.current?ringDensity.current:2;
    if(fluid.gpu){
      if(canvas.hidden)return;
      fluid.gpu.paint(fluid.turn,bright.current,flash,ambient.current,fluid.fraction,pixels);
    }else{
      const ctx=canvas.getContext('2d')!;
      const ok=paintJade(ctx,pixels,{light:bright.current,phase:1,motion:1,selection:1,remaining:1,time:0,
        drift:0,flash:0,intro:0,glint:flash,x:0,y:-96,intensity:flash,warmth:0,beat:0});
      if(ok){
        ctx.save();
        ctx.scale(pixels/2,pixels/2);
        fluid.traces(ctx,ambient.current);
        ctx.restore();
      }
      ctx.canvas.hidden=!ok;
    }
  }
  useLayoutEffect(()=>{
    const theme=host.current!.closest('[data-theme]')??document.documentElement;
    const sync=()=>{ bright.current=theme.getAttribute('data-theme')!=='dark'; paintRing(); };
    sync();
    const observer=new MutationObserver(sync);
    observer.observe(theme,{attributes:true,attributeFilter:['data-theme']});
    paint(angle.current);
    labels.current!.querySelectorAll('text').forEach(el=>{
      el.removeAttribute('textLength');
      const width=el.getComputedTextLength();
      const max=count>8?58:count>6?72:88;
      if(width>max)el.setAttribute('textLength',String(max));
    });
    return ()=>observer.disconnect();
  },[names.join('\n'),editing,slots.join(',')]);
  // Idle updates touch only the ring. Never run two painters during a spin.
  useEffect(()=>{
    const target=canvas;
    if(target.hidden)return;
    let pending=0, previous=0;
    const interval=1000/(fluid.gpu?30:12);
    function update(now:number){
      if(target.hidden)return;
      if(!frame.current&&previous&&now-previous>=interval-.6){
        ambient.current+=Math.min(.1,(now-previous)/1000);
        paintRing();
        previous=now;
      }
      if(!previous||frame.current)previous=now;
      pending=requestAnimationFrame(update);
    }
    function sync(){
      cancelAnimationFrame(pending);
      previous=0;
      if(visibleRing.current&&!editing&&!busy&&!document.hidden&&!reduce.matches)pending=requestAnimationFrame(update);
    }
    const observer=new IntersectionObserver(entries=>{
      visibleRing.current=entries[entries.length-1].isIntersecting;
      if(canvas.width!==300*(visibleRing.current?ringDensity.current:2))paintRing();
      sync();
    });
    observer.observe(target);
    document.addEventListener('visibilitychange',sync);
    reduce.addEventListener('change',sync);
    return ()=>{
      cancelAnimationFrame(pending);
      observer.disconnect();
      document.removeEventListener('visibilitychange',sync);
      reduce.removeEventListener('change',sync);
    };
  },[editing,busy,fluid,canvas]);

  function closeEditor(){
    setDraft(null);
    requestAnimationFrame(()=>editButton.current?.focus({preventScroll:true}));
  }
  function save(){
    if(!valid)return;
    const key=Object.keys(samples).find(k=>samples[k as keyof typeof samples].join('\n')===entries.join('\n'))??'Eigene Liste';
    if(submit({type:'list',names:entries,once:single,replace:listKey!==preset})){
      if(key==='Eigene Liste')setCustom(entries);
      closeEditor();
    }
  }
  function addRow(){
    const field=input.current!;
    field.focus();
    if(field.value&&!field.value.endsWith('\n'))field.setRangeText('\n',field.value.length,field.value.length,'end');
    setDraft(field.value);
    field.setSelectionRange(field.value.length,field.value.length);
    field.scrollTop=field.scrollHeight;
  }
  // Room may mount halfway through a draw. Rejoin it without simulating
  // several seconds of fluid transport in a single frame.
  useLayoutEffect(()=>{
    marks.current!.classList.remove('fast');
    pin.current!.removeAttribute('transform');
    if(!draw){setRemoved(null);fluid.stop();paint(0);setCompleted(null);return;}
    const {index,start,rebound,variation,started}=draw;
    const motion=roll(start,slots.indexOf(index),slots.length,rebound,variation);
    const offset=Math.max(0,(Date.now()-started)/1000);
    if(offset>=draw.duration){
      fluid.stop();paint(draw.end);setCompleted(started);return;
    }
    const position=motion.position;
    let base=offset;
    const localPosition=(time:number)=>position(base+time);
    fluid.begin(position(offset));
    paint(position(offset));
    let nextClick=0;
    let last=performance.now();
    const clock=new SpinClock();
    let fast=false;
    function animate(now:number){
      const delta=Math.max(0,(now-last)/1000);
      last=Math.max(last,now);
      const step=clock.advance(delta);
      const elapsed=Math.max(offset,(Date.now()-started)/1000);
      // Keep V12 pacing for individual missed frames, resync after suspension.
      if(elapsed-offset-clock.elapsed>.1){
        clock.elapsed=elapsed-offset;
        fluid.stop();
        base=Math.min(elapsed,motion.duration);
        fluid.begin(position(base));
      }
      const seconds=offset+clock.elapsed;
      if(elapsed<motion.duration){
        if(reduce.matches){frame.current=requestAnimationFrame(animate);return;}
        const state=motion.sample(seconds);
        // Repeating highlights can appear to reverse past half a stud per frame.
        const travel=Math.abs(state.angle-angle.current);
        const pitchPerFrame=travel*clock.cadence/Math.max(.001,step)*studs/tau;
        if(fast?pitchPerFrame<.30:pitchPerFrame>.42){
          fast=!fast;
          marks.current!.classList.toggle('fast',fast);
        }
        // Schedule on the audio clock so rapid impacts survive slower frames.
        while(nextClick<motion.impacts.length&&motion.impacts[nextClick]<seconds+.075){
          const wait=motion.impacts[nextClick++]-seconds;
          if(enabled.current&&wait>-.008)tick(false,Math.max(0,wait));
        }
        pin.current!.setAttribute('transform','rotate('+(-state.bend*360/tau)+')');
        if(!canvas.hidden)fluid.advance(seconds-base,localPosition);
        paint(state.angle);
        frame.current=requestAnimationFrame(animate);
        return;
      }
      marks.current!.classList.remove('fast');
      pin.current!.removeAttribute('transform');
      if(reduce.matches||canvas.hidden)fluid.stop();
      else fluid.advance(motion.duration-base,localPosition);
      paint(mod(motion.end));setCompleted(started);
      if(enabled.current)tick(true);
      let previous=now;
      function settle(time:number){
        const age=time-now;
        const left=Math.max(0,1-age/710);
        if(reduce.matches){
          frame.current=0;
          fluid.stop();
          paintRing();
          return;
        }
        fluid.advance(motion.duration-base+Math.min(10,(time-now)/1000),localPosition);
        ambient.current+=Math.min(.1,(time-previous)/1000)*(1-left);
        previous=time;
        if(!document.hidden&&!canvas.closest('[hidden]')){
          const pulse=Math.max(0,Math.min(age/110,(710-age)/600));
          paintRing(.55*pulse*pulse*(3-2*pulse));
        }
        frame.current=left>0||!fluid.settled?requestAnimationFrame(settle):0;
      }
      if(!reduce.matches&&!canvas.hidden)frame.current=requestAnimationFrame(settle);
      else {frame.current=0;paint(mod(motion.end));}
    }
    frame.current=requestAnimationFrame(animate);
    return ()=>{cancelAnimationFrame(frame.current);frame.current=0};
  },[draw?.started]);

  // Only animate the SVG after landing. The ring keeps its existing settle clock.
  useLayoutEffect(()=>{
    if(!draw || busy || !closing)return;
    const {started,duration,index,end}=draw;
    const slot=slots.indexOf(index);
    const target=afterRemoval(end,slot,count);
    const paths=sectors.current!.querySelectorAll('path');
    const words=labels.current!.children;
    const begin=started+duration*1000+holdMs;
    const seamShift=count===1?0:target-end+(slice-tau/(count-1))/2;
    let pending=0;
    function close(){
      const progress=!duration||reduce.matches?1:Math.min(1,(Date.now()-begin)/shrinkMs);
      if(progress>=1){
        // The layout effect paints this angle with the new paths and labels.
        // Rotating the old paths here would expose a mismatched frame.
        angle.current=mod(target);
        setRemoved(started);
        return;
      }
      if(progress>0){
        const t=progress*progress*(3-2*progress);
        const width=count===1?slice:slice*(1+t/(count-1));
        const radius=count===17?132-17*t:count>16?132:115;
        let edge=-slice/2+t*seamShift;
        for(let i=0;i<count;i++){
          const next=edge+(i===slot?slice*(1-t):width);
          paths[i].setAttribute('d',sectorPath(edge,next));
          const [x,y]=point(end+(edge+next)/2,radius);
          words[i].setAttribute('transform','translate('+x+' '+y+')'+(i===slot?' scale('+(1-t)+')':''));
          edge=next;
        }
      }
      pending=requestAnimationFrame(close);
    }
    close();
    return ()=>cancelAnimationFrame(pending);
  },[draw?.started,busy,closing]);

  function slotClass(i:number){
    return winner===i?'won':'';
  }
  function toggleSound(){
    if(!sound)enableClicks();
    submit({type:'sound',enabled:!sound});
  }
  const tally=once&&!busy&&widget.history.length?pool.length+' / '+names.length:slots.length;
  const listLabel=t("Einträge bearbeiten")+' · '+t(preset)+' ('+tally+')';
  const soundLabel=sound?t("Ton ausschalten"):t("Ton einschalten");
  function changeMode(next:boolean){
    if(once!==next)submit({type:'list',names,once:next,replace:false});
  }
  return <div className="wheel-face">
          <div className="instrument" hidden={editing}>
          <div className="result" role="status">{winner!==null?<><em>{finished?t("Runde beendet · Mitte für neue Runde"):t("Ausgelost")}{compact?t(" · Nr. ")+(winner+1):""}</em><b style={{fontSize:names[winner].length>28?16:names[winner].length>16?21:undefined}}>{names[winner]}</b></>:<span>{busy?t("Das Rad dreht sich …"):finished?t("Runde beendet · Mitte für neue Runde"):t("Zum Drehen in die Mitte tippen")}</span>}</div>
          <div className="wheel">
            <div ref={host} aria-hidden="true"/>
            <svg ref={rotor} className="disk rotor" viewBox="-244 -244 488 488" aria-hidden="true">
              <defs>
                <radialGradient id={uid+'depth'}><stop stopColor="#000" stopOpacity=".33"/><stop offset=".76" stopColor="#000" stopOpacity="0"/><stop offset="1" stopColor="#000" stopOpacity=".24"/></radialGradient>
                <radialGradient id={uid+'steel'} cx=".32" cy=".22" r=".78">
                  <stop stopColor="white"/><stop offset=".42" stopColor="#d0e7e3"/><stop offset=".76" stopColor="#88a8a7"/><stop offset="1" stopColor="#415758"/>
                </radialGradient>
                <linearGradient id={uid+'blade'}><stop stopColor="#a0cec3"/><stop offset=".42" stopColor="#ffffff"/><stop offset="1" stopColor="#d6ede9"/></linearGradient>
              </defs>
              <circle r="193" fill="#192426" stroke="#0a1114" strokeWidth="2"/>
              <circle r={rail} fill="none" stroke="#425053" strokeWidth="12"/>
              <circle r="170" fill="#162124"/>
              <g ref={sectors}>
                {slots.map((i,position)=>{
                  const a=position*slice;
                  return <g key={i} className={slotClass(i)}>
                    <path d={sectorPath(a-slice/2,a+slice/2)} fill={color(i)} stroke="#142327" strokeWidth="1.5"/>
                  </g>
                })}
                <circle r="170" fill={'url(#'+uid+'depth)'}/>
              </g>
              <g ref={marks} className={closing&&!busy?"marks regroup":"marks"}>
                {Array.from({length:studs},(_,i)=>{
                  const [x,y]=point((i+.5)*tau/studs,rail);
                  const boundary=(2*i+1)%(studs/count)===0;
                  return <g key={i} transform={'translate('+x+' '+y+')'}>
                    <circle r={peg+.75} fill="#1b2628"/>
                    <circle r={peg} fill={'url(#'+uid+'steel)'} opacity={boundary?1:.66}/>
                  </g>
                })}
              </g>
            </svg>
            <svg className="disk overlay" viewBox="-244 -244 488 488" aria-hidden="true">
              <g ref={labels}>
                {slots.map(i=>{
                  const name=names[i];
                  const limit=count>8?6:count>6?8:11;
                  const label=compact?String(i+1):name.length>limit?Array.from(name).slice(0,limit-1).join('')+'…':name;
                  return <g key={i} className={slotClass(i)}>
                    <text textAnchor="middle" dominantBaseline="central" lengthAdjust="spacingAndGlyphs"
                      fontSize={count>24?14:count>12?17:19} fill="white">{label}</text>
                  </g>
                })}
              </g>
              <g transform={'translate(0 '+(-pivot)+')'} className="latch">
                <g ref={pin}>
                  <path d={'M-7 0 Q-7 11 -'+tip+' '+arm+' H'+tip+' Q7 11 7 0 Z'} fill={'url(#'+uid+'blade)'}/>
                  <circle cy={arm} r={tip} fill={'url(#'+uid+'blade)'}/>
                </g>
                <path d="M-15 -5 Q-16 -9 -11 -9.5 Q0 -10 11 -9.5 Q16 -9 15 -5 L10 7 Q9 10 5 10 H-5 Q-9 10 -10 7 Z" fill="#203637" stroke="#8ac4bc" strokeWidth="1.2"/>
                <circle r="5" fill="#112324"/>
                <circle r={peg} fill={'url(#'+uid+'steel)'}/>
              </g>
            </svg>
            <button title={finished?t("Neue Runde"):t("Rad drehen")} className="hub" disabled={disabled} onClick={()=>{if(teacher&&sound)enableClicks();submit({type:finished?'reset':'spin'})}}>
              {finished?<RotateCcw/>:<Shuffle/>}
            </button>
          </div>
          {teacher&&<div className="options widget-actions">
            <button className="names" title={listLabel} aria-label={listLabel} ref={editButton} disabled={disabled} onClick={()=>{
              if(preset==='Eigene Liste')setCustom(names);
              setSingle(once);setListKey(preset);setDraft(names.join('\n'));
            }}><SquarePen/></button>
            <button disabled={disabled} aria-pressed={!once} title={t("Mit Wiederholung")} aria-label={t("Mit Wiederholung")} onClick={()=>changeMode(false)}><Repeat/></button>
            <button disabled={disabled} aria-pressed={once} title={t("Ohne Wiederholung")} aria-label={t("Ohne Wiederholung")} onClick={()=>changeMode(true)}><ListMinus/></button>
            <button className="audio" title={soundLabel} aria-label={soundLabel} disabled={!onAction} aria-pressed={sound} onClick={toggleSound}>{sound?<Volume2/>:<VolumeX/>}</button>
          </div>}
          </div>
          {editing&&<section aria-label={t("Einträge bearbeiten")} onKeyDown={e=>{
            if(e.key==='Escape')closeEditor();
            if(e.key==='Enter'&&(e.metaKey||e.ctrlKey)){e.preventDefault();save()}
          }}>
            <header><h2>{t("Einträge")} <small>{entries.length}</small></h2>
              <button title={t("Abbrechen")} onClick={closeEditor}><X/></button>
            </header>
            <div className="select"><select aria-label={t("Liste wechseln")} value={listKey} onChange={e=>{
              const key=e.target.value;
              setListKey(key);
              setDraft((key==='Eigene Liste'?custom:samples[key as keyof typeof samples]).join('\n'));
            }}>
              {custom.length>0&&<option value="Eigene Liste">{t("Eigene Liste")}</option>}
              {Object.keys(samples).map(key=><option key={key} value={key}>{t(key)}</option>)}
            </select><ChevronDown/></div>
            <div className="quick">
              <button onClick={addRow} disabled={entries.length>=32}><Plus size={17}/>{t("Name")}</button>
              <button onClick={()=>{input.current!.focus();input.current!.select()}}>{t("Alle ersetzen")}</button>
            </div>
            <textarea autoFocus ref={input} aria-label={t("Einträge, ein Name pro Zeile")} placeholder={t("Namen eingeben oder Liste einfügen")} value={draft!} onChange={e=>setDraft(e.target.value)}/>
            <p role="status">{valid?t("Ein Eintrag pro Zeile"):t("2 bis 32 Einträge mit je maximal 60 Zeichen")}</p>
            <button className="switch" aria-pressed={single} onClick={()=>setSingle(!single)}>{t("Ohne Wiederholung")}<b/></button>
            <button className="save" disabled={!valid} onClick={save}><Check size={18}/>{t("Fertig")}</button>
          </section>}
  </div>;
}
