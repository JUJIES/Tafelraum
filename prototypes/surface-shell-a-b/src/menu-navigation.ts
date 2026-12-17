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
