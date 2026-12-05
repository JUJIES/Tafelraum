(() => {
  'use strict';

  const scenes = /* scenes */ [
    {
      "title": "Tauchgang in die Tiefe",
      "text": "Ein Tauchroboter ist bereits 120 Meter tief. Er sinkt senkrecht mit 1,8 Kilometern pro Stunde bis in eine Tiefe von 480 Metern. Wie viele Sekunden dauert dieser Abschnitt?",
      "seconds": 14
    },
    {
      "title": "Was ist gegeben?",
      "text": "Wir markieren die Starttiefe und die Zieltiefe. Beide sind in Metern angegeben. Die Geschwindigkeit v beträgt eins Komma acht Kilometer pro Stunde.",
      "seconds": 11
    },
    {
      "title": "Welche Zeit ist gesucht?",
      "text": "Gesucht ist die Zeit t in Sekunden. Bei gleichförmiger Bewegung teilen wir die zurückgelegte Strecke s durch die Geschwindigkeit v.",
      "seconds": 10
    },
    {
      "title": "Strecke zwischen den Tiefen",
      "text": "Schau auf den Pfeil. Der Roboter startet schon in 120 Metern Tiefe. Von der Zieltiefe ziehen wir die Starttiefe ab. So bleiben 360 Meter für diesen Abschnitt.",
      "reveal": [0.69, "So bleiben"],
      "seconds": 13
    },
    {
      "title": "Von Kilometern pro Stunde zu Metern pro Sekunde",
      "text": "Wir brauchen Meter pro Sekunde. In einer Stunde schafft der Roboter 1,8 Kilometer, also 1800 Meter. Eine Stunde hat 3600 Sekunden. Das ergibt einen halben Meter pro Sekunde.",
      "reveal": [0.77, "Das ergibt einen"],
      "seconds": 14
    },
    {
      "title": "Die Zeit berechnen",
      "text": "Über dem Bruchstrich steht die Strecke von 360 Metern. Darunter steht die Geschwindigkeit von null Komma fünf Metern pro Sekunde. 360 geteilt durch null Komma fünf ergibt 720 Sekunden.",
      "reveal": [0.68, "360 geteilt"],
      "seconds": 15
    },
    {
      "title": "Antwort und Probe",
      "text": "Für einen Meter braucht der Roboter zwei Sekunden. 360 mal zwei ergibt tatsächlich 720. Der Tauchroboter braucht für diesen Abschnitt 720 Sekunden.",
      "seconds": 12
    }
  ] /* /scenes */;

  const views = new WeakMap();
  let serial = 0;

  function drawSheet(stage) {
    const id = 'tauchgang-' + ++serial;
    stage.innerHTML = `
      <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" viewBox="0 0 1280 720"
           style="display:block" font-family="Arial, sans-serif" fill="#182f40" lang="de">
        <defs>
          <pattern id="${id}-grid" width="24" height="24" patternUnits="userSpaceOnUse">
            <path d="M24 0H0V24" fill="none" stroke="#b4cdd6" stroke-width="1.4"/>
          </pattern>
          <linearGradient id="${id}-sea" x2="0" y2="1">
            <stop stop-color="#e6f6f7"/><stop offset="1" stop-color="#b6dbe6"/>
          </linearGradient>
        </defs>
        <rect width="1280" height="720" fill="white"/>
        <text x="44" y="57" font-size="39" font-weight="700">4　Tauchgang in die Tiefe</text>
        <g data-marks></g>
        <g font-size="29">
          <text x="44" y="106">Ein Tauchroboter ist bereits <tspan data-mark="1.04">120 m</tspan> tief. Er sinkt senkrecht</text>
          <text x="44" y="146">mit <tspan data-mark="1.58">1,8 km/h</tspan> bis in eine Tiefe von <tspan data-mark="1.23">480 m</tspan>.</text>
          <text x="44" y="186">Wie viele <tspan data-mark="2.05">Sekunden</tspan> dauert dieser Abschnitt?</text>
        </g>

        <g transform="translate(884 20)" font-size="25" font-weight="700">
          <rect width="352" height="176" rx="13" fill="url(#${id}-sea)"/>
          <path d="M12 15q14-6 28 0t28 0t28 0t28 0t28 0" stroke="#75a6b0" stroke-width="3" fill="none"/>
          <path d="M16 51H244M16 149H244" stroke="#557e8c" stroke-width="2" stroke-dasharray="6 5"/>
          <text x="255" y="59">120 m</text><text x="255" y="157">480 m</text>
          <path d="M79 71V129m-8-9 8 10 8-10" fill="none" stroke="#14675b" stroke-width="4" stroke-linecap="round"/>
          <g fill="#07594e">
            <path data-depth d="M155 51h-11v98h11" fill="none" stroke="#14675b" stroke-width="3" stroke-dasharray="120"/>
            <text data-ink="3.72 .17" x="158" y="109">360 m</text>
          </g>
          <g data-robot transform="translate(0 0)" stroke="#243f51" stroke-width="3" stroke-linejoin="round">
            <path d="M50 51 33 42v18Z" fill="#d8872a"/>
            <path d="M64 40v-9h19v9M58 68h42" fill="none" stroke-linecap="round"/>
            <rect x="46" y="38" width="66" height="26" rx="13" fill="#f5b341"/>
            <circle cx="96" cy="51" r="7" fill="#284d60"/>
            <circle cx="98" cy="49" r="2.5" fill="white" stroke="none"/>
            <path d="M59 48v6m8-6v6" stroke-linecap="round"/>
          </g>
        </g>

        <rect x="40" y="218" width="1200" height="478" rx="13" fill="white" stroke="#92b2b6" stroke-width="2"/>
        <rect x="41" y="320" width="1198" height="288" fill="url(#${id}-grid)"/>
        <path d="M40 320H1240M40 608H1240M614 218V320M920 218V320" stroke="#a2bbc0" stroke-width="1.6"/>
        <rect x="57" y="324" width="132" height="30" fill="white"/>
        <g font-size="23" font-weight="700" fill="#245c55">
          <text x="65" y="249">Gegeben</text><text x="640" y="249">Gesucht</text><text x="945" y="249">Formel</text>
          <text x="65" y="347">Rechnung</text><text x="65" y="638">Antwortsatz</text>
        </g>
        <g fill="#174a88" font-size="32">
          <text x="65" y="295" data-ink="1.12 .16">120 m</text>
          <text x="160" y="295" data-ink="1.31 .18">→ 480 m</text>
          <text x="352" y="295" data-ink="1.69 .25">v = 1,8 km/h</text>
          <text x="640" y="295" data-ink="2.14 .23">t in Sekunden</text>
          <g data-ink="2.46 .43" font-size="34">
            <text x="1022" y="288">t =</text>
            <text x="1115" y="259" text-anchor="middle" font-style="italic">s</text>
            <path d="M1085 271H1145" stroke="#174a88" stroke-width="2.5"/>
            <text x="1115" y="304" text-anchor="middle" font-style="italic">v</text>
          </g>

          <g font-size="36">
            <text x="84" y="396" data-ink="3.36 .29">s = 480 m − 120 m</text>
            <text x="409" y="396" data-ink="3.69 .21" font-weight="700">= 360 m</text>
            <text x="84" y="478" data-ink="4.07 .21">v = 1,8 km/h</text>
            <text x="310" y="478" data-ink="4.29 .05">=</text>
            <g text-anchor="middle" font-size="33">
              <text x="456" y="453" data-ink="4.38 .15">1 800 m</text>
              <path d="M376 465H536" stroke="#174a88" stroke-width="3" data-ink="4.53 .06"/>
              <text x="456" y="499" data-ink="4.62 .13">3 600 s</text>
            </g>
            <text x="564" y="478" data-ink="4.77 .17" font-weight="700">= 0,5 m/s</text>
            <text x="84" y="564" data-ink="5.03 .08">t =</text>
            <g text-anchor="middle" font-size="33">
              <path d="M161 551H339" stroke="#174a88" stroke-width="3" data-ink="5.09 .09"/>
              <text x="250" y="539" data-ink="5.19 .16">360 m</text>
              <text x="250" y="586" data-ink="5.41 .21">0,5 m/s</text>
            </g>
            <text x="373" y="564" data-ink="5.72 .19" font-weight="700">= 720 s</text>
            <path d="M404 575Q449 572 496 575M404 582Q449 579 496 582" stroke="#174a88" stroke-width="2.5" fill="none" data-ink="5.91 .08"/>
          </g>
          <g fill="#14675b" font-size="29">
            <text x="841" y="448" data-ink="4.31 .09">1 km = 1 000 m</text>
            <text x="841" y="492" data-ink="4.54 .09">1 h = 3 600 s</text>
            <text x="841" y="562" font-size="27" data-ink="6.03 .45">1 m in 2 s → 360 m in 720 s</text>
          </g>
          <text x="65" y="678" data-ink="6.49 .42">Der Tauchroboter braucht für diesen Abschnitt 720 Sekunden.</text>
        </g>
      </svg>`;

    const svg = stage.firstElementChild;
    const defs = svg.querySelector('defs');
    const create = name => document.createElementNS(svg.namespaceURI, name);
    const marks = svg.querySelector('[data-marks]');
    const tracks = [];

    // Measure once in sheet coordinates. Each stroke can then be replayed in either direction.
    for (const word of svg.querySelectorAll('[data-mark]')) {
      // WebKit reports the entire line for a tspan's bounding box.
      const line = word.parentNode;
      const first = line.textContent.indexOf(word.textContent);
      const start = line.getStartPositionOfChar(first);
      const end = line.getEndPositionOfChar(first + word.textContent.length - 1);
      const box = line.getBBox();
      const mark = create('rect');
      mark.setAttribute('x', start.x - 3);
      mark.setAttribute('y', box.y + 2);
      mark.setAttribute('height', box.height - 1);
      mark.setAttribute('rx', 4);
      mark.setAttribute('fill', word.textContent === 'Sekunden' ? '#a6ead8' : '#ffe58a');
      marks.append(mark);
      tracks.push({ start: Number(word.dataset.mark), duration: 0.1, rect: mark, width: end.x - start.x + 6 });
    }
    for (const element of svg.querySelectorAll('[data-ink]')) {
      const [start, duration] = element.dataset.ink.split(' ').map(Number);
      const box = element.getBBox();
      const clip = create('clipPath');
      clip.id = id + '-ink-' + tracks.length;
      const rect = create('rect');
      rect.setAttribute('x', box.x - 4);
      rect.setAttribute('y', box.y - 4);
      rect.setAttribute('height', box.height + 8);
      clip.append(rect);
      defs.append(clip);
      element.setAttribute('clip-path', `url(#${clip.id})`);
      tracks.push({ start, duration, rect, element, width: box.width + 8 });
    }
    const robot = svg.querySelector('[data-robot]');
    const depth = svg.querySelector('[data-depth]');
    return { svg, tracks, robot, depth };
  }

  const clamp = value => Math.max(0, Math.min(1, value));

  function render(stage, index, progress) {
    let view = views.get(stage);
    if (!view || view.svg.parentNode !== stage) {
      view = drawSheet(stage);
      views.set(stage, view);
    }
    const time = index + clamp(progress);
    for (const track of view.tracks) {
      const part = clamp((time - track.start) / track.duration);
      if (part === track.part) continue;
      if (track.element && (!track.part || !part)) {
        track.element.setAttribute('visibility', part ? 'visible' : 'hidden');
      }
      track.rect.setAttribute('width', part * track.width);
      track.part = part;
    }
    const descent = clamp((time - 3.14) / 0.5);
    if (view.descent !== descent) {
      view.robot.setAttribute('transform', `translate(0 ${98 * descent})`);
      view.depth.setAttribute('stroke-dashoffset', 120 * (1 - descent));
      view.descent = descent;
    }
  }

  window.lesson = { id: 'tauchgang', title: 'Tauchgang in die Tiefe', scenes, render };
})();
