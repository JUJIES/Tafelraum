import { CaptureUpdateAction, newElementWith } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { Blend, Check, Eye, EyeOff, GripVertical, Square, SquareSlash } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import { t } from "../i18n";
import { acceptCanvasDragEvent, listenCanvasDrag } from "./canvas-drag-events";
import type { ShapeFormattingContext } from "./canvas-formatting-context";
import type { ShapeFillMode } from "./canvas-port";
import { isBasicShapeElement, shapeBackgroundColor, shapeColorOptions } from "./shape-colors";
import { clampShapeToolbarPosition, shapeToolbarDockAt, shapeToolbarDockPosition, shapeToolbarHorizontalSize, shapeToolbarSideSize, type ShapeToolbarDock } from "./shape-toolbar-docking";

type ShapeFormattingToolbarProps = {
  api: ExcalidrawImperativeAPI | null;
  rootRef: RefObject<HTMLDivElement | null>;
  context: ShapeFormattingContext | null;
  onShapeColorChange(color: string): void;
  onShapeFillChange(fillMode: ShapeFillMode): void;
  onToggleCover(elementId: string): void;
};

export function ShapeFormattingToolbar({
  api, rootRef, context, onShapeColorChange, onShapeFillChange, onToggleCover,
}: ShapeFormattingToolbarProps) {
  const [shapeToolbarPosition, setShapeToolbarPosition] = useState<{ x: number; y: number } | null>(null);
  const [shapeToolbarDock, setShapeToolbarDock] = useState<ShapeToolbarDock | null>(null);
  const [shapeToolbarDockPreview, setShapeToolbarDockPreview] = useState<ShapeToolbarDock | null>(null);
  const [shapeToolbarFloatingCompact, setShapeToolbarFloatingCompact] = useState(false);
  const [shapeToolbarDragging, setShapeToolbarDragging] = useState(false);
  const [shapeToolbarViewport, setShapeToolbarViewport] = useState({ width: 0, height: 0 });
  const shapeToolbarDrag = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    x: number;
    y: number;
    compact: boolean;
    moved: boolean;
    candidate: ShapeToolbarDock | null;
    previous: { position: typeof shapeToolbarPosition; dock: ShapeToolbarDock | null; compact: boolean };
  } | null>(null);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const measure = () => {
      const { width, height } = root.getBoundingClientRect();
      setShapeToolbarViewport(previous => previous.width === width && previous.height === height ? previous : { width, height });
      setShapeToolbarPosition(previous => previous
        ? clampShapeToolbarPosition(previous, { width, height }, shapeToolbarFloatingCompact ? shapeToolbarSideSize : shapeToolbarHorizontalSize)
        : null);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    // ResizeObserver delivers the initial size too. Reading here forces layout on every lesson mount.
    return () => observer.disconnect();
  }, [rootRef, shapeToolbarFloatingCompact]);

  const startShapeToolbarDrag = useCallback((event: ReactPointerEvent<HTMLButtonElement>) => {
    const root = rootRef.current;
    const toolbar = event.currentTarget.closest<HTMLElement>(".context-formatting-toolbar.is-shape");
    if (!root || !toolbar || shapeToolbarDrag.current || event.button !== 0) return;
    const rootBounds = root.getBoundingClientRect();
    const bounds = toolbar.getBoundingClientRect();
    event.preventDefault();
    event.stopPropagation();
    shapeToolbarDrag.current = {
      pointerId: event.pointerId, startClientX: event.clientX, startClientY: event.clientY,
      x: bounds.left - rootBounds.left, y: bounds.top - rootBounds.top,
      compact: Boolean(shapeToolbarDock?.side === "left" || shapeToolbarDock?.side === "right" || shapeToolbarFloatingCompact),
      moved: false, candidate: null,
      previous: { position: shapeToolbarPosition, dock: shapeToolbarDock, compact: shapeToolbarFloatingCompact },
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }, [rootRef, shapeToolbarDock, shapeToolbarFloatingCompact, shapeToolbarPosition]);

  const continueShapeToolbarDrag = useCallback((event: PointerEvent) => {
    const drag = shapeToolbarDrag.current;
    const root = rootRef.current;
    if (!drag || !root || !acceptCanvasDragEvent(event, drag.pointerId)) return;
    const dx = event.clientX - drag.startClientX, dy = event.clientY - drag.startClientY;
    if (!drag.moved && Math.hypot(dx, dy) < 5) return;
    if (!drag.moved) {
      drag.moved = true;
      setShapeToolbarDragging(true);
      setShapeToolbarDock(null);
      setShapeToolbarFloatingCompact(drag.compact);
    }
    const rootBounds = root.getBoundingClientRect();
    const viewport = { width: rootBounds.width, height: rootBounds.height };
    const position = clampShapeToolbarPosition({ x: drag.x + dx, y: drag.y + dy }, viewport,
      drag.compact ? shapeToolbarSideSize : shapeToolbarHorizontalSize);
    drag.candidate = shapeToolbarDockAt({ x: event.clientX - rootBounds.left, y: event.clientY - rootBounds.top }, viewport, drag.candidate);
    setShapeToolbarPosition(position);
    setShapeToolbarDockPreview(previous => previous?.side === drag.candidate?.side && previous?.align === drag.candidate?.align ? previous : drag.candidate);
  }, [rootRef]);

  const finishShapeToolbarDrag = useCallback((event: PointerEvent | FocusEvent) => {
    const drag = shapeToolbarDrag.current;
    if (!drag || !acceptCanvasDragEvent(event, drag.pointerId)) return;
    shapeToolbarDrag.current = null;
    if (!drag.moved) return;
    setShapeToolbarDragging(false);
    setShapeToolbarDockPreview(null);
    if (event.type !== "pointerup") {
      setShapeToolbarDock(drag.previous.dock);
      setShapeToolbarPosition(drag.previous.position);
      setShapeToolbarFloatingCompact(drag.previous.compact);
    } else if (drag.candidate) {
      setShapeToolbarDock(drag.candidate);
      setShapeToolbarPosition(null);
      setShapeToolbarFloatingCompact(false);
    }
  }, []);

  useEffect(() => listenCanvasDrag(continueShapeToolbarDrag, finishShapeToolbarDrag, finishShapeToolbarDrag),
    [continueShapeToolbarDrag, finishShapeToolbarDrag]);

  function applyShapeFormatting(change: { color: string } | { fillMode: ShapeFillMode }) {
    if (!api || !context) return;
    const elements = api.getSceneElements();
    const shapeElement = elements.find(element => element.id === context.elementId && isBasicShapeElement(element));
    if (!shapeElement) return;

    const color = "color" in change ? change.color : context.color;
    const fillMode = "fillMode" in change ? change.fillMode : context.fillMode;
    const backgroundColor = shapeBackgroundColor(fillMode, color);
    if (shapeElement.strokeColor === color && shapeElement.backgroundColor === backgroundColor && shapeElement.fillStyle === "solid" && shapeElement.roughness === 0) return;
    const nextShapeElement = newElementWith(shapeElement, {
      backgroundColor,
      fillStyle: "solid",
      roughness: 0,
      strokeColor: color,
    });
    api.updateScene({
      elements: elements.map((element) => element.id === nextShapeElement.id ? nextShapeElement : element),
      appState: {
        currentItemBackgroundColor: backgroundColor,
        currentItemFillStyle: "solid",
        currentItemStrokeColor: color,
      },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
    onShapeColorChange(color);
    if ("fillMode" in change) onShapeFillChange(fillMode);
  }

  const shapeDockedPosition = shapeToolbarDock && shapeToolbarViewport.width > 0
    ? shapeToolbarDockPosition(shapeToolbarDock, shapeToolbarViewport) : null;
  const shapePreviewPosition = shapeToolbarDockPreview && shapeToolbarViewport.width > 0
    ? shapeToolbarDockPosition(shapeToolbarDockPreview, shapeToolbarViewport) : null;
  const shapeToolbarCompact = shapeToolbarFloatingCompact
    || shapeToolbarDock?.side === "left" || shapeToolbarDock?.side === "right";

  if (!context) return null;
  return (
    <>
      {shapePreviewPosition && shapeToolbarDockPreview && (
        <div
          className={`shape-toolbar-dock-preview${shapeToolbarDockPreview.side === "left" || shapeToolbarDockPreview.side === "right" ? " is-side" : ""}`}
          aria-hidden="true"
          style={{ left: shapePreviewPosition.x, top: shapePreviewPosition.y }}
        />
      )}
      <div
        className={`context-formatting-toolbar is-shape${shapeToolbarPosition || shapeDockedPosition ? " is-detached" : ` is-${context.placement}`}${shapeToolbarCompact ? " is-side-docked" : ""}${shapeToolbarDragging ? " is-dragging" : ""}`}
        role="toolbar"
        aria-label={t("Form formatieren")}
        style={{ left: shapeDockedPosition?.x ?? shapeToolbarPosition?.x ?? context.x,
          top: shapeDockedPosition?.y ?? shapeToolbarPosition?.y ?? context.y }}
        onPointerDown={(event) => {
          event.preventDefault();
          event.stopPropagation();
        }}
      >
        <button
          className="context-formatting-button text-toolbar-drag-handle shape-toolbar-drag-handle"
          type="button"
          aria-label={t("Formleiste verschieben")}
          title={t("Formleiste verschieben")}
          onPointerDown={startShapeToolbarDrag}
        >
          <GripVertical aria-hidden="true" strokeWidth={2}/>
        </button>
        <button
          className="context-formatting-button"
          type="button"
          aria-label={t("Form ohne Füllung")}
          aria-pressed={context.fillMode === "empty"}
          title={t("Ohne Füllung")}
          onClick={() => applyShapeFormatting({ fillMode: "empty" })}
        >
          <SquareSlash aria-hidden="true" strokeWidth={1.9}/>
        </button>
        <button
          className="context-formatting-button is-translucent"
          type="button"
          aria-label={t("Form transparent gefüllt")}
          aria-pressed={context.fillMode === "translucent"}
          title={t("Transparent")}
          onClick={() => applyShapeFormatting({ fillMode: "translucent" })}
        >
          <Blend aria-hidden="true" strokeWidth={1.9}/>
        </button>
        <button
          className="context-formatting-button is-solid"
          type="button"
          aria-label={t("Form deckend gefüllt")}
          aria-pressed={context.fillMode === "solid"}
          title={t("Deckend")}
          onClick={() => applyShapeFormatting({ fillMode: "solid" })}
        >
          <Square aria-hidden="true" strokeWidth={1.9}/>
        </button>
        <span className="context-formatting-divider" aria-hidden="true"/>
        <div className="shape-color-options" role="radiogroup" aria-label={t("Formfarbe")}>
          {shapeColorOptions.map((option) => {
            const isSelected = context.color.toLowerCase() === option.value.toLowerCase();
            return (
              <button
                className="tool-color-option"
                type="button"
                key={option.id}
                role="radio"
                aria-label={t("Formfarbe: {0}", t(option.label))}
                aria-checked={isSelected}
                title={t(option.label)}
                style={{ "--swatch-color": option.value } as CSSProperties}
                onClick={() => applyShapeFormatting({ color: option.value })}
              >
                {isSelected && <Check aria-hidden="true" strokeWidth={2.6}/>}
              </button>
            );
          })}
        </div>
        <span className="context-formatting-divider" aria-hidden="true"/>
        <button
          className="context-formatting-button"
          type="button"
          aria-label={context.hasCover ? t("Abdeckung entfernen") : t("Abdeckung hinzufügen")}
          aria-pressed={context.hasCover}
          title={context.hasCover ? t("Abdeckung entfernen") : t("Abdeckung hinzufügen")}
          onClick={() => onToggleCover(context.elementId)}
        >
          {context.hasCover ? <EyeOff aria-hidden="true" strokeWidth={1.9}/> : <Eye aria-hidden="true" strokeWidth={1.9}/>}
        </button>
      </div>
    </>
  );
}
