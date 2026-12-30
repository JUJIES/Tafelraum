import type { Highlight } from './tutorial';

// A cue can change while its previous target is still fading out. Keep the
// outgoing geometry and shade together until both are invisible.
export function followHighlights(spot: HTMLElement, read: () => Highlight) {
  const layer = spot.parentElement!;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let surface: HTMLElement | null = null;
  let regionId: string | undefined;
  let icons: readonly HTMLElement[] = [];
  let light = 0, glow = 0, frame = 0, last = performance.now(), bounds = '';
  const fade = (value: number, active: boolean, dt: number, duration: number) =>
    reduced.matches ? Number(active) : Math.min(1, Math.max(0, value + (active ? dt : -dt) / duration));
  const strength = (t: number) => String(t * t * (3 - 2 * t));
  const clearIcons = () => {
    for (const icon of icons) {
      icon.removeAttribute('data-guide-icon');
      icon.style.removeProperty('--guide-glow');
    }
    icons = [];
  };
  function update(now: number) {
    const dt = Math.max(0, Math.min(50, now - last));
    const previousLight = light;
    const previousGlow = glow;
    last = now;
    const next = read();
    // A group shares one pulse. Compare the live elements, not the array
    // returned by a new query on each frame.
    const targets = next.icon instanceof HTMLElement ? [next.icon] : next.icon ?? [];
    const same = icons.length === targets.length && icons.every((icon, i) => icon === targets[i]);
    if (icons.length && !same) {
      glow = fade(glow, false, dt, 340);
      if (!glow || icons.some(icon => !icon.isConnected)) clearIcons();
    }
    if (!icons.length && targets.length) {
      icons = targets;
      glow = 0;
      for (const icon of icons) icon.setAttribute('data-guide-icon', '');
    }
    if (icons.length) {
      if (same || icons === targets) glow = fade(glow, true, dt, 250);
      if (!same || glow !== previousGlow) {
        for (const icon of icons) icon.style.setProperty('--guide-glow', strength(glow));
      }
    }

    // A new crop on the same board keeps the shade. Only restart the pulse.
    if (surface && surface === next.surface && regionId && next.region && regionId !== next.region.id) {
      regionId = next.region.id;
      delete layer.dataset.pulse;
    } else if (surface && surface === next.surface && !layer.dataset.pulse && regionId === next.region?.id) {
      layer.dataset.pulse = next.pulse ?? 'twice';
    } else if (surface && (surface !== next.surface || regionId !== next.region?.id)) {
      light = fade(light, false, dt, next.surface ? 130 : 310);
      if (!light) {
        surface.style.removeProperty('--guide-canvas-light');
        surface = null;
        delete layer.dataset.pulse;
        delete layer.dataset.canvas;
        spot.removeAttribute('data-panel');
        delete layer.dataset.noDim;
        bounds = '';
      }
    } else if (!surface && next.surface) {
      // Leave one frame between targets to restart the finite CSS animation.
      surface = next.surface;
      spot.toggleAttribute('data-panel', !!next.panel);
      layer.dataset.pulse = next.pulse ?? 'twice';
      regionId = next.region?.id;
    }
    if (surface && surface === next.surface && regionId === next.region?.id) {
      light = fade(light, true, dt, 220);
      layer.toggleAttribute('data-canvas', !!next.canvas);
      layer.toggleAttribute('data-no-dim', next.dim === false);
      const r = next.region?.rect ?? surface.getBoundingClientRect();
      const key = [r.x, r.y, r.width, r.height, next.region?.borderRadius].join('/');
      if (key !== bounds) {
        bounds = key;
        Object.assign(spot.style, {
          left: r.x + 'px', top: r.y + 'px', width: r.width + 'px', height: r.height + 'px',
          borderRadius: next.region?.borderRadius ?? getComputedStyle(surface).borderRadius,
        });
      }
    }
    if (light !== previousLight) {
      if (layer.hasAttribute('data-canvas')) surface?.style.setProperty('--guide-canvas-light', strength(light));
      spot.style.opacity = strength(light);
    }
    frame = requestAnimationFrame(update);
  }
  frame = requestAnimationFrame(update);
  return () => {
    cancelAnimationFrame(frame);
    clearIcons();
    surface?.style.removeProperty('--guide-canvas-light');
  };
}
