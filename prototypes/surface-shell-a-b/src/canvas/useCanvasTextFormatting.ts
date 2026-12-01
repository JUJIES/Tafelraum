import { CaptureUpdateAction, newElementWith } from "@excalidraw/excalidraw";
import type { ExcalidrawElement, ExcalidrawTextElement, TextAlign } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { useCallback, type RefObject } from "react";
import { boundTextY, type BoundTextVerticalAlign } from "./bound-text-vertical-align";
import { isFormattableText, type TextFormattingContext } from "./canvas-formatting-context";
import { alignRichText, rebaseRichText, richTextFromNative, styleRichText, type RichTextStyle } from "./rich-text";
import { applyRichTextScene, reconcileRichTextScene, richTextOf } from "./rich-text-scene";
import { transformBulletedLines } from "./rich-text-selection";

export type TextFontOption = {
  cssFamily: string;
  label: string;
  lineHeight: ExcalidrawTextElement["lineHeight"];
  value: number;
};

export function useCanvasTextFormatting(
  api: ExcalidrawImperativeAPI | null,
  rootRef: RefObject<HTMLDivElement | null>,
  textFormattingContext: TextFormattingContext | null,
  onError: (message: string) => void,
) {
  const keepTextEditorFocused = useCallback((selection?: { elementId: string; start: number; end: number; direction: "forward" | "backward" | "none" }) => {
    window.requestAnimationFrame(() => {
      if (selection && api?.getAppState().editingTextElement?.id !== selection.elementId) return;
      const editor = rootRef.current?.querySelector<HTMLTextAreaElement>("textarea.excalidraw-wysiwyg");
      editor?.focus();
      if (editor && selection) editor.setSelectionRange(selection.start, selection.end, selection.direction);
    });
  }, [api, rootRef]);

  const findFormattingTarget = useCallback((elements: readonly ExcalidrawElement[]) => {
    const target = elements.find(element => element.id === textFormattingContext?.elementId);
    return isFormattableText(target) ? target : null;
  }, [textFormattingContext]);

  const applyRichTextFormatting = useCallback((action:
    | { kind: "style"; style: Partial<RichTextStyle> }
    | { kind: "align"; align: "left" | "center" | "right" }
    | { kind: "toggle"; mark: "italic" | "underline" | "strike" },
  ): boolean => {
    if (!api || !textFormattingContext) return false;
    const elements = api.getSceneElements();
    const textElement = findFormattingTarget(elements);
    if (!textElement) return false;
    const editor = rootRef.current?.querySelector<HTMLTextAreaElement>("textarea.excalidraw-wysiwyg");
    const editingThisText = api.getAppState().editingTextElement?.id === textElement.id && Boolean(editor);
    const value = editingThisText ? editor!.value : textElement.originalText ?? textElement.text;
    const selection = editingThisText ? { elementId: textElement.id, start: editor!.selectionStart, end: editor!.selectionEnd, direction: editor!.selectionDirection } : undefined;
    const hasTextSelection = editingThisText && editor!.selectionEnd > editor!.selectionStart;
    const start = hasTextSelection ? editor!.selectionStart : 0;
    const end = hasTextSelection ? editor!.selectionEnd : value.length;
    const partial = editingThisText && end > start && (start !== 0 || end !== value.length);
    const current = richTextOf(textElement);
    if (!current && !partial && action.kind !== "toggle") return false;
    let next = current ?? richTextFromNative(textElement);
    if (next.text !== value) next = rebaseRichText(next, value);
    if (action.kind === "style") next = styleRichText(next, start, end, action.style);
    else if (action.kind === "align") next = alignRichText(next, hasTextSelection ? start : 0, hasTextSelection ? end : 0, action.align);
    else {
      const selectedRuns = next.runs.filter(run => run.start < end && run.end > start);
      const enabled = selectedRuns.length > 0 && selectedRuns.every(run => run.style[action.mark]);
      next = styleRichText(next, start, end, { [action.mark]: !enabled });
    }
    const updatedText = newElementWith(textElement, {
      customData: { ...textElement.customData, richText: next },
      strokeColor: "transparent",
    });
    try {
      const scene = reconcileRichTextScene(elements.map(element => element.id === updatedText.id ? updatedText : element), editingThisText ? updatedText.id : null);
      applyRichTextScene(api, { ...scene, changed: true }, CaptureUpdateAction.IMMEDIATELY, editingThisText ? updatedText : undefined);
      if (editingThisText) keepTextEditorFocused(selection);
      return true;
    } catch (error: unknown) {
      onError(error instanceof Error ? error.message : "Textformatierung fehlgeschlagen.");
      return true;
    }
  }, [api, findFormattingTarget, keepTextEditorFocused, onError, rootRef, textFormattingContext]);

  const setActiveTextSize = useCallback((fontSize: number) => {
    if (!api || !textFormattingContext) return;
    if (applyRichTextFormatting({ kind: "style", style: { fontSize } })) return;
    const elements = api.getSceneElements();
    const textElement = findFormattingTarget(elements);
    if (!textElement || textElement.fontSize === fontSize) return;

    const scale = fontSize / textElement.fontSize;
    const nextWidth = Math.max(1, textElement.width * scale);
    const nextHeight = Math.max(1, textElement.height * scale);
    const horizontalOffset = textElement.textAlign === "center"
      ? (textElement.width - nextWidth) / 2
      : textElement.textAlign === "right"
        ? textElement.width - nextWidth
        : 0;
    const nextTextElement = newElementWith(textElement, {
      fontSize,
      height: nextHeight,
      width: nextWidth,
      x: textElement.x + horizontalOffset,
    });
    api.updateScene({
      elements: elements.map((element) => element.id === nextTextElement.id ? nextTextElement : element),
      appState: {
        currentItemFontSize: fontSize,
        editingTextElement: api.getAppState().editingTextElement?.id === nextTextElement.id ? nextTextElement : null,
      },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
    keepTextEditorFocused();
  }, [api, applyRichTextFormatting, findFormattingTarget, keepTextEditorFocused, textFormattingContext]);

  const setActiveTextFont = useCallback((option: TextFontOption) => {
    if (!api || !textFormattingContext) return;
    if (applyRichTextFormatting({ kind: "style", style: { fontFamily: option.value } })) return;
    const elements = api.getSceneElements();
    const textElement = findFormattingTarget(elements);
    if (!textElement || textElement.fontFamily === option.value) return;

    const nextTextElement = newElementWith(textElement, {
      fontFamily: option.value,
      lineHeight: option.lineHeight,
    });
    api.updateScene({
      elements: elements.map((element) => element.id === nextTextElement.id ? nextTextElement : element),
      appState: {
        currentItemFontFamily: option.value,
        editingTextElement: api.getAppState().editingTextElement?.id === nextTextElement.id ? nextTextElement : null,
      },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
    window.requestAnimationFrame(() => {
      const editor = rootRef.current?.querySelector<HTMLTextAreaElement>("textarea.excalidraw-wysiwyg");
      editor?.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText" }));
      editor?.focus();
    });
  }, [api, applyRichTextFormatting, findFormattingTarget, rootRef, textFormattingContext]);

  const setActiveTextAlign = useCallback((textAlign: TextAlign) => {
    if (!api || !textFormattingContext) return;
    if (textAlign === "left" || textAlign === "center" || textAlign === "right") {
      if (applyRichTextFormatting({ kind: "align", align: textAlign })) return;
    }
    const elements = api.getSceneElements();
    const textElement = findFormattingTarget(elements);
    if (!textElement || textElement.textAlign === textAlign) return;

    const nextTextElement = newElementWith(textElement, { textAlign });
    api.updateScene({
      elements: elements.map((element) => element.id === nextTextElement.id ? nextTextElement : element),
      appState: {
        currentItemTextAlign: textAlign,
        editingTextElement: api.getAppState().editingTextElement?.id === nextTextElement.id ? nextTextElement : null,
      },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
    keepTextEditorFocused();
  }, [api, applyRichTextFormatting, findFormattingTarget, keepTextEditorFocused, textFormattingContext]);

  const setActiveTextVerticalAlign = useCallback((verticalAlign: BoundTextVerticalAlign) => {
    if (!api || !textFormattingContext?.containerId) return;
    const elements = api.getSceneElements();
    const text = findFormattingTarget(elements);
    const container = elements.find(element => element.id === text?.containerId);
    if (!text || !container || !["rectangle", "ellipse", "diamond"].includes(container.type)) return;
    const y = boundTextY(container, text.height, verticalAlign);
    if (text.verticalAlign === verticalAlign && Math.abs(text.y - y) < 0.01) return;
    const updated = newElementWith(text, {
      verticalAlign,
      y,
      ...(richTextOf(text) ? { customData: { ...text.customData, richTextVerticalAnchorV1: true } } : {}),
    });
    const nextElements = elements.map(element => element.id === text.id ? updated : element);
    const editingThisText = api.getAppState().editingTextElement?.id === text.id;
    const scene = richTextOf(updated)
      ? reconcileRichTextScene(nextElements, editingThisText ? text.id : null)
      : { elements: nextElements, files: [] };
    applyRichTextScene(api, { ...scene, changed: true }, CaptureUpdateAction.IMMEDIATELY, editingThisText ? updated : undefined);
    keepTextEditorFocused();
  }, [api, findFormattingTarget, keepTextEditorFocused, textFormattingContext]);

  const setActiveTextColor = useCallback((strokeColor: string) => {
    if (!api || !textFormattingContext) return;
    if (applyRichTextFormatting({ kind: "style", style: { color: strokeColor } })) return;
    const elements = api.getSceneElements();
    const textElement = findFormattingTarget(elements);
    if (!textElement) return;
    if (textElement.strokeColor === strokeColor) {
      keepTextEditorFocused();
      return;
    }

    const nextTextElement = newElementWith(textElement, { strokeColor });
    api.updateScene({
      elements: elements.map((element) => element.id === nextTextElement.id ? nextTextElement : element),
      appState: {
        currentItemStrokeColor: strokeColor,
        editingTextElement: api.getAppState().editingTextElement?.id === nextTextElement.id ? nextTextElement : null,
      },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
    keepTextEditorFocused();
  }, [api, applyRichTextFormatting, findFormattingTarget, keepTextEditorFocused, textFormattingContext]);

  const toggleActiveTextBullets = useCallback(() => {
    if (!api) return;
    const target = findFormattingTarget(api.getSceneElements());
    if (!target || api.getAppState().editingTextElement?.id !== target.id) return;
    const editor = rootRef.current?.querySelector<HTMLTextAreaElement>("textarea.excalidraw-wysiwyg");
    if (!editor) return;
    const transformed = transformBulletedLines(editor.value, editor.selectionStart, editor.selectionEnd);
    editor.setRangeText(
      transformed.replacement,
      transformed.blockStart,
      transformed.blockEnd,
      "select",
    );
    editor.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText" }));
    editor.focus();
  }, [api, findFormattingTarget, rootRef]);

  return {
    keepTextEditorFocused, applyRichTextFormatting, setActiveTextSize, setActiveTextFont,
    setActiveTextAlign, setActiveTextVerticalAlign, setActiveTextColor, toggleActiveTextBullets,
  };
}
