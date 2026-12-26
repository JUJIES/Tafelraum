import { useEffect, useRef } from "react";
import type { ToolbarPosition } from "./toolbar-docking";

// A single sibling of the scrolling strip keeps the hint outside its clip.
// The buttons expose the same information through aria-label and aria-keyshortcuts.
export function ToolbarTooltip({ dock }: { dock: ToolbarPosition }) {
  const hint = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const tip = hint.current!;
    const bar = tip.parentElement!;
    let timer: number | undefined;
    let target: HTMLButtonElement | null = null;
    function hide() {
      clearTimeout(timer);
      target = null;
      tip.hidden = true;
    }
    function show() {
      if (!target?.isConnected || bar.inert) return hide();
      const box = target.getBoundingClientRect();
      const edge = bar.getBoundingClientRect();
      tip.querySelector("span")!.textContent = target.dataset.hint || target.getAttribute("aria-label");
      const key = tip.querySelector("kbd")!;
      key.textContent = target.dataset.shortcut || target.getAttribute("aria-keyshortcuts");
      key.hidden = !key.textContent;
      tip.hidden = false;
      const { width, height } = tip.getBoundingClientRect();
      const x =
        dock === "left"
          ? edge.right + 8
          : dock === "right"
            ? edge.left - width - 8
            : box.left + (box.width - width) / 2;
      const y =
        dock === "top"
          ? edge.bottom + 8
          : dock === "bottom"
            ? edge.top - height - 8
            : box.top + (box.height - height) / 2;
      tip.style.left = Math.max(6, Math.min(x, innerWidth - width - 6)) + "px";
      tip.style.top = Math.max(6, Math.min(y, innerHeight - height - 6)) + "px";
    }
    function enter(event: Event) {
      if (event instanceof PointerEvent && (event.pointerType === "touch" || event.buttons)) return;
      const button = event.target instanceof Element ? event.target.closest("button") : null;
      if (button === target) return;
      hide();
      if (!button || !button.matches(".toolbar-items button, .toolbar > button")) return;
      if (event.type === "focusin" && !button.matches(":focus-visible")) return;
      target = button;
      timer = window.setTimeout(show, 400);
    }
    function leave(event: PointerEvent) {
      if (!(event.relatedTarget instanceof Node && target?.contains(event.relatedTarget))) hide();
    }
    const controller = new AbortController();
    const { signal } = controller;
    bar.addEventListener("pointerover", enter, { signal });
    bar.addEventListener("pointerout", leave, { signal });
    bar.addEventListener("focusin", enter, { signal });
    bar.addEventListener("focusout", hide, { signal });
    bar.addEventListener("scroll", hide, { capture: true, signal });
    window.addEventListener("pointerdown", hide, { capture: true, signal });
    window.addEventListener("keydown", hide, { capture: true, signal });
    window.addEventListener("resize", hide, { signal });
    window.addEventListener("blur", hide, { signal });
    return () => {
      controller.abort();
      hide();
    };
  }, [dock]);
  return (
    <div ref={hint} className="toolbar-tooltip" role="tooltip" hidden>
      <span />
      <kbd />
    </div>
  );
}
