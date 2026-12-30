// Four fingers tuck into the palm at slightly different heights. Keep the
// wrist anchored while the thumb folds across the knuckles.
function grip(amount: number) {
  const mix = (a: number, b: number) => a + (b - a) * amount;
  const fingers = [
    [7.4, 10],
    [4.5, 8.9],
    [2.65, 8.2],
    [4.55, 9.15],
  ];
  let outline = "M8.2 21.3 Q4.25 17 4.25 13.4";
  fingers.forEach(([a, b], i) => {
    const x = 4.25 + i * 3,
      y = mix(a, b);
    outline +=
      " V" +
      (y + 1.5) +
      " C" +
      x +
      " " +
      (y - 0.55) +
      " " +
      (x + 3) +
      " " +
      (y - 0.55) +
      " " +
      (x + 3) +
      " " +
      (y + 1.5);
    if (i < 3) outline += " V" + mix(11.6 - i * 0.65, 13.3 - i * 0.39);
  });
  outline +=
    " V" +
    mix(13.45, 12.7) +
    " Q" +
    mix(18.9, 13.5) +
    " " +
    mix(10, 11.3) +
    " " +
    mix(20.8, 11.8) +
    " " +
    mix(12, 13.2);
  outline += " Q" + mix(21.5, 11.1) + " " + mix(12.85, 14.4) + " " + mix(20.3, 12.75) + " " + mix(13.65, 15.2);
  outline += " Q" + mix(16.5, 17.4) + " " + mix(16.8, 14.1) + " 15 20.25 Q14.55 21.6 13 21.6 H9 Q8.45 21.6 8.2 21.3Z";
  return outline;
}

export function PrimaryArt({ tool, shape, color }: { tool: string; shape?: string; color?: string }) {
  const path =
    shape === "ellipse"
      ? "M12 2.75a9.25 9.25 0 1 1-.01 0Z"
      : shape === "diamond"
        ? "M10.24 2.5Q12 .75 13.76 2.5L21.5 10.24Q23.25 12 21.5 13.76L13.76 21.5Q12 23.25 10.24 21.5L2.5 13.76Q.75 12 2.5 10.24Z"
        : "M5.25 4.75H18.75Q21.25 4.75 21.25 7.25V16.75Q21.25 19.25 18.75 19.25H5.25Q2.75 19.25 2.75 16.75V7.25Q2.75 4.75 5.25 4.75Z";
  return (
    <svg
      className="primary-art"
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.55"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {tool === "hand" && <path d={grip(0)} />}
      {tool === "selection" && (
        <rect
          x="1"
          y="2"
          width="13"
          height="10"
          rx="1.6"
          stroke="var(--success)"
          strokeWidth="1.3"
          strokeDasharray="2.1 2.4"
          fill="var(--success)"
          fillOpacity=".10"
        />
      )}
      {tool === "pen" && (
        <path d="M-1 22L2 19L4 22L8 18L9 21L13 19" pathLength="1" strokeDasharray="1" stroke="var(--tool-color)" />
      )}
      {tool === "marker" && (
        <path
          d="M3 21H21"
          pathLength="1"
          strokeDasharray="1"
          stroke="var(--tool-color)"
          strokeWidth="4.3"
          strokeLinecap="butt"
        />
      )}
      {tool === "eraser" && <path d="M1 21H22" strokeWidth="2.2" stroke="var(--success)" />}
      {tool === "text" && (
        <>
          <path d="M0 2v20" stroke="var(--success)" strokeWidth="1.6" />
          {/* The Fluent pair trims the small A beside the large A. Mirror
              its left foot only while the small letter stands alone. */}
          <path d="M9.44 11.5l1.1 3.01a.75.75 0 0 0 1.42-.52l-1.3-3.48Z" fill="currentColor" stroke="none" opacity="0" />
        </>
      )}
      {tool === "shape" && (
        <>
          <path stroke={color} d={path} pathLength="1" strokeDasharray="1" />
          <path stroke={color} d={path} pathLength="1" strokeDasharray=".001 1.1" strokeWidth="3.3" />
        </>
      )}
    </svg>
  );
}

