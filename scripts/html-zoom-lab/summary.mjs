// Derive timing from the native sample clock, not the screenshot file time.
export function summarize(log) {
  let start,
    requested,
    capturing = false;
  const misalignedSamples = [],
    liveMs = [];
  let released, improved;
  const improvementMs = [],
    timings = { base: {}, prototype: {} },
    checks = [];
  for (const line of log.split("\n")) {
    const [type, time, action, direction] = line.split(" ");
    if (type === "startCapture") capturing = true;
    if (type === "stopCapture") capturing = false;
    if (!capturing || (type === "at" && action === "reset")) start = undefined;
    if (capturing && type === "at" && action === "endZoom" && direction === "in") {
      start = Number(time);
      requested = false;
      released = improved = false;
    }
    if (type === "at" && action === "mag" && start) {
      requested = true;
      misalignedSamples.push(0);
    }
    if (type === "at" && action === "ready") released = Number(time);
    // Calibrated against the two screenshots, in the four fixed scanlines.
    if (type === "line" && start && requested) {
      const ink = Number(action),
        soft = Number(direction);
      if (ink <= 780 || ink >= 950) misalignedSamples[misalignedSamples.length - 1]++;
      else if (soft < 330) {
        if (!improved) improvementMs.push(Number(time) - start);
        improved = true;
        // Allow one refresh for the temporary still to leave the screen.
        if (released && Number(time) >= released + 17) {
          liveMs.push(Number(time) - start);
          start = undefined;
        }
      }
    }
    if (!line.startsWith("{")) continue;
    const event = JSON.parse(line);
    if (event.lab === "state" || event.lab === "click") checks.push(event);
    if (event.lab !== "performance") continue;
    const group = event.enabled ? timings.prototype : timings.base;
    for (const [key, values] of Object.entries(event.samples)) (group[key] ??= []).push(...values);
  }
  for (const group of Object.values(timings)) {
    for (const [key, values] of Object.entries(group)) {
      values.sort((a, b) => a - b);
      const ms = (n) => Math.round(n * 10) / 10;
      group[key] = {
        frames: values.length,
        mean: ms(values.reduce((a, b) => a + b) / values.length),
        p95: ms(values[Math.ceil(values.length * 0.95) - 1]),
        max: ms(values.at(-1)),
        over33ms: values.filter((t) => t > 33).length,
      };
    }
  }
  return { improvementMs, liveMs, misalignedSamples, timings, checks };
}
