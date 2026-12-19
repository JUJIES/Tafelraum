(() => {
  'use strict';
  const byId = id => document.getElementById(id);
  const stage = byId('stage'), seek = byId('seek'), toggle = byId('toggle');
  const audio = document.querySelector('audio'), issue = byId('issue');
  const {title, durations, audio: voiced} = window.timing;
  const lesson = window.lesson;
  function warn(message) {
    issue.textContent = message;
    issue.hidden = !message;
  }
  if (lesson?.scenes?.length !== durations.length || typeof lesson.render !== 'function') {
    warn('Die Darstellung passt nicht zum Szenenplan.');
    return;
  }
  document.title = title;
  const starts = [];
  let duration = 0;
  for (const seconds of durations) { starts.push(duration); duration += seconds; }
  const clamp = value => Math.max(0, Math.min(duration, value));
  const stamp = t => Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0');
  seek.max = duration;
  byId('volume').hidden = !voiced;
  let position = 0, playing = false, volume = 1, chapter = -1;
  let frame = 0, origin = 0, generation = 0, scrubbing = false;
  const mirror = window.tafelraumPlaybackMirror;
  const bites = lesson.scenes[0].series === 'language-bites';
  const sceneEnd = i => starts[i] + durations[i];
  const holdAt = i => starts[i] + durations[i] * (lesson.scenes[i].pauseAt ?? Infinity);
  const task = () => lesson.scenes[chapter]?.pauseAt !== undefined;
  const locked = () => task() && !lesson.isSolved?.(chapter);
  const held = () => !playing && task() && position >= holdAt(chapter) - 0.001;
  const compact = bites ? createBiteControls() : null;
  // Persist only confirmed edits. A mirrored clock frame must never acknowledge
  // an applied seek with a stale frame or compete with the output's update.
  let saved = 0;
  function changed() {
    saved = position;
    window.dispatchEvent(new CustomEvent('tafelraum:statechange'));
  }

  function draw(t) {
    position = clamp(t);
    const index = starts.findLastIndex(start => start <= position);
    if (chapter !== index) {
      chapter = index;
      stage.setAttribute('aria-label',lesson.scenes[index].title);
      byId('back').disabled = index === 0;
      byId('forward').disabled = index === starts.length-1;
    }
    const progress = Math.min(1,(position-starts[index])/durations[index]);
    const {text,reveal,captions} = lesson.scenes[index];
    const line = captions?.findLastIndex(([at]) => at <= progress);
    const caption = captions ? text.slice(captions[line][1], captions[line+1]?.[1]).trim() :
      reveal && progress < reveal[0] ? text.slice(0,text.indexOf(reveal[1])).trim() : text;
    if (byId('caption').textContent !== caption) byId('caption').textContent = caption;
    lesson.render(stage,index,progress);
    if (!scrubbing) seek.value = position;
    const label = playing ? 'Pause' : position >= duration ? 'Nochmal' : 'Start';
    if (compact) compact();
    else if (toggle.textContent !== label) toggle.textContent = label;
    const time = stamp(position)+' / '+stamp(duration);
    if (byId('clock').value !== time) byId('clock').value = time;
    const sound = volume ? 'Ton aus' : 'Ton an';
    if (!compact && byId('volume').textContent !== sound) byId('volume').textContent = sound;
  }
  function stop() {
    generation++;
    cancelAnimationFrame(frame);
    playing = false;
    if (voiced && !mirror) audio.pause();
  }
  function finish() {
    stop();
    draw(duration);
    changed();
  }
  function tick() {
    if (!playing) return;
    const now = voiced ? audio.currentTime : (performance.now()-origin)/1000;
    // Check the outgoing scene before drawing the next one, even after a late frame.
    if (now >= holdAt(chapter)) {
      stop();
      move(holdAt(chapter));
      changed();
      return;
    }
    if (now >= duration || (voiced && audio.ended)) return finish();
    const before = chapter;
    draw(Math.max(starts[chapter], now));
    if (chapter !== before) changed();
    frame = requestAnimationFrame(tick);
  }
  function move(t) {
    const target = clamp(t);
    if (voiced && !mirror) audio.currentTime = target;
    origin = performance.now()-target*1000;
    draw(target);
  }
  async function execute(command) {
    if (command.type === 'next' && locked()) return;
    if (mirror) { mirror.command(command); return; }
    switch (command.type) {
      case 'play': {
        if (playing) return;
        if (held()) {
          move(locked() ? starts[chapter] : sceneEnd(chapter));
          changed();
          if (position >= duration) return;
        }
        if (position >= duration) { move(0); changed(); }
        const request = ++generation;
        warn('');
        playing = true;
        origin = performance.now()-position*1000;
        draw(position);
        if (voiced) {
          try { await audio.play(); }
          catch {
            if (request !== generation) return;
            stop();
            draw(position);
            warn('Ton nicht verfügbar. Bitte die Audiodatei prüfen und erneut starten.');
            changed();
            return;
          }
        }
        if (request === generation) frame = requestAnimationFrame(tick);
        else if (!playing && voiced) audio.pause();
        return;
      }
      case 'pause':
        if (!playing) return;
        stop();
        draw(voiced ? audio.currentTime : (performance.now()-origin)/1000);
        break;
      case 'previous': move(starts[Math.max(0,chapter-1)]); break;
      case 'next': move(starts[Math.min(starts.length-1,chapter+1)]); break;
      case 'seek':
        if (!Number.isFinite(command.value)) return;
        if (command.value >= duration) { stop(); move(duration); }
        else move(command.value);
        break;
      case 'volume':
        if (!Number.isFinite(command.value)) return;
        audio.volume = volume = Math.max(0,Math.min(1,command.value));
        draw(position);
        return;
      default: return;
    }
    changed();
  }
  window.tafelraumLive = {
    getState() {
      const state = {version:1,position:saved};
      if (lesson.getResponses) state.responses = lesson.getResponses();
      return state;
    },
    applyState(state) {
      if (state?.version !== 1 || !Number.isFinite(state.position)) return;
      lesson.applyResponses?.(state.responses);
      compact?.();
      const next = clamp(state.position);
      if (next === saved && playing) return;
      saved = next;
      if (mirror?.getStatus()) return;
      stop();
      move(state.position);
    }
  };
  window.tafelraumPlayback = {
    getStatus() {
      return {title, playing, position, duration, volume, canPrevious:chapter>0,
        canNext:chapter<starts.length-1 && !locked(), error:issue.textContent};
    },
    isPlayRequested: () => playing,
    execute: execute
  };
  if (mirror) {
    const follow = () => {
      const status = mirror.getStatus();
      playing = Boolean(status?.playing);
      if (status) volume = status.volume;
      draw(status?.position ?? position);
      warn(status?.error || '');
    };
    window.addEventListener('tafelraum:mirror-change',follow);
    follow();
  } else if (voiced) {
    audio.addEventListener('ended',()=>{if (playing) finish();});
    audio.addEventListener('play',()=>{if (!playing) audio.pause();});
    audio.addEventListener('error',()=>{
      const interrupted = playing;
      stop();
      // A failed media element can already have reset its clock.
      draw(position);
      warn('Die lokale Sprachdatei konnte nicht geladen werden.');
      if (interrupted) changed();
    });
    audio.src = 'narration.wav';
  }
  // Only an explicit chapter selection may skip an unanswered question.
  function createBiteControls() {
    document.body.classList.add('bites');
    lesson.openScene = (root,index) => {
      const isTask = lesson.scenes[index].pauseAt !== undefined;
      const header = document.createElement('header');
      const name = document.createElement('span'), info = document.createElement('span');
      name.textContent = 'Language Bites' + (lesson.episode ? '  /  '+lesson.episode : '');
      info.textContent = (isTask ? 'Your turn' : lesson.topic || lesson.scenes[index].title)
        +'  ·  '+String(index+1).padStart(2,'0')+' / '+lesson.scenes.length;
      header.append(name,info);
      const article = document.createElement('article');
      article.lang = 'en';
      article.classList.toggle('challenge',isTask);
      root.replaceChildren(header,article);
      return article;
    };
    lesson.countAttempts = (previous,values,hits) => hits.map((hit,i) =>
      (previous[i] || 0) + (!hit && String(values[i] ?? '').trim() ? 1 : 0));
    lesson.setCheckAction = (button, solved) => {
      button.type = 'button';
      button.classList.add('bite-action');
      button.textContent = solved ? 'Continue →' : 'Check';
    };
    const nav = document.querySelector('nav');
    const back = byId('back'), next = byId('forward'), sound = byId('volume');
    const menu = document.createElement('label');
    menu.className = 'chapters';
    const list = document.createElement('select');
    list.setAttribute('aria-label','Kapitel wählen');
    lesson.scenes.forEach((scene,i) => list.add(new Option((i+1)+' · '+scene.title,String(i))));
    list.onchange = () => execute({type:'seek',value:starts[list.selectedIndex]});
    const paths = {
      back:'M20 12H4m7-7-7 7 7 7', next:'M4 12h16m-7-7 7 7-7 7',
      play:'M6 4l13 8-13 8z', pause:'M8 5v14m8-14v14',
      replay:'M3 4v6h6M3 10a9 9 0 1 1 2 8',
      sound:'M3 9h4l5-4v14l-5-4H3z M16 8q4 4 0 8 M19 5q7 7 0 14',
      muted:'M3 9h4l5-4v14l-5-4H3z M16 9l6 6m0-6-6 6',
      chapters:'M4 6h16M4 12h16M4 18h16'
    };
    function icon(el,key,label) {
      if (el.title === label) return;
      el.title = label;
      el.setAttribute('aria-label',label);
      el.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+paths[key]+'"/></svg>';
    }
    icon(menu,'chapters','Kapitel wählen');
    menu.append(list);
    nav.append(menu);
    icon(back,'back','Zurück');
    icon(next,'next','Weiter');
    const update = () => {
      if (chapter < 0) return;
      list.selectedIndex = chapter;
      back.hidden = !chapter;
      next.hidden = task() || chapter === starts.length-1 || (!playing && position === 0);
      const repeat = held() && locked();
      toggle.hidden = held() && !repeat && !!lesson.continueInTask;
      icon(toggle,playing?'pause':repeat||position>=duration?'replay':'play',
        playing?'Pause':repeat?'Aufgabe wiederholen':position>=duration?'Wiederholen':'Abspielen');
      icon(sound,volume?'sound':'muted',volume?'Ton aus':'Ton an');
    };
    window.addEventListener('tafelraum:statechange',update);
    return update;
  }
  lesson.continueTask = () => {
    if (!task() || locked()) return;
    execute({type:'next'});
    if (!playing) execute({type:'play'});
  };
  toggle.onclick = () => execute({type:playing?'pause':'play'});
  byId('back').onclick = () => execute({type:'previous'});
  byId('forward').onclick = () => execute({type:'next'});
  byId('volume').onclick = () => execute({type:'volume',value:volume ? 0 : 1});
  // WebKit can emit input without change on a captured range. Commit the last
  // drag value once on release. Keyboard input has no pointer lifecycle.
  let pendingSeek = null;
  seek.onpointerdown = event => {
    if (!event.isPrimary || event.button !== 0) return;
    scrubbing = true;
    pendingSeek = null;
    seek.setPointerCapture(event.pointerId);
  };
  seek.oninput = () => {
    if (scrubbing) pendingSeek = seek.valueAsNumber;
    else execute({type:'seek',value:seek.valueAsNumber});
  };
  seek.onpointerup = event => {
    if (!event.isPrimary || !scrubbing) return;
    const target = pendingSeek;
    scrubbing = false;
    pendingSeek = null;
    if (target !== null) execute({type:'seek',value:target});
  };
  seek.onpointercancel = seek.onlostpointercapture = seek.onblur = () => {
    if (!scrubbing) return;
    scrubbing = false;
    pendingSeek = null;
    seek.value = position;
  };
  window.addEventListener('pagehide',stop);
  draw(position);
})();
