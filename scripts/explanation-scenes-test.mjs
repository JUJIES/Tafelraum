import assert from 'node:assert/strict';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {createExplanation} from './create-explanation.mjs';
import {checkExplanationBrowser} from './check-explanation-browser.mjs';

export async function testExplanationScenes(browser,temp,image) {
  const source = name => fileURLToPath(new URL('../docs/agent-video/'+name+'.js', import.meta.url));
  async function build(id,script,images=[]) {
    const input = path.join(temp,id+'.js'), directory = path.join(temp,id);
    await writeFile(input,script);
    await createExplanation(input,directory,id,undefined,images);
    return directory;
  }
  const demo = await build('bite-controls', `
    const scenes = /* scenes */[
      {"series":"language-bites","title":"Try","seconds":1,"text":"Think. Choose.","captions":[[0,0],[0.4,7]],"pauseAt":0.7},
      {"title":"Answer","seconds":5,"text":"Done."}
    ]/* /scenes */;
    let index = -1, solved = false;
    window.lesson = {scenes, continueInTask:true, isSolved:()=>solved,
      render(stage,i) {
        if(index===i)return;
        index=i;
        const article = window.lesson.openScene(stage,i);
        if(i)return;
        const check = document.createElement('button');
        window.lesson.setCheckAction(check,solved);
        check.onclick = () => {
          if(solved)return window.lesson.continueTask();
          solved=true;
          window.lesson.setCheckAction(check,true);
          window.dispatchEvent(new CustomEvent('tafelraum:statechange'));
        };
        article.append(check);
      }
    };`);
  const page = await browser.newPage();
  try {
    page.setDefaultTimeout(6000);
    await page.goto(pathToFileURL(path.join(demo,'index.html')).href);
    assert.equal(await page.textContent('#caption'),'Think.');
    assert.equal(await page.isVisible('#seek'),false);
    await page.click('#toggle');
    await page.waitForSelector('#toggle[title="Aufgabe wiederholen"]');
    assert.equal(await page.textContent('#caption'),'Choose.');
    await page.evaluate(()=>window.tafelraumPlayback.execute({type:'next'}));
    assert.equal(await page.textContent('#caption'),'Choose.');
    await page.click('#toggle');
    await page.waitForFunction(()=>document.querySelector('#caption').textContent==='Think.');
    await page.waitForSelector('#toggle[title="Aufgabe wiederholen"]');
    await page.click('.bite-action');
    assert.equal(await page.isVisible('#toggle'),false);
    await page.click('.bite-action');
    await page.waitForFunction(()=>document.querySelector('#caption').textContent==='Done.');
    await page.click('#toggle');
    await page.selectOption('.chapters select','0');
    assert.equal(await page.textContent('#caption'),'Think.');
  } finally { await page.close(); }
  for (const name of ['examples/diagramm','examples/tauchgang','animationstechniken/faehre',
    'animationstechniken/flaeche','animationstechniken/lauf','animationstechniken/satz','animationstechniken/wetter']) {
    const target = path.join(temp,path.basename(name));
    await createExplanation(source(name),target,name);
    await checkExplanationBrowser(browser,target);
  }
  const original = await readFile(source('animationstechniken/satz'),'utf8');
  for (const seconds of [2,11]) {
    const script = original.replace('"seconds":7','"seconds":'+seconds);
    assert.notEqual(script,original);
    const target = await build('satz-'+seconds,script);
    await checkExplanationBrowser(browser,target,async (page,index,p) => {
      const opacity = await page.locator('#satz-count3').getAttribute('opacity');
      assert.equal(opacity,index===2 && p>=.5 ? '1' : '0');
      if (index===1 && p===1) assert.equal(await page.locator('#satz-am').textContent(),'Am');
    });
  }
  await mkdir(path.join(temp,'broken'));
  const broken = path.join(temp,'broken','mark.png');
  // Complete container, invalid PNG colour type. Only decoding should reject it.
  const corrupt = await readFile(image);
  corrupt[25] = 1;
  await writeFile(broken,corrupt);
  // Only the middle sample needs the image. Its URL is assembled in the browser.
  for (const kind of ['svg','html']) {
    const script = original + `
      const draw = window.lesson.render;
      window.lesson.render = (stage,index,p) => {
        draw(stage,index,p);
        stage.querySelector('#probe')?.remove();
        if (index !== 1 || p !== .5) return;
        const url = ['assets','mark.png'].join('/');
        const svg = stage.querySelector('svg');
        const node = ${kind==='svg' ? "document.createElementNS(svg.namespaceURI,'image')" : "new Image()"};
        node.id = 'probe';
        node.setAttribute('${kind==='svg'?'href':'src'}',url);
        (node instanceof HTMLImageElement ? stage : svg).append(node);
      };`;
    await checkExplanationBrowser(browser,await build(kind+'-ok',script,[image]));
    await assert.rejects(checkExplanationBrowser(browser,await build(kind+'-missing',script)),/assets\/mark\.png/);
    await assert.rejects(checkExplanationBrowser(browser,await build(kind+'-broken',script,[broken])),/mark\.png/);
  }
  const reverse = original + `
    const draw = window.lesson.render;
    let last = 0;
    window.lesson.render = (stage,index,p) => {
      draw(stage,index,p);
      if (index < last) stage.style.backgroundImage = 'url("assets/back.png")';
      last = index;
    };`;
  await assert.rejects(checkExplanationBrowser(browser,await build('reverse',reverse)),/assets\/back\.png/);
}
