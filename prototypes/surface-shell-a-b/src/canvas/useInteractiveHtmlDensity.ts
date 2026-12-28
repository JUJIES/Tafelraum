import { useLayoutEffect, useRef, type RefObject } from "react";

// Only a material that announced its redraw bridge gets an observer or messages.
// Keep the viewport, input coordinates and Room state independent of local zoom.
export function useInteractiveHtmlDensity(
  frame: RefObject<HTMLIFrameElement | null>, source: string | null, scale: number, covered: boolean,
) {
  const update = useRef<(scale: number, covered: boolean) => void>(() => {});
  useLayoutEffect(() => {
    const element = frame.current;
    if (!element || source === null) return;
    let visible = false, enlarged = false, current = 1;
    let timer: number | undefined;
    let observer: IntersectionObserver | undefined;
    function send(density: number) {
      if (density === current) return;
      current = density;
      element?.contentWindow?.postMessage({ type: "tafelraum:display-density", density }, "*");
    }
    function schedule() {
      window.clearTimeout(timer);
      if (!visible || document.hidden || !enlarged) send(1);
      else if (current === 1) timer = window.setTimeout(() => send(2), 100);
    }
    function ready(event: MessageEvent) {
      if (event.data?.type !== "tafelraum:density-ready" || event.source !== element?.contentWindow) return;
      current = 1;
      if (!observer) {
        // Edge contact counts as intersecting even with zero area. A positive
        // threshold also reports the first and last visible pixels on a pan.
        observer = new IntersectionObserver(entries => {
          const entry = entries[entries.length - 1];
          visible = entry.isIntersecting && entry.intersectionRatio > 0;
          schedule();
        }, { threshold: Number.EPSILON });
        observer.observe(element);
        document.addEventListener("visibilitychange", schedule);
      }
      schedule();
    }
    update.current = (factor, hidden) => {
      enlarged = !hidden && factor > 1;
      if (observer) schedule();
    };
    window.addEventListener("message", ready);
    return () => {
      window.clearTimeout(timer);
      observer?.disconnect();
      window.removeEventListener("message", ready);
      document.removeEventListener("visibilitychange", schedule);
      update.current = () => {};
    };
  }, [frame, source]);
  useLayoutEffect(() => update.current(scale, covered), [source, scale, covered]);
}
