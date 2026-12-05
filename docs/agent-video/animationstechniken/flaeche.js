(() => {
  const scenes = /* scenes */ [
    {"title":"Grundseite und Höhe","text":"Die Höhe h steht senkrecht auf der Grundseite g des Parallelogramms.","seconds":5},
    {"title":"Das Dreieck versetzen","text":"Wir schneiden entlang der Höhe und setzen das Dreieck rechts wieder an.","seconds":7},
    {"title":"Gleicher Flächeninhalt","text":"Die Fläche bleibt gleich. Das Rechteck ist g lang und h hoch. Für beide gilt A = g · h.","seconds":6,"reveal":[0.55,"Für beide"]}
  ] /* /scenes */;
  const ease = (v, a, b) => {
    const t = Math.max(0, Math.min(1, (v-a)/(b-a)));
    return t*t*(3-2*t);
  };
  function render(stage, index, progress) {
    if (!stage.querySelector('#flaeche-bild')) stage.innerHTML = `
      <svg id="flaeche-bild" viewBox="0 0 960 540" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg"
           role="img" aria-label="Ein Dreieck wandert von links nach rechts und ergänzt das Reststück zum Rechteck.">
        <rect width="960" height="540" fill="#fafaf6"/>
        <g stroke-linejoin="round" stroke-width="4">
          <path id="flaeche-start" d="M140 418L285 238H805L660 418Z" fill="#c5e6e4" stroke="#163f4d"/>
          <g fill="none" stroke="#768d90" stroke-width="3" stroke-dasharray="8 8">
            <path id="flaeche-alt" d="M285 238L140 418H285"/>
            <path id="flaeche-ziel" d="M805 238V418H660"/>
          </g>
          <g id="flaeche-schnitt">
            <path d="M285 238H805L660 418H285" fill="#c5e6e4" stroke="#163f4d"/>
            <path id="flaeche-teil" d="M140 418L285 238V418Z" fill="#f8b757" stroke="#163f4d"/>
          </g>
          <path id="flaeche-lot" d="M285 238V418" stroke="#963957" stroke-dasharray="9 6"/>
          <path id="flaeche-winkel" d="M285 392H311V418" fill="none" stroke="#963957" stroke-width="3"/>
          <path id="flaeche-mass" d="M140 438V456M140 447H660M660 438V456" stroke="#00605f" stroke-width="3"/>
        </g>
        <g font-family="Georgia,serif" font-size="44" font-style="italic" text-anchor="middle" fill="#163f4d">
          <text id="flaeche-h" x="320" y="342" fill="#963957">h</text>
          <text id="flaeche-g" x="400" y="490" fill="#00605f">g</text>
          <text id="flaeche-formel" x="545" y="154" font-size="74">A = <tspan fill="#00605f">g</tspan> · <tspan fill="#963957">h</tspan></text>
        </g>
      </svg>`;
    const set = (key, name, value) => {
      const el = stage.querySelector('#flaeche-'+key);
      if (el.getAttribute(name) !== String(value)) el.setAttribute(name, value);
    };
    const t = index + progress;
    const x = ease(t,1.30,1.70);
    const y = ease(t,1.10,1.30)-ease(t,1.70,1.90);
    const cut = ease(t,.94,1.08);
    set('teil','transform',`translate(${520*x} ${-207*y})`);
    set('start','opacity',1-cut);
    set('schnitt','opacity',cut);
    set('alt','opacity',.75*ease(t,1.10,1.20)*(1-ease(t,1.74,1.94)));
    set('ziel','opacity',ease(t,1.32,1.46)*(1-ease(t,1.81,1.90)));
    set('lot','opacity',ease(t,.24,.32));
    set('lot','stroke-dasharray',t < 1.1 ? '9 6' : 'none');
    const accent = (at) => ease(t,at,at+.10)-ease(t,at+.16,at+.27);
    const base = accent(2.02), height = accent(2.26);
    set('lot','stroke-width',4+4*height);
    set('mass','stroke-width',3+4*base);
    set('g','font-size',44+10*base);
    set('h','font-size',44+10*height);
    set('winkel','opacity',ease(t,.48,.62));
    set('h','opacity',ease(t,.38,.52));
    // A length belongs to a complete edge. Hide it while the piece is in transit.
    const shift=t<1.5?0:145;
    const visible=1-ease(t,1.03,1.10)+ease(t,1.90,1.99);
    set('mass','opacity',visible);
    set('g','opacity',visible);
    set('mass','transform',`translate(${shift} 0)`);
    set('g','x',400+shift);
    set('formel','opacity',ease(t,2.55,2.65));
  }
  window.lesson = {scenes, render};
})();
