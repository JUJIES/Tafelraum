import { useState, useRef } from 'react';
import { Download, Upload, SlidersHorizontal, RotateCcw, Waves, Orbit, Type } from 'lucide-react';

export const standard = {
  duration: 860, spring: 36, inertia: 54, fluid: 65, gloss: 72, shadow: 48, glow: 42, width: 14,
  digits: 'Gleiten', controls: 'Glas', warning: true, finish: true
};
export type Profile = typeof standard;
const options = {digits:['Ruhig','Blenden','Gleiten'], controls:['Glas','Rund','Flach']};
const ranges = {
  duration:['Drehdauer',450,1500,10,'ms'], spring:['Federung',0,100,1,'%'], inertia:['Trägheit',0,100,1,'%'],
  width:['Ringbreite',8,20,1,'px'], fluid:['Strömung',0,100,1,'%'], gloss:['Reflexion',0,100,1,'%'],
  shadow:['Schatten',0,100,1,'%'], glow:['Leuchten',0,100,1,'%']
} as const;
const presets:Record<string,Profile>={
  Ruhig:{...standard,duration:1080,spring:0,inertia:18,fluid:20,gloss:38,glow:14,digits:'Ruhig',warning:false},
  Balance:standard,
  Dynamisch:{...standard,duration:720,spring:82,inertia:90,fluid:95,gloss:95,glow:85,width:17,controls:'Rund'}
};
function readProfile(text:string):Profile{
  const {version,profile}=JSON.parse(text);
  if(version!==2 || !profile) throw Error();
  const result={...standard};
  for(const key of Object.keys(standard) as (keyof Profile)[]){
    const value=profile[key];
    if(key==='warning'||key==='finish'){
      if(typeof value!=='boolean') throw Error();
    }else if(key==='digits'||key==='controls'){
      if(!options[key].includes(value)) throw Error();
    }else{
      const [,min,max,step]=ranges[key];
      if(!Number.isInteger(value)||value<min||value>max||(value-min)%step!==0) throw Error();
    }
    Object.assign(result,{[key]:value});
  }
  return result;
}

export function Workshop({profile,update,gpu}:{profile:Profile;update:(p:Profile)=>void;gpu:boolean}){
  const [tab,setTab]=useState(0);
  const [notice,setNotice]=useState('');
  const input=useRef<HTMLInputElement>(null);
  function change(p:Partial<Profile>){setNotice('');update({...profile,...p});}
  function save(){
    const file=new Blob([JSON.stringify({version:2,profile},null,2)],{type:'application/json'});
    const link=document.createElement('a');
    link.href=URL.createObjectURL(file);link.download='Jade-Precision-V2.json';link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),30000);
  }
  function range(key:keyof typeof ranges){
    const [label,min,max,step,unit]=ranges[key];
    return <label key={key} className="range"><span>{label}<output>{profile[key]} {unit}</output></span>
      <input type="range" min={min} max={max} step={step} value={profile[key]} aria-label={label}
        style={{backgroundSize:100*(profile[key]-min)/(max-min)+'% 4px, 100% 4px'}}
        onChange={e=>change({[key]:Number(e.target.value)})}/></label>
  }
  function choose(key:keyof typeof options,label:string){
    return <section><p>{label}</p><div className="segments">{options[key].map(v=>
      <button key={v} aria-pressed={profile[key]===v} onClick={()=>change({[key]:v})}>{v}</button>)}</div></section>
  }
  function toggle(key:'warning'|'finish',label:string){
    return <button className="toggle" aria-pressed={profile[key]} onClick={()=>change({[key]:!profile[key]})}>{label}<b/></button>
  }
  return <section className="workshop">
    <div className="worktitle"><h2><SlidersHorizontal size={19}/>Designwerkstatt</h2>
      <button title="Design zurücksetzen" onClick={()=>change(standard)}><RotateCcw size={17}/></button></div>
    <div className="segments">{Object.entries(presets).map(([name,value])=>
      <button key={name} aria-pressed={JSON.stringify(profile)===JSON.stringify(value)} onClick={()=>change(value)}>{name}</button>)}</div>
    <div className="categories">{['Bewegung','Material','Anzeige'].map((name,i)=>{
      const Icon=[Orbit,Waves,Type][i];
      return <button key={name} aria-pressed={tab===i} onClick={()=>setTab(i)}><Icon size={16}/>{name}</button>;
    })}</div>
    <div className="settings">
      {tab===0 && <>{range('duration')}{range('spring')}{range('inertia')}{choose('digits','Ziffernwechsel')}</>}
      {tab===1 && <>{range('width')}{range('fluid')}{range('gloss')}{range('shadow')}{range('glow')}</>}
      {tab===2 && <>{choose('controls','Bedienleiste')}{toggle('warning','Bernstein ab 30 Sekunden')}
        {toggle('finish','Lichtwelle bei 0:00')}<p className="note">In den letzten fünf Sekunden pulsiert der Ring bei aktivem Farbwechsel sanft im Sekundentakt.</p></>}
      {!gpu && <p className="note">Drehung, Lichteffekte und Glas benötigen WebGL 2.</p>}
    </div>
    <div className="files"><button onClick={()=>input.current?.click()}><Upload/> Laden</button>
      <button onClick={save}><Download/> Profil exportieren</button></div>
    <input type="file" accept=".json,application/json" hidden ref={input} onChange={async e=>{
      const file=e.target.files?.[0];e.target.value='';if(!file)return;
      try{if(file.size>16384)throw Error();change(readProfile(await file.text()));setNotice('Profil geladen.');}
      catch{setNotice('Bitte ein gültiges V2-Profil auswählen.');}
    }}/>
    {notice && <p role="status">{notice}</p>}
  </section>
}
