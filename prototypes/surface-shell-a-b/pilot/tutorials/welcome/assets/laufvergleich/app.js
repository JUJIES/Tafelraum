const el=id=>document.getElementById(id)
let mode=0,t=0,running=false,base=0,frame
const duration=()=>mode?12:6,fmt=x=>x.toFixed(1).replace('.',',')
function render(){
el('race').hidden=!!mode;el('math').hidden=!mode
el('sim').setAttribute('aria-pressed',!mode);el('calc').setAttribute('aria-pressed',!!mode)
el('play').textContent=running?'Pause':t===duration()?'Noch einmal':t?'Weiter':'Start'
el('seek').max=duration();el('seek').value=t;el('clock').textContent=fmt(t)+' / '+duration()+' s'
if(mode){
document.querySelectorAll('article > *,p').forEach((a,i)=>{const f=Math.max(0,Math.min(1,(t-[.6,1.3,2.2,3.55,4.6,5.1,5.9,7,8.5][i])*3));a.style.opacity=f;a.style.transform='translateY('+((1-f)*1)+'cqw)'})
}else{
let s=t*25/6
el('time').textContent='Laufzeit   '+fmt(s)+' s'
el('timer').setAttribute('cx',s*36)
for(let i=0;i<2;i++){
let d=i?s*4:Math.min(60,s*5),dot=el('dot'+i)
el('bar'+i).setAttribute('width',d*9)
dot.setAttribute('transform','translate('+(244+9*d)+' 0)')
dot.lastChild.setAttribute('x',Math.max(0,47-d*9)-Math.max(0,d*9-850))
dot.lastChild.textContent=fmt(d)+' m'
}
}}
function signal(){window.dispatchEvent(new CustomEvent('tafelraum:statechange'))}
function tick(){t=Math.min(duration(),(performance.now()-base)/1000);running=t<duration();render();if(running)frame=requestAnimationFrame(tick);else signal()}
function set(m,pos,run,notify=true){cancelAnimationFrame(frame);mode=m;t=Math.min(duration(),Math.max(0,pos));running=run;base=performance.now()-t*1000;render();if(run)frame=requestAnimationFrame(tick);if(notify)signal()}
el('sim').onclick=()=>set(0,0,false)
el('calc').onclick=()=>set(1,0,true)
el('play').onclick=()=>set(mode,t===duration()?0:t,!running)
el('reset').onclick=()=>set(mode,0,false)
el('seek').oninput=e=>set(mode,+e.target.value,false)
window.tafelraumLive={getState:()=>({mode,position:t}),applyState:v=>{if(v&&Number.isFinite(v.position))set(v.mode===1?1:0,v.position,false,false)}}
render()
