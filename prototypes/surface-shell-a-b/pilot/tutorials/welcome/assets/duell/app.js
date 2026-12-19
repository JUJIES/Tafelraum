const questions=[
['Was bedeutet 4 m/s im Durchschnitt?',['4 s für 1 m','4 m pro Sekunde','4 m pro Minute'],1,'m/s bedeutet Meter pro Sekunde.'],
['Welche Formel stimmt?',['v = s ÷ t','v = t ÷ s','v = s × t'],0,'Teile die Strecke durch die Zeit.'],
['Wer ist schneller?',['Ari · 30 m in 6 s','Beide gleich','Kim · 24 m in 4 s'],2,'Kim schafft 6 m/s, Ari 5 m/s.']]
let hist=[],pick=[-1,-1]
const abc='ABC',main=document.querySelector('main')
function render(){
let i=hist.length,score=[0,1].map(t=>hist.filter((a,j)=>a[t]===questions[j][2]).length)
let html='<header>PHYSIK / 8B　•　TEMPO-DUELL　 /　'+(i===3?'ERGEBNIS':'FRAGE '+(i+1)+' VON 3')+'</header>'
if(i===3)html+='<h1>'+(score[0]===score[1]?'Unentschieden!':'Team '+(score[0]>score[1]?'Blau':'Orange')+' gewinnt!')+'</h1><article><b>Blau　'+score[0]+' / 3</b><strong>Orange　'+score[1]+' / 3</strong></article><button data-action="reset">Noch einmal</button>'
else{
let [q,a,c,why]=questions[i],done=pick[0]>=0&&pick[1]>=0&&revealed
html+='<h2>'+q+'</h2><section>'+a.map((v,k)=>'<div><b>'+abc[k]+'</b>　'+v+'</div>').join('')+'</section><small>Beide Teams zeigen gleichzeitig A, B oder C. Tragt eure Wahl ein.</small>'
for(let t of [0,1])html+='<article>'+(t?'<strong>Orange</strong>':'<b>Blau</b>')+'<span>'+(score[t]+Number(done&&pick[t]===c))+' / 3</span>'+[0,1,2].map(k=>'<button data-action="'+(3*t+k)+'" aria-label="'+(t?'Orange ':'Blau ')+abc[k]+'" aria-pressed="'+(pick[t]===k)+'" '+(done?'disabled':'')+'>'+abc[k]+'</button>').join('')+'</article>'
html+='<footer><output>'+(done?abc[c]+' stimmt! '+why:'Ein Punkt pro richtiger Antwort.')+'</output><button data-action="step" '+(pick.includes(-1)?'disabled':'')+'>'+(done?i===2?'Ergebnis':'Weiter':'Auflösen')+'</button></footer>'
}
main.innerHTML=html
}
let revealed=false
main.onclick=e=>{let a=e.target.dataset.action;if(!a)return
if(a==='reset'){hist=[];pick=[-1,-1];revealed=false}
else if(a==='step'){if(revealed){hist.push(pick);pick=[-1,-1]}revealed=!revealed}
else pick[Math.floor(+a/3)]=+a%3
render();window.dispatchEvent(new Event('tafelraum:statechange'))}
window.tafelraumLive={getState:()=>({hist,pick,revealed}),applyState(s){if(!Array.isArray(s?.hist)||!Array.isArray(s.pick))return;hist=s.hist.slice(0,3);pick=s.pick.slice(0,2);revealed=!!s.revealed;render()}}
render()
