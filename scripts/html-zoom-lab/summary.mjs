// Derive timing from the native sample clock, not the screenshot file time.
export function summarize(log) {
  let start,
    requested,
    capturing = false;
  const buffered = [];
  const misalignedSamples = [],
    liveMs = [];
  const steady = log.includes("\nsteady\n");
  let released, improved;
  // At constant density intermediate zoom steps can already look sharp.
  // Match the final line itself to avoid timing an earlier camera position.
  let arrival = [];
  function finishArrival() {
    const reference = arrival.at(-1);
    if (
      reference &&
      reference.ms >= 300 &&
      reference.soft < 330 &&
      reference.ink > 780 &&
      reference.ink < 950
    ) {
      let index = arrival.length - 1;
      while (
        index > 0 &&
        arrival[index - 1].ink === reference.ink &&
        arrival[index - 1].soft === reference.soft
      )
        index--;
      improvementMs.push(arrival[index].ms);
      liveMs.push(arrival[index].ms);
    }
    arrival = [];
  }
  const improvementMs = [],
    timings = { base: {}, prototype: {} },
    checks = [];
  for (const line of log.split("\n")) {
    const [type, time, action, direction] = line.split(" ");
    if (type === "buffered") buffered.push({ events: Number(time), delayMs: Number(action) });
    if (type === "startCapture") capturing = true;
    if (steady && type === "stopCapture") finishArrival();
    if (type === "stopCapture") capturing = false;
    if (!capturing || (type === "at" && action === "reset")) start = undefined;
    if (capturing && type === "at" && action === "endZoom" && direction === "in") {
      if (steady) finishArrival();
      start = Number(time);
      requested = steady;
      improved = false;
      released = false;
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
      if (steady) {
        const ms = Number(time) - start;
        if (ms >= 0 && ms <= 500) arrival.push({ ms, ink, soft });
      } else if (ink <= 780 || ink >= 950) {
        misalignedSamples[misalignedSamples.length - 1]++;
      } else if (soft < 330) {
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
    if (event.lab === "state" || event.lab === "click" || event.lab === "geometry") checks.push(event);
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
  return { improvementMs, liveMs, misalignedSamples, timings, checks, buffered };
}

// Physical footprint is sampled across the host and its WebKit helpers.
// CPU seconds per second are expressed as a percentage of one logical core.
export function summarizeLoad(log, room, settle = false, clips = false) {
  const stops = room ? { teacher: [], room: [] } : { teacher: [] };
  const phases = {};
  let current;
  for (const line of log.split("\n")) {
    if (line.startsWith("phase ")) {
      current = phases[line.slice(6)] = { samples: [] };
    } else if (line.startsWith("sample ") && current) {
      current.samples.push(line.split(" ").slice(1).map(Number));
    } else if (line.startsWith("{")) {
      const { phase, role, ...timing } = JSON.parse(line);
      if (timing.stop) {
        stops[role].push(timing);
        continue;
      }
      phases[phase][role] = timing;
    }
  }
  if (!log.includes("\ndone\n")) throw Error("Incomplete load measurement");
  const results = Object.fromEntries(
    ["idle", "motion", "settled"].map((name) => {
      const { samples, teacher, room: projection } = phases[name];
      if (!teacher?.frames || (room && !projection?.frames) || samples.length < 2)
        throw Error("Missing samples during " + name);
      const [start, , cpu] = samples[0],
        [end, lastMiB, total] = samples.at(-1);
      return [
        name,
        {
          teacher,
          room: projection,
          peakMiB: Math.max(...samples.map((s) => s[1])),
          lastMiB,
          cpuPercent: (100 * (total - cpu)) / (end - start),
        },
      ];
    }),
  );
  if (clips) {
    if (results.motion.teacher.cameras || results.motion.teacher.snapshots)
      throw Error("Teacher motion replaced the fixed clip");
    delete stops.teacher;
  }
  if (settle || clips) {
    for (const [role, samples] of Object.entries(stops)) {
      if (samples.length !== 4 || samples.some((s) => !(s.ms > 0 && s.max > 0 && s.hash)))
        throw Error("Missing sharp pass for " + role);
      if (
        samples[0].hash === samples[1].hash ||
        samples[0].hash !== samples[2].hash ||
        samples[1].hash !== samples[3].hash
      )
        throw Error("Unexpected settled bitmap for " + role + ". Inspect raw.log");
    }
    results.stops = stops;
  }
  return results;
}

// Compare each view to its own unscaled input. Room uses a fitted camera.
export function verifySelective(log, room, host = false) {
  const events = log
    .split("\n")
    .filter((l) => l.startsWith("visible "))
    .map((l) => JSON.parse(l.slice(8)));
  const reports = [];
  for (const role of room ? ["teacher", "room"] : ["teacher"]) {
    let baseline;
    for (const mode of host ? ["host-paint"] : ["base", "paint", "reset"]) {
      const samples = events.filter((e) => e.role === role && e.mode === mode);
      const timing = samples.find((e) => e.visible);
      const size = samples.find((e) => e.lab === "size");
      const button = samples.find((e) => e.target === "BUTTON");
      const start = samples.find((e) => e.lab === "pointerdown");
      const end = samples.find((e) => e.lab === "pointerup");
      if (
        timing?.visible !== 4 ||
        size?.w !== 360 ||
        size.h !== 320 ||
        size.scrollY !== 100 ||
        size.extent !== 750 ||
        size.wide ||
        size.bw !== 130 ||
        size.x !== 210 ||
        size.y !== 70 ||
        size.buffer !== (host || mode === "paint" ? 210 : 105) ||
        button?.x !== 270 ||
        button.y !== 105 ||
        !start ||
        !end
      )
        throw Error("Invalid selective input: " + role + " " + mode);
      if (host && (Math.abs(start.x - 15) > 1 || Math.abs(start.y - 14) > 1 ||
        Math.abs(end.x - 39) > 1 || Math.abs(end.y - 32) > 1))
        throw Error("Unexpected local drag coordinates: " + role);
      const state = JSON.stringify([timing.rect, size.value, start.x, start.y, end.x, end.y]);
      baseline ??= state;
      if (state !== baseline) throw Error("Selective geometry or form changed: " + role + " " + mode);
      reports.push({ ...timing, buffer: size.buffer, drag: [start.x, start.y, end.x, end.y] });
    }
  }
  return reports;
}

// A comparison is only meaningful when Room stays at its shipping density
// and both boards retain the same logical viewport and physical extent.
export function verifyTeacherTrial(log, teacherFactor) {
  const views = log.split("\n").filter(line => line.startsWith("viewport "))
    .map(line => JSON.parse(line.slice(9)));
  if (views.length !== 2) throw Error("Expected two teacher trial surfaces");
  for (const role of ["teacher", "room"]) {
    const view = views.find(item => item.role === role);
    const factor = role === "room" ? 2 : teacherFactor;
    const expected = [1160 / factor, 840 / factor, 1160, 840, 0, 0, 1160 / factor, 840 / factor];
    if (view?.factor !== factor || JSON.stringify(view.viewport) !== JSON.stringify(expected))
      throw Error("Unexpected teacher trial surface: " + role);
  }
  return views;
}

// Compare painted pixels with the unzoomed target. A zoomed descendant's
// DOMRect can use different units in WebKit. The green swatch in sheet.html
// spans (245, 110) to (335, 145) before the fixture scrolls down by 100.
export function verifyCanvasPaint({ data, width }, { role, mode, rect: [x, y, w, h] }) {
  for (const [u, v] of [[245, 10], [335, 10], [245, 45], [335, 45]]) {
    for (const delta of [3, -3]) {
      const px = Math.round(x + (u + (u === 245 ? delta : -delta)) * w / 360);
      const py = Math.round(y + (v + (v === 10 ? delta : -delta)) * h / 320);
      const i = 4 * (py * width + px);
      const green = data[i + 1] - data[i] > 60 && data[i + 2] - data[i] > 40;
      if (green !== (delta > 0)) throw Error(`Misaligned canvas paint in ${role} ${mode} at ${px},${py}`);
    }
  }
}
