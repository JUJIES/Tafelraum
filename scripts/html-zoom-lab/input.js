// Fixed physical window coordinates, independent of the scene and DOM measurements.
async function inputProbe({ setDensity, api, board, el, move, command, wait, post, report, send }) {
  const tool = async (name) => {
    [...board.document.querySelectorAll("button")].find((e) => e.textContent === name).click();
    await wait(250);
  };
  const scene = () => api.getSceneElements();
  const sheet = () => scene().find((e) => e.id === el.id);
  const position = (item, dx = 0, dy = 0) => {
    const s = api.getAppState();
    return [
      (item.x + dx + s.scrollX) * s.zoom.value + s.offsetLeft,
      (item.y + dy + s.scrollY) * s.zoom.value + s.offsetTop,
    ];
  };
  let mode,
    path = [];
  for (const name of ["pointerdown", "pointermove", "pointerup", "pointercancel"]) {
    board.addEventListener(name, (e) => path.push([name, e.clientX, e.clientY]), true);
  }
  function check(name, actual, expected) {
    const error = Math.max(...actual.map((n, i) => Math.abs(n - expected[i])));
    post(JSON.stringify({ lab: "geometry", mode, name, actual, expected, error }));
    if (!Number.isFinite(error) || error > 0.5)
      throw Error(mode + " " + name + ": " + actual + " expected " + expected);
  }
  async function drag(x, y, u, v) {
    path = [];
    await command("drag " + [x, y, u, v].join(" "));
    await wait(250);
    const start = path.find((e) => e[0] === "pointerdown"),
      end = path.find((e) => e[0] === "pointerup");
    if (!start || !end) throw Error("Missing pointer events " + JSON.stringify(path));
    check("pointer endpoints", [start[1], start[2], end[1], end[2]], [x, y, u, v]);
    const deviation = Math.max(
      ...path.map(
        ([, a, b]) => Math.abs((a - x) * (v - y) - (b - y) * (u - x)) / Math.hypot(u - x, v - y),
      ),
    );
    check("pointer path", [deviation], [0]);
  }
  async function ink(x, y) {
    const before = scene().length;
    await drag(x, y, x + 180, y + 90);
    const stroke = scene().at(-1);
    if (scene().length !== before + 1 || stroke.type !== "freedraw")
      throw Error("Expected exactly one new stroke");
    const points = stroke.points.map((pt) => position(stroke, ...pt));
    const maxDeviation = Math.max(
      ...points.map(([a, b]) => Math.abs(a - x - 2 * (b - y)) / Math.sqrt(5)),
    );
    check("saved ink path", [maxDeviation], [0]);
    check(
      "stroke",
      [...position(stroke), ...position(stroke, ...stroke.points.at(-1))],
      [x, y, x + 180, y + 90],
    );
  }
  let markerBounds;
  for (mode of ["base", "mag", "reset"]) {
    await setDensity(mode === "mag");
    move(3, mode === "mag");
    await wait(550);
    report();
    await wait(180);
    if (mode !== "reset") await command("shot" + mode);
    check(
      "board viewport",
      [
        board.innerWidth,
        board.innerHeight,
        api.getAppState().width,
        api.getAppState().height,
        window.scrollX,
        window.scrollY,
      ],
      [1160, 840, 1160, 770, 0, 0],
    );
    check("material", position(sheet()), [30, 110]);
    await tool("Stift");
    await ink(410, 385);
    await tool("Hand");
    await drag(1130, 480, 1010, 420);
    check("pan", position(sheet()), [-90, 50]);
    await tool("Auswahl");
    api.updateScene({
      appState: {
        scrollX: 30 / 3 - el.x,
        scrollY: 40 / 3 - el.y,
        selectedElementIds: { [el.id]: true },
      },
    });
    await wait(250);
    await drag(180, 102, 270, 162);
    check(
      "moved sheet and ink",
      [...position(sheet()), ...position(scene().at(-1))],
      [120, 170, 500, 445],
    );
    await drag(270, 162, 180, 102);
    check(
      "restored sheet and ink",
      [...position(sheet()), ...position(scene().at(-1))],
      [30, 110, 410, 385],
    );
    await tool("Marker");
    const before = scene().length;
    await drag(760, 640, 940, 730);
    const marker = scene().at(-1);
    // Markers are closed ribbons. Compare their complete extent with the
    // unscaled run instead of treating the outline as a pen centreline.
    if (scene().length !== before + 1 || marker.customData?.role !== "marker-ribbon")
      throw Error("Missing marker");
    const bounds = [...position(marker), ...position(marker, marker.width, marker.height)];
    markerBounds ??= bounds;
    check("marker bounds", bounds, markerBounds);
    await tool("Hand");
  }
  await tool("Stift");
  await setDensity(true);
  for (const delay of [35, 80, 100, 150]) {
    mode = "ink-" + delay;
    move(1, false);
    await wait(300);
    move(3, true);
    await wait(delay);
    await ink(190, 300);
    await wait(250);
    check("sharp after stroke", [window.innerWidth, board.innerWidth], [580, 1160]);
  }

  send("state");
  await wait(200);
}
