(() => {
const scenes = /* scenes */ [
  {"title":"Ein Laufschritt","text":"Schau auf die Schuhe. Wann berührt kein Fuß die Laufbahn?","seconds":6},
  {"title":"Stützphase","text":"Ein Fuß setzt auf. Das Knie gibt nach und streckt sich wieder. Zuletzt löst sich der Vorfuß vom Boden.","seconds":6},
  {"title":"Flugphase","text":"In der Flugphase sind beide Füße in der Luft. Sie endet, sobald der andere Fuß aufsetzt.","seconds":6}
] /* /scenes */;
const rad = Math.PI/180, floor=424, stride=540, stance=.31;
const repeat=(n,draw)=>Array.from({length:n},(_,i)=>draw(i)).join('');
const group=(name,body)=>'<g id="lauf-'+name+'">'+body+'</g>';
function limbs(n) {
  const skin=n?'#bd603b':'#83402f', dark=n?'#192d48':'#101e34';
  return group('thigh'+n,`
    <path fill="${skin}" d="M-20 0H21L12 96Q11 109 0 109T-12 96Z"/>
    <path fill="${dark}" d="M-22-6Q-29 20-18 61L19 64Q28 32 22-4Z"/>
    <path stroke="#5b778d" stroke-width="3" d="M-16 2L-11 56"/>`)+
  group('calf'+n,`<path fill="${skin}" d="M-12 0Q-19 21-11 47L-7 95H7L11 30L12 0Q0-14-12 0"/>
  <path fill="#fff9e8" d="M-9 66H9L8 98H-8Z"/><path stroke="${dark}" stroke-width="3" d="M-9 72H9"/>`)+
  group('foot'+n,`<path fill="${n?'#ffce40':'#deb331'}" d="M-13-3Q-10-8-6-4L2-2L9-6L23 4Q35 5 35 13L31 16H-12Q-15 10-13-3"/>
  <path fill="${dark}" d="M-14 10Q11 13 35 9V16L32 16H-12Z"/><path stroke="white" stroke-width="3" d="M7 3L13-1M13 6L18 3"/>`);
}
function arm(n){
 const color=n?'#c76842':'#8f4631';
 return group('upper'+n,`<path fill="${color}" d="M-13 0Q-14-15 0-15T13 0L9 66Q9 76 0 76T-9 66Z"/>`)+
 group('fore'+n,`<path fill="${color}" d="M-9 0Q-11 16-6 44L-6 55L-9 63Q-10 71-6 72L1 75Q7 75 8 69V59L6 53L9 0Q0-12-9 0"/>`);
}
function setup(stage){
 stage.innerHTML=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 540" width="100%" height="100%" style="display:block">
 <defs><linearGradient id="lauf-sky" x2="0" y2="1"><stop stop-color="#b9e2ee"/><stop offset="1" stop-color="#fff7dc"/></linearGradient></defs>
 <rect width="960" height="330" fill="url(#lauf-sky)"/>
 ${group('trees',repeat(8,i=>`<g transform="translate(${i*180} 0)"><path fill="#98bdb2" d="M0 322V248Q3 201 43 223Q68 161 111 218Q147 205 180 248V322Z"/><path fill="#709e94" d="M0 316V271Q27 232 60 264Q96 213 135 260Q169 248 180 271V316Z"/></g>`))}
 <path fill="#a7c982" d="M0 306H960V354H0Z"/><path stroke="#e5f2e4" stroke-width="5" d="M0 278H960"/>
 ${group('rail',repeat(12,i=>`<path stroke="#e5f2e4" stroke-width="4" d="M${i*105} 278v37"/>`))}
 <path fill="#bb5d48" d="M0 341H960V540H0Z"/><path fill="#cc816b" d="M0 345H960V469H0Z"/>
 <path stroke="#fbead4" stroke-width="4" d="M0 343H960M0 469H960M0 535H960"/>
 ${group('marks',repeat(6,i=>`<path stroke="#fbead4" stroke-width="5" d="M${i*270+52} 469v28"/>`))}
 <path stroke="#81443c" stroke-width="2.5" d="M0 425H960"/>
 ${group('shadow','<ellipse rx="105" ry="7" fill="#5e3030" opacity=".28"/>')}
 ${group('guide','<path stroke="#fff7b8" stroke-width="5" stroke-linecap="round" d="M-18 3H18"/>')}
 ${[0,1].map(n=>group('gap'+n,'<path fill="none" stroke="#fffadd" stroke-width="3.5" d="M-8 0H8M0 0V1M-8 1H8" vector-effect="non-scaling-stroke"/>')).join('')}
 ${arm(0)+limbs(0)}
 ${group('body',`<path fill="#a94c30" d="M8-100L18-134L39-125L28-92Z"/>
 <path fill="#c96a43" d="M13-139Q14-164 38-159Q54-156 54-136L59-126L54-124Q54-108 46-109L28-114L18-127Z"/>
 <path fill="#202639" d="M12-127Q-6-156 18-165Q39-176 55-158Q59-148 45-149L34-147L31-131L24-134L21-124Z"/>
 <circle cx="12" cy="-156" r="14" fill="#202639"/><ellipse fill="#dc8155" cx="27" cy="-133" rx="5" ry="7"/>
 <circle cx="49" cy="-135" r="2" fill="#241e26"/><path stroke="#6b3028" stroke-width="1.6" d="M53-117h-6"/>
 <path fill="#10253e" d="M-24-12H23L21 6Q3 30-19 15Z"/>
 <path fill="#007e8b" d="M-24-9Q-14-39-13-71Q-10-110 11-113L33-104Q52-82 39-59L23-10Q8-4-24-9"/>
 <path fill="#17a9ad" d="M8-111Q-1-79 15-66L33-53L24-16Q9-12-3-15L5-53Q-15-81 8-111Z"/>
 <path fill="none" stroke="#e5ffec" stroke-width="4" d="M-17-23Q3-19 27-25"/>`)}
 ${limbs(1)+arm(1)}
 <text id="lauf-label" x="48" y="72" font-family="system-ui,sans-serif" font-weight="750" font-size="36" fill="#18374a"></text>
 </svg>`;
}
// Toe stays at a fixed world coordinate throughout stance, even with heel lift.
function contact(t,y){
 const a=47*Math.max(0,(t-.17)/.14)**2;
 return [87-stride*t-35*Math.cos(a*rad)+16*Math.sin(a*rad),floor-y-35*Math.sin(a*rad)-16*Math.cos(a*rad),a];
}
const keys=[[.31,...contact(.31,224)],[.41,-116,103,65],[.51,-124,63,78],[.61,-100,58,75],[.72,-39,99,56],[.83,38,134,18],[.93,72,155,0],[1,52,176,0]];
function swing(t){
 const i=keys.findIndex(k=>k[0]>=t), a=keys[i-1], b=keys[i], c=keys[i-2]||a,d=keys[i+1]||b;
 const h=b[0]-a[0],u=(t-a[0])/h;
 return [1,2,3].map(j=>a[j]+(b[j]-a[j])*u*u*(3-2*u)+h*u*(1-u)*((1-u)*(b[j]-c[j])/(b[0]-c[0])-u*(d[j]-a[j])/(d[0]-a[0])));
}
function render(stage,index,p){
 if(!stage.querySelector('#lauf-body'))setup(stage);
 const el=name=>stage.querySelector('#lauf-'+name);
 const set=(name,x,y,a=0)=>el(name).setAttribute('transform',`translate(${x} ${y}) rotate(${a})`);
 const cycle=index===0?2*p:index===1?2+stance*p:2+stance+(.5-stance)*Math.min(1,p/.9);
 const step=cycle%.5,air=Math.max(0,(step-stance)/(.5-stance));
 const y=step<stance?232+10*Math.sin(Math.PI*step/stance)-8*(step/stance)**2
   :224+8*air-52*air*(1-air);
 const x=466,s=cycle*stride;
 set('trees',-s*.13%180,0);set('rail',-s*.42%105,0);set('marks',-s%270,0);
 set('body',x,y);set('shadow',x,432);
 el('label').textContent=index===2&&p>=.9?'Aufsetzen':index?scenes[index].title:'';
 for(let n=0;n<2;n++){
  const t=(cycle+(n?0:.5))%1;
  const [dx,dy,a]=t<=stance?contact(t,y):swing(t);
  const angle=Math.atan2(dx,dy)/rad, bend=Math.acos(Math.min(1,Math.hypot(dx,dy)/192))/rad;
  const thigh=angle+bend;
  set('thigh'+n,x,y,-thigh);
  set('calf'+n,x+96*Math.sin(thigh*rad),y+96*Math.cos(thigh*rad),bend-angle);
  set('foot'+n,x+dx,y+dy,a);
  const gap=el('gap'+n);
  const show=index===2 && p>.12 && p<.79;
  gap.setAttribute('opacity',show?Math.min(1,(p-.12)*8,(.79-p)*8):0);
  const offset=n?35:12, bottom=y+dy+offset*Math.sin(a*rad)+16*Math.cos(a*rad);
  gap.setAttribute('transform',`translate(${x+dx+offset*Math.cos(a*rad)-16*Math.sin(a*rad)} ${bottom+3}) scale(1 ${Math.max(1,floor-bottom-4)})`);
  const upper=-7-48*Math.cos(2*Math.PI*(t+.075)),fore=upper+85+11*Math.cos(2*Math.PI*t);
  set('upper'+n,x+13,y-91,-upper);
  set('fore'+n,x+13+66*Math.sin(upper*rad),y-91+66*Math.cos(upper*rad),-fore);
 }
 set('guide',x+68+17*Math.max(0,(step-.17)/.14)-stride*step,floor);
 el('guide').setAttribute('opacity',index===1?1:0);
}
window.lesson={scenes,render};
})();
