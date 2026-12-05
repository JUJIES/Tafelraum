// A complete short tutorial. The labels are visible before the answer.
(() => {
  const scenes = /* scenes */ [
    {"title":"Eine Frage an die Grafik","text":"Die Schulgarten-AG misst, wie hoch eine Bohnenpflanze wächst. Wie viele Zentimeter ist sie in der zweiten Woche gewachsen?","seconds":9},
    {"title":"Die Achsen lesen","text":"Unten stehen die Messzeitpunkte. Links liest du die Höhe in Zentimetern ab. Für die zweite Woche brauchen wir die Werte an Tag sieben und Tag vierzehn.","seconds":11},
    {"title":"Zwei Werte ablesen","text":"Folge beiden Punkten nach links zur Skala. Lies die Höhen ab. Du erhältst sechs Zentimeter und fünfzehn Zentimeter.","reveal":[0.69,"Du erhältst"],"seconds":11},
    {"title":"Den Unterschied zeigen","text":"Die fünfzehn Zentimeter sind die gesamte Höhe. Uns interessiert nur der Zuwachs. Wir ziehen sechs von fünfzehn ab. In der zweiten Woche ist die Bohne neun Zentimeter gewachsen.","reveal":[0.71,"In der zweiten Woche ist"],"seconds":13}
  ] /* /scenes */;
  let active;
  function render(stage,index,p) {
    if (active !== stage) {
      active = stage;
      stage.innerHTML = `<svg viewBox="0 0 1280 720" role="img" aria-label="Liniendiagramm zur Höhe der Bohnenpflanze an drei Messtagen" font-family="system-ui,sans-serif" fill="#142f43">
        <rect width="1280" height="720" fill="#f8f6ee"/>
        <text x="66" y="68" font-weight="700" font-size="24" fill="#14685f" letter-spacing="3">SCHULGARTEN · DIAGRAMME LESEN</text>
        <text x="64" y="132" font-weight="740" font-size="46">Wie viel wächst die Bohne in Woche 2?</text>
        <rect x="62" y="178" width="1156" height="492" rx="24" fill="white"/>
        <g font-size="27">
          <rect id="days" x="419" y="592" width="394" height="52" rx="10" fill="#ffe197"/>
          <rect id="unit" x="98" y="193" width="213" height="50" rx="10" fill="#ffe197"/>
          <text x="112" y="228" font-weight="650">Höhe in cm</text>
          ${[0,3,6,9,12,15].map(v=>`<path d="M165 ${570-20*v}H815" stroke="#d6e1e1" stroke-width="2"/><text x="148" y="${579-20*v}" text-anchor="end">${v}</text>`).join('')}
          <path d="M165 255V570H825" fill="none" stroke="#465d6c" stroke-width="3"/>
          <g text-anchor="middle"><text x="195" y="628">Tag 0</text><text x="475" y="628">Tag 7</text><text x="755" y="628">Tag 14</text></g>
          <g fill="none" stroke="#c75023" stroke-width="4" stroke-dasharray="9 6">
            <path id="first" d="M475 450H165"/><path id="last" d="M755 270H165"/>
          </g>
          <path d="M195 550L475 450L755 270" fill="none" stroke="#117269" stroke-width="8" stroke-linejoin="round"/>
          <g fill="#117269"><circle cx="195" cy="550" r="10"/><circle cx="475" cy="450" r="10"/><circle cx="755" cy="270" r="10"/></g>
          <g id="rise"><path d="M475 450H836 M817 270H836 M829 270V450" stroke="#c75023" stroke-width="4" fill="none"/>
            <text x="882" y="335" font-size="24" font-weight="650" fill="#a53e19">Zuwachs in Woche 2</text></g>
          <text id="difference" x="882" y="397" font-size="34" font-weight="650">15 cm − 6 cm</text>
          <text id="result" x="882" y="470" fill="#14685f" font-size="55" font-weight="740">= 9 cm</text>
        </g></svg>`;
    }
    const t = index+p;
    for (const [name,from,to] of [['days',1,2],['unit',1.24,2],['first',2.18,5],['last',2.58,5],
      ['rise',3.17,5],['difference',3.43,5],['result',3.71,5]]) {
      stage.querySelector('#'+name).style.opacity = Math.max(0,Math.min(1,(t-from)*8,(to-t)*8));
    }
  }
  window.lesson = {scenes,render};
})();
