import { useLayoutEffect, type RefObject } from "react";
import { primaryGestures } from "./PrimaryGestures";
import { installGestures } from "./ToolbarIcons";
import { toolbarScrollDistance } from "./toolbar-overflow";

export function useToolbarMotion(ref: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const bar = ref.current;
    if (!bar) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    let dispose = install(bar, reduce);
    const update = () => {
      dispose();
      dispose = install(bar, reduce);
    };
    reduce.addEventListener("change", update);
    return () => {
      reduce.removeEventListener("change", update);
      dispose();
    };
  }, [ref]);
}
// Only move the toolbar's own viewport. Keep manual paging when
// more tools fit. A smaller page may need to reveal the selection again.
function reveal(button: HTMLElement, restore?: number) {
  const items = button.closest<HTMLElement>(".toolbar-items")!;
  if (!items.closest("[data-pages]")) return;
  const vertical = ["left", "right"].includes(document.documentElement.dataset.toolbar!);
  const viewport = items.getBoundingClientRect(),
    box = button.getBoundingClientRect();
  const start = vertical ? box.top - viewport.top : box.left - viewport.left;
  const size = vertical ? box.height : box.width;
  const extent = vertical ? items.clientHeight : items.clientWidth;
  const offset = vertical ? items.scrollTop : items.scrollLeft;
  if (restore === undefined && start >= -1 && start + size <= extent + 1) return;
  const distance = toolbarScrollDistance(extent);
  const pos = restore ?? Math.floor((offset + start + size / 2) / distance) * distance;
  items.scrollTo({ top: vertical ? pos : 0, left: vertical ? 0 : pos, behavior: "instant" });
}
function install(bar: HTMLElement, reduce: MediaQueryList) {
  const icons = !reduce.matches;
  const items = bar.querySelector<HTMLElement>(".toolbar-items")!;
  const group = bar.querySelector<HTMLElement>(".tool-group")!;
  const tools = Array.from(group.querySelectorAll<HTMLButtonElement>("[data-tool]"));
  const modesWithPointer = Array.from(
    bar.querySelectorAll<HTMLButtonElement>(".toolbar-items .tool-button[aria-pressed]"),
  );

  const root = document.documentElement;

  const playing = new Map<HTMLElement, Animation[]>();
  function settle(target: HTMLElement) {
    for (const [button, animations] of playing) {
      if (button === target) continue;
      for (const a of animations) {
        if (a.playState !== "running" || a.playbackRate !== 1) continue;
        const t = Number(a.currentTime ?? 0),
          end = Number(a.effect?.getComputedTiming().endTime ?? 0);
        // Close the shortest way, without flashing the remainder of an old gesture.
        if (t < end / 2) a.updatePlaybackRate(-Math.max(1, t / 80));
        else a.updatePlaybackRate(Math.max(1, (end - t) / 80));
      }
    }
  }

  const actions = icons ? installGestures(bar, playing, settle) : undefined;
  const primary = actions ? primaryGestures(tools, playing, settle, actions.activate) : undefined;
  const strip = document.createElement("span");
  strip.className = "tool-indicator";
  strip.setAttribute("aria-hidden", "true");
  group.append(strip);
  let selected: HTMLButtonElement | undefined;
  let axis = "",
    center = 0;
  let previousPage: { button: HTMLElement; offset: number } | undefined;
  let travel: Animation | undefined;
  const vertical = () => ["left", "right"].includes(root.dataset.toolbar!);
  const move = (pos: number, stretch = 1) =>
    vertical()
      ? "translate3d(0," + pos + "px,0) scaleY(" + stretch + ")"
      : "translate3d(" + pos + "px,0,0) scaleX(" + stretch + ")";
  function place() {
    const target = modesWithPointer.find((b) => b.getAttribute("aria-pressed") === "true");
    strip.hidden = !target;
    if (!target) {
      selected = undefined;
      return;
    }
    const v = vertical(),
      side = root.dataset.toolbar!;
    if (target !== selected || side !== axis) {
      const restore = side === axis && previousPage?.button === target ? previousPage.offset : undefined;
      previousPage =
        selected && side === axis && target.matches("[data-held=true]")
          ? { button: selected, offset: v ? items.scrollTop : items.scrollLeft }
          : undefined;
      reveal(target, restore);
    }
    const box = target.getBoundingClientRect(),
      base = group.getBoundingClientRect();
    const next = (v ? box.top - base.top + box.height / 2 : box.left - base.left + box.width / 2) - 11;
    const activate = !!selected && target !== selected && side === axis && !reduce.matches;
    if (target === selected && side === axis && center === next) return;
    let start = center,
      stretch = 1;
    if (activate && travel?.playState === "running") {
      const a = strip.getBoundingClientRect(),
        g = group.getBoundingClientRect();
      stretch = (v ? a.height : a.width) / 22;
      start = (v ? a.y + a.height / 2 - g.y : a.x + a.width / 2 - g.x) - 11;
    }
    travel?.cancel();
    strip.style.transform = move(next);
    if (activate) {
      if (bar.hasAttribute("data-pages")) {
        const page = items.getBoundingClientRect();
        const first = v ? page.top - base.top : page.left - base.left;
        const last = first + (v ? page.height : page.width) - 22;
        start = Math.max(first, Math.min(last, start));
      }
      const d = next - start,
        mag = Math.min(3.2, Math.abs(d) / 77);
      const duration = 140 + Math.min(60, Math.abs(d) * 0.14);
      const over = Math.sign(d) * 1.1;
      travel = strip.animate(
        [
          { transform: move(start, stretch), offset: 0, easing: "cubic-bezier(.24,.35,.47,.74)" },
          { transform: move(start + d * 0.5, 1 + mag * 0.39), offset: 0.43, easing: "cubic-bezier(.31,.55,.61,1)" },
          { transform: move(next + over, 0.96), offset: 0.86, easing: "ease-out" },
          { transform: move(next) },
        ],
        { duration },
      );
      primary?.activate(target);
    }
    selected = target;
    center = next;
    axis = side;
  }
  const observer = new MutationObserver(place);
  observer.observe(bar.querySelector(".toolbar-items")!, {
    subtree: true,
    attributes: true,
    attributeFilter: ["aria-pressed"],
  });
  observer.observe(root, { attributes: true, attributeFilter: ["data-toolbar"] });
  let previousExtent = 0;
  const resize = new ResizeObserver(() => {
    const extent = vertical() ? items.clientHeight : items.clientWidth;
    // Growing cannot hide a visible tool. Scrolling back to an off-page
    // selection here would move a pressed command before pointerup.
    if (selected && extent < previousExtent) reveal(selected);
    previousExtent = extent;
    place();
  });
  resize.observe(group);
  resize.observe(items);
  place();

  return () => {
    primary?.dispose();
    actions?.dispose();
    observer.disconnect();
    resize.disconnect();
    strip.remove();
    travel?.cancel();
  };
}
