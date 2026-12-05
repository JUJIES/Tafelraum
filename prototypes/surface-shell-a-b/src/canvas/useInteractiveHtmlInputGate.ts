import { useCallback, useLayoutEffect, type RefObject } from "react";
import { constrainImageCoverRect, type ImageCoverRect } from "./image-cover";

// The iframe and the mask share the same rotation. Convert the mask to the
// iframe viewport before comparing it with local field bounds in the bridge.
export function useInteractiveHtmlInputGate(
  iframe: RefObject<HTMLIFrameElement | null>,
  enabled: boolean,
  bridge: boolean,
  mask: ImageCoverRect | null,
  width: number, height: number, titlebar: number, scale: number,
) {
  const rect = enabled && mask && scale > 0 ? constrainImageCoverRect(mask) : null;
  const left = rect ? rect.x * width / scale : null;
  const top = rect ? (rect.y * height - titlebar) / scale : null;
  const right = rect ? (rect.x + rect.width) * width / scale : null;
  const bottom = rect ? ((rect.y + rect.height) * height - titlebar) / scale : null;
  const sync = useCallback(() => {
    const frame = iframe.current;
    if (!frame) return;
    if (!enabled && document.activeElement === frame) {
      // WebKit may keep sending keys into an inert subframe after iframe.blur().
      const canvas = frame.closest<HTMLElement>(".canvas-engine, .live-view-canvas") ?? document.body;
      const temporary = !canvas.hasAttribute("tabindex");
      if (temporary) canvas.tabIndex = -1;
      try { canvas.focus({preventScroll:true}); }
      finally { if (temporary) canvas.removeAttribute("tabindex"); }
    }
    if (bridge) frame.contentWindow?.postMessage({
      type: "tafelraum:interactive-input-enabled", enabled,
      cover: left === null ? null : {left, top, right, bottom},
    }, "*");
  }, [iframe, enabled, bridge, left, top, right, bottom]);
  useLayoutEffect(sync, [sync]);
  return sync;
}
