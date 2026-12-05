(() => {
  const scenes = /* scenes */[{"title":"Überfahrt","text":"Die Fähre legt 450 Meter zurück.","seconds":12}]/* /scenes */;
  const repeat = (n, fn) => Array.from({length:n}, (_, i) => fn(i)).join('');
  const use = (id,x,y,s=1) => `<use href="#${id}" transform="translate(${x} ${y}) scale(${s})"/>`;
  // Ausgangsposition, Größe und Drift jeder Wolke in SVG-Einheiten pro Sekunde.
  const clouds = [[-52,161,.98,5.2], [259,174,.7,3.1], [696,154,1.2,4.1], [875,62,.78,2.4]];
  const art = `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" viewBox="0 0 960 540" style="display:block">
  <defs>
    <linearGradient id="sky" x2="0" y2="1"><stop stop-color="#b2e1ee"/><stop offset="1" stop-color="#fff5d8"/></linearGradient>
    <linearGradient id="sea" x2="0" y2="1"><stop stop-color="#98dbce"/><stop offset=".45" stop-color="#45b7bc"/><stop offset="1" stop-color="#177d9c"/></linearGradient>
    <linearGradient id="fore" x2="0" y2="1"><stop stop-color="#48b7bb"/><stop offset="1" stop-color="#157a99"/></linearGradient>
    <path id="cloud" fill="#fffdf4" d="M0 0q6-10 29-10c12-35 63-37 76-6q22-6 34 8q19 0 25 8Z"/>
    <g id="tree"><path d="M-10 0l6-13h-4l6-12h-3l5-15 6 15H3l6 12H5l6 13Z"/><path fill="#174a55" opacity=".23" d="M0 0v-40l6 15H3l6 12H5l6 13Z"/></g>
    <g id="home"><path fill="#fff5df" d="M0 0v-23l13-13 13 13V0Z"/><path fill="#d8d8b9" d="M26 0v-23h31V0Z"/><path fill="#c97153" d="M-4-22l16-17h33l16 17H25L13-34 2-22Z"/><path fill="#416f72" d="M10 0v-14h6V0m16-16h6v9h-6m11-9h6v9h-6"/></g>
    <g id="pier"><path d="M0 334h107v13H0" fill="#644f42"/><path d="M0 336h108" stroke="#e5ad6d" stroke-width="6"/>
    ${repeat(3,i=>`<g transform="translate(${i*41+14} 0)"><rect y="316" width="10" height="51" rx="2" fill="#344f56"/><path d="M0 321h10" stroke="#ffe4ac" stroke-width="4"/></g>`)}
    <path d="M24 346l31 18m10-18 31 18" stroke="#69594b" stroke-width="5"/></g>
    <g id="ring"><circle r="7" fill="#fffaf1" stroke="#ed523b" stroke-width="4"/><path d="M0-9v4M0 5v4M-9 0h4M5 0h4" stroke="#fffaf1" stroke-width="3"/><circle r="4" fill="#28596a"/></g>
  </defs>
  <path fill="url(#sky)" d="M0 0h960v306H0z"/>
  <circle cx="83" cy="137" r="42" fill="#ffdb8a"/>
  <g id="clouds" opacity=".83">${repeat(clouds.length, () => '<use href="#cloud"/>')}</g>
  <g id="gulls" stroke="#375f70" stroke-linecap="round" stroke-width="2.4" fill="none">
    <path/><path/><path/>
  </g>
  <path d="M0 212Q73 163 181 221T340 238Q395 217 460 252T660 229Q754 173 834 210L960 166V300H0Z" fill="#b5d4c9"/>
  <path d="M0 196Q63 180 136 227T278 263T440 288L566 271Q650 253 709 256T844 219Q920 188 960 203V306H0Z" fill="#87bab3"/>
  <path d="M0 236Q63 217 148 268L241 282L284 298H0M960 211Q911 214 862 239T721 273L658 299H960" fill="#609d96"/>
  <g fill="#397f78">${repeat(9,i=>use('tree',790+i*21,269-i*3,.52+(i*7%6)/9))}${repeat(6,i=>use('tree',i*21,243+i*5,.65+(i*5%4)/9))}</g>
  <g transform="translate(64 249)">
    <path d="M-16 0l7-64H9L16 0" fill="#fff9e9"/><path d="M-12-36l2-15h20l2 15M-15-9l2-15h26l2 15" fill="#d95e45"/>
    <path d="M-8-67v-13H8v13M-14-64H14M0-80v-11" fill="#ffe199" stroke="#305766" stroke-width="3"/>
    <path d="M-13-80L0-89l13 9Z" fill="#bc543d"/><path d="M-3 0v-12h6V0" fill="#365665"/>
  </g>
  ${use('home',822,266,.78)}${use('home',874,258,1.05)}${use('home',927,253,.77)}
  <path d="M0 229L85 247l41 26 48 11 24 19H0M960 246L827 265l-59 21-13 16H960" fill="#417c70"/>
  <path d="M0 253l73 7 36 18 44 10 15 15H0M960 266l-94 9-67 23-16 7H960" fill="#e0b989"/>
  <path d="M0 262l46 4 42 25 52 9H0M960 272l-45 13-33-2-55 18H960" fill="#ae9272"/>
  <path d="M0 297H960V540H0Z" fill="url(#sea)"/>
  <g fill="#fff8d5" opacity=".62">${repeat(21,i=>`<ellipse cx="${67+Math.sin(i*5)*40}" cy="${300+i*4}" rx="${7+i*13%30}" ry="1.15"/>`)}</g>
  <g id="far-waves" fill="#61c7c2"><path opacity=".53"/><path opacity=".32"/></g>
  ${use('pier',0,0)}<g transform="translate(960 0) scale(-1 1)">${use('pier',0,0)}</g>
  <g id="travel">
    <ellipse cy="355" rx="111" ry="7" fill="#0e667c" opacity=".56"/>
    <g id="wake" fill="#d3f9ee"><path d="M-76 0q-21-10-40-2t-74 5l40 5-78 5q78 4 146-7Z"/><path d="M-89 10l-94 12 78-6Z"/></g>
    <g id="ferry" fill="#fffdf3">
      <path d="M-58-54l-6-29h26l7 29" fill="#eb5639"/><path d="M-65-78l-2-8h29l2 8" fill="#153f51"/>
      <path d="M23-66v-43m-13 13h27M-95-33v-19h28M75-43h22v13" fill="none" stroke="#1d4857" stroke-width="2.5"/>
      <path id="flag" fill="#e64e38"/>
      <path d="M-22-54l11-23h76l-4 23Z"/><path d="M-18-76h86" stroke="#194353" stroke-width="5" stroke-linecap="round"/>
      <path fill="#217f8a" d="M-7-71H7v11H-12Zm18 0h15v11H11Zm19 0h14v11H30Zm18 0h12l-2 11H48Z"/>
      <path d="M-83-28v-26H70l16 27"/><path d="M-88-54H74" stroke="#214958" stroke-width="4" stroke-linecap="round"/>
      ${repeat(9,i=>`<rect x="${i*14-62}" y="-49" width="11" height="14" rx="2" fill="#278b96"/>`)}
      ${use('ring',-75,-42)}${use('ring',66,-42)}
      <path fill="#e84d37" d="M-117-30H65l53-8Q109-10 91 4H-96Q-110-5-117-30"/>
      <path fill="#ab3431" d="M-106-9Q9 0 105-12L92 5H-97Z"/>
      <path fill="none" stroke="#183e51" stroke-width="5" d="M-117-30H65l54-8"/>
      ${repeat(5,i=>`<circle cx="${13*i+28}" cy="-20" r="3.4" fill="#153d4e" stroke="#fff3d7"/>`)}
    </g>
    <path id="foam" fill="#f2fffa"/>
  </g>
  <path id="front" fill="url(#fore)"/>
  <g id="ripples">${repeat(58, i => i % 3
    ? '<path fill="#acf0e2" opacity=".54"/>'
    : '<path fill="#116c8c" opacity=".37"/>')}</g>
  <g id="spray" fill="#dbfff7"><path d="M-80 0q-26-5-40 0l-61 6 42 1-81 7q82 1 140-14" opacity=".82"/><path d="M-88 9l-94 13 74-6Z" opacity=".44"/><path d="M114-7Q105 2 80 2L51 7Q107 6 114-7"/></g>
  <g fill="#123e53">
    <path d="M155 91l18-8v6h233v4H173v6Zm650 0-18-8v6H554v4h233v6Z"/>
    <path d="M155 75v32M805 75v32" stroke="#123e53" stroke-width="3"/>
    <text x="480" y="104" text-anchor="middle" font-size="40" font-family="Arial,sans-serif" font-weight="700">450 m</text>
  </g>
  <g id="reflections" fill="none" stroke-linecap="round" stroke="#edfffc">
    <path stroke-width="1.7" opacity=".51"/><path stroke-width="2.6" opacity=".37"/>
  </g></svg>`;

  const {sin} = Math;
  function sky(svg, t) {
    const layers = svg.getElementById('clouds').children;
    clouds.forEach(([x,y,size,speed], i) => {
      layers[i].setAttribute('transform',
        `translate(${t*speed} ${1.8*sin(.46*t+i)}) translate(${x} ${y}) scale(${size})`);
    });
    const birds = svg.getElementById('gulls').children;
    [[438,167,1.07], [472,146,.9], [499,175,.71]].forEach(([x,y,size], i) => {
      const phase = t + i*1.43;
      // Die Flügelschläge klingen zwischen den Gleitphasen ab.
      const beat = sin(phase*9.5) * (.5 + .5*sin(phase*1.85))**4;
      const dx = 18.8*t + 5*sin(.8*phase);
      const dy = 7*sin(.95*t+.73*i) + 4*sin(.44*t+i);
      birds[i].setAttribute('transform', `translate(${x+dx} ${y+dy}) rotate(${6*sin(phase*1.2)}) scale(${size})`);
      birds[i].setAttribute('d', `M-15 ${-4+beat*9} Q-6 ${-7+beat*3} 0 1 Q5 ${-8+beat*3} 14 ${-6+beat*9}`);
    });
  }

  function wave(t, y, amplitude, i) {
    let path = '';
    for (let x = -10; x <= 970; x += 10) {
      const offset = sin((.031+i*.008)*x+1.8*t+3*i) + .46*sin(.078*x-t*2.1+i);
      path += (x === -10 ? 'M' : 'L') + x + ' ' + (y + amplitude*offset).toFixed(2);
    }
    return path + 'V545H-10Z';
  }

  function sea(svg, t) {
    const back = svg.getElementById('far-waves').children;
    back[0].setAttribute('d', wave(t, 307, 1.7, 0));
    back[1].setAttribute('d', wave(t, 326, 1.7, 1));
    svg.getElementById('front').setAttribute('d', wave(t, 351, 2, 0));
    Array.from(svg.getElementById('ripples').children).forEach((line, i) => {
      const x = (i*337+i*i*13)%1030 - 44 + 12*sin(t*1.12+i);
      const y = 360 + (i*47+i*i*7)%181 + 3*sin(i+t*1.76);
      const w = 14 + (i*17)%72 + 8*sin(i+2*t);
      line.setAttribute('d', `M${x} ${y}q${w*.45} ${-5+sin(i+t)*3} ${w} 0q${-w*.45} 2 ${-w} 0`);
    });

    // Zwei Pfade bündeln die Lichtreflexe nach Strichstärke.
    const paths = ['', ''];
    for (let i = 0; i < 32; i++) {
      const depth = (i*13%32)/32, phase = 1.9*t+i*5.3;
      const shine = (.5+.5*sin(phase))**2;
      const x = 84 + sin(i*49)*(48+depth*114) + 13*sin(t*.89+i*2);
      const y = 374 + depth*164 + 3.2*sin(t*1.55+i);
      const w = (6+depth*18)*shine;
      paths[i%2] += `M${x-w} ${y}q${w} ${-3*shine} ${2*w} ${sin(phase)*shine}`;
    }
    const reflections = svg.getElementById('reflections').children;
    paths.forEach((path, i) => reflections[i].setAttribute('d', path));
  }

  function render(stage, index, progress) {
    if (!stage.firstElementChild) stage.innerHTML = art;
    const svg = stage.firstElementChild;
    const node = id => svg.getElementById(id);
    const t = progress * scenes[index].seconds;
    sky(svg, t);
    sea(svg, t);

    // Schiff und Gischt liegen auf verschiedenen Seiten der vorderen Welle.
    const travel = `translate(${155 + 650*progress} 350)`;
    node('travel').setAttribute('transform', travel);
    node('spray').setAttribute('transform', `${travel} scale(1 ${1+.19*sin(4*t)})`);
    node('ferry').setAttribute('transform', `translate(0 ${1.35*sin(t*2.3)}) rotate(${.69*sin(t*1.87)})`);
    node('flag').setAttribute('d', `M22-107Q12 ${-111+sin(6*t)*3} -5 -102L22-96Z`);
    node('wake').setAttribute('transform', `scale(${1+.065*sin(4*t)} 1)`);
    node('foam').setAttribute('d', `M115 -8Q106 ${-7+sin(t*5)*3} 95 -3Q86 -6 78 0Q63 1 48 6L104 4Z`);
  }
  window.lesson = {scenes, render};
})();
