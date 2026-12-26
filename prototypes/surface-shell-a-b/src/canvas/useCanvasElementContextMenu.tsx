import { CaptureUpdateAction } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import {getImageCover,recallImageCover} from "./image-cover";
import { Copy, Trash2, Eye } from "lucide-react";
import { useCallback, useEffect, useState, type MouseEvent as ReactMouseEvent } from "react";
import { t } from "../i18n";
import { resolveContextMenuSelection } from "./canvas-context-menu-selection";
import type { CanvasTool } from "./canvas-port";
import { copyCanvasSelection } from "./copy-canvas-selection";
import { richTextImageSourceId } from "./rich-text-scene";

type CanvasElementContextMenu = {
  targetIds: ReadonlySet<string>;
  x: number;
  y: number;
};

export function useCanvasElementContextMenu(
  api: ExcalidrawImperativeAPI | null,
  lessonId: string,
  clearImageFocus: () => void,
  onToolChange: (tool: CanvasTool) => void,
  setCanvasActionError: (message: string) => void,
  deleteSelection: () => void,
  removeCovers: (ids:string[])=>void,
) {
  const [elementContextMenu, setElementContextMenu] = useState<CanvasElementContextMenu | null>(null);
  const closeElementContextMenu = useCallback(() => setElementContextMenu(null), []);
  const openElementContextMenu = useCallback((event: ReactMouseEvent<HTMLElement>, target: ExcalidrawElement) => {
    if (!api) return;
    const selection = resolveContextMenuSelection(target, api.getSceneElements(), api.getAppState());
    clearImageFocus();
    api.setActiveTool({ type: "selection" });
    api.updateScene({
      appState: {
        ...selection,
        editingTextElement: null,
        selectedLinearElement: null,
      },
      captureUpdate: CaptureUpdateAction.NEVER,
    });
    onToolChange("selection");
    setElementContextMenu({
      targetIds: new Set(Object.keys(selection.selectedElementIds)),
      x: Math.min(event.clientX, window.innerWidth - 194),
      y: Math.min(event.clientY, window.innerHeight - 126),
    });
  }, [api, clearImageFocus, onToolChange]);

  const handleProjectedMediaContextMenu = useCallback((event: ReactMouseEvent<HTMLElement>, elementId: string) => {
    if (!api) return;
    const target = api.getSceneElements().find((element) => element.id === elementId && !element.isDeleted);
    if (!target) return;
    event.preventDefault();
    event.stopPropagation();
    openElementContextMenu(event, target);
  }, [api, openElementContextMenu]);

  const menuTargetsAreCurrent = useCallback(() => {
    if (!api || !elementContextMenu) return false;
    const { selectedElementIds } = api.getAppState();
    const ids = Object.keys(selectedElementIds).filter(id => selectedElementIds[id]);
    const targets = elementContextMenu.targetIds;
    if (ids.length !== targets.size || !ids.every(id => targets.has(id))) return false;
    return api.getSceneElements().filter(element => targets.has(element.id)).length === targets.size;
  }, [api, elementContextMenu]);

  useEffect(() => {
    if (!api || !elementContextMenu) return;
    const closeIfSelectionChanged = () => {
      if (!menuTargetsAreCurrent()) setElementContextMenu(current => current === elementContextMenu ? null : current);
    };
    const unsubscribe = api.onChange(closeIfSelectionChanged);
    closeIfSelectionChanged();
    const closeOnPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Element && event.target.closest(".canvas-element-context-menu")) return;
      setElementContextMenu(null);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setElementContextMenu(null);
    };
    window.addEventListener("pointerdown", closeOnPointerDown);
    window.addEventListener("keydown", closeOnEscape, true);
    return () => {
      unsubscribe();
      window.removeEventListener("pointerdown", closeOnPointerDown);
      window.removeEventListener("keydown", closeOnEscape, true);
    };
  }, [api, elementContextMenu, menuTargetsAreCurrent]);

  const copySelectedCanvasElements = useCallback(async () => {
    if (!api) return;
    try {
      await copyCanvasSelection(api, lessonId);
    } catch (error: unknown) {
      console.error(t("Canvasobjekt konnte nicht kopiert werden."), error);
      setCanvasActionError("Kopieren nicht möglich");
    }
  }, [api, lessonId, setCanvasActionError]);

  useEffect(() => {
    const copyImages = (event: ClipboardEvent) => {
      if (!api || api.getAppState().editingTextElement) return;
      const target = event.target instanceof Element ? event.target : null;
      if (!target?.closest(".canvas-engine") || target.closest("input, textarea, [contenteditable='true']")) return;
      const selected = api.getAppState().selectedElementIds;
      if (!api.getSceneElements().some(element => selected[element.id] && element.type === "image" && !richTextImageSourceId(element))) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      closeElementContextMenu();
      void copySelectedCanvasElements();
    };
    window.addEventListener("copy", copyImages, true);
    return () => window.removeEventListener("copy", copyImages, true);
  }, [api, closeElementContextMenu, copySelectedCanvasElements]);

  const runMenuAction = (action: () => void) => {
    closeElementContextMenu();
    if (menuTargetsAreCurrent()) action();
  };
  const scene=elementContextMenu&&api?api.getSceneElements():[]
  const covers=new Set<string>()
  for(const el of scene){
    if(!elementContextMenu?.targetIds.has(el.id))continue
    if(el.customData?.freeFrame)continue
    if(el.customData?.role==='image-cover')covers.add(el.customData.imageId)
    else if(recallImageCover(el)||getImageCover(scene,el.id))covers.add(el.id)
  }
  const contextMenu = elementContextMenu && (
    <div
      className="archive-context-menu canvas-element-context-menu"
      role="menu"
      aria-label={elementContextMenu.targetIds.size === 1 ? t("Aktionen für Element") : t("Aktionen für {0} Elemente", elementContextMenu.targetIds.size)}
      style={covers.size?{left:Math.max(0,Math.min(elementContextMenu.x,window.innerWidth-242)),top:Math.max(0,Math.min(elementContextMenu.y,window.innerHeight-174)),width:234}:{left:elementContextMenu.x,top:elementContextMenu.y}}
    >
      <button type="button" role="menuitem" onClick={() => runMenuAction(copySelectedCanvasElements)}>
        <Copy aria-hidden="true" strokeWidth={1.8}/>
        <span>{t("Kopieren")}</span>
        <kbd>{navigator.userAgent.includes("Mac") ? "⌘C" : t("Strg+C")}</kbd>
      </button>
      {covers.size>0&&<button type="button" role="menuitem" onClick={()=>runMenuAction(()=>removeCovers([...covers]))}>
        <Eye aria-hidden="true"/><span>{covers.size===1?t("Abdeckung entfernen"):t("Abdeckungen entfernen")}</span>
      </button>}
      <button className="is-destructive" type="button" role="menuitem" onClick={() => runMenuAction(deleteSelection)}>
        <Trash2 aria-hidden="true" strokeWidth={1.8}/>
        <span>{covers.size?t("Auswahl löschen"):t("Löschen")}</span>
        <kbd>{navigator.userAgent.includes("Mac") ? "⌫" : t("Entf")}</kbd>
      </button>
    </div>
  );
  return { contextMenu, openElementContextMenu, closeElementContextMenu, handleProjectedMediaContextMenu };
}
