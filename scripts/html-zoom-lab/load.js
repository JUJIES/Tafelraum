(async () => {
  const post = (s) => window.webkit.messageHandlers.meter.postMessage(s);
  const wait = (t) => new Promise((r) => setTimeout(r, t));
  const next = () => new Promise((r) => requestAnimationFrame(r));
  const params = new URLSearchParams(location.search);
  const nativeRoom = location.pathname === "/room.html";
  const roomURL = nativeRoom ? location.href : params.get("room");
  if (nativeRoom) while (!document.querySelector("iframe")) await wait(20);
  const teacher = params.get("teacher") === "1";
  const direct = teacher && factor === 1;
  const host = direct ? null : document.querySelector("iframe");
  if (!nativeRoom && host) {
    if (teacher) {
      host.style.width = host.style.height = "200%";
    }
    host.style.transform = "scale(" + 1 / factor + ")";
    host.src = roomURL || "/src/live/clip.browser.html?lesson=lesson-start";
  }
  const board = direct ? window : host.contentWindow;
  const channel = new BroadcastChannel("load-lab");
  const frames = () => [...board.document.querySelectorAll("iframe")];
  const geometry = () =>
    frames()
      .map((f) => {
        const { x, y, width, height } = f.getBoundingClientRect();
        return [x, y, width, height].map(Math.round);
      })
      .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let times = null,
    initial,
    previous;
  function tick(t) {
    if (times) times.push(t);
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
  let canvases = 0,
    cameras = 0,
    snapshots = 0;
  function phase(name) {
    if (name === "idle") {
      const doc = board.document;
      const create = doc.createElement;
      doc.createElement = function (tag, ...rest) {
        if (tag === "canvas") canvases++;
        return create.call(this, tag, ...rest);
      };
      const proto = board.BroadcastChannel.prototype;
      const send = proto.postMessage;
      proto.postMessage = function (data) {
        if (data?.type === "camera") cameras++;
        if (data?.type === "frame") snapshots++;
        return send.call(this, data);
      };
    }
    if (name === "idle") {
      if (nativeRoom && (innerWidth !== 580 || board.innerWidth !== 1160 || board.innerHeight !== 840))
        throw Error("Unexpected native Room viewport");
      if (teacher || nativeRoom) {
        const { x, y, width, height } = host?.getBoundingClientRect() ??
          { x: 0, y: 0, width: innerWidth, height: innerHeight };
        const viewport = [innerWidth, innerHeight, board.innerWidth, board.innerHeight, x, y, width, height];
        post("viewport " + JSON.stringify({ role: nativeRoom ? "room" : "teacher", factor, viewport }));
      }
      initial = geometry();
    }
    if (name === "end" && JSON.stringify(initial) !== JSON.stringify(geometry())) {
      post("error geometry " + JSON.stringify({ initial, end: geometry(), room: !!roomURL }));
      return;
    }
    if (times) {
      const dt = times
        .slice(1)
        .map((t, i) => t - times[i])
        .sort((a, b) => a - b);
      post(
        JSON.stringify({
          phase: previous,
          role: roomURL ? "room" : "teacher",
          frames: dt.length,
          canvases,
          cameras,
          snapshots,
          mean: (times.at(-1) - times[0]) / dt.length,
          p95: dt[Math.floor(dt.length * 0.95)],
          slow: dt.filter((x) => x > 25).length,
          max: dt.at(-1),
          geometry: geometry(),
        }),
      );
      if (!dt.length) post("error no frames");
    }
    canvases = cameras = snapshots = 0;
    previous = name;
    times = [];
  }
  // Observe the actual full-quality drawing pass. The renderer disables
  // smoothing for axis-aligned element rasters only on that pass.
  let probe;
  function observe() {
    const canvas = board.document.querySelector("canvas.excalidraw__canvas.static");
    const context = canvas.getContext("2d");
    const draw = context.drawImage;
    context.drawImage = function (...args) {
      if (probe && !this.imageSmoothingEnabled) probe.sharp = true;
      return draw.apply(this, args);
    };
    function frame() {
      if (probe) {
        const now = performance.timeOrigin + performance.now();
        const delay = now - probe.start;
        if (delay >= 0) {
          if (now - probe.last > 32)
            probe.gaps.push([Math.round(delay), Math.round(now - probe.last), canvases - probe.before]);
          probe.max = Math.max(probe.max, now - probe.last);
          probe.last = now;
          if (probe.sharp && !canvas.style.transform && !probe.ms) probe.ms = delay;
        }
      }
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }
  async function measureStop(start) {
    const sample = { start, last: start, gaps: [], before: canvases, max: 0, ms: 0, sharp: false };
    probe = sample;
    await wait(1000);
    probe = null;
    const canvas = board.document.querySelector("canvas.excalidraw__canvas.static");
    const pixels = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", pixels))).join("-");
    post(
      JSON.stringify({
        stop: true,
        role: roomURL ? "room" : "teacher",
        ms: sample.ms,
        max: sample.max,
        created: canvases - sample.before,
        gaps: sample.gaps,
        hash,
      }),
    );
    if (!sample.ms || canvas.style.transform) post("error missing sharp paint");
  }
  async function checkVisible(mode) {
    const role = roomURL ? "room" : "teacher";
    const host = mode.startsWith("host");
    const all = frames();
    if (host && all.length !== 9) throw Error("Expected nine mounted sheets in " + role);
    const list = all.filter((f) => {
      const r = f.getBoundingClientRect();
      return r.right > 0 && r.bottom > 0 && r.left < 1160 && r.top < 840;
    });
    const first = list[0],
      r = first.getBoundingClientRect();
    const send = (f, msg) => f.contentWindow.postMessage(msg, "*");
    const listen = (e) => {
      if (e.source === first.contentWindow && e.data?.lab)
        post("visible " + JSON.stringify({ role, mode, ...e.data }));
    };
    board.addEventListener("message", listen);
    const sizes = new Map();
    const record = (e) => {
      if (
        e.data?.lab === "size" &&
        e.data.mode === mode &&
        (host ? all : list).some((f) => f.contentWindow === e.source)
      )
        sizes.set(e.source, e.data.buffer);
    };
    board.addEventListener("message", record);

    post("measure " + role + " " + mode);
    const start = performance.now();
    const gaps = [];
    let last = start;
    for (const f of host ? all : list) send(f, { probe: mode, host });
    while (performance.now() - start < 550) {
      await next();
      gaps.push(performance.now() - last);
      last = performance.now();
    }
    board.removeEventListener("message", record);
    for (const f of host ? all : list) {
      const expected = (mode === "paint" || mode === "host-paint") && list.includes(f) ? 210 : 105;
      if (sizes.get(f.contentWindow) !== expected)
        throw Error(role + " " + mode + " expected " + expected + " buffers " + [...sizes.values()]);
    }
    if (mode === "host-reset") {
      board.removeEventListener("message", listen);
      return;
    }
    const x = r.left + (270 * r.width) / 360,
      y = r.top + (105 * r.height) / 320;
    post(
      "visible " +
        JSON.stringify({
          role,
          mode,
          visible: list.length,
          rect: [r.x, r.y, r.width, r.height],
          x,
          y,
          max: Math.max(...gaps),
          mean: (last - start) / gaps.length,
        }),
    );
    if (roomURL) await wait(600);
    await new Promise((resolve) => {
      window.captured = resolve;
      post(
        "check " +
          role +
          "-" +
          mode +
          " " +
          x +
          " " +
          y +
          " " +
          (r.left + (260 * r.width) / 360) +
          " " +
          (r.top + (24 * r.height) / 320),
      );
    });
    await wait(120);
    board.removeEventListener("message", listen);
  }
  try {
    if (roomURL) {
      channel.onmessage = ({ data }) => {
        if (data.probe) {
          checkVisible(data.probe)
            .then(() => channel.postMessage({ ack: data.probe }))
            .catch((e) => post("error " + e));
          return;
        }
        if (data.stop) {
          measureStop(data.stop)
            .then(() => channel.postMessage({ ack: "stop" }))
            .catch((e) => post("error " + e));
          return;
        }
        if (data.name) {
          if (data.name === "end" && data.settle) observe();
          phase(data.name);
          channel.postMessage({ ack: data.name });
        } else if (frames().length === data.count) channel.postMessage({ ack: "loaded" });
      };
      return;
    }
    const clips = params.get("clips") === "1";
    const detail = { id: "detail", number: 1, x: 60, y: -10, width: 360, height: 260 };
    const overview = { id: "overview", number: 2, x: 40, y: -30, width: 1140, height: 1010 };
    const side = Number(params.get("side")),
      live = params.get("live") === "1";
    while (!board.clipFixture?.port || board.clipFixture.api.getAppState().isLoading) await wait(60);
    const { api, port, room } = board.clipFixture;
    const control = params.get("control");
    const count = control === "drawing" ? 0 : side ** 2;
    const shapes = control === "html" ? 0 : side ** 2 * 125;
    const elements = board.labElements(
      Array.from({ length: shapes }, (_, i) => {
        const x = (i % 32) * side * 12,
          y = (Math.floor(i / 32) * 88) / side;
        const common = { x, y, seed: i + 1 };
        if (i % 5 === 0) return { ...common, type: "text", text: "A" + i, fontSize: 12 };
        if (i % 2)
          return {
            ...common,
            type: "line",
            points: [
              [0, 0],
              [12, 8],
              [23, 1],
            ],
          };
        return { ...common, type: "rectangle", width: 20, height: 12 };
      }),
    );
    api.updateScene({ elements });
    for (let i = 0; i < count; i++) {
      await port.placeInteractiveHtml(
        {
          id: "points",
          title: "Zoom",
          entry: "index.html",
          lessonId: "lesson-start",
          archiveMaterialPath: "material/interaktiv/points",
          defaultViewport: { width: 360, height: 320 },
        },
        { clientX: 240 + (i % side) * 380, clientY: 220 + Math.floor(i / side) * 340 },
      );
      await next();
    }
    post("elements " + api.getSceneElements().length + " frames " + frames().length);
    const base = 2 / side;
    const method = params.get("method");
    function camera(k, motion = false) {
      const next = {
        zoom: { value: base * (1 + 2 * k) },
        scrollX: -100 * k,
        scrollY: -80 * k,
      };
      if (motion && method !== "direct") board.labZoom(api, next);
      else if (motion) api.updateScene({ appState: next, captureUpdate: board.labNever });
      else api.updateScene({ appState: { ...next, selectedElementIds: {} } });
    }
    camera(0);
    while (board.document.querySelectorAll("iframe[data-loaded]").length !== count) await wait(60);
    let ack = "";
    channel.onmessage = (e) => (ack = e.data.ack);
    if (live) {
      board.open = (url) => {
        post(url);
        return { closed: false, focus() {}, close() {} };
      };
      if (clips) room.showClip(detail);
      else room.setCanvas();
      await room.start();
      while (ack !== "loaded") {
        channel.postMessage({ count });
        await wait(100);
      }
    }
    await wait(clips ? 3000 : 1200);
    if (
      innerWidth * factor !== 1160 ||
      api.getAppState().width !== 1160 ||
      api.getSceneElements().length !== count + shapes
    )
      throw Error("layout");
    post("layout " + innerWidth + " " + api.getAppState().width + " " + JSON.stringify(geometry()));
    post("ready");
    for (const name of ["idle", "motion", "settled", "end"]) {
      phase(name);
      post("phase " + name);
      if (live) {
        channel.postMessage({ name, settle: clips || params.get("settle") === "1" });
        while (ack !== name) await wait(5);
      }
      if (name === "motion") {
        const start = performance.now();
        while (performance.now() - start < 6000) {
          await next();
          const k = (1 - Math.cos(((performance.now() - start) * Math.PI) / 1000)) / 2;
          if (method === "wheel") {
            // Send real queued wheel commands about a fixed pivot. Use the
            // current camera as feedback because the editor normalizes zoom.
            const deltaY = (api.getAppState().zoom.value - base * (1 + 2 * k)) * 45;
            if (
              !api.applyWheel({
                clientX: 240,
                clientY: 220,
                deltaX: 0,
                deltaY,
                ctrlKey: true,
                metaKey: false,
                shiftKey: false,
              })
            )
              throw Error("wheel rejected");
          } else camera(k, true);
        }
        camera(0, true);
        await next();
      } else if (name !== "end") await wait(2000);
    }
    if (clips) {
      // Only Room changes scale. Compare its cold and repeated sharp paints.
      for (const clip of [overview, detail, overview, detail]) {
        ack = "";
        channel.postMessage({ stop: performance.timeOrigin + performance.now() });
        room.showClip(clip);
        while (ack !== "stop") await wait(5);
        await wait(150);
      }
    }
    if (params.get("settle") === "1") {
      observe();
      for (const k of [0.12, 0.04, 0.12, 0.04]) {
        const stop = performance.timeOrigin + performance.now();
        ack = "";
        if (live) channel.postMessage({ stop });
        camera(k, true);
        await measureStop(stop);
        if (live) while (ack !== "stop") await wait(5);
        await wait(150);
      }
    }
    if (params.get("selective") === "1") {
      const useHost = params.get("density") === "1";
      board.labZoom(api, { zoom: { value: useHost ? 1 : 2 }, scrollX: -45, scrollY: 30 });
      await wait(750);
      frames()[0].contentWindow.postMessage("init", "*");
      await wait(500);
      for (const mode of useHost ? ["host-paint", "host-reset"] : ["base", "paint", "reset"]) {
        board.labZoom(api, { zoom: { value: 1.75 }, scrollX: -45, scrollY: 30 });
        await wait(90);
        board.labZoom(api, { zoom: { value: mode === "host-reset" ? 1 : 2 }, scrollX: -45, scrollY: 30 });
        await wait(useHost ? 400 : 100);
        if (live) channel.postMessage({ probe: mode });
        await checkVisible(mode);
        if (live) while (ack !== mode) await wait(5);
      }
    }
    post("done");
  } catch (e) {
    post("error " + e + " " + e.stack);
  }
})();
