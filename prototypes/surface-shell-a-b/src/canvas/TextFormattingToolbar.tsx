import { FONT_FAMILY } from "@excalidraw/excalidraw";
import type { ExcalidrawTextElement } from "@excalidraw/excalidraw/element/types";
import { AlignCenter, AlignLeft, AlignRight, AlignVerticalJustifyCenter, AlignVerticalJustifyEnd, AlignVerticalJustifyStart, Check, GripVertical, Italic, List, Move, Strikethrough, Underline } from "lucide-react";
import { useCallback, useLayoutEffect, useRef, useState, type Dispatch, type PointerEvent as ReactPointerEvent, type RefObject, type SetStateAction } from "react";
import { t } from "../i18n";
import { acceptCanvasDragEvent, listenCanvasDrag } from "./canvas-drag-events";
import { contextFormattingToolbarHeight, contextFormattingToolbarViewportInset, textFormattingToolbarHeight, type TextFormattingContext } from "./canvas-formatting-context";
import { defaultTextSize } from "./canvas-initial-data";
import { foregroundColor } from "./canvas-scene-theme";
import type { TextFontOption, useCanvasTextFormatting } from "./useCanvasTextFormatting";

type TextSizePreset = {
  label: "XS" | "S" | "M" | "L" | "XL";
  value: number;
};

type TextColorOption = {
  label: string;
  value: string;
};

const textColorPaletteOuterHeight = 70;

const textSizePresets: readonly TextSizePreset[] = [
  { label: "XS", value: 14 },
  { label: "S", value: 20 },
  { label: "M", value: defaultTextSize },
  { label: "L", value: 36 },
  { label: "XL", value: 48 },
];
const textFontOptions: readonly TextFontOption[] = [
  { cssFamily: "Nunito", label: "Klar – Nunito", lineHeight: 1.35 as ExcalidrawTextElement["lineHeight"], value: FONT_FAMILY.Nunito },
  { cssFamily: "Excalifont", label: "Whiteboard – Excalifont", lineHeight: 1.25 as ExcalidrawTextElement["lineHeight"], value: FONT_FAMILY.Excalifont },
  { cssFamily: "Comic Shanns", label: "Kompakt – Comic Shanns", lineHeight: 1.25 as ExcalidrawTextElement["lineHeight"], value: FONT_FAMILY["Comic Shanns"] },
];
const textColorOptions: readonly TextColorOption[] = [
  { label: "Schwarz", value: "#111111" },
  { label: "Weiß", value: "#fffdf8" },
  { label: "Rot", value: "#a84f4b" },
  { label: "Grün", value: "#3f7461" },
  { label: "Gelb", value: "#9a7200" },
];

function clampTextToolbarPosition(position: { x: number; y: number }, root: HTMLElement, toolbar: HTMLElement) {
  const bounds = root.getBoundingClientRect();
  const inset = contextFormattingToolbarViewportInset;
  return {
    x: Math.max(inset, Math.min(bounds.width - toolbar.offsetWidth - inset, position.x)),
    y: Math.max(inset, Math.min(bounds.height - toolbar.offsetHeight - 84 - inset, position.y)),
  };
}

type ToolbarPosition = { x: number; y: number };
type Menu = "color" | "font" | "vertical";

type Props = {
  rootRef: RefObject<HTMLDivElement | null>;
  context: TextFormattingContext;
  placement: Pick<TextFormattingContext, "placement" | "x" | "y">;
  position: ToolbarPosition | null;
  onPositionChange: Dispatch<SetStateAction<ToolbarPosition | null>>;
  formatting: ReturnType<typeof useCanvasTextFormatting>;
  movingTextId: string | null;
  onMoveText(event: ReactPointerEvent<HTMLButtonElement>): boolean;
};

