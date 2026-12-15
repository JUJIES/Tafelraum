import {refPattern, label} from './website-page.mjs';

// Draw on a separate blank canvas. Never inject labels into the live site
// or put annotated captures in the teacher's material workspace.
export async function browserMap(page, snapshot, refs, mask, offset) {
  const size = await page.evaluate(() => [innerWidth, innerHeight]);
  if (size[0] * size[1] > 10000000) throw Error();
  const lines = snapshot.split('\n').filter(line => /^- '?(?:clickable|link|button|textbox|searchbox|combobox|checkbox|radio|tab|slider|switch|menuitem)\b/.test(line) && refPattern.test(line));
  const candidates = lines.slice(offset, offset + 80);
  const boxes = await Promise.all(candidates.map(async line => {
    const ref = line.match(refPattern)[1];
    const box = await page.locator('aria-ref=' + ref).boundingBox({timeout: 600}).catch(() => null);
    if (!box || box.x >= size[0] || box.y >= size[1] || box.x + box.width <= 0 || box.y + box.height <= 0) return;
    refs.set(ref, label(line));
    return {...box, line};
  }));
  const visible = boxes.filter(Boolean);
  const png = await page.screenshot({scale:'css', timeout:5000, mask});
  const blank = await page.context().browser().newPage();
  try {
    const imageUrl = await blank.evaluate(async ({src, boxes}) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0);
      ctx.font = 'bold 14px sans-serif';
      ctx.strokeStyle = '#0060d0';
      boxes.forEach(({x,y,width,height}, i) => {
        ctx.strokeRect(x,y,width,height);
        x = Math.max(0, Math.min(canvas.width - 26, x));
        y = Math.max(0, Math.min(canvas.height - 20, y));
        ctx.fillStyle = '#004397';
        ctx.fillRect(x,y,26,20);
        ctx.fillStyle = 'white';
        ctx.fillText(String(i + 1), x+4, y+15);
      });
      return canvas.toDataURL();
    }, {src:'data:image/png;base64,' + png.toString('base64'), boxes:visible});
    const legend = visible.map(({line}, i) => (i + 1) + ' ' + line).join('\n');
    return {imageUrl, legend: legend + (lines.length > offset + 80 ? '\nnext offset ' + (offset + 80) : '')};
  } finally { await blank.context().close(); }
}
