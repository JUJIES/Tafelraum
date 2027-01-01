const raisedDrop = -4.5;
const lift = 6.55;
// SVG units in a 24×24 viewBox. Negative travel winds the fabric over
// the top of a fixed axle. Keep the leading bar clear of the wound fabric.
function rollerPose(y: number) {
  const radius = Math.sqrt(1.95 ** 2 - y * 0.7344);
  const drop = Math.max(4.75 + radius + 1.26, 14.75 + y) - 14.75;
  const wrap = 0.685 * Math.min(1, Math.max(0, -y / lift)) ** 0.8;
  return {
    sleeve: "scaleY(" + radius / 1.95 + ")",
    wrap: "scaleY(" + wrap + ")",
    sheet: "scaleY(" + (1 + drop / 9.75) + ")",
    bar: "translateY(" + drop + "px)",
  };
}

export function RollerGlyph({ raised }: { raised: boolean }) {
  const pose = rollerPose(raised ? raisedDrop : 0);
  return (
    <svg
      className="roller-gesture"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      data-raised={raised}
    >
      <defs>
        <linearGradient id="cover-highlight" x2="0" y2="1">
          <stop stopColor="white" stopOpacity="0" />
          <stop offset=".38" stopColor="white" stopOpacity=".24" />
          <stop offset=".7" stopColor="white" stopOpacity="0" />
          <stop offset="1" stopColor="black" stopOpacity=".14" />
        </linearGradient>
        <clipPath id="cover-cylinder">
          <rect x="3.1" y="2.8" width="17.8" height="3.9" rx=".95" />
        </clipPath>
      </defs>
      <path d="M1.9 4.75h20.2" />
      <g data-part="sheet" style={{ transformOrigin: "12px 5px", transform: pose.sheet }}>
        <rect x="4.25" y="5" width="15.5" height="9.75" stroke="none" fill="var(--cover-ink)" />
        <path d="M4.25 5v9.75M19.75 5v9.75" />
      </g>
      <g data-part="sleeve" style={{ transformOrigin: "12px 4.75px", transform: pose.sleeve }}>
        <g clipPath="url(#cover-cylinder)" stroke="none">
          <rect x="3.1" y="2.8" width="17.8" height="3.9" fill="#fffdf7" />
          <rect
            data-part="wrap"
            x="3.1"
            y="2.8"
            width="17.8"
            height="3.9"
            fill="var(--cover-ink)"
            style={{ transformOrigin: "12px 2.8px", transform: pose.wrap }}
          />
        </g>
        <rect x="3.1" y="2.8" width="17.8" height="3.9" rx=".95" strokeWidth="1.15" fill="url(#cover-highlight)" />
      </g>
      <g data-part="bar" style={{ transform: pose.bar }}>
        <path d="M3.25 14.75h17.5" />
        <path data-part="handle" style={{ transformOrigin: "12px 14.75px" }} d="M12 14.75v5.5m-1.6 0h3.2" />
      </g>
    </svg>
  );
}

// Share the toolbar's animation list so settle(), interruption and cleanup
// work exactly as for adjacent tools. No independent animation loop.
function rollGesture(icon: Element, press: boolean, list: Animation[]) {
  const raised = icon.getAttribute("data-raised") === "true";
  const rest = raised ? raisedDrop : 0;
  const direction = raised ? -1 : 1;
  const pull = press ? 2.1 * 0.58 : 2.1;
  const peak = rest - direction * (press ? (raised ? 5.5 : lift) : lift * 0.43);
  const travel = [
    [0, rest],
    [0.11, rest + direction * pull],
    [0.44, peak],
    [0.515, peak + direction * 0.28],
    [0.81, rest + direction * 0.73],
    [0.91, rest - direction * 0.16],
    [1, rest],
  ];
  const duration = 940;
  const frames = travel.map(([offset, y]) => ({ offset, pose: rollerPose(y) }));
  const animatePart = (part: string, keys: Keyframe[]) => {
    const node = icon.querySelector('[data-part="' + part + '"]')!;
    list.push(node.animate(keys, { duration }));
  };
  for (const part of ["sleeve", "wrap", "sheet", "bar"] as const) {
    animatePart(
      part,
      frames.map(({ offset, pose }) => ({ offset, transform: pose[part], easing: "ease-in-out" })),
    );
  }
  animatePart(
    "handle",
    [
      [0, 0],
      [0.21, -0.25],
      [0.5, 1],
      [0.7, -0.53],
      [0.85, 0.22],
      [1, 0],
    ].map(([offset, a]) => ({
      offset,
      transform: "rotate(" + a * 17 * (press ? 1 : 0.68) * direction + "deg)",
      easing: "ease-in-out",
    })),
  );
}

