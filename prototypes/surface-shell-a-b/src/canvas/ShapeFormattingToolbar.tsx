import { CaptureUpdateAction, newElementWith } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { GripVertical } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import { ShapeStyleControls } from "./ShapeStyleControls";
import { t } from "../i18n";
import { acceptCanvasDragEvent, listenCanvasDrag } from "./canvas-drag-events";
import type { ShapeFormattingContext } from "./canvas-formatting-context";
import type { ShapeBorder, ShapeFillMode } from "./canvas-port";
import { getShapeColor, isBasicShapeElement, shapeStylePatch, type ShapeStyleChange } from "./shape-colors";
import { clampShapeToolbarPosition, shapeToolbarDockAt, shapeToolbarDockPosition, shapeToolbarHorizontalSize, shapeToolbarSideSize, type ShapeToolbarDock } from "./shape-toolbar-docking";

type ShapeFormattingToolbarProps = {
  api: ExcalidrawImperativeAPI | null;
  rootRef: RefObject<HTMLDivElement | null>;
  context: ShapeFormattingContext | null;
  onShapeColorChange(color: string): void;
  onShapeFillChange(fillMode: ShapeFillMode): void;
  onShapeBorderChange?(border: ShapeBorder): void;
};

export function ShapeFormattingToolbar({
  api, rootRef, context, onShapeColorChange, onShapeFillChange, onShapeBorderChange,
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

  function applyShapeFormatting(change: ShapeStyleChange) {
    if (!api || !context) return;
    const elements = api.getSceneElementsIncludingDeleted();
    const shapeElement = elements.find(element => element.id === context.elementId && isBasicShapeElement(element));
    if (!shapeElement || shapeElement.isDeleted || shapeElement.locked) return;

    const patch = shapeStylePatch(shapeElement, change);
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
    onShapeColorChange(getShapeColor(nextShapeElement));
    if ("border" in change) onShapeBorderChange?.(change.border);
    if ("color" in change && context.fillMode === "empty") onShapeBorderChange?.({width: context.border.width});
    if ("fillMode" in change) onShapeFillChange(change.fillMode);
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
          style={{ left: shapePreviewPosition.x, top: shapePreviewPosition.y,
            ...(shapeToolbarDockPreview.side === "left" || shapeToolbarDockPreview.side === "right" ? shapeToolbarSideSize : shapeToolbarHorizontalSize) }}
        />
      )}
      <div
        className={`context-formatting-toolbar is-shape${shapeToolbarPosition || shapeDockedPosition ? " is-detached" : ` is-${context.placement}`}${shapeToolbarCompact ? " is-side-docked" : ""}${shapeToolbarDragging ? " is-dragging" : ""}`}
        role="toolbar"
        aria-label={t("Form formatieren")}
        style={{ ...(shapeToolbarCompact ? shapeToolbarSideSize : shapeToolbarHorizontalSize),
          left: shapeDockedPosition?.x ?? shapeToolbarPosition?.x ?? context.x,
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
        <ShapeStyleControls selection shape={context.shape} color={context.color} fillMode={context.fillMode}
          border={context.border} onChange={applyShapeFormatting}/>
      </div>
    </>
  );
}
