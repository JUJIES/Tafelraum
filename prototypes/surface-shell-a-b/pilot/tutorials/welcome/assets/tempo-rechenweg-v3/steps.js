const el=id=>document.getElementById(id);
const svg=(parent,tag,attrs)=>{
 const node=document.createElementNS('http://www.w3.org/2000/svg',tag);
 for(const key in attrs)node.setAttribute(key,attrs[key]);
 el(parent).append(node);return node
};
const titles=['','Wir kennen die Strecke und die Zeit.','Durchschnittsgeschwindigkeit = Strecke ÷ Zeit','Für eine Sekunde teilen wir 60 Meter durch zwölf.','Die Einheit m/s bedeutet Meter pro Sekunde.','Wir vergleichen beide Läufe in m/s.'];
const descriptions=['','s = 60 m, t = 12 s, gesucht v in m/s.','v gleich s durch t.','v gleich 60 Meter durch 12 Sekunden.','Das ergibt 5 Meter pro Sekunde.','Lina läuft 100 Meter in 25 Sekunden. Das ergibt 4 Meter pro Sekunde.'];
const glyph={
'0':[32,'M19 1C3 -2 -5 39 11 40C27 42 34 1 19 1'],
'1':[23,'M2 12L17 1L12 40'],
'2':[32,'M3 11C11 -6 33 0 23 14Q20 20 1 39L25 39'],
'4':[32,'M21 0L1 27L28 27 M22 13L18 40'],
'5':[32,'M26 2L8 2L4 19C22 8 34 26 18 38Q8 44 1 35'],
'6':[32,'M25 3C15 -6 2 17 2 30C2 45 23 43 25 28C27 15 11 13 3 25'],
s:[25,'M22 18C17 10 5 13 5 21C5 27 21 24 19 33C17 42 5 42 1 36'],
t:[23,'M15 4L8 34Q7 42 17 38 M2 17L22 17'],
m:[42,'M6 14L1 40Q9 15 17 15Q22 15 16 39Q27 12 34 15Q38 16 32 40'],
v:[28,'M2 14L9 40Q20 26 25 14'],
i:[14,'M8 15L3 40 M10 3L10 4'],
n:[30,'M7 14L2 40Q14 13 22 15Q26 16 20 40'],
'/':[28,'M26 -2L1 44'],
'=':[38,'M4 20L30 20 M3 31L29 31'],
' ':[12,'']
};
let stage,step=0,frame;
const groups=[[],[],[],[],[],[]];
function stroke(d,x,y,k){
 const path=svg(stage<3?'ink':'calc','path',{d,transform:'translate('+x+' '+y+') scale('+k+')','stroke-width':3.35});
 const len=path.getTotalLength();
 path.style.strokeDasharray=len+' '+(len+2);
 groups[stage].push({path,len,x,y,k,weight:len*k});
}
function width(str,k){return [...str].reduce((w,c)=>w+glyph[c][0]*k,0)}
function write(str,x,y,k){
 for(const ch of str){
 const [advance,d]=glyph[ch];
 if(d)for(const part of d.split(' M'))stroke(part.startsWith('M')?part:'M'+part,x,y,k);
 x+=advance*k
 }
}
const cues=[[],[],[],[],[],[]];
function cue(end,boxes,draw){
 const start=groups[stage].length;
 draw();
 const strokes=groups[stage].slice(start);
 cues[stage].push({end,boxes,strokes,total:strokes.reduce((n,p)=>n+p.weight+10,0)})
}
const dist=[181,209,161,71],time=[488,209,137,71],speed=[683,209,294,71];
const up=[1244,193,54,57],down=[1244,263,54,52],line=[1211,249,118,14];

