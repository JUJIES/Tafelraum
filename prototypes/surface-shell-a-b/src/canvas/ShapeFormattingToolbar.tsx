import { CaptureUpdateAction, newElementWith } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { Check, GripVertical } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import { ShapeStrokePicker } from "./ShapeStrokePicker";
import { ShapeFillButtons } from "./ShapeFillButtons";
import { t } from "../i18n";
import { acceptCanvasDragEvent, listenCanvasDrag } from "./canvas-drag-events";
import type { ShapeFormattingContext } from "./canvas-formatting-context";
import type { ShapeFillMode } from "./canvas-port";
import { isBasicShapeElement, shapeBackgroundColor, shapeBorderPatch, shapeColorOptions, shapeStrokeColor } from "./shape-colors";
import { clampShapeToolbarPosition, shapeToolbarDockAt, shapeToolbarDockPosition, shapeToolbarHorizontalSize, shapeToolbarSideSize, type ShapeToolbarDock } from "./shape-toolbar-docking";

type ShapeFormattingToolbarProps = {
  api: ExcalidrawImperativeAPI | null;
  rootRef: RefObject<HTMLDivElement | null>;
  context: ShapeFormattingContext | null;
  onShapeColorChange(color: string): void;
  onShapeFillChange(fillMode: ShapeFillMode): void;
  preferredStrokeWidth?: number;
  onShapeStrokeChange?(width: number | undefined): void;
};

export function ShapeFormattingToolbar({
  api, rootRef, context, onShapeColorChange, onShapeFillChange, preferredStrokeWidth, onShapeStrokeChange,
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

  // The attached toolbar already follows its shape. Only a dragged or
  // docked toolbar needs its own viewport across resizes and selections.
  const detached = Boolean(shapeToolbarPosition || shapeToolbarDock);
  useEffect(() => {
    const root = rootRef.current;
    if (!root || !detached) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setShapeToolbarViewport(previous => previous.width === width && previous.height === height ? previous : { width, height });
      setShapeToolbarPosition(previous => previous
        ? clampShapeToolbarPosition(previous, { width, height }, shapeToolbarFloatingCompact ? shapeToolbarSideSize : shapeToolbarHorizontalSize)
        : null);
    });
    observer.observe(root);
    return () => observer.disconnect();
  }, [detached, rootRef, shapeToolbarFloatingCompact]);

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
    const rootBounds = root.getBoundingClientRect();
    const viewport = { width: rootBounds.width, height: rootBounds.height };
    if (!drag.moved) {
      drag.moved = true;
      setShapeToolbarViewport(viewport);
      setShapeToolbarDragging(true);
      setShapeToolbarDock(null);
      setShapeToolbarFloatingCompact(drag.compact);
    }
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

  function applyShapeFormatting(change: { color: string } | { fillMode: ShapeFillMode } | { width: number | undefined }) {
    if (!api || !context) return;
    const elements = api.getSceneElementsIncludingDeleted();
    const shapeElement = elements.find(element => element.id === context.elementId && isBasicShapeElement(element));
    if (!shapeElement || shapeElement.isDeleted || shapeElement.locked) return;

    const color = "color" in change ? change.color : context.color;
    const fillMode = "fillMode" in change ? change.fillMode : context.fillMode;
    const hasBorder = context.fillMode === "solid" || context.strokeWidth === preferredStrokeWidth;
    const patch = "width" in change
      ? shapeBorderPatch(shapeElement, fillMode, change.width)
      : {
          backgroundColor: shapeBackgroundColor(fillMode, color),
          strokeColor: shapeStrokeColor(fillMode, color, hasBorder ? context.strokeWidth : undefined),
          fillStyle: "solid" as const,
          roughness: 0,
        };
    const nextShapeElement = newElementWith(shapeElement, patch);
    if (nextShapeElement === shapeElement) return;
    api.updateScene({
      elements: elements.map((element) => element.id === nextShapeElement.id ? nextShapeElement : element),
      appState: {
        currentItemBackgroundColor: nextShapeElement.backgroundColor,
        currentItemFillStyle: "solid",
        currentItemStrokeColor: nextShapeElement.strokeColor,
        currentItemStrokeWidth: nextShapeElement.strokeWidth,
      },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
    onShapeColorChange(color);
    if ("width" in change) onShapeStrokeChange?.(change.width);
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
        <ShapeFillButtons className="context-formatting-button" shape={context.shape} fillMode={context.fillMode}
          onSelect={fillMode => applyShapeFormatting({ fillMode })}/>
        <ShapeStrokePicker className="context-formatting-button" solid={context.fillMode === "solid"}
          width={context.strokeWidth} onSelect={width => applyShapeFormatting({ width })}/>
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
      </div>
    </>
  );
}
