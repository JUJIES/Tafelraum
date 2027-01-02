import { Check } from "lucide-react";
import type { CSSProperties } from "react";
import { t } from "../i18n";
import type { BasicShape, ShapeBorder, ShapeFillMode } from "./canvas-port";
import { shapeColorOptions, type ShapeStyleChange } from "./shape-colors";
import { ShapeFillPicker } from "./ShapeFillPicker";
import { ShapeStrokePicker } from "./ShapeStrokePicker";

type Props = {
  shape: BasicShape;
  color: string;
  fillMode: ShapeFillMode;
  border: ShapeBorder;
  selection?: boolean;
  onChange(change: ShapeStyleChange): void;
};

// The tool and the current selection expose exactly the same controls.
export function ShapeStyleControls({ shape, color, fillMode, border, selection, onChange }: Props) {
  const className = selection ? "context-formatting-button" : "shape-option";
  const active = fillMode === "empty" && border.color ? border.color : color;
  return <>
    <ShapeFillPicker className={className} shape={shape} fillMode={fillMode}
      onSelect={mode => onChange({ fillMode: mode })}/>
    <ShapeStrokePicker className={className} solid={fillMode === "solid"} border={border}
      onSelect={next => onChange({ border: next })}/>
    <span className={selection ? "context-formatting-divider" : "shape-options-divider"} aria-hidden="true"/>
    <div className="shape-color-options" role="radiogroup" aria-label={t("Formfarbe")}>
      {shapeColorOptions.map(option => {
        const chosen = active.toLowerCase() === option.value;
        return <button key={option.id} className="tool-color-option" type="button" role="radio"
          aria-label={t("Formfarbe: {0}", t(option.label))} aria-checked={chosen} title={t(option.label)}
          style={{ "--swatch-color": option.value } as CSSProperties}
          onClick={() => onChange({ color: option.value })}>
          {chosen && <Check aria-hidden="true" strokeWidth={2.6}/>}
        </button>;
      })}
    </div>
  </>;
}
