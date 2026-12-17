import { Eye, EyeOff, LoaderCircle, LocateFixed, MonitorUp, Printer } from "lucide-react";
import type { ReactNode } from "react";
import { t } from "../i18n";

type Position = { x: number; y: number };
type Action = { position: Position; onClick(): void };

export function QuickActionButton({ position, className, label, title = label, children, ...props }: Action & {
  className?: string;
  title?: string;
  label: string;
  "aria-pressed"?: boolean;
  "aria-busy"?: boolean;
  "aria-expanded"?: boolean;
  "aria-haspopup"?: "menu";
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className={className ? `image-quick-action ${className}` : "image-quick-action"}
      aria-label={label}
      title={title}
      {...props}
      style={{ left: position.x, top: position.y }}
      onPointerDown={event => {
        event.preventDefault();
        event.stopPropagation();
      }}
      onKeyDown={event => {
        // Keep native button activation out of the canvas keyboard shortcuts.
        if (event.key === "Enter" || event.key === " ") event.stopPropagation();
      }}
    >
      {children}
    </button>
  );
}

export function CoverButton({ covered, ...action }: Action & { covered: boolean }) {
  const Icon = covered ? EyeOff : Eye;
  return (
    <QuickActionButton {...action} className="image-cover-button" aria-pressed={covered}
      label={covered ? t("Abdeckung entfernen") : t("Abdeckung hinzufügen")}>
      <Icon aria-hidden="true" strokeWidth={1.9}/>
    </QuickActionButton>
  );
}

export function MaterialFocusButton({ focused, label, ...action }: Action & { focused: boolean; label: string }) {
  return (
    <QuickActionButton {...action} className="image-center-button" aria-pressed={focused}
      label={focused ? t("Fokus beenden") : label}>
      <LocateFixed aria-hidden="true" strokeWidth={1.9}/>
    </QuickActionButton>
  );
}

export function ShowMaterialButton({ showing, ...action }: Action & { showing: boolean }) {
  return (
    <QuickActionButton {...action} className="image-focus-button" aria-pressed={showing} disabled={showing}
      label={showing ? t("Material wird gezeigt") : t("Material zeigen")}>
      <MonitorUp aria-hidden="true" strokeWidth={1.9}/>
    </QuickActionButton>
  );
}

export function MaterialPrintButton({ elementId, position, printingId, onPrint }: {
  elementId: string;
  position: Position;
  printingId: string | null;
  onPrint(id: string): Promise<void>;
}) {
  const busy = printingId === elementId;
  return (
    <QuickActionButton position={position} className="image-print-button" aria-busy={busy} disabled={printingId !== null}
      label={busy ? t("Druck wird vorbereitet") : t("Material drucken")} onClick={() => void onPrint(elementId)}>
      {busy
        ? <LoaderCircle className="image-print-spinner" aria-hidden="true" strokeWidth={2}/>
        : <Printer aria-hidden="true" strokeWidth={1.9}/>}
    </QuickActionButton>
  );
}
