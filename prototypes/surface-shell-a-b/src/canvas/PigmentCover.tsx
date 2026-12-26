import { useLayoutEffect, useRef } from "react";
import { paintPigment, releasePigment, pigmentDuration, type PigmentSource } from "./pigment-renderer";

// Rotate visible idle covers through a shared frame budget. Transitions
// bypass the queue so a reveal always follows the display clock.
type Paint = (now: number) => void;
const idle = new Set<Paint>();
let tick = 0;
let roundUp = false;
function animate(now: number) {
  // Alternate halves for odd counts too, so no cover receives two
  // consecutive slots followed by a long pause.
  roundUp = !roundUp;
  const count = Math.min(7, Math.floor((idle.size + Number(roundUp)) / 2));
  for (let i = 0; i < count; i++) {
    const paint = idle.values().next().value;
    if (!paint) break;
    idle.delete(paint);
    idle.add(paint);
    paint(now);
  }
  tick = idle.size ? requestAnimationFrame(animate) : 0;
}

export function PigmentCover({source, width, height, transition}: {
  source: PigmentSource; width: number; height: number; transition?: "cover" | "reveal";
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const current = useRef({source,width,height});
  current.current = {source,width,height};
  useLayoutEffect(() => {
    const canvas = ref.current!;
    const out = canvas.getContext("2d");
    if (!out) return;
    const start = performance.now();
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0, last = -Infinity;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        idle.add(draw);
        if (!tick) tick = requestAnimationFrame(animate);
      } else {
        idle.delete(draw);
      }
    });
    if (!transition) observer.observe(canvas);
    function draw(now: number) {
      const elapsed = now-start;
      const amount = transition ? Math.min(1,elapsed/pigmentDuration[transition]) : 0;
      const progress = transition === "cover" ? 1-amount : amount;
      const {width,height,source} = current.current;
      if (now-last >= (transition ? 0 : reduced.matches ? 240 : 30)) {
        const phase = reduced.matches ? 0 : .0009*(transition === "reveal"
          ? now-elapsed*amount*.5 : now);
        try {
          const ready = paintPigment(out!,width,height,source,progress,phase);
          canvas.parentElement?.classList.toggle("has-pigment", ready);
        } catch (error) {
          canvas.parentElement?.classList.remove("has-pigment");
          idle.delete(draw);
          console.warn("Pigment unavailable",error);
          return;
        }
        last=now;
      }
      if (transition && amount<1) frame=requestAnimationFrame(draw);
    }
    if (transition) draw(start);
    return () => {
      observer.disconnect();
      idle.delete(draw);
      cancelAnimationFrame(frame);
      releasePigment(canvas);
      canvas.parentElement?.classList.remove("has-pigment");
    };
  },[transition]);
  return <canvas className="pigment-cover" ref={ref}/>;
}
