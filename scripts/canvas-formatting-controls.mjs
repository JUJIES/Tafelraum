// Run as part of canvas-formatting-browser-test.mjs against the real teacher surface.
import assert from 'node:assert/strict';

export async function dragCanvas(page, x, y, dx, dy, steps = 4) {
  await page.mouse.move(x,y);
  await page.mouse.down();
  // Give the engine a frame for each sample, including the final marquee.
  for (let step = 1; step <= steps; step++) {
    await page.mouse.move(x + dx * step / steps, y + dy * step / steps);
    await page.evaluate(() => new Promise(requestAnimationFrame));
  }
  await page.mouse.up();
}

export async function checkCanvasControlTargets(page, { expect, applyHistory }) {
  await checkSelectedTextFormatting(page, expect, applyHistory);
  await checkMixedShapeSelection(page, expect);
  await checkWidgetInputTargets(page);
}

async function checkSelectedTextFormatting(page, expect, applyHistory) {
  const button = name => page.getByRole('button', { name, exact: true });
  const selected = () => page.evaluate(() => {
    const { api } = window.clipFixture;
    const text = api.getSceneElements().find(element => element.type === 'text');
    const { editingTextElement, selectedElementIds } = api.getAppState();
    return {
      selected: selectedElementIds[text.id] === true, editing: Boolean(editingTextElement),
      value: text.originalText, rich: text.customData?.richText,
      height: text.height, fontSize: text.fontSize, fontFamily: text.fontFamily,
    };
  });
  const ready = () => page.waitForFunction(() => window.clipFixture?.port?.initialScene.ready);
  await ready();
  await button('Lange Textbox').click();
  const original = await selected();
  assert.ok(original.selected && !original.editing);
  const bullets = button('Aufzählung');
  await bullets.click();
  await expect(bullets).toHaveAttribute('aria-pressed', 'true');
  const marked = await selected();
  assert.ok(marked.selected && !marked.editing);
  assert.equal(marked.value, original.value.replace(/^./gm, '• $&'));
  assert.deepEqual(marked.rich.runs.map(run => run.style), original.rich.runs.map(run => run.style));
  await applyHistory(page, 'undo');
  assert.deepEqual((await selected()).rich, original.rich);
  await applyHistory(page, 'redo');
  assert.deepEqual((await selected()).rich, marked.rich);
  await bullets.click();
  await expect(bullets).toHaveAttribute('aria-pressed', 'false');
  assert.deepEqual((await selected()).rich, original.rich, 'Removing bullets keeps all span boundaries');

  // Native text has no overlay to correct stale metrics before the editor opens.
  await button('Testinhalt').click();
  await page.evaluate(() => {
    const { api } = window.clipFixture;
    const text = api.getSceneElements().find(element => element.type === 'text');
    api.updateScene({
      elements: [text], appState: { selectedElementIds: { [text.id]: true }, selectedGroupIds: {} },
      captureUpdate: 'IMMEDIATELY',
    });
  });
  await button('Schriftart').click();
  await button('Kompakt – Comic Shanns').click();
  const native = await selected();
  assert.ok(native.selected && !native.editing && !native.rich);
  assert.equal(native.fontFamily, 8);
  assert.equal(native.height, native.value.split('\n').length * native.fontSize * 1.25);
  // Use an explicit color. The default ink is remapped to the active theme on load.
  await button('Textfarbe').click();
  await button('Textfarbe Rot').click();
  await bullets.click();
  await expect(bullets).toHaveAttribute('aria-pressed', 'true');
  const saved = await selected();
  assert.equal(saved.rich.runs[0].style.color, '#a84f4b');
  assert.equal(saved.value, native.value.replace(/^./gm, '• $&'));
  await page.evaluate(() => window.clipFixture.port.flushPersistence());
  await page.reload();
  await ready();
  assert.deepEqual((await selected()).rich, saved.rich);
}

