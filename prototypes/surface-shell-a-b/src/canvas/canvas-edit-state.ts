import type { AppState } from "@excalidraw/excalidraw/types";

// A native eraser gesture has no newElement. The tool can stay selected between strokes.
export function hasActiveCanvasEdit(state: AppState) {
  return Boolean(state.newElement || state.editingTextElement || state.selectedElementsAreBeingDragged
    || state.isResizing || state.isRotating || (state.activeTool?.type === "eraser" && state.cursorButton === "down"));
}
