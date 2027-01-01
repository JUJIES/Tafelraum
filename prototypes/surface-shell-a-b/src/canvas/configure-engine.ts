import "./engine-raster.css";
import { isWebKitCanvas } from "./webkit";
import { configureTafelraum, getFreeDrawCanvasPath } from "@excalidraw/excalidraw";
import { openingInkPath } from "./opening-ink";
import { loadOpeningImage } from "./opening-images";

// Each window has its own module graph. Only Excalidraw's remote lasers
// are unused. Local drawing and Tafelraum's Room pointer stay independent.
configureTafelraum({
  // Use the same canvas commands on commit and replay. WebKit rounds
  // a few edges differently if a restored D path goes through SVG.
  inkPath: element => openingInkPath(element, getFreeDrawCanvasPath),
  loadImage: loadOpeningImage,
  remoteLasers: false,
  smoothCappedShapes: true,
  // Only opt into the prototype in a development window or explicit lab build.
  directShapes: (import.meta.env.DEV || import.meta.env.VITE_TAFELRAUM_SHAPE_LAB === "1")
    && new URLSearchParams(globalThis.location?.search).get("shapes") === "direct",
  individualSelectionBorders: true,
  smallRasterReadback: globalThis.location?.pathname === "/room.html" && isWebKitCanvas(),
});
