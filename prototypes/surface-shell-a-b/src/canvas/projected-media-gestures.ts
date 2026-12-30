export type CanvasZoomModifierState = {
  ctrlKey: boolean;
  metaKey: boolean;
};

export function hasCanvasZoomModifier(state: CanvasZoomModifierState) {
  return state.ctrlKey || state.metaKey;
}

export type ProjectedMediaWheelIntent = "pan" | "zoom";

export function getProjectedMediaWheelIntent(
  state: CanvasZoomModifierState & { projectedMediaTarget: boolean },
): ProjectedMediaWheelIntent | null {
  if (!state.projectedMediaTarget) return null;
  return hasCanvasZoomModifier(state) ? "zoom" : "pan";
}

// Excalidraw owns the interactive drawing layer and a separate display canvas.
export function interactiveCanvas(root: HTMLElement) {
  return root.querySelector<HTMLCanvasElement>("canvas.interactive");
}

export function dispatchPointerDownToCanvas(root: HTMLElement, event: PointerEvent) {
  const canvas = interactiveCanvas(root);
  if (!canvas) return false;
  canvas.dispatchEvent(new PointerEvent("pointerdown", {
    bubbles: true, cancelable: true, composed: true,
    clientX: event.clientX, clientY: event.clientY,
    pointerId: event.pointerId, pointerType: event.pointerType, isPrimary: event.isPrimary,
    button: event.button, buttons: event.buttons, pressure: event.pressure,
    altKey: event.altKey, ctrlKey: event.ctrlKey, metaKey: event.metaKey, shiftKey: event.shiftKey,
  }));
  return true;
}
