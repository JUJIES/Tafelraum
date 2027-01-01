import { Check, ChevronDown, Minus, Slash } from "lucide-react";
import { useId, useRef } from "react";
import { t } from "../i18n";
import { toolStrokeSizes } from "./tool-stroke-widths";
import { defaultShapeWidth } from "./shape-colors";
import "../tool-ink-options.css";

type Props = {
  className: string;
  solid: boolean;
  width?: number;
  onSelect(width: number | undefined): void;
};

export function ShapeStrokePicker({ className, solid, width, onSelect }: Props) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const selected = solid ? width : width ?? defaultShapeWidth;
  const choices: { width?: number; label: string; preview: number }[] = toolStrokeSizes.map(size => ({
    width: size.widths.pen, label: t(size.label), preview: size.previewWidth,
  }));
  if (solid) choices.unshift({ label: t("Ohne Rahmen"), preview: 0 });
  const active = choices.find(choice => choice.width === selected);
  const title = t("Rahmenstärke: {0}", active?.label ?? String(selected));
  return <>
    <button ref={trigger} className={className + " shape-stroke-trigger"} type="button"
      aria-label={title} title={title} popoverTarget={id}>
      {selected === undefined ? <Slash aria-hidden="true"/> : <Minus aria-hidden="true" strokeWidth={active?.preview ?? 3}/>}
      <ChevronDown aria-hidden="true"/>
    </button>
    <div id={id} popover="auto" className="shape-stroke-palette" role="group" aria-label={t("Rahmenstärke")}
      onBeforeToggle={event => {
        if (event.newState !== "open" || !trigger.current) return;
        const box = trigger.current.getBoundingClientRect();
        const style = event.currentTarget.style;
        const width = choices.length * 52 + 8;
        style.left = Math.max(8, Math.min(window.innerWidth - 8 - width, box.left + (box.width - width) / 2)) + "px";
        style.top = (box.top >= 80 ? box.top - 74 : box.bottom + 14) + "px";
      }}>
      {choices.map(choice => <button key={choice.label} type="button" className="tool-stroke-option"
        aria-label={choice.label} title={choice.label} aria-pressed={choice.width === selected}
        onClick={event => {
          event.currentTarget.closest<HTMLElement>("[popover]")?.hidePopover();
          onSelect(choice.width);
        }}>
        {choice.preview ? <span className="tool-stroke-option-sample" style={{ height: choice.preview }}/>
          : <Slash className="shape-no-stroke" aria-hidden="true"/>}
        {choice.width === selected && <Check aria-hidden="true"/>}
      </button>)}
    </div>
  </>;
}