stage=1;
cue(1550,[[66,208,279,72]],()=>write('s = 60 m',76,219.2,1.32));
cue(2900,[[368,208,259,72]],()=>write('t = 12 s',391,219.2,1.32));
cue(4400,[speed],()=>write('v in m/s',692,216,1.4));
stage=2;
cue(900,[speed],()=>write('v =',1080,217,1.4));
cue(1720,[dist],()=>write('s',1255,198,1.2));
cue(2440,[line],()=>stroke('M0 0H106',1217,256,1));
cue(3800,[time],()=>write('t',1256,264,1.2));
stage=3;
cue(780,[[1070,215,119,63]],()=>write('v =',80,410,1.5));
cue(2200,[dist,up],()=>write('60 m',232,384,1.36));
cue(2850,[line],()=>stroke('M0 0H224',208,448,1));
cue(4200,[time,down],()=>write('12 s',250,461.6,1.26));
stage=4;
cue(1220,[[231,380,90,62],[248,455,75,68]],()=>write('= 5',448,414,1.35));
cue(1950,[[331,380,67,62]],()=>write('m',567,414,1.35));
cue(2450,[[210,441,220,14]],()=>write('/',624,414,1.35));
cue(3190,[[330,455,47,68]],()=>write('s',662,414,1.35));
cue(4050,[[505,405,191,81]],()=>stroke('M0 0H170',516,485,1));
stage=5;
cue(1580,[[892,381,201,60]],()=>{write('v =',752,410,1.5);write('100 m',896,384,1.34)});
cue(2860,[[916,456,145,65]],()=>{stroke('M0 0H224',880,448,1);write('25 s',919,461.6,1.26)});
cue(4010,[[1177,406,193,77]],()=>write('= 4 m/s',1122,414,1.34));
cue(4600,[[505,405,191,81],[1177,406,193,77]],()=>stroke('M0 0H172',1188,485,1));
const main=document.querySelector('main');
let elapsed=0,origin=0,paused=false,active=-2;
const duration=()=>cues[step].at(-1)?.end||0;
function render(ms){
 elapsed=Math.min(duration(),Math.max(0,ms));
 const at=cues[step].findIndex(c=>elapsed<c.end),done=at<0;
 main.dataset.testid=done?'bereit':paused?'pause':elapsed>=duration()/2?'halb':'schreibt';
 if(active!==at){
 active=at;el('focus').replaceChildren();
 el('heading').textContent=step===5&&(done||at===3)?'Mika ist im Schnitt 1 m/s schneller als Lina.':step===4&&(done||at===4)?'Mika läuft im Schnitt 5 Meter pro Sekunde.':titles[step];
 if(!done)for(const [x,y,width,height] of cues[step][at].boxes)
 svg('focus','rect',{x,y,width,height,rx:7,fill:'#ffe6a5',transform:y<320?'translate(0 16)':el('calc').getAttribute('transform')});
 }
 let start=0;
 for(const c of cues[step]){
 let pos=done?Infinity:c.total*(elapsed-start)/(c.end-start);
 for(const p of c.strokes){
 const q=Math.max(0,Math.min(1,pos/p.weight));
 p.path.style.strokeDashoffset=p.len*(1-q);
 p.path.style.visibility=q?'visible':'hidden';
 pos-=p.weight+10;
 }
 start=c.end
 }
}
function tick(){
 if(paused)return;
 render(performance.now()-origin);
 if(elapsed<duration())frame=requestAnimationFrame(tick)
}
function draw(n,animate,hold,offset=0){
 cancelAnimationFrame(frame);step=n;active=-2;paused=hold!=null&&hold<duration();
 el('heading').textContent=titles[n];
 el('desc').textContent=n?descriptions.slice(1,n+1).join(' '):descriptions[0];
 el('count').textContent='Schritt '+(n+1)+' von 6';
 el('intro').style.display=n?'none':'';
 el('sheet').style.display=n?'':'none';
 el('lina').style.display=n===5?'':'none';
 el('back').disabled=!n;el('next').disabled=n===5;
 groups.forEach((g,i)=>g.forEach(p=>{p.path.style.visibility=i<n?'visible':'hidden';p.path.style.strokeDashoffset=0}));
 el("calc").setAttribute("transform",n===5?"translate(0 96)":"translate(720 544) scale(1.54) translate(-384 -448)");
 origin=performance.now()-offset;
 if(paused)render(hold);else if(animate)tick();else render(duration())
}
function signal(){window.dispatchEvent(new CustomEvent('tafelraum:statechange'))}
function pause(notify=true){
 if(paused||elapsed>=duration())return;
 cancelAnimationFrame(frame);paused=true;render(elapsed);if(notify)signal()
}
function resume(notify=true){
 if(!paused)return;
 paused=false;origin=performance.now()-elapsed;tick();if(notify)signal()
}
function go(n){
 if(n<0||n>5)return;
 draw(n,n>step);signal()
}
el('reset').onclick=()=>go(0);
el('next').onclick=()=>go(step+1);
el('back').onclick=()=>go(step-1);
document.addEventListener('keydown',e=>{
 if(e.repeat)return;
 if(e.key==='ArrowRight')go(step+1);
 if(e.key==='ArrowLeft')go(step-1);
 if(e.key==='Home')go(0);
});
window.tafelraumLive={pause,resume,getState:()=>({step,elapsed,paused}),applyState(value){
 const n=value?.step;
 if(!Number.isInteger(n)||n<0||n>5)return;
 if(Number.isFinite(value.elapsed)){
 const ms=Math.max(0,Math.min(value.elapsed,cues[n].at(-1)?.end||0));
 draw(n,!value.paused,value.paused?ms:null,ms);
 }else if(n!==step)draw(n,n>step,value.paused?0:null);
 else if(value.paused)pause(false);
 else if(paused)resume(false);
}};
draw(0,false);
