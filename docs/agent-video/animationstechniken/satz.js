(() => {
  const scenes = /* scenes */ [
    {"title":"Das Verb finden","text":"Mila fährt am frühen Morgen mit dem Rad. Wo steht das Verb „fährt“?","seconds":5},
    {"title":"Die Umstellprobe","text":"Stell „am frühen Morgen“ als Ganzes nach vorn. Was passiert mit „fährt“?","seconds":7},
    {"title":"Wörter und Satzglieder","text":"„Am frühen Morgen“ ist ein Satzglied. Jetzt ist „fährt“ das vierte Wort und steht an Position zwei.","seconds":6,"reveal":[0.5,"Jetzt ist"]}
  ] /* /scenes */;
  const ink = '#172e40', blue = '#175aaf', rust = '#a53c14';
  const label = (x,y,value,size,color=ink,weight=600) =>
    `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" fill="${color}">${value}</text>`;
  const card = (key,w,bg,content) => `<g id="satz-${key}"><rect x="${-w/2}" y="-39" width="${w}" height="78" rx="13" fill="${bg}"/>${content}</g>`;
  const line = (x,w,color,title) => `<path d="M${x-w/2} 200v-10h${w}v10" fill="none" stroke="${color}" stroke-width="3"/>${label(x,173,title,21,color)}`;
  const drawing = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 540" width="100%" height="100%" font-family="Arial,sans-serif" text-anchor="middle">
    <rect width="960" height="540" fill="#fffdf7"/>
    ${label(480,69,'Wo steht das Verb im Aussagesatz?',38)}
    <g id="satz-first">${line(0,110,ink,'1. Position')}</g>
    <g id="satz-second">${line(391,112,rust,'2. Position')}</g>
    <g transform="translate(391 260)">${card('verb',112,'#b53e13',label(0,11,'fährt',33,'white',700))}</g>
    <g id="satz-rad">${label(0,11,'mit dem Rad.',29,ink,500)}</g>
    ${card('mila',110,'#d9efe9',label(0,11,'Mila',32,'#115947'))}
    ${card('zeit',292,'#dceafa',label(-106,10,'<tspan id="satz-am">am</tspan>',29,blue)+label(-31,10,'frühen',29,blue)+label(78,10,'Morgen',29,blue))}
    <g id="satz-explain">${label(391,357,'gebeugtes Verb',25,rust)}</g>
    ${[70,145,254,391].map((x,i)=>`<g id="satz-count${i}">${label(x,348,(i+1)+'. Wort',20,i===3?rust:blue)}</g>`).join('')}

  </svg>`;
  function render(stage,index,progress) {
    if (!stage.querySelector('#satz-verb')) stage.innerHTML = drawing;
    const el = key => stage.querySelector('#satz-'+key);
    function set(key,attr,value) {
      const node = el(key);
      if (node.getAttribute(attr) !== String(value)) node.setAttribute(attr,value);
    }
    const show = (key,v) => set(key,'opacity',v);
    // Fixed choreography. Reading and narration durations only scale playback.
    const beats = [0,5,12,18];
    const t = beats[index] + (beats[index+1]-beats[index])*progress;
    function ease(a,b) {
      const u = Math.min(1,Math.max(0,(t-a)/(b-a)));
      return u*u*(3-2*u);
    }
    const move = ease(6.9,9.8), lift = 113*(ease(5.9,6.9)-ease(9.8,10.8));
    set('mila','transform',`translate(${267+248*move} ${260+lift})`);
    set('zeit','transform',`translate(${606-430*move} ${260-lift})`);
    set('rad','transform',`translate(${848-178*ease(7.15,9.8)} 260)`);
    set('first','transform',`translate(${move<.5?267:176} 0)`);
    const firstPath = el('first').querySelector('path');
    const width = move<.5?110:292;
    const d = `M${-width/2} 200v-10h${width}v10`;
    if(firstPath.getAttribute('d')!==d) firstPath.setAttribute('d',d);
    const word = move<.5?'am':'Am';
    if (el('am').textContent!==word) el('am').textContent=word;
    show('first',ease(1,1.6)-ease(5.2,5.8)+ease(10.8,11.4));
    show('second',ease(2,2.6)-ease(5.2,5.8)+ease(10.8,11.4));
    show('explain',ease(2.7,3.2)-ease(5.2,5.8));
    for(let n=0;n<4;n++) show('count'+n,ease(12.2+n*.74,12.55+n*.74));

  }
  window.lesson = {scenes,render};
})();
