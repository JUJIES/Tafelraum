import { t } from "../i18n";
import { FluentShapeIcon } from "../icons/FluentToolbarIcon";
import type { BasicShape, ShapeFillMode } from "./canvas-port";

type Props = {
  className: string;
  shape: BasicShape;
  fillMode: ShapeFillMode;
  onSelect(mode: ShapeFillMode): void;
};

export function ShapeFillButtons({ className, shape, fillMode, onSelect }: Props) {
  const options = [
    { mode: "empty", label: t("Form ohne Füllung"), title: t("Ohne Füllung") },
    { mode: "translucent", label: t("Form transparent gefüllt"), title: t("Transparent") },
    { mode: "solid", label: t("Form deckend gefüllt"), title: t("Deckend") },
  ] as const;
  return options.map(({ mode, label, title }) => (
    <button key={mode} className={className} type="button" aria-label={label}
      aria-pressed={fillMode === mode} title={title} onClick={() => onSelect(mode)}>
      <FluentShapeIcon shape={shape} fillMode={mode} color="currentColor"/>
    </button>
  ));
}
