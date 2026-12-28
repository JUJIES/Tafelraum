import type { KeyboardEvent } from "react";

/** Move within the enabled actions, including when focus starts on the trigger. */
export function navigateMenu(event: KeyboardEvent<HTMLElement>, selector = "button:not(:disabled)") {
  const { key, currentTarget } = event;
  if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(key)) return;
  const buttons = Array.from(currentTarget.querySelectorAll<HTMLButtonElement>(selector));
  if (!buttons.length) return;
  event.preventDefault();
  event.stopPropagation();
  const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
  const last = buttons.length - 1;
  const next = key === "Home" ? 0 : key === "End" ? last
    : key === "ArrowUp" ? (current <= 0 ? last : current - 1)
    : (current + 1) % buttons.length;
  buttons[next].focus();
}

export type MenuAnchor = { trigger: HTMLElement; x: number; y: number };

/** A fixed menu belongs to its source row, even when other panels scroll. */
export function mountContextMenu(menu: HTMLElement, anchor: MenuAnchor, close: () => void) {
  const origin = anchor.trigger.getBoundingClientRect();
  const edge = 8;
  const fit = (position: number, available: number, size: number) =>
    Math.max(edge, Math.min(position, available - size - edge)) + "px";
  menu.style.left = fit(anchor.x, window.innerWidth, menu.offsetWidth);
  menu.style.top = fit(anchor.y, window.innerHeight, menu.offsetHeight);

  function outside(event: PointerEvent) {
    if (!(event.target instanceof Node && menu.contains(event.target))) close();
  }
  function moved(event: Event) {
    if (event.type === "scroll" && anchor.trigger.isConnected) {
      if (event.target instanceof Node && !event.target.contains(anchor.trigger)) return;
      // The browser may deliver a scroll from before the menu opened.
      // Dismiss only if its row has actually moved since then.
      const current = anchor.trigger.getBoundingClientRect();
      if (current.left === origin.left && current.top === origin.top) return;
    }
    if (menu.contains(document.activeElement)) anchor.trigger.focus({preventScroll: true});
    close();
  }
  window.addEventListener("pointerdown", outside, true);
  window.addEventListener("scroll", moved, true);
  window.addEventListener("resize", moved);
  return () => {
    window.removeEventListener("pointerdown", outside, true);
    window.removeEventListener("scroll", moved, true);
    window.removeEventListener("resize", moved);
  };
}
