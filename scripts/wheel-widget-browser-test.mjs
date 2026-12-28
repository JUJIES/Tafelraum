// Run against the isolated clip fixture with a temporary browser test archive.
import { bindBrowserTestArchive } from './browser-test-archive.mjs';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
const {chromium}=await import(pathToFileURL(process.argv[2]).href);
const origin='http://127.0.0.1:'+Number(process.env.LIVE_CANVAS_HOST_PORT??5179);
const browser=await chromium.launch({executablePath:process.env.CHROME_EXECUTABLE});
const context=await browser.newContext({viewport:{width:1280,height:900},hasTouch:true});
const errors=[];
context.on('page',page=>page.on('pageerror',error=>errors.push(error.message)));
context.setDefaultTimeout(15000);
try {
  await bindBrowserTestArchive(context,origin);
  const page=await context.newPage();
  await page.goto(origin+'/src/live/clip.browser.html?theme=dark&lesson=synthetic-wheel-'+Date.now());
  await page.waitForFunction(()=>window.clipFixture?.port&&window.clipFixture?.api?.getAppState().isLoading===false);
  await page.evaluate(()=>window.clipFixture.port.placeWheel({clientX:550,clientY:440}));
  const wheel=page.locator('.wheel-widget');
  const ring=wheel.locator('canvas');
  if(await ring.getAttribute('data-flow')==='gpu'){
    assert.equal(await ring.evaluate(el=>el.getContext('webgl2').getContextAttributes().premultipliedAlpha),true);
    const camera=await page.evaluate(()=>{
      const {api}=window.clipFixture;
      const {zoom,scrollX,scrollY}=api.getAppState();
      const item=api.getSceneElements().find(e=>e.customData?.surfaceKind==='wheel-widget');
      api.updateScene({appState:{zoom:{value:3},scrollX:640/3-item.x-item.width/2,scrollY:450/3-item.y-item.height/2}});
      return {zoom,scrollX,scrollY};
    });
    const waitForRing=width=>page.waitForFunction(width=>{
      const canvas=document.querySelector('.wheel-widget canvas');
      return canvas?.width===width && canvas.height===width*292/300;
    },width);
    await waitForRing(1200);
    await page.evaluate(appState=>window.clipFixture.api.updateScene({appState}),camera);
    await waitForRing(600);
    console.log('Wheel glass uses premultiplied alpha and resizes independently of the fluid simulation');
  }
  await wheel.locator('.wheel').click({position:{x:80,y:190}});
  assert.equal(await wheel.locator('.hub').isEnabled(),true);
  await wheel.locator('.names').click();
  await wheel.locator('textarea').fill('Jan\nAlex\nBo');
  await wheel.locator('.save').click();
  const popup=context.waitForEvent('page');
  await page.evaluate(()=>{
    const {room}=window.clipFixture;
    room.setCanvas();
    return room.start();
  });
  const room=await popup;
  const projected=room.locator('.wheel-widget');
  await projected.waitFor();
  assert.equal(await projected.locator('textarea,.names').count(),0);
  assert.notEqual(await projected.getAttribute('data-wheel-id'),await wheel.getAttribute('data-wheel-id'));
  const checkDraw=async source=>{
    await source.locator('.hub').tap();
    for(const view of [wheel,projected])await view.locator('.hub:disabled').waitFor();
    const winner=await wheel.locator('.result b').textContent();
    assert.equal(await projected.locator('.result b').textContent(),winner);
    return winner;
  };
  const first=await checkDraw(projected);
  await wheel.getByTitle('Glücksrad zeigen').click();
  await room.waitForFunction(()=>document.querySelector('.wheel-widget')?.getBoundingClientRect().height>520);
  assert.notEqual(await checkDraw(wheel),first);
  assert.deepEqual(errors,[]);
  console.log('Centre-only draw, local list, opaque IDs, Room touch and focused presentation passed');
} finally {
  await browser.close();
}
