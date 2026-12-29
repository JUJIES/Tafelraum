const wait = () => new Promise((resolve) => setTimeout(resolve, 50));
while (
  !window.clipFixture?.port ||
  window.clipFixture.api.getAppState().isLoading
)
  await wait();
const { api, port } = window.clipFixture;
const find = () =>
  api
    .getSceneElements()
    .find((e) => e.customData?.interactiveHtmlId === "starter-chart");
if (!find())
  await port.placeInteractiveHtml(
    {
      id: "starter-chart",
      title: "Wetter · Messwerte vergleichen",
      entry: "index.html",
      lessonId: "lesson-start",
      archiveMaterialPath: "material/interaktiv/starter-chart",
      defaultViewport: { width: 794, height: 1123 },
    },
    { clientX: 480, clientY: 440 },
  );
while (!document.querySelector("iframe[data-loaded]")) await wait();
const sheet = find();
api.updateScene({
  elements: api
    .getSceneElements()
    .map((el) =>
      el.id === sheet.id
        ? window.resizeSheet(el, { width: 794, height: 1123 })
        : el,
    ),
});
const ui = document.createElement("nav");
ui.style.cssText =
  "position:fixed;inset:0 0 auto;height:70px;z-index:5000;background:#173633;color:white;display:flex;align-items:center;gap:12px;padding:0 20px;font:15px system-ui;overflow:auto;white-space:nowrap";
ui.innerHTML =
  '<style>nav button{font:inherit;color:white;background:transparent;border:1px solid #6c9891;border-radius:8px;padding:8px 12px;cursor:pointer}nav button[aria-pressed=true]{color:#102f29;background:#92ebcb}</style><b>TAFELRAUM · Zoomlabor</b><button aria-pressed="false">Nur Diagramm</button><button aria-pressed="true">Ganzes Blatt</button><button>−</button><output></output><button>+</button><button>Zum Anfang</button><button>Hand</button><button>Auswahl</button><button>Stift</button>';
document.body.append(ui);
const [chart, all, minus, plus, home, ...tools] = ui.querySelectorAll("button");
function mode(chartOnly) {
  document
    .querySelector("iframe")
    .contentWindow.postMessage({ type: "lab-mode", chartOnly }, "*");
  chart.setAttribute("aria-pressed", chartOnly);
  all.setAttribute("aria-pressed", !chartOnly);
}
chart.onclick = () => mode(true);
all.onclick = () => mode(false);
minus.onclick = () => port.zoomOut();
plus.onclick = () => port.zoomIn();
for (const tool of tools)
  tool.onclick = () =>
    [...document.querySelectorAll("header button")]
      .find((b) => b.textContent === tool.textContent)
      .click();
function start() {
  const el = find(),
    s = api.getAppState(),
    z = Math.min(
      2,
      Math.max(1.25, Math.floor(((s.width - 48) / el.width) * 10) / 10),
    );
  api.updateScene({ appState: { selectedElementIds: {} } });
  window.labZoom(api, {
    zoom: { value: z },
    scrollX: s.width / (2 * z) - el.x - el.width / 2,
    scrollY: 14 / z - el.y,
  });
}
home.onclick = start;
api.onChange(
  (_, state) =>
    (ui.querySelector("output").value =
      Math.round(state.zoom.value * 100) + " %"),
);
start();