async function checkMixedShapeSelection(page, expect) {
  const toolbar = page.getByRole('toolbar', { name: 'Form formatieren' });
  await page.getByRole('button', { name: 'Testinhalt', exact: true }).click();
  await page.getByRole('button', { name: 'Auswahl', exact: true }).click();
  await page.evaluate(() => {
    const { api } = window.clipFixture;
    const [shape, note, other] = api.getSceneElements();
    const group = 'tafelraum-shape-annotations:' + shape.id;
    api.updateScene({
      elements: [{ ...shape, groupIds: [group] }, { ...note, groupIds: [group] }, other],
      appState: { selectedElementIds: { [shape.id]: true, [note.id]: true }, selectedGroupIds: { [group]: true } },
      captureUpdate: 'IMMEDIATELY',
    });
  });
  await expect(toolbar).toBeVisible();
  const root = await page.locator('.canvas-engine').boundingBox();
  await page.mouse.click(root.x + 940, root.y + 710);
  await expect(toolbar).toHaveCount(0);
  await dragCanvas(page, root.x + 45, root.y + 80, 845, 585, 10);
  const positions = () => page.evaluate(() => {
    const { api } = window.clipFixture;
    return api.getSceneElements().filter(e => api.getAppState().selectedElementIds[e.id]).map(e => [e.id, e.x, e.y]);
  });
  const selected = await positions();
  assert.equal(selected.length, 3, 'Marquee includes the annotated shape and the other object');
  await expect(toolbar).toHaveCount(0);
  await dragCanvas(page, root.x + 158, root.y + 169, 60, 33, 8);
  assert.deepEqual(await positions(), selected.map(([id,x,y]) => [id, x + 60, y + 33]),
    'Dragging the text moves every selected object');
  await expect(toolbar).toHaveCount(0);

  await page.evaluate(() => {
    const { api } = window.clipFixture;
    const shape = api.getSceneElements().at(-1);
    api.updateScene({
      elements: [{ ...shape, locked: true, version: shape.version + 1 }],
      appState: { selectedElementIds: { [shape.id]: true }, selectedGroupIds: {} },
      captureUpdate: 'IMMEDIATELY',
    });
  });
  await expect(toolbar).toHaveCount(0);
}

async function checkWidgetInputTargets(page) {
  // A native text can be newer in scene order but still hidden under the HTML widget layer.
  for (const [kind, face] of [['Calculator', '.calculator-widget .term'], ['Wheel', '.wheel-widget .result'], ['Timer', '.timer-widget__dial']]) {
    await page.getByRole('button', { name: 'Testinhalt', exact: true }).click();
    await page.evaluate(kind => window.clipFixture.port['place' + kind]({ clientX: 560, clientY: 475 }), kind);
    const widget = page.locator(face);
    await widget.waitFor();
    const { x, y, id } = await widget.evaluate(node => {
      const box = node.getBoundingClientRect();
      const x = box.x + box.width * 0.35, y = box.y + box.height * 0.4;
      const { api } = window.clipFixture;
      const elements = api.getSceneElements();
      const source = elements.find(e => e.type === 'text');
      const widget = elements.at(-1);
      const state = api.getAppState();
      const text = {
        ...source, x: (x - state.offsetLeft) / state.zoom.value - state.scrollX - 10,
        y: (y - state.offsetTop) / state.zoom.value - state.scrollY - 10,
        version: source.version + 1,
      };
      api.updateScene({
        elements: [widget, text], appState: { selectedElementIds: {}, selectedGroupIds: {} }, captureUpdate: 'IMMEDIATELY',
      });
      return { x, y, id: widget.id };
    });
    await page.mouse.click(x, y, { button: 'right' });
    await page.locator('.canvas-element-context-menu').waitFor();
    assert.deepEqual(await page.evaluate(() => Object.keys(window.clipFixture.api.getAppState().selectedElementIds)), [id],
      kind + ' owns its context menu even above a newer text');
    await page.keyboard.press('Escape');
    await page.mouse.dblclick(x, y);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await page.locator('textarea.excalidraw-wysiwyg').count(), 0, kind + ' must not edit a hidden text');
  }
}
