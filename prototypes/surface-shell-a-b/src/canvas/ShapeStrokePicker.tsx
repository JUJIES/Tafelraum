import { Check, Minus, RotateCcw, Slash } from "lucide-react";
import type { CSSProperties } from "react";
import { t } from "../i18n";
import type { ShapeBorder } from "./canvas-port";
import { toolStrokeSizes } from "./tool-stroke-widths";
import { defaultShapeWidth, shapeBorderColors } from "./shape-colors";
import { ShapePicker } from "./ShapePicker";
import "../tool-ink-options.css";

type Props = {
  className: string;
  solid: boolean;
  border: ShapeBorder;
  onSelect(border: ShapeBorder): void;
};

export function ShapeStrokePicker({ className, solid, border, onSelect }: Props) {
  const selected = solid ? border.width : border.width ?? defaultShapeWidth;
  const choices: { width?: number; label: string; preview: number }[] = toolStrokeSizes.map(size => ({
    width: size.widths.pen, label: t(size.label), preview: size.previewWidth,
  }));
  if (solid) choices.unshift({ label: t("Ohne Rahmen"), preview: 0 });
  const active = choices.find(choice => choice.width === selected);
  // Lucide uses a 24-unit viewBox. A relative stroke avoids double scaling in WebKit.
  const previewStroke = `${(active?.preview ?? 3) * 100 / 24}%`;
  const title = t("Rahmenstärke: {0}", active?.label ?? String(selected));
  const preview = selected === undefined ? <Slash aria-hidden="true"/>
    : <Minus aria-hidden="true" color={border.color} strokeWidth={previewStroke}/>;
  return <ShapePicker kind="stroke" className={className} label={t("Rahmenstärke")} title={title} preview={preview}>
    <div className="shape-border-colors" role="group" aria-label={t("Rahmenfarbe")}>
      <button type="button" className="tool-stroke-option shape-border-auto"
        title={t("Automatische Rahmenfarbe")} aria-label={t("Automatische Rahmenfarbe")}
        aria-pressed={!border.color} onClick={() => onSelect({ width: border.width })}>
        <RotateCcw aria-hidden="true"/>
      </button>
      {shapeBorderColors.map(option => {
        const chosen = border.color?.toLowerCase() === option.value;
        const label = t("Rahmenfarbe: {0}", t(option.label));
        return <button key={option.value} type="button" className="tool-color-option" aria-label={label} title={label}
          aria-pressed={chosen} style={{ "--swatch-color": option.value } as CSSProperties}
          onClick={() => onSelect({ width: selected ?? defaultShapeWidth, color: option.value })}>
          {chosen && <Check aria-hidden="true" strokeWidth={2.6} style={{color: option.value === "#ffffff" ? "#293440" : "#ffffff"}}/>}
        </button>;
      })}
    </div>
    <div className="shape-border-widths">
      {choices.map(choice => <button key={choice.label} type="button" className="tool-stroke-option"
        aria-label={choice.label} title={choice.label} aria-pressed={choice.width === selected}
        onClick={() => onSelect(choice.width === undefined ? {} : { ...border, width: choice.width })}>
        {choice.preview ? <span className="tool-stroke-option-sample" style={{ height: choice.preview }}/>
          : <Slash className="shape-no-stroke" aria-hidden="true"/>}
        {choice.width === selected && <Check aria-hidden="true"/>}
      </button>)}
    </div>
  </ShapePicker>;
}
