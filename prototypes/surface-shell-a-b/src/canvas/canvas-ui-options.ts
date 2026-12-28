import type { ExcalidrawProps } from "@excalidraw/excalidraw/types";

// Excalidraw compares tools by reference. Keep the shared controls stable
// when only Tafelraum overlays or the Room viewport change.
export const canvasUIOptions = {
  // Both windows supply their own desktop controls.
  desktopControls: false,
  canvasActions: {
    changeViewBackgroundColor: false,
    clearCanvas: false,
    export: false,
    loadScene: false,
    saveAsImage: false,
    saveToActiveFile: false,
    toggleTheme: false,
  },
  tools: { image: false },
} as const satisfies ExcalidrawProps["UIOptions"];
