import { ChevronDown } from "lucide-react";
import { useId, useLayoutEffect, useRef, type ReactNode } from "react";

type Props = {
  kind: "fill" | "stroke";
  className: string;
  label: string;
  title: string;
  preview: ReactNode;
  children: ReactNode;
};

// Measure on open, after the popover has entered the top layer. The same
// control can appear in the main dock or the movable selection toolbar.
function placePalette(button: HTMLButtonElement, palette: HTMLDivElement) {
  const box = button.getBoundingClientRect();
  const bar = button.closest(".shape-options, .context-formatting-toolbar")?.getBoundingClientRect() ?? box;
  const {width, height} = palette.getBoundingClientRect();
  const gap = 8;
  const roomLeft = bar.left, roomRight = window.innerWidth - bar.right;
  const roomAbove = bar.top, roomBelow = window.innerHeight - bar.bottom;
  const side = bar.height > bar.width && Math.max(roomLeft, roomRight) >= width + gap * 2;
  const x = side
    ? (roomRight >= roomLeft ? bar.right + gap : bar.left - width - gap)
    : box.left + (box.width - width) / 2;
  const y = side
    ? box.top + (box.height - height) / 2
    : (roomAbove >= roomBelow ? bar.top - height - gap : bar.bottom + gap);
  palette.style.left = Math.max(gap, Math.min(window.innerWidth - gap - width, x)) + "px";
  palette.style.top = Math.max(gap, Math.min(window.innerHeight - gap - height, y)) + "px";
  palette.style.visibility = "visible";
}

export function ShapePicker({kind, className, label, title, preview, children}: Props) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const button = trigger.current, palette = panel.current;
    if (!button || !palette) return;
    const position = () => {
      if (palette.matches(":popover-open")) placePalette(button, palette);
    };
    // Keep Escape local. The editor also handles Escape at document level.
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !palette.matches(":popover-open")) return;
      event.preventDefault();
      event.stopPropagation();
      palette.hidePopover();
      button.focus({ preventScroll: true });
    };
    window.addEventListener("keydown", escape, true);
    window.addEventListener("resize", position);
    return () => {
      window.removeEventListener("keydown", escape, true);
      window.removeEventListener("resize", position);
    };
  }, []);
  return <>
    <button ref={trigger} className={className + " shape-picker-trigger shape-" + kind + "-trigger"}
      type="button" aria-label={title} title={title} popoverTarget={id}>
      {preview}
      <ChevronDown className="shape-picker-chevron" aria-hidden="true"/>
    </button>
    <div ref={panel} id={id} popover="auto" className={"shape-picker shape-" + kind + "-palette"} role="group" aria-label={label}
      onBeforeToggle={event => {
        if (event.newState === "open") event.currentTarget.style.visibility = "hidden";
      }}
      onToggle={event => {
        if (event.newState === "open" && trigger.current) placePalette(trigger.current, event.currentTarget);
      }}
      onClick={event => {
        if (event.target instanceof Element && event.target.closest("button")) event.currentTarget.hidePopover();
      }}>
      {children}
    </div>
  </>;
}