export function Wand() {
  return (
    <svg
      className="wand-gesture"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.55"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path
        className="arc"
        d="M8.2 4.1 Q15.5 5 19.2 11.6"
        opacity="0"
        pathLength="1"
        strokeDasharray="1"
        stroke="var(--success)"
      />
      <path
        className="stick"
        d="M3.3 18.7L13.8 8.2a1.52 1.52 0 0 1 2.15 2.15L5.45 20.85A1.52 1.52 0 0 1 3.3 18.7ZM12.4 9.6l2.15 2.15"
      />
      <path d="M17.3 5.2h3M18.8 3.7v3" />
      <path d="M5.25 7.25h3M6.75 5.75v3" />
      <path d="M15.25 17.25h3M16.75 15.75v3" />
      <path
        className="glint"
        fill="var(--success)"
        stroke="none"
        opacity="0"
        d="M21 7Q21.7 11.3 26 12Q21.7 12.7 21 17Q20.3 12.7 16 12Q20.3 11.3 21 7"
      />
    </svg>
  );
}

export function CenterGlyph() {
  return (
    <svg
      className="center-gesture"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="1.85" fill="currentColor" stroke="none" />
      <path d="M3 3l5 5M3.7 8H8V3.7" />
      <path d="M21 3l-5 5M20.3 8H16V3.7" />
      <path d="M21 21l-5-5M20.3 16H16v4.3" />
      <path d="M3 21l5-5M3.7 16H8v4.3" />
    </svg>
  );
}

export function ClipGlyph() {
  return (
    <svg
      className="clip-gesture camera"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M4.6 6.75h2.8l1.45-2.36A1.3 1.3 0 0 1 10 3.75h4a1.3 1.3 0 0 1 1.15.64l1.45 2.36h2.8A2.35 2.35 0 0 1 21.75 9.1v8.8a2.35 2.35 0 0 1-2.35 2.35H4.6a2.35 2.35 0 0 1-2.35-2.35V9.1A2.35 2.35 0 0 1 4.6 6.75Z" />
      <circle cx="12" cy="13" r="4.3" />
      <circle cx="12" cy="13" r="3" opacity="0" fill="var(--success)" stroke="none" />
      <path d="M17.9 9.4h.75" />
      <path d="M18 3.3v-2M20.6 4.2l1.5-1.6M21.8 6.2h2" opacity="0" stroke="var(--success)" />
    </svg>
  );
}
export function MaterialGlyph() {
  return (
    <svg
      className="material-gesture"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M4.75 10.6V4Q4.75 2.75 6 2.75H12.6L19.25 9.4V20Q19.25 21.25 18 21.25H13.1M12.75 3V8Q12.75 9.25 14 9.25H19" />
      <g>
        <circle cx="6.5" cy="17.5" r="5.4" fill="currentColor" stroke="none" />
        <path d="M3.9 17.5h5.2" stroke="var(--toolbar)" strokeWidth="1.35" />
        <path d="M6.5 14.9v5.2" stroke="var(--toolbar)" strokeWidth="1.35" />
      </g>
    </svg>
  );
}

export function PuzzleGlyph() {
  return (
    <svg
      className="puzzle-gesture"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M6.75 9.75v-3q0-1 1-1h3V5a2.25 2.25 0 0 1 4.5 0v.75h3q1 0 1 1v3H18a2.25 2.25 0 0 0 0 4.5h1.25v3q0 1-1 1h-3V19a2.25 2.25 0 0 1-4.5 0v-.75h-3q-1 0-1-1v-3H6a2.25 2.25 0 0 1 0-4.5Z" />
      <path
        d="M20 6.5h5q1 0 1 1v9q0 1-1 1h-5V13.4h-1.6a1.4 1.4 0 0 1 0-2.8H20Z"
        opacity="0"
        stroke="none"
        fill="var(--success)"
      />
    </svg>
  );
}

