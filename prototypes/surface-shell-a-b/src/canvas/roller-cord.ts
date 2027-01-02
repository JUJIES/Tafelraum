import { wrapAngle } from "./roller-motion";

export function createCord(root: HTMLElement) {
  const threads = root.querySelectorAll("path");
  const knob = root.querySelector("button")!;
  const motionOff = matchMedia("(prefers-reduced-motion: reduce)");
  let angle = 0,
    speed = 0,
    stretch = 0,
    frame = 0,
    lift = 0,
    railSpeed = 0;
  let length = 36,
    axis = { x: 0, y: 1 },
    held = false,
    time = 0;

  function draw() {
    const tilt = angle + axis.x * lift * 0.075;
    const rise = axis.y * lift;
    const reach = length + stretch + rise;
    const x = reach * Math.sin(tilt),
      y = reach * Math.cos(tilt);
    const bow = Math.sqrt(Math.max(0, length * length - reach * reach)) * 0.62;
    const bend = Math.max(-2, Math.min(2, speed * 0.18)) + Math.sqrt(Math.max(0, -rise) * length) * 0.9;
    const path = "M0 0 Q" + (x * 0.5 - bend + bow * 0.86) + " " + (y * 0.5 + bow * 0.72) + " " + x + " " + y;
    for (const thread of threads) thread.setAttribute("d", path);
    const rotation = -0.48 * Math.sin(tilt) * Math.min(1, reach / 10);
    knob.style.transform = "translate(" + x + "px," + y + "px) rotate(" + rotation + "rad)";
  }
  function stop() {
    cancelAnimationFrame(frame);
    frame = angle = speed = stretch = lift = railSpeed = 0;
    draw();
  }
  function swing(now: number) {
    let dt = Math.min(0.05, Math.max(0, (now - time) / 1000));
    time = now;
    while (dt > 0) {
      const h = Math.min(dt, 1 / 120);
      speed -= h * (220 * Math.sin(angle) + 10.5 * speed);
      angle = wrapAngle(angle + speed * h);
      stretch *= Math.exp(-18 * h);
      railSpeed -= h * (440 * lift + 16 * railSpeed);
      lift += h * railSpeed;
      dt -= h;
    }
    if (
      motionOff.matches ||
      (Math.abs(angle) < 0.003 &&
        Math.abs(speed) < 0.05 &&
        Math.abs(stretch) < 0.05 &&
        Math.abs(lift) < 0.025 &&
        Math.abs(railSpeed) < 0.5)
    )
      return stop();
    draw();
    frame = requestAnimationFrame(swing);
  }
  function run() {
    if (frame || held) return;
    if (motionOff.matches) return stop();
    time = performance.now();
    frame = requestAnimationFrame(swing);
  }
  return {
    stop,
    update(next: typeof axis, size: number, displacement: number, pivotX: number) {
      length = size * 36;
      axis = next;
      if (!held && pivotX && !motionOff.matches) {
        angle = Math.max(-0.55, Math.min(0.55, angle - (pivotX * 0.32) / length));
        run();
      }
      if (!held && displacement && !motionOff.matches) {
        const limit = (4.5 + 2.5 * Math.abs(axis.x)) * size;
        lift = Math.max(-limit, Math.min(limit, lift - displacement * (0.14 + 0.1 * Math.abs(axis.x))));
        run();
      }
      draw();
    },
    grab() {
      held = true;
      cancelAnimationFrame(frame);
      angle = wrapAngle(angle + axis.x * lift * 0.075);
      stretch += axis.y * lift;
      frame = lift = railSpeed = speed = 0;
      return { x: (length + stretch) * Math.sin(angle), y: (length + stretch) * Math.cos(angle) };
    },
    pull(x: number, y: number, dt: number) {
      const distance = Math.hypot(x, y);
      const next = distance < 0.1 ? angle : Math.atan2(x, y);
      const instantaneous = Math.max(-9, Math.min(9, wrapAngle(next - angle) / dt)) * Math.min(1, distance / 15);
      speed = instantaneous + (speed - instantaneous) * Math.exp(-dt / 0.03);
      angle = next;
      stretch = Math.min(6, distance - length);
      draw();
    },
    release(delay: number) {
      held = false;
      speed *= Math.exp(-delay / 55);
      if (Math.cos(angle) < -0.999 && Math.abs(speed) < 0.8) speed = angle > 0 ? -1 : 1;
      run();
    },
  };
}
