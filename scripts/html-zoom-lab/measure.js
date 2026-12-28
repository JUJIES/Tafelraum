(async () => {
  const post = (s) => window.webkit.messageHandlers.meter.postMessage(s),
    wait = (t) => new Promise((r) => setTimeout(r, t)),
    q = (s) => document.querySelector(s);
  try {
    const host = location.pathname === "/input-lab" ? q("iframe") : null;
    const params = new URLSearchParams(location.search);
    const steady = host && params.get("steady") === "true";
    const board = host?.contentWindow ?? window;
    while (!board.clipFixture?.port || board.clipFixture.api.getAppState().isLoading) await wait(60);
    const { api, port } = board.clipFixture;
    await port.placeInteractiveHtml(
      {
        id: "points",
        title: "Zoom",
        entry: "index.html",
        lessonId: "lesson-start",
        archiveMaterialPath: "material/interaktiv/points",
        defaultViewport: { width: 360, height: 320 },
      },
      { clientX: 480, clientY: 440 },
    );
    while (!board.document.querySelector("iframe[data-loaded]")) await wait(50);
    const el = api.getSceneElements().find((e) => e.customData?.interactiveHtmlId === "points");
    const frame = board.document.querySelector("iframe"),
      root = q("#root");
    board.addEventListener("message", (e) => {
      if (e.source === frame.contentWindow && e.data?.lab) post(JSON.stringify(e.data));
    });
    const zoom = (z) =>
      api.updateScene({
        appState: {
          zoom: { value: z },
          scrollX: 30 / z - el.x,
          scrollY: 40 / z - el.y,
          selectedElementIds: {},
        },
      });
    const send = (msg) => frame.contentWindow.postMessage(msg, "*");
    zoom(1);
    await wait(500);
    send("init");
    await wait(400);
    const report = () => {
      post(
        JSON.stringify({
          parent: innerWidth,
          scale: visualViewport.scale,
          frame: frame.getBoundingClientRect(),
          editor: api.getAppState().width,
        }),
      );
      send("state");
      post("tap");
    };
    const command = (name) =>
      new Promise((r) => {
        window.resumeMeasurement = r;
        post(name);
      });
    const next = () => new Promise((r) => requestAnimationFrame(r));
    const resize = (mode) => {
      if (host) host.style.transform = mode === "reset" ? "" : "scale(0.5)";
      else
        root.style.cssText =
          mode === "reset"
            ? ""
            : `position:fixed;left:0;top:0;width:1160px;height:840px;transform-origin:0 0;transform:scale(${1 / factor})`;
      post(mode);
    };
    // Drop the expensive native scale when zooming resumes. Repeated changes
    // cancel the pending switch. This experiment targets the 1x and 3x endpoints.
    let timer,
      active = false,
      pending = false,
      preparing = false;
    const pointers = new Set();
    function schedule() {
      clearTimeout(timer);
      if (!pending || pointers.size || preparing) return;
      timer = setTimeout(() => {
        preparing = true;
        post("prepare");
      }, 80);
    }
    function cancelSnapshot() {
      if (preparing) {
        preparing = false;
        post("reset");
      }
    }
    if (host) {
      // Never change the native scale in the middle of a board gesture.
      board.addEventListener(
        "pointerdown",
        (e) => {
          pointers.add(e.pointerId);
          clearTimeout(timer);
          cancelSnapshot();
        },
        true,
      );
      for (const type of ["pointerup", "pointercancel"]) {
        board.addEventListener(
          type,
          (e) => {
            pointers.delete(e.pointerId);
            schedule();
          },
          true,
        );
      }
    }
    window.commitScale = async () => {
      if (!preparing) return;
      preparing = pending = false;
      active = true;
      resize("mag");
      await next();
      await next();
      await next();
      if (active) post("ready");
    };
    // Control experiment. Switch only between benchmark blocks, outside
    // the measured interval, as if the board had started at this density.
    async function setDensity(enabled) {
      if (!steady || active === enabled) return;
      resize(enabled ? "mag" : "reset");
      active = enabled;
      await wait(450);
    }
    function move(z, enabled) {
      if (steady) {
        zoom(z);
        return;
      }
      cancelSnapshot();
      if (active) {
        resize("reset");
        active = false;
      }
      zoom(z);
      pending = enabled && z === 3;
      schedule();
    }
    const gesture = async (up, enabled) => {
      for (let i = 1; i <= 30; i++) {
        await next();
        move(up ? 1 + (2 * i) / 30 : 3 - (2 * i) / 30, enabled);
      }
      post("endZoom " + (up ? "in" : "out"));
    };
    if (host && params.get("gestures") === "true") {
      await inputProbe({ setDensity, api, board, el, move, command, wait, post, report, send });
      post("done");
      return;
    }
    await setDensity(true);
    if (steady) post("steady");
    await command("startCapture");
    for (let i = 0; i < 4; i++) {
      await gesture(true, true);
      await wait(600);
      report();
      await wait(150);
      await gesture(false, true);
      await wait(500);
      send("state");
    }
    await command("stopCapture");
    for (const mode of ["base", "mag"]) {
      await setDensity(mode === "mag");
      await gesture(true, mode === "mag");
      await wait(550);
      report();
      await command("shot" + mode);
      await gesture(false, mode === "mag");
      await wait(450);
    }
    // Keep capture and native image encoding out of timing runs.
    async function measure(enabled) {
      await setDensity(enabled);
      const samples = { zoom: [], settle: [], rest: [], out: [] };
      let phase = "zoom",
        last = await next(),
        handle;
      function tick(t) {
        samples[phase].push(t - last);
        last = t;
        handle = requestAnimationFrame(tick);
      }
      handle = requestAnimationFrame(tick);
      await gesture(true, enabled);
      phase = "settle";
      await wait(500);
      phase = "rest";
      await wait(1000);
      phase = "out";
      await gesture(false, enabled);
      await wait(400);
      cancelAnimationFrame(handle);
      post(JSON.stringify({ lab: "performance", enabled, samples }));
    }
    for (const enabled of [false, true, true, false, true, false, false, true]) await measure(enabled);
    post("done");
  } catch (e) {
    post("error " + e + " " + e.stack);
  }
})();
