import { restoreToolCursor } from "../tool-cursor";
import { EyeOff } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { RollerGlyph } from "../ToolbarIcons";
import { t, useUiLocale } from "../i18n";
import { desktopCoverShortcutDecision } from "../tool-shortcuts";
import type { CanvasTool } from "./canvas-port";
import type { CoverAction } from "./CoverTool";

type Options = {
  api: ExcalidrawImperativeAPI | null;
  lessonId: string;
  tool: CanvasTool;
  select: (tool: CanvasTool) => void;
  disabled: boolean;
  pan: boolean;
};
export function useCoverControls({ api, lessonId, tool, select, disabled, pan }: Options) {
  const [action, report] = useState<CoverAction | null>(null);
  const [armed, arm] = useState(false);
  const previous = useRef<CanvasTool>("selection");
  const held = useRef<string | null>(null);
  const placed = useRef(false);
  const reset = useRef<(() => void) | null>(null);
  const [menu, setMenu] = useState<{ left: number; top: number } | null>(null);
  function cancel() {
    held.current = null;
    placed.current = false;
    arm(false);
    setMenu(null);
  }
  function finish(applied = false, keepSelection = false) {
    if (applied && held.current !== null) {
      placed.current = true;
      return;
    }
    cancel();
    if (armed && !keepSelection && previous.current !== "selection") select(previous.current);
  }
  function activate(code?: string) {
    if (!api || disabled || pan) return;
    setMenu(null);
    if (armed) {
      finish();
      return;
    }
    if (action) {
      action.run();
      return;
    }
    held.current = code ?? null;
    placed.current = false;
    previous.current = tool;
    select("selection");
    arm(true);
  }
  useEffect(() => {
    cancel();
  }, [lessonId, api]);
  useEffect(() => {
    if (disabled || tool !== "selection") cancel();
  }, [disabled, tool]);
  useEffect(() => {
    function down(event: KeyboardEvent) {
      if (event.key === "Escape" && menu) {
        setMenu(null);
        return;
      }
      if (
        disabled ||
        !api ||
        pan ||
        event.defaultPrevented ||
        event.isComposing ||
        event.altKey ||
        event.metaKey ||
        event.ctrlKey
      )
        return;
      const key = desktopCoverShortcutDecision(event);
      if (
        !key.suppress ||
        api.getAppState().editingTextElement ||
        Array.from(document.querySelectorAll("dialog[open],[aria-modal=true],.canvas-element-context-menu")).some(
          (el) => el.getClientRects().length,
        )
      )
        return;
      for (const el of [event.target, document.activeElement])
        if (
          el instanceof HTMLElement &&
          (el.isContentEditable || el.closest("input,textarea,select,.lesson-notes-popup,[role=textbox]"))
        )
          return;
      event.preventDefault();
      event.stopImmediatePropagation();
      restoreToolCursor();
      if (key.toggle && held.current === null) activate(event.code);
    }
    function up(event: KeyboardEvent) {
      if (event.code !== held.current) return;
      held.current = null;
      if (placed.current) finish();
    }
    function blur() {
      if (held.current !== null) finish();
      setMenu(null);
    }
    function outside(e: PointerEvent) {
      if (menu && !(e.target instanceof Element && e.target.closest(".cover-reset-menu"))) setMenu(null);
    }
    window.addEventListener("keydown", down, true);
    window.addEventListener("keyup", up, true);
    window.addEventListener("blur", blur);
    window.addEventListener("pointerdown", outside, true);
    return () => {
      window.removeEventListener("keydown", down, true);
      window.removeEventListener("keyup", up, true);
      window.removeEventListener("blur", blur);
      window.removeEventListener("pointerdown", outside, true);
    };
  });
  return { armed, activate, cancel, finish, report, action, reset, menu, setMenu, disabled: disabled || !api, pan };
}
export type CoverControls = ReturnType<typeof useCoverControls>;
export function CoverButton({ controls: c }: { controls: CoverControls }) {
  useUiLocale();
  const reveal = c.action?.reveal;
  const label = reveal ? t("Aufdecken") : t("Abdecken");
  const count = c.action?.count ?? 0;
  const hint = c.action?.mixed
    ? t("Zuerst alle abdecken, dann gemeinsam aufdecken")
    : c.action
      ? ""
      : t("Objekt anklicken oder Bereich aufziehen · ^ halten für mehrere · Rechtsklick für alle");
  const suffix = count > 1 ? " · " + count : "";
  const hintLabel = label + suffix;
  return (
    <>
      <button
        className="tool-button cover-tool"
        data-action={reveal ? "uncover" : "cover"}
        type="button"
        aria-label={label}
        aria-keyshortcuts="^"
        aria-pressed={c.armed}
        disabled={c.disabled}
        data-hint={hint ? hintLabel + " — " + hint : hintLabel}
        aria-description={count > 1 ? hintLabel + (hint ? " — " + hint : "") : hint || undefined}
        onClick={() => c.activate()}
        onContextMenu={(event) => {
          event.preventDefault();
          c.setMenu({
            left: Math.max(0, Math.min(event.clientX, window.innerWidth - 268)),
            top: Math.max(0, Math.min(event.clientY, window.innerHeight - 78)),
          });
        }}
      >
        <RollerGlyph raised={!!reveal} />
        {count > 1 && <span className="cover-count" aria-hidden="true">{count}</span>}
      </button>
      {c.menu &&
        createPortal(
          <div role="menu" className="archive-context-menu cover-reset-menu" style={c.menu}>
            <button
              role="menuitem"
              type="button"
              disabled={!c.reset.current}
              onClick={() => {
                c.reset.current?.();
                c.finish();
              }}
            >
              <EyeOff aria-hidden="true" />
              {t("Alle wieder abdecken")}
            </button>
          </div>,
          document.body,
        )}
    </>
  );
}
