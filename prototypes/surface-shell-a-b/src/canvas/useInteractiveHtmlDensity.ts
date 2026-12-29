import { isWebKitCanvas } from "./webkit";
import { useLayoutEffect, useRef, type RefObject } from "react";

// Only materials with their own redraw bridge need a visibility observer.
// Keep the viewport, input coordinates and Room state independent of local zoom.
export function useInteractiveHtmlDensity(
  frame: RefObject<HTMLIFrameElement | null>, source: string | null, scale: number, covered: boolean,
  left: number, top: number,
) {
  const observerRef = useRef<IntersectionObserver | undefined>(undefined);
  const update = useRef<(scale: number, covered: boolean) => void>(() => {});
  useLayoutEffect(() => {
    const element = frame.current;
    if (!element || source === null) return;
    let visible = false, enlarged = false, current = 1;
    // WebKit can flatten an entire zoomed iframe when any field scrolls.
    // Send only threshold crossings, including for older, unmarked packages.
    const macScroll = isWebKitCanvas() && /Macintosh/.test(navigator.userAgent) && !navigator.maxTouchPoints;
    const syncScroll = () => element.contentWindow?.postMessage({
      type: "tafelraum:interactive-scroll-mode", enlarged,
    }, "*");
    if (macScroll) element.addEventListener("load", syncScroll);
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
        if (isWebKitCanvas()) observerRef.current = observer;
        observer.observe(element);
        document.addEventListener("visibilitychange", schedule);
      }
      schedule();
    }
    update.current = (factor, hidden) => {
      const wasEnlarged = enlarged;
      enlarged = !hidden && factor > 1;
      if (macScroll && wasEnlarged !== enlarged) syncScroll();
      if (observer) schedule();
    };
    window.addEventListener("message", ready);
    return () => {
      window.clearTimeout(timer);
      element.removeEventListener("load", syncScroll);
      observer?.disconnect();
      observerRef.current = undefined;
      window.removeEventListener("message", ready);
      document.removeEventListener("visibilitychange", schedule);
      update.current = () => {};
    };
  }, [frame, source]);
  useLayoutEffect(() => {
    // WebKit can miss a crossing when a zoomed frame starts exactly at
    // the viewport edge. Request a fresh intersection once the pan settles.
    const observer = observerRef.current;
    const element = frame.current;
    if (!observer || !element) return;
    const timer = window.setTimeout(() => {
      observer.unobserve(element);
      observer.observe(element);
    }, 100);
    return () => window.clearTimeout(timer);
  }, [frame, source, left, top, scale]);
  useLayoutEffect(() => update.current(scale, covered), [source, scale, covered]);
}