const gestures = [
  ".embedded-app-menu button",
  ".laser-tool-wrap button",
  ".live-clip-tool",
  "[data-action=fit]",
  ".lesson-notes-trigger",
  ".cover-tool",
  "[data-action=undo]",
  "[data-action=redo]",
  ".action-group > [data-action=material]",
];
export function installGestures(
  bar: HTMLElement,
  active: Map<HTMLElement, Animation[]>,
  settle: (target: HTMLElement) => void,
) {
  const buttons = Array.from(bar.querySelectorAll<HTMLButtonElement>(gestures.join(",")));
  const notes = bar.querySelector(".lesson-notes-trigger svg")!;
  const nib = notes.lastElementChild!;
  const trace = document.createElementNS("http://www.w3.org/2000/svg", "path");
  trace.setAttribute("d", "M8.5 15.5l1.5-2 1.5 2 2-2 1.5 1");
  trace.setAttribute("pathLength", "1");
  trace.setAttribute("stroke-dasharray", "1");
  trace.setAttribute("stroke-width", "1.35");
  trace.setAttribute("opacity", "0");
  notes.prepend(trace);
  const trails = new Map<Element, SVGPathElement>();
  for (const b of buttons) {
    if (!b.matches("[data-action=undo],[data-action=redo]")) continue;
    const body = b.querySelector("svg path:last-child")!;
    const trail = body.cloneNode() as SVGPathElement;
    trail.setAttribute("stroke", "var(--success)");
    trail.setAttribute("stroke-dasharray", ".32 1");
    trail.setAttribute("pathLength", "1");
    trail.setAttribute("opacity", "0");
    body.after(trail);
    trails.set(b, trail);
  }
  let pending = 0;
  function perform(b: HTMLElement, press: boolean) {
    if (b.matches(":disabled")) return;
    settle(b);
    const list = active.get(b) ?? [];
    if (list.some((a) => a.playState === "running") && (!press || !b.matches(".cover-tool"))) return;
    list.forEach((a) => a.cancel());
    list.length = 0;
    active.set(b, list);
    function animate(el: Element, frames: Keyframe[], ms: number, delay = 0) {
      list.push(el.animate(frames, { duration: ms, delay, easing: "ease-in-out", fill: "backwards" }));
    }
    // Individual parts share the same timeline and settle at their original coordinates.
    function cue(el: Element, steps: [number, string, number?][]) {
      const duration = 680;
      const end = steps.at(-1)![0];
      list.push(
        el.animate(
          steps.map(([t, transform, opacity = 1]) => ({
            offset: t / end,
            transform,
            opacity,
            easing: "cubic-bezier(.36,0,.24,1)",
          })),
          { duration: end * duration },
        ),
      );
    }
    const icon = b.firstElementChild!;
    const rest = "translate(0px,0px)";
    if (b.matches(".lesson-notes-trigger")) {
      const frames = [
        rest,
        "translate(-3.5px,3.5px)",
        "translate(-2px,1.5px)",
        "translate(-.5px,3.5px)",
        "translate(1.5px,1.5px)",
        "translate(3px,2.5px)",
        rest,
      ];
      const ms = press ? 600 : 550;
      animate(
        nib,
        frames.map((transform, i) => ({ transform, offset: [0, 0.21, 0.33, 0.45, 0.57, 0.69, 1][i] })),
        ms,
      );
      animate(
        trace,
        [
          { opacity: 0, strokeDashoffset: 1, offset: 0 },
          { opacity: 1, strokeDashoffset: 1, offset: 0.21 },
          { opacity: 1, strokeDashoffset: 0, offset: 0.69 },
          { opacity: 0, strokeDashoffset: 0 },
        ],
        ms,
      );
    } else if (b.matches(".laser-tool-wrap button")) {
      const [arc, stick, tip, left, right, glint] = Array.from(icon.children);
      cue(stick, [
        [0, "rotate(0deg)"],
        [0.3, "rotate(-29deg)"],
        [0.58, "rotate(14deg)"],
        [1, "rotate(0deg)"],
      ]);
      cue(left, [
        [0, rest],
        [0.3, "translate(-2px,2px)", 0.48],
        [0.82, rest],
      ]);
      cue(right, [
        [0, rest],
        [0.58, "translate(-1px,2px)", 0.55],
        [1, rest],
      ]);
      cue(tip, [
        [0, rest],
        [0.28, "translateY(-1px)", 0.1],
        [0.71, rest, 0.18],
        [1, rest],
      ]);
      list.push(
        arc.animate(
          [
            { opacity: 0, strokeDashoffset: 1 },
            { opacity: 0.8, strokeDashoffset: 0.84, offset: 0.16 },
            { opacity: 0.85, strokeDashoffset: 0, offset: 0.58 },
            { opacity: 0, strokeDashoffset: -1 },
          ],
          { duration: 355, delay: 186, fill: "backwards" },
        ),
      );
      cue(glint, [
        [0, rest, 0],
        [0.5, "translate(-1px,0)", 0],
        [0.64, "translate(1px,0)", 1],
        [0.95, "translate(2px,-3px)", 0],
      ]);
    } else if (b.matches(".cover-tool")) {
      rollGesture(icon, press, list);
    } else if (icon.matches(".camera")) {
      const [, lens, shutter, light, flash] = Array.from(icon.children);
      cue(lens, [
        [0, "scale(1)"],
        [0.24, "scale(1.09)"],
        [0.46, "scale(.74)"],
        [0.78, "scale(1)"],
      ]);
      cue(shutter, [
        [0, "scale(.15)", 0],
        [0.22, "scale(.15)", 0],
        [0.44, "scale(.79)", 0.92],
        [0.75, "scale(.16)", 0],
      ]);
      cue(light, [
        [0, rest],
        [0.41, rest, 0.23],
        [0.68, rest],
      ]);
      cue(flash, [
        [0, rest, 0],
        [0.35, "translate(-1px,1px)", 0],
        [0.49, rest, 1],
        [0.84, "translate(1.8px,-1.8px)", 0],
      ]);
    } else if (icon.matches(".center-gesture")) {
      const [point, ...arrows] = Array.from(icon.children);
      arrows.forEach((arrow, i) => {
        const x = [-1, 1, 1, -1][i],
          y = [-1, -1, 1, 1][i];
        cue(arrow, [
          [0, rest],
          [0.28, `translate(${x * 1.9}px,${y * 1.9}px)`],
          [0.58, `translate(${-0.9 * x}px,${-0.9 * y}px)`],
          [0.97, rest],
        ]);
      });
      cue(point, [
        [0, "scale(1)"],
        [0.32, "scale(.58)"],
        [0.62, "scale(1.1)"],
        [1, "scale(1)"],
      ]);
      animate(
        point,
        [{ fill: "currentColor" }, { fill: "var(--success)", offset: 0.52 }, { fill: "currentColor" }],
        460,
        200,
      );
    } else if (icon.matches(".puzzle-gesture")) {
      const [part, insert] = Array.from(icon.children);
      cue(part, [
        [0, rest],
        [0.33, "translateX(-3.5px)"],
        [0.54, "translateX(-3.5px)"],
        [0.66, "translateX(-4.3px)"],
        [1, rest],
      ]);
      cue(insert, [
        [0, "translateX(4px)", 0],
        [0.27, "translateX(1px)", 0.55],
        [0.54, "translateX(-3.5px)", 1],
        [0.66, "translateX(-4.3px)", 1],
        [1, rest, 0],
      ]);
    } else if (b.matches("[data-action=undo],[data-action=redo]")) {
      const dir = b.dataset.action === "undo" ? -1 : 1;
      const head = icon.firstElementChild!;
      animate(
        trails.get(b)!,
        [
          { opacity: 0, strokeDashoffset: -1 },
          { opacity: 1, strokeDashoffset: -0.65, offset: 0.3 },
          { opacity: 1, strokeDashoffset: 0, offset: 0.82 },
          { opacity: 0, strokeDashoffset: 0.32 },
        ],
        450,
      );
      animate(
        head,
        [
          { transform: rest },
          { transform: "translateX(" + dir * 1.9 + "px)", stroke: "var(--success)", offset: 0.54 },
          { transform: rest },
        ],
        305,
        245,
      );
    } else if (icon.matches(".material-gesture")) {
      const badge = icon.lastElementChild!;
      const [, horizontal, vertical] = Array.from(badge.children);
      cue(badge, [
        [0, rest],
        [0.22, "translateY(2px)", 0.46],
        [0.55, rest],
        [1, rest],
      ]);
      animate(
        badge,
        [{ color: "currentColor" }, { color: "var(--success)", offset: 0.55 }, { color: "currentColor" }],
        640,
      );
      cue(horizontal, [
        [0, "scaleX(1)"],
        [0.22, "scaleX(.62)"],
        [0.53, "scaleX(1.13)"],
        [0.77, "scaleX(1)"],
      ]);
      cue(vertical, [
        [0, "scaleY(1)"],
        [0.22, "scaleY(.62)"],
        [0.53, "scaleY(1.13)"],
        [0.77, "scaleY(1)"],
      ]);
    }
  }
  function enter(e: PointerEvent) {
    if (e.pointerType === "touch" || e.buttons) return;
    clearTimeout(pending);
    const button = e.currentTarget as HTMLElement;
    pending = window.setTimeout(() => perform(button, false), 145);
  }
  function leave() {
    clearTimeout(pending);
  }
  function click(e: Event) {
    leave();
    const button = e.currentTarget as HTMLElement;
    if (button.matches(".tool-button:not(.cover-tool)")) return;
    requestAnimationFrame(() => {
      if (trace.isConnected) perform(button, true);
    });
  }

  for (const b of buttons) {
    b.addEventListener("pointerenter", enter);
    b.addEventListener("pointerleave", leave);
    b.addEventListener("click", click);
  }
  return {
    activate: (button: HTMLButtonElement) => perform(button, false),
    dispose() {
      leave();
      active.forEach((list) => list.forEach((a) => a.cancel()));
      trails.forEach((trail) => trail.remove());
      trace.remove();
      for (const b of buttons) {
        b.removeEventListener("pointerenter", enter);
        b.removeEventListener("pointerleave", leave);
        b.removeEventListener("click", click);
      }
    },
  };
}