export function TextFormattingToolbar({
  rootRef, context: textFormattingContext, placement: textToolbarPlacement,
  position: textToolbarPosition, onPositionChange: setTextToolbarPosition,
  formatting, movingTextId, onMoveText,
}: Props) {
  const {
    keepTextEditorFocused, applyRichTextFormatting, setActiveTextSize, setActiveTextFont,
    setActiveTextAlign, setActiveTextVerticalAlign, setActiveTextColor, toggleActiveTextBullets,
  } = formatting;
  const [menu, setMenu] = useState<Menu | null>(null);
  const toggleMenu = (next: Menu) => {
    setMenu(current => current === next ? null : next);
    keepTextEditorFocused();
  };
  const textToolbarRef = useRef<HTMLDivElement>(null);
  const textToolbarDrag = useRef<{ pointerId: number; startX: number; startY: number; x: number; y: number; previous: ToolbarPosition | null } | null>(null);

  useLayoutEffect(() => {
    const root = rootRef.current;
    const toolbar = textToolbarRef.current;
    if (!root || !toolbar) return;
    const measure = () => setTextToolbarPosition(previous => {
      if (!previous) return null;
      const next = clampTextToolbarPosition(previous, root, toolbar);
      return next.x === previous.x && next.y === previous.y ? previous : next;
    });
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    observer.observe(toolbar);
    measure();
    return () => observer.disconnect();
  }, [rootRef, setTextToolbarPosition]);

  const startTextToolbarDrag = useCallback((event: ReactPointerEvent<HTMLButtonElement>) => {
    if (!rootRef.current || textToolbarDrag.current || event.button !== 0) return;
    const toolbar = textToolbarRef.current;
    const rootBounds = rootRef.current.getBoundingClientRect();
    const toolbarBounds = toolbar?.getBoundingClientRect();
    if (!toolbarBounds) return;
    event.preventDefault();
    event.stopPropagation();
    const x = textToolbarPosition?.x ?? toolbarBounds.left - rootBounds.left;
    const y = textToolbarPosition?.y ?? toolbarBounds.top - rootBounds.top;
    textToolbarDrag.current = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, x, y, previous: textToolbarPosition };
    event.currentTarget.setPointerCapture(event.pointerId);
    setTextToolbarPosition({ x, y });
  }, [rootRef, textToolbarPosition, setTextToolbarPosition]);

  useLayoutEffect(() => {
    const move = (event: PointerEvent) => {
      const drag = textToolbarDrag.current;
      const root = rootRef.current;
      const toolbar = textToolbarRef.current;
      if (!drag || !root || !toolbar || !acceptCanvasDragEvent(event, drag.pointerId)) return;
      setTextToolbarPosition(clampTextToolbarPosition({
        x: drag.x + event.clientX - drag.startX,
        y: drag.y + event.clientY - drag.startY,
      }, root, toolbar));
    };
    const finish = (event: PointerEvent) => {
      const drag = textToolbarDrag.current;
      if (!drag || !acceptCanvasDragEvent(event, drag.pointerId)) return;
      textToolbarDrag.current = null;
      keepTextEditorFocused();
    };
    const cancel = (event: PointerEvent | FocusEvent) => {
      const drag = textToolbarDrag.current;
      if (!drag || !acceptCanvasDragEvent(event, drag.pointerId)) return;
      textToolbarDrag.current = null;
      const root = rootRef.current;
      const toolbar = textToolbarRef.current;
      setTextToolbarPosition(drag.previous && root && toolbar
        ? clampTextToolbarPosition(drag.previous, root, toolbar) : drag.previous);
    };
    return listenCanvasDrag(move, finish, cancel);
  }, [rootRef, setTextToolbarPosition, keepTextEditorFocused]);

  return (
    <div
      className={`context-formatting-toolbar is-text is-expanded ${textToolbarPosition ? "is-detached" : `is-${textToolbarPlacement.placement}`}${
        menu === "color"
          && textToolbarPlacement.placement === "above"
          && textToolbarPlacement.y < contextFormattingToolbarHeight + textColorPaletteOuterHeight + contextFormattingToolbarViewportInset
          ? " color-palette-toward-text"
          : ""
      }${
        menu === "vertical" && textToolbarPlacement.placement === "above"
          && textToolbarPlacement.y < textFormattingToolbarHeight + 64 + contextFormattingToolbarViewportInset
          ? " vertical-palette-toward-text"
          : ""
      }`}
      ref={textToolbarRef}
      role="toolbar"
      aria-label={t("Textgestaltung")}
      style={{ left: textToolbarPosition ? textToolbarPosition.x : textToolbarPlacement.x, top: textToolbarPosition ? textToolbarPosition.y : textToolbarPlacement.y }}
      onPointerDown={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
    >
      <button
        className="context-formatting-button text-toolbar-drag-handle"
        type="button"
        aria-label={t("Formatleiste verschieben")}
        title={t("Formatleiste verschieben")}
        onPointerDown={startTextToolbarDrag}
      >
        <GripVertical aria-hidden="true" strokeWidth={2}/>
      </button>
      <div className="text-formatting-rows">
        <div className="text-formatting-row">
          {!textFormattingContext.containerId && (
            <>
              <button
                className={`context-formatting-button text-move-handle${movingTextId === textFormattingContext.elementId ? " is-dragging" : ""}`}
                type="button"
                aria-label={t("Text verschieben")}
                title={t("Text verschieben")}
                onPointerDown={event => {
                  if (onMoveText(event) && menu === "color") setMenu(null);
                }}
              >
                <Move aria-hidden="true" strokeWidth={2}/>
              </button>
              <span className="context-formatting-divider" aria-hidden="true"/>
            </>
          )}
          <div className="text-formatting-font-control">
            <button
              className="text-formatting-font-button"
              type="button"
              aria-label={t("Schriftart")}
              aria-expanded={menu === "font"}
              aria-haspopup="true"
              title={t("Schriftart")}
              style={{ fontFamily: textFontOptions.find(option => option.value === textFormattingContext.fontFamily)?.cssFamily }}
              onClick={() => toggleMenu("font")}
            >Aa</button>
            {menu === "font" && <div className="text-font-palette" role="group" aria-label={t("Schriftart auswählen")}>{textFontOptions.map((option) => (
              <button
                className="text-formatting-font-button"
                type="button"
                aria-label={t(option.label)}
                aria-pressed={textFormattingContext.fontFamily === option.value}
                title={t(option.label)}
                key={option.value}
                style={{ fontFamily: option.cssFamily }}
                onClick={() => { setActiveTextFont(option); setMenu(null); }}
              >
                Aa
              </button>
            ))}</div>}
          </div>
          <span className="context-formatting-divider" aria-hidden="true"/>
          <div className="text-formatting-size-group" role="group" aria-label={t("Textgröße")}>
            {textSizePresets.map((preset) => (
              <button
                className="text-formatting-size-button"
                type="button"
                aria-label={t("Textgröße {0}", t(preset.label))}
                aria-pressed={textFormattingContext.fontSize === preset.value}
                title={t("Textgröße {0}", t(preset.label))}
                key={preset.label}
                onClick={() => setActiveTextSize(preset.value)}
              >
                {t(preset.label)}
              </button>
            ))}
          </div>
          {textFormattingContext.containerId && <>
            <span className="context-formatting-divider" aria-hidden="true"/>
            <div className="text-vertical-control">
              <button
                className="context-formatting-button"
                type="button"
                aria-label={t("Textblock vertikal ausrichten")}
                aria-expanded={menu === "vertical"}
                aria-haspopup="true"
                title={t("Textblock vertikal ausrichten")}
                onClick={() => toggleMenu("vertical")}
              >
                {textFormattingContext.verticalAlign === "top" ? <AlignVerticalJustifyStart aria-hidden="true" strokeWidth={1.9}/>
                  : textFormattingContext.verticalAlign === "bottom" ? <AlignVerticalJustifyEnd aria-hidden="true" strokeWidth={1.9}/>
                    : <AlignVerticalJustifyCenter aria-hidden="true" strokeWidth={1.9}/>}
              </button>
              {menu === "vertical" && <div className="text-vertical-palette" role="group" aria-label={t("Textblock ausrichten")}>
                {([
                  { value: "top", label: t("Textblock oben"), Icon: AlignVerticalJustifyStart },
                  { value: "middle", label: t("Textblock mittig"), Icon: AlignVerticalJustifyCenter },
                  { value: "bottom", label: t("Textblock unten"), Icon: AlignVerticalJustifyEnd },
                ] as const).map(({ value, label, Icon }) => <button
                  className="context-formatting-button"
                  type="button"
                  key={value}
                  aria-label={t(label)}
                  aria-pressed={textFormattingContext.verticalAlign === value}
                  title={t(label)}
                  onClick={() => { setMenu(null); setActiveTextVerticalAlign(value); }}
                ><Icon aria-hidden="true" strokeWidth={1.9}/></button>)}
              </div>}
            </div>
          </>}
        </div>
        <div className="text-formatting-row">
          <span className="context-formatting-divider" aria-hidden="true"/>
          <button
            className="context-formatting-button"
            type="button"
            aria-label={t("Linksbündig")}
            aria-pressed={textFormattingContext.textAlign === "left"}
            title={textFormattingContext.hasTextSelection ? t("Markierte Absätze linksbündig") : t("Ganze Textbox linksbündig")}
            onClick={() => setActiveTextAlign("left")}
          >
            <AlignLeft aria-hidden="true" strokeWidth={1.9}/>
          </button>
          <button
            className="context-formatting-button"
            type="button"
            aria-label={t("Zentriert")}
            aria-pressed={textFormattingContext.textAlign === "center"}
            title={textFormattingContext.hasTextSelection ? t("Markierte Absätze zentrieren") : t("Ganze Textbox zentrieren")}
            onClick={() => setActiveTextAlign("center")}
          >
            <AlignCenter aria-hidden="true" strokeWidth={1.9}/>
          </button>
          <button
            className="context-formatting-button"
            type="button"
            aria-label={t("Rechtsbündig")}
            aria-pressed={textFormattingContext.textAlign === "right"}
            title={textFormattingContext.hasTextSelection ? t("Markierte Absätze rechtsbündig") : t("Ganze Textbox rechtsbündig")}
            onClick={() => setActiveTextAlign("right")}
          >
            <AlignRight aria-hidden="true" strokeWidth={1.9}/>
          </button>
          <span className="context-formatting-divider" aria-hidden="true"/>
          <button
            className="context-formatting-button"
            type="button"
            aria-label={t("Aufzählung")}
            aria-pressed={textFormattingContext.hasBullets}
            title={t("Aufzählung")}
            onClick={toggleActiveTextBullets}
          >
            <List aria-hidden="true" strokeWidth={1.9}/>
          </button>
          <span className="context-formatting-divider" aria-hidden="true"/>
          <button
            className="context-formatting-button"
            type="button"
            aria-label={t("Kursiv")}
            aria-pressed={textFormattingContext.italic}
            title={t("Kursiv")}
            onClick={() => applyRichTextFormatting({ kind: "toggle", mark: "italic" })}
          >
            <Italic aria-hidden="true" strokeWidth={1.9}/>
          </button>
          <button
            className="context-formatting-button"
            type="button"
            aria-label={t("Unterstreichen")}
            aria-pressed={textFormattingContext.underline}
            title={t("Unterstreichen")}
            onClick={() => applyRichTextFormatting({ kind: "toggle", mark: "underline" })}
          >
            <Underline aria-hidden="true" strokeWidth={1.9}/>
          </button>
          <button
            className="context-formatting-button"
            type="button"
            aria-label={t("Durchstreichen")}
            aria-pressed={textFormattingContext.strike}
            title={t("Durchstreichen")}
            onClick={() => applyRichTextFormatting({ kind: "toggle", mark: "strike" })}
          >
            <Strikethrough aria-hidden="true" strokeWidth={1.9}/>
          </button>
          <span className="context-formatting-divider" aria-hidden="true"/>
          <div className="text-color-control">
            <button
              className="context-formatting-button text-color-trigger"
              type="button"
              aria-label={t("Textfarbe")}
              aria-expanded={menu === "color"}
              aria-haspopup="true"
              title={t("Textfarbe")}
              onClick={() => toggleMenu("color")}
            >
              <span aria-hidden="true">A</span>
              <span
                className="text-color-trigger-line"
                aria-hidden="true"
                style={{ backgroundColor: textFormattingContext.strokeColor }}
              />
            </button>
            {menu === "color" && (
              <div className="text-color-palette" role="group" aria-label={t("Textfarbe auswählen")}>
                {textColorOptions.map((option) => {
                  const currentColor = textFormattingContext.strokeColor.toLowerCase();
                  const isSelected = currentColor === option.value
                    || (option.label === "Schwarz" && currentColor === foregroundColor.light)
                    || (option.label === "Weiß" && currentColor === foregroundColor.dark);
                  return (
                    <button
                      className="text-color-swatch-button"
                      type="button"
                      aria-label={t("Textfarbe {0}", t(option.label))}
                      aria-pressed={isSelected}
                      title={t(option.label)}
                      key={option.value}
                      onClick={() => { setMenu(null); setActiveTextColor(option.value); }}
                    >
                      <span
                        className={`text-color-swatch${option.label === "Weiß" ? " is-light" : ""}`}
                        aria-hidden="true"
                        style={{ backgroundColor: option.value }}
                      >
                        {isSelected && <Check strokeWidth={2.5}/>}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
