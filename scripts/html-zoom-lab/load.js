(async () => {
  const post = (s) => window.webkit.messageHandlers.meter.postMessage(s);
  const wait = (t) => new Promise((r) => setTimeout(r, t));
  const next = () => new Promise((r) => requestAnimationFrame(r));
  const params = new URLSearchParams(location.search);
  const roomURL = params.get("room");
  const host = document.querySelector("iframe");
  host.style.transform = "scale(" + 1 / factor + ")";
  host.src = roomURL || "/src/live/clip.browser.html?lesson=lesson-start";
  const board = host.contentWindow;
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
    if (name === "idle") initial = geometry();
    if (name === "end" && JSON.stringify(initial) !== JSON.stringify(geometry())) {
      post("error geometry");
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
  try {
    if (roomURL) {
      channel.onmessage = ({ data }) => {
        if (data.name) {
          phase(data.name);
          channel.postMessage({ ack: data.name });
        } else if (frames().length === data.count) channel.postMessage({ ack: "loaded" });
      };
      return;
    }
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
      room.setCanvas();
      await room.start();
      while (ack !== "loaded") {
        channel.postMessage({ count });
        await wait(100);
      }
    }
    await wait(1200);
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
        channel.postMessage({ name });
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
    post("done");
  } catch (e) {
    post("error " + e + " " + e.stack);
  }
})();
