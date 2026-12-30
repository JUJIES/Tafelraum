// Pick a point in the teaching sequence, independent of total playback time.
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {basename, join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {videoExamples} from '../prototypes/surface-shell-a-b/agent-kit-contract.mjs';
import {renderSample} from '../experiments/agent-integration/explanation-samples.mjs';
import {createExplanation} from './create-explanation.mjs';
import {syncPreviews} from './preview-inventory.mjs';

const frames = {
  tauchgang:[3, .95], diagramm:[3, .95], wetter:[1, .9], lauf:[2, .5],
  flaeche:[1, .5], satz:[1, .5], faehre:[0, .5],
};

async function frame(browser, source, id) {
  const temp = await mkdtemp(join(tmpdir(), 'tafelraum-frame-'));
  const target = join(temp, id);
  try {
    await createExplanation(source, target, id);
    const page = await browser.newPage({offline:true, serviceWorkers:'block',
      viewport:{width:1280, height:960}, deviceScaleFactor:0.6});
    try {
      const errors = [];
      const url = pathToFileURL(target).href + '/';
      page.on('requestfailed', r => errors.push(r.url()));
      page.on('pageerror', e => errors.push(e.message));
      await page.route('**/*', route => route.request().url().startsWith(url) ? route.continue() : route.abort());
      await page.goto(url + 'index.html');
      const [index, progress] = frames[id];
      if (!await page.evaluate(i => Boolean(window.lesson.scenes[i]), index)) throw Error('Missing scene for '+id);
      errors.push(...await page.evaluate(renderSample, [index, progress]));
      await page.evaluate(() => document.fonts.ready);
      const image = await page.locator('#stage').screenshot({animations:'disabled', timeout:5000});
      if (errors.length) throw Error(id + ' ' + errors.join(', '));
      return image;
    } finally { await page.close(); }
  } finally { await rm(temp, {recursive:true, force:true}); }
}

export function refreshVideoPreviews(repository, options={}) {
  const entries = videoExamples.map(source => {
    const id = basename(source, '.js');
    return {
      path:'docs/agent-video/previews/'+id+'.png',
      sources:[source, 'scripts/create-explanation.mjs', 'experiments/agent-integration/explanation-samples.mjs',
        ...['index.html','player.js','player.css'].map(name => 'docs/agent-video/player/'+name)],
      render:browser => frame(browser, join(repository, source), id),
    };
  });
  return syncPreviews(repository, {...options, renderer:import.meta.url,
    receipt:'docs/agent-kit/video-previews.json', entries});
}

export const checkVideoPreviews = repository => refreshVideoPreviews(repository, {check:true});
