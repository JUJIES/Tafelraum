// Pointer events must reach the drag owner before the canvas. Only a window
// blur cancels the gesture, not a focus change between individual controls.
export function listenCanvasDrag(
  move: (event: PointerEvent) => void,
  finish: (event: PointerEvent) => void,
  cancel: (event: PointerEvent | FocusEvent) => void,
) {
  const controller = new AbortController();
  const { signal } = controller;
  const capture = { capture: true, signal };
  window.addEventListener("pointermove", move, capture);
  window.addEventListener("pointerup", finish, capture);
  window.addEventListener("pointercancel", cancel, capture);
  window.addEventListener("lostpointercapture", cancel, capture);
  window.addEventListener("blur", cancel, { signal });
  return () => controller.abort();
}

export function acceptCanvasDragEvent(event: PointerEvent | FocusEvent, pointerId: number) {
  if ("pointerId" in event) {
    if (event.pointerId !== pointerId) return false;
    event.preventDefault();
    event.stopPropagation();
  }
  return true;
}
