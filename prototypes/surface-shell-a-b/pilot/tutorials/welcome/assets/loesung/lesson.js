(()=>{const intro=false, scenes=/* scenes */[{"title":"Angaben","text":"Die Strecken und Zeiten sind verschieden. Wir vergleichen die Meter pro Sekunde.","seconds":3.5},{"title":"Mika","text":"Teile Mikas Strecke durch die Laufzeit. Mika schafft im Schnitt fünf Meter pro Sekunde.","seconds":7,"reveal":[0.54,"Mika schafft"]},{"title":"Lina","text":"Rechne genauso für Lina. Sie schafft im Schnitt vier Meter pro Sekunde.","seconds":7,"reveal":[0.54,"Sie schafft"]},{"title":"Vergleich","text":"Mika ist im Durchschnitt schneller und legt pro Sekunde einen Meter mehr zurück.","seconds":7}]/* /scenes */;const blue='#64dcff',gold='#ffbd68',lime='#a9ef72',white='#f6fbff',muted='#adc2dc'
window.lesson={scenes,render(stage,i,p){
let out='',cl=x=>Math.min(1,Math.max(0,x)),fade=(start)=>cl((p-start)*8)
function txt(x,y,s,n,c=white,a='start',o=1){out+='<text x="'+x+'" y="'+y+'" font-size="'+n+'" font-weight="700" fill="'+c+'" text-anchor="'+a+'" opacity="'+o+'">'+s+'</text>'}
function box(x,y,w,h,c,r=12){out+='<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="'+r+'" fill="'+c+'"/>'}
function track(y,name,val,limit,c,f){
txt(60,y+12,name,38,c)
box(225,y-13,700,26,'#263b58')
let w=700*val*f/limit
box(225,y-13,w,26,c)
for(let k=1;k<limit;k++)box(224+700*k/limit,y-13,3,26,'#09172b',0)
out+='<circle cx="'+(225+w)+'" cy="'+y+'" r="18" fill="'+c+'" stroke="white" stroke-width="4"/>'
txt(1130,y+14,(val*f).toFixed(1).replace('.0','').replace('.',',')+' m',42,c,'end')
}
txt(60,55,'PHYSIK   /   8B     •     '+(intro?'GESCHWINDIGKEIT':'LÖSUNGSWEG'),24,lime)
for(let k=0;k<4;k++)box(920+k*56,36,47,10,k<=i?lime:'#304662')
txt(60,135,(intro?['Wer kommt weiter?','Wie weit in einer Sekunde?','Durchschnittsgeschwindigkeit','Gleiche Strecke, gleiche Zeit']:['Wer ist im Durchschnitt schneller?','Mika · Strecke durch Zeit','Lina · Strecke durch Zeit','Vergleich für eine Sekunde'])[i],55)
if(intro&&i===0){
let f=cl((p*6-1)/3)
txt(600,214,(3*f).toFixed(1).replace('.',',')+' s',48,white,'middle')
track(290,'Blau',9,9,blue,f);track(397,'Orange',6,9,gold,f)
}else if(intro&&i===1){
for(let j=0;j<3;j++){box(60+j*365,190,350,85,blue);txt(235+j*365,248,'3 m',45,'#09172b','middle',fade(.08+j*.11));txt(235+j*365,325,'1 s',37,muted,'middle')}
txt(600,429,'9 m ÷ 3 s = 3 m/s',68,lime,'middle',fade(.47))
}else if(intro&&i===2){
txt(600,244,'Geschwindigkeit = Strecke ÷ Zeit',54,white,'middle')
txt(600,358,'v = s ÷ t',95,lime,'middle',fade(.22))
txt(600,438,'s in Metern     •     t in Sekunden     •     v in m/s',37,blue,'middle',fade(.48))
}else if(intro){
for(let j=0;j<2;j++){txt(60,216+j*123,j?'Im Schnitt':'Lauf',37,j?lime:blue)
let x=295
for(let n of j?[3,3,3]:[2,4,3]){box(x,162+j*123,94*n-7,81,j?lime:blue);txt(x+47*n-4,216+j*123,n+' m',40,'#09172b','middle');x+=94*n}}
txt(600,436,'Je Abschnitt 1 s   •   Insgesamt 9 m in 3 s',42,white,'middle',fade(.2))
}else if(i===0){
for(let j=0;j<2;j++){let y=266+137*j;box(58,y-83,1084,116,'#172d49');txt(94,y,j?'Lina':'Mika',54);txt(430,y,j?'100 m':'60 m',64,blue);txt(721,y,'in',45,muted);txt(880,y,j?'25 s':'12 s',64,gold)}
}else if(i<3){
let m=i===1
txt(60,219,'v = Strecke ÷ Zeit',46,muted)
txt(60,335,'v =',74);txt(247,335,m?'60 m':'100 m',74,blue,'start',fade(.04));txt(519,335,'÷',74);txt(620,335,m?'12 s':'25 s',74,gold,'start',fade(.19));txt(835,335,m?'= 5 m/s':'= 4 m/s',74,lime,'start',fade(.47))
txt(60,434,m?'60 ÷ 12 = 5':'100 ÷ 25 = 4',43,white,'start',fade(.48));txt(675,434,'m ÷ s = m/s',43,white,'start',fade(.48))
}else{
let f=cl(p*4)
track(220,'Mika',5,5,blue,f);track(303,'Lina',4,5,gold,f)
txt(600,422,'5 m/s > 4 m/s   ·   Mika ist schneller.',53,lime,'middle',fade(.28))
}
stage.innerHTML='<svg viewBox="0 0 1200 675">'+out+'</svg>'
}}
})();