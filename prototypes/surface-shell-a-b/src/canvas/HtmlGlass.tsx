import { FrostedCover } from "./FrostedCover";
import type { ImageCoverRect } from "./image-cover";
import { getInteractiveHtmlAnnotationScrollTranslation, type InteractiveHtmlScrollOffset } from "./interactive-html-embed";

// Keep the iframe visible for backdrop sampling. Intercept pointer hits where
// clip-path used to hide it. Keyboard focus is handled by the input gate.
export function GlassInputMask({ rect }: { rect: ImageCoverRect }) {
  return <div aria-hidden="true" style={{
    position: "absolute", zIndex: 2, pointerEvents: "auto",
    left: rect.x * 100 + "%", top: rect.y * 100 + "%",
    width: rect.width * 100 + "%", height: rect.height * 100 + "%",
  }} />;
}

export function GlassNote({ note, anchor, scroll, contentZoom, pageScale, zoom }: {
  note: ImageCoverRect & { angle: number };
  anchor?: InteractiveHtmlScrollOffset;
  scroll: InteractiveHtmlScrollOffset;
  contentZoom: number;
  pageScale?: number;
  zoom: number;
}) {
  const offset = getInteractiveHtmlAnnotationScrollTranslation(anchor, scroll, contentZoom, pageScale);
  return <FrostedCover width={note.width * zoom} height={note.height * zoom} style={{
    zIndex: 4, left: (note.x + offset.x) * zoom, top: (note.y + offset.y) * zoom,
    transform: `translate(-50%, -50%) rotate(${note.angle}rad)`,
  }} />;
}
