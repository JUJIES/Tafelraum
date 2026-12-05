(() => {
  const scenes = /* scenes */ [
    {"title":"Aufstieg im Luv","text":"Feuchte Meeresluft steigt am Berg auf. Sie kühlt ab, bis sie mit Wasserdampf gesättigt ist.","seconds":6},
    {"title":"Steigungsregen","text":"Wasserdampf kondensiert zu Wolkentröpfchen. Große Tropfen fallen als Steigungsregen.","seconds":6},
    {"title":"Regenschatten im Lee","text":"Im Lee sinkt die Luft ab und erwärmt sich. Die relative Feuchte sinkt. Es fällt weniger Regen.","seconds":6}
  ] /* /scenes */;

  const repeat = (count, draw) => Array.from({length: count}, (_, i) => draw(i)).join('');
  const ramp = (t, start, end) => {
    const u = Math.max(0, Math.min(1, (t - start) / (end - start)));
    return u * u * (3 - 2 * u);
  };

  function landscape() {
    const trees = repeat(36, i => {
      const x = 155 + i * 7;
      const y = 460 - (x - 155) * .45 + 8 * Math.sin(i * .8);
      return `<use href="#wetter-fir" transform="translate(${x} ${y}) scale(${.42 + (i % 5) * .14})"/>`;
    });
    return `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 540" width="100%" height="100%"
      role="img" aria-label="Feuchte Luft steigt links am Berg auf. Rechts liegt das trockene Tal."
      font-family="Helvetica Neue, Arial, sans-serif">
      <defs>
        <linearGradient id="wetter-sky" x2="0" y2="1">
          <stop stop-color="#a6d4e7"/><stop offset=".78" stop-color="#fff7da"/>
        </linearGradient>
        <linearGradient id="wetter-grass" x2=".1" y2="1">
          <stop stop-color="#8fac8b"/><stop offset="1" stop-color="#326957"/>
        </linearGradient>
        <linearGradient id="wetter-rock" x2="1" y2=".35">
          <stop stop-color="#668790"/><stop offset=".55" stop-color="#3f606d"/>
          <stop offset=".56" stop-color="#aa9076"/><stop offset="1" stop-color="#d6b88a"/>
        </linearGradient>
        <linearGradient id="wetter-air" gradientUnits="userSpaceOnUse" x1="0" x2="910">
          <stop stop-color="#007979"/><stop offset=".44" stop-color="#164f9b"/>
          <stop offset=".59" stop-color="#164f9b"/><stop offset=".88" stop-color="#b54c1a"/>
        </linearGradient>
        <linearGradient id="wetter-cloud" x2="0" y2="1">
          <stop stop-color="#fff"/><stop offset=".5" stop-color="#f6fafb"/><stop offset="1" stop-color="#9bb4c8"/>
        </linearGradient>
        <path id="wetter-fir" d="M0 -46L-7 -27L-4 -28L-11 -15L-7 -16L-15 -3L-2 -5V0H2V-5L14 -3L7 -16L11 -15L4 -28L7 -27Z"/>
        <clipPath id="wetter-shower"><path d="M205 178H463V240L429 278L396 290L309 355L247 378L205 405Z"/></clipPath>
      </defs>
      <path fill="url(#wetter-sky)" d="M0 0H960V540H0Z"/>
      <path fill="#b0c7bf" d="M0 353L60 330L95 341L170 318L258 338L376 274L540 310L677 281L774 330L833 316L901 342L960 318V540H0Z"/>
      <path fill="#ccb997" d="M560 365L699 327L746 351L825 370L900 353L960 363V502H560Z"/>
      <path fill="#559aaf" d="M0 378H340V540H0Z"/>
      <g id="wetter-sea" stroke="#ccece7" stroke-width="2.5" stroke-linecap="round" opacity=".85">
        <path d="M-20 392H45M82 392H157M23 412H92M123 420H171M-9 443H24M60 450H140M22 476H97M-20 510H56M90 502H170"/>
      </g>
      <path fill="url(#wetter-rock)" d="M115 458L247 378L309 355L396 290L429 278L494 206L521 181L555 221L580 238L610 279L667 309L729 368L858 428L960 450V540H120Z"/>
      <path fill="#78959b" d="M306 358L396 290L429 278L494 206L521 181L468 279L452 282L398 344L409 310Z"/>
      <path fill="#e7dfcd" d="M452 252L494 206L521 181L555 221L580 238L597 261L555 236L541 238L521 209L504 239L494 227Z"/>
      <path fill="#c6d8d7" d="M452 252L494 206L521 181L508 211L494 227Z"/>
      <path fill="#dfbf8c" d="M521 209L541 238L555 236L617 308L562 272L582 319L530 257Z"/>
      <path fill="#8b7968" d="M521 210L532 275L581 347L518 302L484 365L503 281Z"/>
      <path fill="#cfaa70" d="M452 431Q526 290 618 346T797 397L960 380V540H431Z"/>
      <path fill="#efd096" d="M514 421Q583 337 713 410T960 411V540H532Z"/>
      <path fill="url(#wetter-grass)" d="M85 480Q177 402 257 402Q340 370 412 334Q474 304 497 362Q532 414 655 480L715 540H62Z"/>
      <g fill="#295e54">${trees}</g>
      <path fill="#538060" d="M0 540Q100 451 217 437T425 383Q495 386 573 476L674 540Z"/>
      <path fill="#224f45" d="M0 540Q165 435 307 452T506 438L656 540Z"/>
      <path fill="#bb8959" d="M441 540Q590 421 724 445T960 421V540Z"/>
      <path fill="#dbb574" d="M533 540Q756 438 960 458V540Z"/>
      <g fill="#153e39">
        <use href="#wetter-fir" transform="translate(125 511) scale(1.6)"/>
        <use href="#wetter-fir" transform="translate(153 506) scale(2.1)"/>
        <use href="#wetter-fir" transform="translate(186 499) scale(1.2)"/>
      </g>
      <g fill="none" stroke="#936c43" stroke-linecap="round" stroke-width="3">
        <path d="M805 476l-7 -8m7 8l4 -14m-4 14l12 -8M876 495l-8 -14m8 14l3 -19m-3 19l11 -8M748 499l-7 -9m7 9l1 -14"/>
      </g>
      <g clip-path="url(#wetter-shower)">
        <path id="wetter-rain" stroke="#27669b" stroke-width="3" stroke-linecap="round" opacity=".85"/>
      </g>
      <g id="wetter-vapour">
        <path fill="url(#wetter-cloud)" d="M211 182C178 179 189 127 230 132C220 100 261 73 299 89C310 24 419 16 438 87C482 71 512 112 493 140C533 151 513 187 479 184Q440 203 394 187Q342 207 296 190Q222 202 211 182Z"/>
        <path fill="#9cb7ce" opacity=".45" d="M211 182Q240 179 254 157Q291 173 320 150Q345 172 376 159Q410 186 455 162Q482 183 508 171Q493 190 479 184Q440 203 394 187Q342 207 296 190Q222 202 211 182Z"/>
      </g>
      <g fill="none" stroke-linecap="round">
        <path id="wetter-guide" stroke="#466b7b" stroke-width="3.5" stroke-dasharray="10 14" opacity=".75"/>
        <path id="wetter-route" stroke="url(#wetter-air)" stroke-width="6" d="M55 320C234 320 302 117 485 113S711 334 906 334"/>

      </g>
      <g id="wetter-parcel">
        <circle r="24" fill="#fff" stroke="currentColor" stroke-width="4"/>
        <path d="M-12 0H12M2 -10L12 0L2 10" fill="none" stroke="currentColor" stroke-width="5" stroke-linejoin="round" stroke-linecap="round"/>
      </g>
      <g font-weight="700" font-size="34" fill="#133e57">
        <text x="40" y="58">Luv</text>
        <text id="wetter-left" x="40" y="94" font-size="24"></text>
        <g id="wetter-right" text-anchor="end" fill="#753816">
          <text x="920" y="58">Lee</text>
          <text id="wetter-lee" x="920" y="94" font-size="24"></text>
        </g>
      </g>
    </svg>`;
  }

  function render(stage, index, progress) {
    const t = (index + progress) * 6;
    const get = id => stage.querySelector('#wetter-' + id);
    if (!get('route')) {
      stage.innerHTML = landscape();
      get('guide').setAttribute('d', get('route').getAttribute('d'));
    }
    const route = get('route');
    const distance = route.getTotalLength() * (index === 0 ? .335 * progress :
      index === 1 ? .335 + .22 * progress : .555 + .445 * progress);
    const point = route.getPointAtLength(distance);
    const behind = route.getPointAtLength(distance - 1);
    const ahead = route.getPointAtLength(distance + 1);
    const angle = Math.atan2(ahead.y - behind.y, ahead.x - behind.x) * 180 / Math.PI;
    route.setAttribute('stroke-dasharray', distance + ' 2000');
    get('guide').setAttribute('stroke-dashoffset', -t * 16);
    const parcel = get('parcel');
    parcel.setAttribute('transform', `translate(${point.x} ${point.y}) rotate(${angle})`);
    parcel.setAttribute('color', t < 3 ? '#007979' : t < 13.5 ? '#164f9b' : '#b54c1a');
    get('sea').setAttribute('transform', `translate(${7 * Math.sin(t * .8)} 0)`);
    const cloud = ramp(t, 6, 8.2);
    get('vapour').setAttribute('opacity', cloud);
    get('vapour').setAttribute('transform', `translate(${350 + 3 * Math.sin(t)} 148) scale(${.28 + .72 * cloud}) translate(-350 -148)`);
    const rain = get('rain');
    rain.setAttribute('opacity', .88 * ramp(t, 8.7, 9.7));
    rain.setAttribute('d', repeat(68, i => {
      const y = 174 + (((t - 8.7) * 210 + i * 79) % 245);
      if (y > 174 + (t - 8.7) * 210) return '';
      return `M${215 + i * 47 % 222 + (y - 174) * .1} ${y}l1.2 12`;
    }));
    get('left').textContent = t < 2.6 ? 'dem Wind zugewandt' : t < 4.9 ? 'Luft kühlt ab' : t < 6.8 ? 'Luft ist gesättigt' : t < 9 ? 'Kondensation' : 'Steigungsregen';
    get('right').setAttribute('opacity', ramp(t, 12, 12.5));
    get('lee').textContent = t < 14.6 ? 'vom Wind abgewandt' : t < 16.2 ? 'Luft erwärmt sich' : 'Regenschatten';
  }
  window.lesson = {scenes, render};
})();
