import { isWebKitCanvas } from "./webkit";
import { configureTafelraum } from "@excalidraw/excalidraw";
import { openingInkPath } from "./opening-ink";
import { loadOpeningImage } from "./opening-images";

// Each window has its own module graph. Only Excalidraw's remote lasers
// are unused. Local drawing and Tafelraum's Room pointer stay independent.
configureTafelraum({
  inkPath: openingInkPath,
  loadImage: loadOpeningImage,
  remoteLasers: false,
  individualSelectionBorders: true,
  smallRasterReadback: globalThis.location?.pathname === "/room.html" && isWebKitCanvas(),
});
