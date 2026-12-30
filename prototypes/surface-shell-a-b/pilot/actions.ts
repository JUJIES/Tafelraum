import { middle, type Timeline } from './timeline';
import { find, revealTool, targets } from './targets';

// Direct state restoration for preparation and chapter jumps. Visible steps use
// the same controls with the pointer and the pausable narration clock below.
export function setArchiveOpen(open: boolean) {
  if (Boolean(find(targets.side)) !== open) find(targets.archiveToggle)?.click();
}

export function materialGrip(row: HTMLElement) {
  row.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  return () => middle(find(targets.materialThumb, row) ?? row);
}

export function guideActions({ until, glide, press, release, sleep, hide }: Timeline) {
  async function tool(selector: string) {
    const button = await until(() => find<HTMLButtonElement>(selector + ':enabled'));
    revealTool(button);
    return button;
  }

  async function activate(button: HTMLElement, level = 1) {
    press();
    await sleep(115);
    button.click();
    release('click', level);
  }

  async function click(target: HTMLElement | string, keepVisible = false) {
    const button = typeof target === 'string' ? await until(() => find(target)) : target;
    if (button.closest(targets.toolbarItems)) revealTool(button);
    else button.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    await glide(() => middle(button));
    await activate(button, 0.78);
    await sleep(220);
    if (!keepVisible) hide();
    await sleep(230);
  }

  // The placement lesson times its own press and uses the direct action at
  // the spoken word. The overview uses the standard animated click.
  async function openMaterials(trigger: HTMLButtonElement, animate: boolean) {
    if (find(targets.panel)) return;
    if (animate) await click(trigger);
    else trigger.click();
  }

  // The host lesson owns the actual drop and any learner handoff. Both demos
  // follow the live camera while moving from a fixed pickup point.
  const drag = (
    origin: ReturnType<typeof middle>,
    destination: () => ReturnType<typeof middle>,
    timing: { move: number; arrive: number },
  ) => glide(destination, { origin, ...timing });

  return { tool, activate, click, openMaterials, drag };
}
