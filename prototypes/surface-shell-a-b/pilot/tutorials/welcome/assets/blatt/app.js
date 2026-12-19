const fields=[...document.querySelectorAll('input,select')],out=document.querySelector('output')
let checked=false
function render(){
let first=-1
fields.forEach((f,i)=>{
let ok=i===6?f.value==='Mika':Number(f.value.trim().replace(',','.'))===[60,12,5,100,25,4,0,1][i]
f.style.borderColor=checked?(ok?'#a9ef72':'#ffbd68'):''
if(!ok&&first<0)first=i
})
out.textContent=!checked?'':first<0?'Richtig! Mika ist um 1 m/s schneller.':!fields[first].value.trim()?'Fülle alle Felder aus.':first===6?'Vergleiche die beiden m/s-Werte.':first===7?'Ziehe den kleineren Wert vom größeren ab.':(first<3?'Mika':'Lina')+' – '+['Prüfe die Strecke in Metern.','Prüfe die Zeit in Sekunden.','Teile die Strecke durch die Zeit.'][first%3]
}
function update(v){checked=v;render();window.dispatchEvent(new Event('tafelraum:statechange'))}
fields.forEach(f=>{f.oninput=()=>update(false);if(f.tagName==='INPUT')f.maxLength=8})
document.querySelector('button').onclick=()=>update(true)
window.tafelraumLive={getState:()=>({values:fields.map(f=>f.value),checked}),applyState(s){if(!Array.isArray(s?.values))return;fields.forEach((f,i)=>{let v=String(s.values[i]??'').slice(0,8);if(f.value!==v)f.value=v});checked=!!s.checked;render()}}