const ease = (t: number) => t * t * (3 - 2 * t);
export function primaryGestures(
  buttons: HTMLButtonElement[],
  playing: Map<HTMLElement, Animation[]>,
  settle: (target: HTMLElement) => void,
  activateAction: (b: HTMLButtonElement) => void,
) {
  const hand = buttons.find((b) => b.dataset.tool === "hand")!;
  const palm = hand.querySelector(".primary-art path")!;
  let frame = 0,
    pause = 0,
    curl = 0,
    closing = false,
    pointer: number | null = null;
  function bend(goal: number, duration: number, release = false) {
    clearTimeout(pause);
    cancelAnimationFrame(frame);
    closing = goal === 1;
    const from = curl,
      start = performance.now();
    function tick(now: number) {
      const t = Math.max(0, Math.min(1, (now - start) / duration));
      curl = from + (goal - from) * ease(t);
      palm.setAttribute("d", grip(curl));
      if (t < 1) frame = requestAnimationFrame(tick);
      else if (release) pause = window.setTimeout(() => bend(0, 260), 115);
    }
    frame = requestAnimationFrame(tick);
  }
  function down(e: PointerEvent) {
    if (!e.isPrimary || e.button !== 0 || hand.getAttribute("aria-pressed") !== "true") return;
    if (!(e.target instanceof Element && e.target.closest(".canvas-engine .excalidraw canvas"))) return;
    pointer = e.pointerId;
    bend(1, 148);
  }
  function up(e: Event) {
    if (pointer === null || (e instanceof PointerEvent && e.pointerId !== pointer)) return;
    pointer = null;
    bend(0, 185);
  }
  window.addEventListener("pointerdown", down, true);
  window.addEventListener("pointerup", up, true);
  window.addEventListener("pointercancel", up, true);
  window.addEventListener("blur", up);
  let switchTimer = 0;
  function activate(button: HTMLButtonElement) {
    clearTimeout(switchTimer);
    if (button !== hand && closing) {
      pointer = null;
      bend(0, 115);
    }
    // Ignore fleeting intermediate tools while the selection strip is travelling.
    switchTimer = window.setTimeout(() => {
      if (button.getAttribute("aria-pressed") !== "true") return;
      if (buttons.includes(button)) play(button);
      else activateAction(button);
    }, 90);
  }

  function play(b: HTMLButtonElement) {
    if (b.disabled) return;
    settle(b);
    if (b === hand) {
      if (pointer === null && !closing && curl < 0.04) bend(1, 235, true);
      return;
    }
    const old = playing.get(b);
    if (old?.some((a) => a.playState === "running")) return;
    const animations: Animation[] = [];
    playing.set(b, animations);
    const icon = b.firstElementChild!,
      art = b.querySelector(".primary-art")!,
      detail = art.firstElementChild!;
    const ms = b.dataset.tool === "text" ? 800 : 670;
    const run = (el: Element, frames: Keyframe[]) =>
      animations.push(el.animate(frames, { duration: ms, easing: "linear" }));
    const fade = (a: number, b: number) =>
      run(art, [{ opacity: 0 }, { opacity: 1, offset: a }, { opacity: 1, offset: b }, { opacity: 0 }]);
    function slide(steps: [number, number, number][], el = icon) {
      run(
        el,
        steps.map(([offset, x, y]) => ({
          offset,
          translate: x + "px " + y + "px",
          easing: "cubic-bezier(.36,0,.24,1)",
        })),
      );
    }
    switch (b.dataset.tool) {
      case "selection":
        slide([
          [0, 0, 0],
          [0.22, -4.5, -1],
          [0.6, 7, 9],
          [0.76, 7, 9],
          [1, 0, 0],
        ]);
        run(art, [
          { opacity: 0 },
          { opacity: 1, offset: 0.29 },
          { opacity: 1, offset: 0.6 },
          { opacity: 0, offset: 0.77 },
          { opacity: 0 },
        ]);
        run(detail, [
          { transform: "scale(0)", offset: 0 },
          { transform: "scale(0)", offset: 0.22, easing: "cubic-bezier(.36,0,.24,1)" },
          { transform: "scale(1)", offset: 0.6 },
          { transform: "scale(1)" },
        ]);
        break;
      case "pen": {
        const points = [
          [0, 2, 22],
          [0.18, -1, 22],
          [0.29, 2, 19],
          [0.38, 4, 22],
          [0.52, 8, 18],
          [0.6, 9, 21],
          [0.72, 13, 19],
          [1, 2, 22],
        ];
        run(
          icon,
          points.map(([offset, x, y]) => ({
            offset,
            translate: ((x - 2) * 22) / 24 + "px " + ((y - 22) * 22) / 24 + "px",
            easing: offset === 0 || offset === 0.72 ? "ease-in-out" : "linear",
          })),
        );
        fade(0.18, 0.73);
        run(detail, [
          { strokeDashoffset: 1 },
          { strokeDashoffset: 1, offset: 0.18 },
          { strokeDashoffset: 0, offset: 0.72 },
          { strokeDashoffset: 0 },
        ]);
        break;
      }
      case "marker":
        slide([
          [0, 0, 0],
          [0.21, -7, 0],
          [0.7, 9, 0],
          [1, 0, 0],
        ]);
        fade(0.22, 0.74);
        run(detail, [
          { strokeDashoffset: 1 },
          { strokeDashoffset: 1, offset: 0.21, easing: "cubic-bezier(.36,0,.24,1)" },
          { strokeDashoffset: 0, offset: 0.7 },
          { strokeDashoffset: 0 },
        ]);
        break;
      case "eraser":
        slide([
          [0, 0, 0],
          [0.21, 9, 0],
          [0.51, -1, 0],
          [0.58, 1, -1],
          [0.77, -9, 0],
          [1, 0, 0],
        ]);
        fade(0.2, 0.78);
        run(detail, [
          { transform: "scaleX(1)" },
          { transform: "scaleX(1)", offset: 0.21, easing: "cubic-bezier(.36,0,.24,1)" },
          { transform: "scaleX(.4)", offset: 0.51 },
          { transform: "scaleX(.4)", offset: 0.58, easing: "cubic-bezier(.36,0,.24,1)" },
          { transform: "scaleX(0)", offset: 0.77 },
          { transform: "scaleX(0)" },
        ]);
        break;
      case "text": {
        // The two Fluent A glyphs overlap horizontally. Cut through the
        // diagonal gap and move the caret on the very same keystroke.
        const first = "polygon(0 0,54% 0,54% 27%,40% 65%,0 65%)";
        const keys = [
          { offset: 0, clipPath: "none", x: 24 },
          { offset: .12, clipPath: first, x: 14.5 },
          { offset: .28, clipPath: "inset(0 100% 0 0)", x: 1.5 },
          { offset: .51, clipPath: first, x: 14.5 },
          { offset: .75, clipPath: "none", x: 24 },
          { offset: 1, clipPath: "none", x: 24 },
        ];
        const easing = "steps(1,end)";
        run(icon, keys.map(({ offset, clipPath }) => ({ offset, clipPath, easing })));
        run(detail, keys.map(({ offset, x, clipPath }) => ({
          offset, easing, transform: clipPath === first
            ? `translate(${x}px, .7px) scaleY(.65)` : `translateX(${x}px)`,
        })));
        run(art.lastElementChild!, keys.map(({ offset, clipPath }) => ({
          offset, easing, opacity: clipPath === first ? 1 : 0,
        })));
        fade(.08, .86);
        break;
      }
      case "shape":
        run(icon.querySelector(".fluent-shape-icon-outline")!, [
          { opacity: 1 },
          { opacity: 0.5, offset: 0.2 },
          { opacity: 0.5, offset: 0.72 },
          { opacity: 1, offset: 0.92 },
          { opacity: 1 },
        ]);
        fade(0.19, 0.75);
        run(art.lastElementChild!, [
          { strokeDashoffset: 0 },
          { strokeDashoffset: 0, offset: 0.16, easing: "ease-in-out" },
          { strokeDashoffset: -1, offset: 0.78 },
          { strokeDashoffset: -1, opacity: 0 },
        ]);
        run(detail, [
          { strokeDashoffset: 1 },
          { strokeDashoffset: 1, offset: 0.16, easing: "ease-in-out" },
          { strokeDashoffset: 0, offset: 0.78 },
          { strokeDashoffset: 0 },
        ]);
    }
  }
  let pending = 0;
  function enter(e: PointerEvent) {
    if (e.buttons || e.pointerType === "touch") return;
    const b = e.currentTarget as HTMLButtonElement;
    settle(b);
    clearTimeout(pending);
    pending = window.setTimeout(() => play(b), 145);
  }
  function leave() {
    clearTimeout(pending);
  }

  for (const b of buttons) {
    b.addEventListener("pointerenter", enter);
    b.addEventListener("pointerleave", leave);
  }
  return {
    activate,
    dispose() {
      clearTimeout(switchTimer);
      leave();
      clearTimeout(pause);
      cancelAnimationFrame(frame);
      palm.setAttribute("d", grip(0));
      playing.forEach((list) => list.forEach((a) => a.cancel()));
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", up, true);
      window.removeEventListener("blur", up);
      for (const b of buttons) {
        b.removeEventListener("pointerenter", enter);
        b.removeEventListener("pointerleave", leave);
      }
    },
  };
}
