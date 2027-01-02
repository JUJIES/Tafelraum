import { Check } from "lucide-react";
import { t } from "../i18n";
import { FluentShapeIcon } from "../icons/FluentToolbarIcon";
import type { BasicShape, ShapeFillMode } from "./canvas-port";
import { ShapePicker } from "./ShapePicker";

type Props = {
  className: string;
  shape: BasicShape;
  fillMode: ShapeFillMode;
  onSelect(mode: ShapeFillMode): void;
};

export function ShapeFillPicker({ className, shape, fillMode, onSelect }: Props) {
  const options = [
    { mode: "empty", label: t("Form ohne Füllung"), title: t("Ohne Füllung") },
    { mode: "translucent", label: t("Form transparent gefüllt"), title: t("Transparent") },
    { mode: "solid", label: t("Form deckend gefüllt"), title: t("Deckend") },
  ] as const;
  const icon = (mode: ShapeFillMode) => <FluentShapeIcon shape={shape} fillMode={mode} color="currentColor"/>;
  const current = options.find(option => option.mode === fillMode)!;
  return <ShapePicker kind="fill" className={className} label={t("Füllung")}
    title={t("Füllung: {0}", current.title)} preview={icon(fillMode)}>
    {options.map(({ mode, label, title }) => (
      <button key={mode} className="shape-fill-option" type="button" aria-label={label}
        aria-pressed={fillMode === mode} onClick={() => onSelect(mode)}>
        {icon(mode)}
        {title}
        {fillMode === mode && <Check aria-hidden="true"/>}
      </button>
    ))}
  </ShapePicker>;
}
