import type { Highlight } from './tutorial';

// A cue can change while its previous target is still fading out. Keep the
// outgoing geometry and shade together until both are invisible.
export function followHighlights(spot: HTMLElement, read: () => Highlight) {
  const layer = spot.parentElement!;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let surface: HTMLElement | null = null;
  let regionId: string | undefined;
  let icon: HTMLElement | null = null;
  let light = 0, glow = 0, frame = 0, last = performance.now(), bounds = '';
  const fade = (value: number, active: boolean, dt: number, duration: number) =>
    reduced.matches ? Number(active) : Math.min(1, Math.max(0, value + (active ? dt : -dt) / duration));
  const strength = (t: number) => String(t * t * (3 - 2 * t));
  const clearIcon = () => {
    icon?.removeAttribute('data-guide-icon');
    icon?.style.removeProperty('--guide-glow');
    icon = null;
  };
  function update(now: number) {
    const dt = Math.max(0, Math.min(50, now - last));
    const previousLight = light;
    const previousIcon = icon;
    const previousGlow = glow;
    last = now;
    const next = read();
    if (icon && icon !== next.icon) {
      glow = fade(glow, false, dt, 340);
      if (!glow || !icon.isConnected) clearIcon();
    }
    if (!icon && next.icon) {
      icon = next.icon;
      glow = 0;
      icon.setAttribute('data-guide-icon', '');
    }
    if (icon) {
      if (icon === next.icon) glow = fade(glow, true, dt, 250);
      if (icon !== previousIcon || glow !== previousGlow) icon.style.setProperty('--guide-glow', strength(glow));
    }

    if (surface && (surface !== next.surface || regionId !== next.region?.id)) {
      light = fade(light, false, dt, next.surface ? 130 : 310);
      if (!light) {
        surface.style.removeProperty('--guide-canvas-light');
        surface = null;
        delete layer.dataset.canvas;
        delete layer.dataset.noDim;
        bounds = '';
      }
    }
    if (!surface && next.surface) {
      surface = next.surface;
      regionId = next.region?.id;
    }
    if (surface && surface === next.surface && regionId === next.region?.id) {
      light = fade(light, true, dt, 220);
      layer.toggleAttribute('data-canvas', !!next.canvas);
      layer.toggleAttribute('data-no-dim', next.dim === false);
      const r = next.region?.rect ?? surface.getBoundingClientRect();
      const key = [r.x, r.y, r.width, r.height].join('/');
      if (key !== bounds) {
        bounds = key;
        Object.assign(spot.style, {
          left: r.x + 'px', top: r.y + 'px', width: r.width + 'px', height: r.height + 'px',
          borderRadius: getComputedStyle(surface).borderRadius,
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
    clearIcon();
    surface?.style.removeProperty('--guide-canvas-light');
  };
}
