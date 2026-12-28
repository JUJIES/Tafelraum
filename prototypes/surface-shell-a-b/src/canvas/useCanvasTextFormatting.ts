import { CaptureUpdateAction, newElementWith } from "@excalidraw/excalidraw";
import type { ExcalidrawElement, ExcalidrawTextElement, TextAlign } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { useCallback, type RefObject } from "react";
import { boundTextY, type BoundTextVerticalAlign } from "./bound-text-vertical-align";
import { isFormattableText, type TextFormattingContext } from "./canvas-formatting-context";
import { alignRichText, rebaseRichText, richTextFromNative, styleRichText, type RichTextStyle } from "./rich-text";
import { applyRichTextScene, reconcileRichTextScene, richTextOf } from "./rich-text-scene";
import { editedTextNote } from "./text-box-transform";
import { transformBulletedLines } from "./rich-text-selection";

export type TextFontOption = {
  cssFamily: string;
  label: string;
  lineHeight: ExcalidrawTextElement["lineHeight"];
  value: number;
};

// Record the native source and its rendered counterpart as a single undo step.
// The editor, if active, must keep pointing at the updated source.
function commitFormattedText(
  api: ExcalidrawImperativeAPI,
  elements: readonly ExcalidrawElement[],
  updated: ExcalidrawTextElement,
  editing: boolean,
) {
  const next = elements.map(element => element.id === updated.id ? updated : element);
  const scene = richTextOf(updated)
    ? reconcileRichTextScene(next, editing ? updated.id : null)
    : { elements: next, files: [] };
  applyRichTextScene(api, { ...scene, changed: true }, CaptureUpdateAction.IMMEDIATELY, editing ? updated : undefined);
}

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
      commitFormattedText(api, elements, updatedText, editingThisText);
      if (editingThisText) keepTextEditorFocused(selection);
    } catch (error: unknown) {
      onError(error instanceof Error ? error.message : "Textformatierung fehlgeschlagen.");
    }
    return true;
  }, [api, findFormattingTarget, keepTextEditorFocused, onError, rootRef, textFormattingContext]);

  const setActiveTextFont = useCallback((option: TextFontOption) => {
    if (!api || !textFormattingContext) return;
    if (applyRichTextFormatting({ kind: "style", style: { fontFamily: option.value } })) return;
    const elements = api.getSceneElements();
    const textElement = findFormattingTarget(elements);
    if (!textElement || textElement.fontFamily === option.value) return;

    const editing = api.getAppState().editingTextElement?.id === textElement.id;
    const font = { fontFamily: option.value, lineHeight: option.lineHeight };
    // Without a textarea, no input event will refresh native wrapping or handles.
    const metrics = editing ? {} : editedTextNote({ ...textElement, ...font }, textElement.originalText ?? textElement.text);
    const nextTextElement = newElementWith(textElement, { ...font, ...metrics });
    api.updateScene({
      elements: elements.map((element) => element.id === nextTextElement.id ? nextTextElement : element),
      appState: {
        currentItemFontFamily: option.value,
        editingTextElement: editing ? nextTextElement : null,
      },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
    if (!editing) return;
    window.requestAnimationFrame(() => {
      if (api.getAppState().editingTextElement?.id !== textElement.id) return;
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
    commitFormattedText(api, elements, updated, api.getAppState().editingTextElement?.id === text.id);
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
    const elements = api.getSceneElements();
    const target = findFormattingTarget(elements);
    if (!target) return;
    const editing = api.getAppState().editingTextElement;
    if (!editing) {
      const original = target.originalText ?? target.text;
      const { replacement } = transformBulletedLines(original);
      if (replacement === original) return;
      try {
        const updated = newElementWith(target, editedTextNote(target, replacement));
        commitFormattedText(api, elements, updated, false);
      } catch (error: unknown) {
        onError(error instanceof Error ? error.message : "Textformatierung fehlgeschlagen.");
      }
      return;
    }
    if (editing.id !== target.id) return;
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
  }, [api, findFormattingTarget, onError, rootRef]);

  return {
    keepTextEditorFocused, applyRichTextFormatting, setActiveTextFont,
    setActiveTextAlign, setActiveTextVerticalAlign, setActiveTextColor, toggleActiveTextBullets,
  };
}
