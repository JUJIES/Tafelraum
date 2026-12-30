#!/usr/bin/env node
// Isolated real CanvasSurface + Room. Run via scripts/widget-browser-test.mjs.
import { bindBrowserTestArchive } from './browser-test-archive.mjs';
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
const {chromium}=await import(pathToFileURL(process.argv[2]).href);
const origin=`http://127.0.0.1:${Number(process.env.LIVE_CANVAS_HOST_PORT??5179)}`;
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_EXECUTABLE??'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
const context=await browser.newContext({viewport:{width:1280,height:900},hasTouch:true});
const page=await context.newPage();page.setDefaultTimeout(10000);const errors=[],checks=[];const record=message=>{checks.push(message);console.log(message)};
page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
const getDuration=()=>page.evaluate(()=>window.clipFixture.api.getSceneElements().find(e=>e.customData?.surfaceKind==='timer-widget')?.customData.timerDurationSeconds);
const waitDuration=value=>page.waitForFunction(value=>window.clipFixture.api.getSceneElements().find(e=>e.customData?.surfaceKind==='timer-widget')?.customData.timerDurationSeconds===value,value);
const dialPoint=async(fraction,scope=page)=>scope.locator('.timer-widget__dial').evaluate((el,f)=>{
  const r=el.getBoundingClientRect(),a=(-225+270*f)*Math.PI/180;
  const matrix=el.querySelector('svg').getScreenCTM();
  const dx=96*Math.cos(a),dy=96*Math.sin(a);
  return {x:r.left+r.width/2+matrix.a*dx+matrix.c*dy,y:r.top+r.height/2+matrix.b*dx+matrix.d*dy};
},fraction);
const touch=async(type,p)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'||type==='touchCancel'?[]:[{x:p.x,y:p.y,radiusX:8,radiusY:8,force:1,id:1}]});
const cdp=await context.newCDPSession(page);
try {
  await bindBrowserTestArchive(page.context(), origin);
  await page.goto(`${origin}/src/live/clip.browser.html?lesson=synthetic-timer-dial-${Date.now()}&theme=dark`);
  await page.waitForFunction(()=>window.clipFixture?.port&&window.clipFixture?.api);
  await page.waitForTimeout(500);
  await page.evaluate(()=>window.clipFixture.port.placeTimer({clientX:550,clientY:430}));
  await page.locator('.timer-widget').waitFor();
  const alarm = page.getByRole('button',{name:/^Alarm /});
  const tick = page.getByRole('button',{name:/^Ticken /});
  assert.equal(await alarm.getAttribute('aria-pressed'),'true');
  assert.equal(await tick.getAttribute('aria-pressed'),'false');
  const geometry=()=>page.evaluate(()=>{const e=window.clipFixture.api.getSceneElements().find(e=>e.customData?.surfaceKind==='timer-widget');return {x:e.x,y:e.y,duration:e.customData.timerDurationSeconds}});
  await page.evaluate(()=>window.clipFixture.api.setActiveTool({type:'selection'}));
  assert.equal(await page.locator('.timer-widget__grip').count(),0);
  const initial=await geometry(), box=await page.locator('.timer-widget').boundingBox();
  await touch('touchStart',{x:box.x+10,y:box.y+10});await touch('touchMove',{x:box.x+90,y:box.y+65});await touch('touchEnd',{});
  await page.waitForFunction(x=>window.clipFixture.api.getSceneElements().find(e=>e.customData?.surfaceKind==='timer-widget').x>x,initial.x);
  const moved=await geometry();assert.equal(moved.duration,initial.duration);
  await page.locator('.timer-widget__move-edge.at-n.is-before').waitFor();
  const edge=await page.locator('.timer-widget__move-edge.at-n.is-before').boundingBox();
  await touch('touchStart',{x:edge.x+edge.width/2,y:edge.y+edge.height/2});await touch('touchMove',{x:edge.x+edge.width/2+35,y:edge.y+edge.height/2+25});
  await page.waitForFunction(x=>window.clipFixture.api.getSceneElements().find(e=>e.customData?.surfaceKind==='timer-widget').x>x,moved.x);
  // This fixture uses one device pixel per CSS pixel. Sample away from handles.
  const strokes = await page.locator('.timer-widget').evaluate(async timer => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const canvas = document.querySelector('canvas.interactive');
    const ctx = canvas.getContext('2d');
    const origin = canvas.getBoundingClientRect();
    const box = timer.getBoundingClientRect();
    const alpha = (x, y, width, height) => {
      const {data} = ctx.getImageData(Math.round(x - origin.x), Math.round(y - origin.y), width, height);
      return [...data].filter((value, i) => i % 4 === 3 && value);
    };
    return [
      ...[box.left, box.right].map(x => alpha(x - 9, box.top + 60, 19, 1)),
      ...[box.top, box.bottom].map(y => alpha(box.left + 60, y - 9, 1, 19)),
    ];
  });
  assert.deepEqual(strokes, [[255], [255], [255], [255]], 'each moving edge has one opaque pixel');
  await touch('touchEnd',{});
  await page.waitForFunction(x=>window.clipFixture.api.getSceneElements().find(e=>e.customData?.surfaceKind==='timer-widget').x>x,moved.x);
  assert.equal((await geometry()).duration,initial.duration);
  record('Touch moves the timer from free space and the selected frame without changing its duration');
  await page.evaluate(()=>window.clipFixture.api.updateScene({appState:{zoom:{value:.5}}}));
  await page.waitForTimeout(100);
  const smallEdge=await page.locator('.timer-widget__move-edge.at-e.is-before').boundingBox();
  assert.ok(smallEdge.width>=40&&smallEdge.height>10,'selected frame retains a practical touch target at 50% zoom');
  const beforeSmall=await geometry();
  await touch('touchStart',{x:smallEdge.x+smallEdge.width/2,y:smallEdge.y+smallEdge.height/2});await touch('touchMove',{x:smallEdge.x+smallEdge.width/2+25,y:smallEdge.y+smallEdge.height/2+15});await touch('touchEnd',{});
  await page.waitForFunction(x=>window.clipFixture.api.getSceneElements().find(e=>e.customData?.surfaceKind==='timer-widget').x>x,beforeSmall.x);
  await page.evaluate(()=>window.clipFixture.api.updateScene({appState:{zoom:{value:1}}}));
  record('Selected frame remains touch-draggable at 50% canvas zoom');
  await page.getByRole('button',{name:'30 Sekunden',exact:true}).tap();await waitDuration(30);
  await page.getByRole('button',{name:'5 Minuten',exact:true}).tap();await waitDuration(300);
  record('Touch taps select exact labels');
  const before=await getDuration(),a=await dialPoint(.6),b=await dialPoint(.7);
  await touch('touchStart',a);await touch('touchMove',b);
  assert.equal(await getDuration(),before,'drag preview must not persist');
  assert.equal(await page.locator('.timer-widget__time span').textContent(),'10:00');
  // A second finger can lose implicit capture while the original finger still turns the dial.
  for (const type of ['pointercancel', 'lostpointercapture']) {
    await page.locator('.timer-widget__dial').dispatchEvent(type, { pointerType:'touch', pointerId:999, isPrimary:false });
    assert.equal(await page.locator('.timer-widget__time span').textContent(),'10:00',type+' from another pointer must preserve the draft');
  }
  await touch('touchEnd',b);await waitDuration(600);
  record('Touch drag previews without writes and commits on release');
  await page.evaluate(()=>window.clipFixture.port.undo());await waitDuration(300);
  await page.evaluate(()=>window.clipFixture.port.redo());await waitDuration(600);
  record('One Undo/Redo covers the entire gesture');
  const c=await dialPoint(.3);await touch('touchStart',b);await touch('touchMove',c);await touch('touchCancel',c);
  assert.equal(await getDuration(),600);
  record('Cancelled touch never changes duration');
  await touch('touchStart',b);await touch('touchMove',c);
  await page.getByRole('button',{name:'Ticken einschalten',exact:true}).evaluate(el=>el.click());
  assert.ok(await alarm.isDisabled());
  // Disabled controls ignore unrelated actions during a held draft.
  assert.equal(await page.getByRole('button',{name:'Ticken einschalten',exact:true}).isDisabled(),true);
  await touch('touchCancel',c);
  const timeButton = page.getByRole('button', { name: 'Dauer einstellen', exact: true });
  const durationField = page.getByRole('textbox', { name: 'Dauer in Minuten:Sekunden' });
  const activeStop = page.locator('.timer-widget__stop[aria-pressed=true]');
  await timeButton.tap();
  await page.keyboard.type('3');
  assert.equal(await activeStop.getAttribute('data-duration'), '180');
  assert.equal(await getDuration(), 600);
  await durationField.press('Escape');
  assert.equal(await activeStop.getAttribute('data-duration'), '600');
  await timeButton.click();
  await durationField.fill('2:60');
  await page.getByRole('button', { name: 'Übernehmen', exact: true }).click();
  await page.locator('.timer-widget__validation').waitFor();
  assert.equal(await getDuration(), 600);
  await page.keyboard.type('2:15');
  await page.keyboard.press('Enter');
  await waitDuration(135);
  record('Typed duration previews locally, Escape discards it and invalid input can be replaced immediately');
  await page.getByRole('button',{name:'Dauer einstellen',exact:true}).click();
  await page.getByRole('textbox',{name:'Dauer in Minuten:Sekunden'}).fill('1440:00');await page.getByRole('button',{name:'Übernehmen',exact:true}).click();await waitDuration(86400);
  await page.getByRole('button',{name:'Dauer einstellen',exact:true}).click();await page.getByRole('textbox').fill('0:01');await page.getByRole('button',{name:'Übernehmen',exact:true}).click();await waitDuration(1);
  record('Precise entry retains 1 second and 24 hours');
  await page.getByRole('button',{name:'2 Minuten',exact:true}).click();await waitDuration(120);
  const actions=page.locator('.timer-widget__actions');
  assert.equal(await actions.innerText(),'');
  assert.equal(await actions.getByRole('button',{name:/.+/}).count(),4);
  const sizes=await actions.locator('button').evaluateAll(nodes=>nodes.map(el=>[el.offsetWidth,el.offsetHeight]));
  for(const size of sizes)assert.deepEqual(size,[48,48]);
  async function checkScaleSweep(selector) {
    const dial=page.locator('.timer-widget__dial');
    if(!await dial.evaluate(el=>el.hasAttribute('data-painted')&&!matchMedia('(prefers-reduced-motion: reduce)').matches))return;
    // At mid-turn the right side has disappeared on start, or has yet
    // to reappear on pause. The left side is visible in both directions.
    await page.waitForFunction(selector=>{
      const labels=document.querySelectorAll(selector);
      return labels.length===11 && +getComputedStyle(labels[0]).opacity>.9
        && +getComputedStyle(labels[10]).opacity<.1
        && [...labels].some(el=>{const a=+getComputedStyle(el).opacity;return a>.05&&a<.95});
    },selector,{timeout:2000});
  }
  await actions.getByRole('button',{name:'Starten',exact:true}).tap();
  await checkScaleSweep('.timer-widget__fading-stop');
  await page.waitForTimeout(1100);
  assert.equal(await page.locator('.timer-widget__stop').count(),0,'running countdown hides selection scale');
  // Check real presentation frames without requiring a particular refresh rate.
  // A browser without WebGL must advance the SVG on the same deadline.
  const rendered = await page.locator('.timer-widget__dial').evaluate(async dial => {
    const glass = dial.querySelector('.timer-widget__glass');
    const arc = dial.querySelector('.timer-widget__progress');
    const painted = dial.hasAttribute('data-painted');
    const sample = () => painted ? glass.toDataURL() : arc.getAttribute('stroke-dashoffset');
    const before = sample();
    await new Promise(resolve => setTimeout(resolve, 180));
    return { changed: sample() !== before, painted, svg: getComputedStyle(arc.parentElement).opacity };
  });
  assert.equal(rendered.changed, true);
  assert.equal(rendered.svg, rendered.painted ? '0' : '1');
  record('Countdown advances between printed seconds on the active renderer');
  const runningBefore=await geometry(), runningBox=await page.locator('.timer-widget').boundingBox();
  await touch('touchStart',{x:runningBox.x+10,y:runningBox.y+10});await touch('touchMove',{x:runningBox.x+35,y:runningBox.y+30});await touch('touchEnd',{});
  await page.waitForFunction(x=>window.clipFixture.api.getSceneElements().find(e=>e.customData?.surfaceKind==='timer-widget').x>x,runningBefore.x);
  await actions.getByRole('button',{name:'Pausieren',exact:true}).click();
  await checkScaleSweep('.timer-widget__stop');
  await actions.getByRole('button',{name:'Fortsetzen',exact:true}).press('Enter');
  await actions.getByRole('button',{name:'Pausieren',exact:true}).tap();
  await page.getByRole('button',{name:'Zurücksetzen',exact:true}).click();
  record('Start/pause/reset preserve runtime semantics');
  await page.getByRole('button',{name:'5 Minuten',exact:true}).press('Enter');await waitDuration(300);
  await page.getByRole('button',{name:'10 Sekunden',exact:true}).tap();await waitDuration(10);
  const gapStart=await dialPoint(0);await touch('touchStart',gapStart);
  for(const fraction of [-.05,-.15,-.25,-.35])await touch('touchMove',await dialPoint(fraction));
  assert.equal(await page.locator('.timer-widget__time span').textContent(),'0:10','crossing the bottom gap cannot wrap to one hour');
  await touch('touchEnd',gapStart);assert.equal(await getDuration(),10);
  record('Keyboard selection and touch across the open gap work without wrapping');

  const popup=context.waitForEvent('page');await page.evaluate(()=>{
      const {room}=window.clipFixture;
      room.setCanvas();
      return room.start();
    });const room=await popup;
  room.on('pageerror',e=>errors.push(e.message));await room.waitForLoadState();await room.locator('.timer-widget').waitFor();
  // Pixel strokes fill the monitor at high CSS zoom in macOS WKWebView.
  await page.locator('.timer-widget__show').waitFor();
  const iconStrokes = await page.locator('.timer-widget__show svg, .timer-widget__actions svg').evaluateAll(
    icons => icons.map(icon => getComputedStyle(icon).strokeWidth));
  assert.equal(iconStrokes.length, 5);
  for (const stroke of iconStrokes) {
    assert.ok(stroke.endsWith('%') && Math.abs(parseFloat(stroke) - 100 * 2 / 24) < .001,
      `monitor and action strokes must stay relative to the Lucide viewBox, got ${stroke}`);
  }
  await room.getByRole('button',{name:'Ticken einschalten'}).tap();
  await page.getByRole('button',{name:'Ticken ausschalten'}).waitFor();
  assert.equal(await alarm.getAttribute('aria-pressed'),'true');
  await alarm.tap();
  await room.getByRole('button',{name:'Alarm einschalten'}).waitFor();
  assert.equal(await tick.getAttribute('aria-pressed'),'true');
  await room.getByRole('button',{name:'3 Minuten',exact:true}).tap();await waitDuration(180);
  await page.waitForFunction(()=>document.querySelector('.timer-widget__time span')?.textContent==='3:00');
  record('Room touch selection updates the canonical teacher timer');
  await page.waitForTimeout(500); // Let the confirmed Room projection catch up with the latest duration revision.
  const teacherBox=await page.locator('.timer-widget').boundingBox();
  const roomBefore=await geometry(), roomBox=await room.locator('.timer-widget').boundingBox();
  await room.mouse.move(roomBox.x+10,roomBox.y+10);await room.mouse.down();await room.mouse.move(roomBox.x+55,roomBox.y+45,{steps:5});await room.mouse.up();
  await page.waitForFunction(x=>window.clipFixture.api.getSceneElements().find(e=>e.customData?.surfaceKind==='timer-widget').x>x,roomBefore.x);
  assert.equal((await geometry()).duration,180);
  record('Room moves the shared timer from free space without changing its time');
  // The host scene updates before React repositions the dial. Resolve both
  // touches against its new location so this holds a time draft, not a move.
  const movedBy = (await geometry()).x - roomBefore.x;
  await page.waitForFunction(expected => {
    const rect = document.querySelector('.timer-widget').getBoundingClientRect();
    return Math.abs(rect.x - expected) < 1;
  }, teacherBox.x + movedBy * teacherBox.width / 300);
  const draftStart = await dialPoint(.4), draftEnd = await dialPoint(.3);
  await touch('touchStart',draftStart);
  await touch('touchMove',draftEnd);
  assert.equal(await page.locator('.timer-widget__time > span').textContent(),'2:00');
  assert.equal(await getDuration(),180);
  await room.getByRole('button',{name:'4 Minuten',exact:true}).tap();await waitDuration(240);
  await touch('touchEnd',draftEnd);assert.equal(await getDuration(),240,'stale teacher draft cannot replace a newer Room revision');
  record('Competing Room revision cancels a held teacher draft');
  await room.close();
  if (rendered.painted) {
    const zoomToTimer = value => page.evaluate(value => {
      const { api } = window.clipFixture;
      const { zoom, scrollX, scrollY } = api.getAppState();
      const timer = api.getSceneElements().find(e => e.customData?.surfaceKind === 'timer-widget');
      api.updateScene({appState:{zoom:{value},scrollX:640/value-timer.x-timer.width/2,scrollY:450/value-timer.y-timer.height/2}});
      return {zoom, scrollX, scrollY};
    }, value);
    const camera = await zoomToTimer(3);
    const waitForGlass = width => page.waitForFunction(width => {
      const glass = document.querySelector('.timer-widget__dial[data-painted] canvas');
      return glass?.width === width && glass.height === width * 292 / 300;
    }, width);
    await waitForGlass(900);
    await page.mouse.move(640, 210);
    await waitForGlass(900);
    await zoomToTimer(4);
    await waitForGlass(1200);
    // At 4×, most of each transition should fit in one pixel step.
    // Compare local contrast in the buffer, independent of CSS and display scale.
    const edges = await page.locator('.timer-widget__glass').evaluate(canvas => {
      const ctx = canvas.getContext('2d');
      const cx = canvas.width / 2, cy = canvas.height / 2;
      // From the top major tick to the face at radius 81 (red channel).
      const tick = ctx.getImageData(cx, cy - 81 * 4, 5, 1).data.filter((_, i) => i % 4 === 0);
      // Across the outer rail at radius 103, including the soft shadow (alpha).
      const rim = ctx.getImageData(cx + 103 * 4 - 3, cy, 6, 1).data.filter((_, i) => i % 4 === 3);
      return {
        tick: (tick[1] - tick[2]) / (tick[0] - tick[4]),
        rim: (rim[2] - rim[3]) / (rim[0] - rim[5]),
      };
    });
    for (const [edge, fraction] of Object.entries(edges)) {
      assert.ok(fraction > .5 && fraction < 1, `${edge} should be crisp and antialiased, got ${fraction}`);
    }
    record('Zoomed Jade tick and rail retain narrow antialiased edges');
    // A fractional post-paint translation resamples the complete widget in WKWebView.
    await zoomToTimer(2.75);
    await waitForGlass(900);
    const placement = await page.locator('.timer-widget').evaluate(el => {
      const rect = el.getBoundingClientRect();
      const matrix = new DOMMatrixReadOnly(getComputedStyle(el).transform);
      const { offsetLeft, offsetTop } = window.clipFixture.api.getAppState();
      return { x: rect.x + rect.width / 2 - offsetLeft, y: rect.y + rect.height / 2 - offsetTop,
        dx: matrix.e, dy: matrix.f };
    });
    assert.ok(Math.abs(placement.x - 640) < 1 && Math.abs(placement.y - 450) < 1, JSON.stringify(placement));
    assert.deepEqual([placement.dx, placement.dy], [0, 0], 'centre the widget in layout before compositing');
    record('Fractional zoom preserves the widget centre without translating the painted layer');
    await page.evaluate(appState => window.clipFixture.api.updateScene({appState}), camera);
    await waitForGlass(600);
    record('Timer glass resolution follows zoom and returns to the base size');
  }
  await page.evaluate(()=>{const api=window.clipFixture.api;api.updateScene({elements:api.getSceneElements().map(e=>({...e,angle:Math.PI/4,version:e.version+1,versionNonce:1001})),appState:{zoom:{value:1.3},selectedElementIds:{}}});});
  await page.getByRole('button',{name:'2 Minuten',exact:true}).tap();await waitDuration(120);
  const r0=await dialPoint(.3),r1=await dialPoint(.4);
  const camera=await page.evaluate(()=>{const s=window.clipFixture.api.getAppState();return [s.scrollX,s.scrollY]});
  await touch('touchStart',r0);await touch('touchMove',r1);await touch('touchEnd',r1);await waitDuration(180);
  assert.deepEqual(await page.evaluate(()=>{const s=window.clipFixture.api.getAppState();return [s.scrollX,s.scrollY]}),camera);
  record('Rotated/zoomed touch drag keeps exact time and leaves canvas camera unchanged');
  await page.evaluate(()=>{const api=window.clipFixture.api;api.updateScene({elements:api.getSceneElements().map(e=>({...e,angle:0,version:e.version+1,versionNonce:1002})),appState:{zoom:{value:1}}});});
  await page.getByRole('button',{name:'4 Minuten',exact:true}).tap();await waitDuration(240);
  await page.evaluate(()=>window.clipFixture.port.flushPersistence());await page.reload();await page.locator('.timer-widget').waitFor();await waitDuration(240);
  assert.equal(await alarm.getAttribute('aria-pressed'),'false');
  assert.equal(await tick.getAttribute('aria-pressed'),'true');
  record('Saved config reloads without a running clock');
  await mkdir('output/timer-dial',{recursive:true});await page.screenshot({path:'output/timer-dial/teacher-dark.png'});await page.locator('.timer-widget').screenshot({path:'output/timer-dial/timer-dark.png'});
  await page.getByRole('button',{name:'Theme wechseln',exact:true}).click();await page.screenshot({path:'output/timer-dial/teacher-light.png'});await page.locator('.timer-widget').screenshot({path:'output/timer-dial/timer-light.png'});
  await page.evaluate(()=>window.clipFixture.api.updateScene({elements:[]}));
  await page.locator('.timer-widget').waitFor({state:'detached'});
  await page.evaluate(()=>window.clipFixture.port.placeTimer({clientX:550,clientY:430}));
  const inserted=page.locator('.timer-widget');
  await inserted.waitFor();
  const beforePan=await inserted.boundingBox();
  const shift=await page.evaluate(()=>{
    const api=window.clipFixture.api, state=api.getAppState();
    api.updateScene({appState:{scrollX:state.scrollX+50}});
    return 50*state.zoom.value;
  });
  await page.waitForFunction(x=>Math.abs(document.querySelector('.timer-widget').getBoundingClientRect().x-x)<1,beforePan.x+shift);
  record('After removing the last timer, a new timer follows the camera again');
  assert.deepEqual(errors,[]);await writeFile('output/timer-dial/browser-checks.json',JSON.stringify({checks,errors},null,2)+'\n');
} catch(error) {console.error(await page.evaluate(()=>({elements:window.clipFixture?.api?.getSceneElements().map(e=>({id:e.id,data:e.customData})),widgets:document.querySelectorAll('.timer-widget').length,text:document.body.innerText.slice(-1200)})));throw error;} finally {await browser.close();}
