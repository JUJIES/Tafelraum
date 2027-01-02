import { useImperativeHandle, useState, type Ref } from "react";
import { LoaderCircle } from "lucide-react";

type Update = { name: string; detail: string; page?: number; total?: number };
export type ReportMaterialLoad = (update: Update | null) => void;

// Keep frequent page updates local to the indicator, away from the board and archive.
export function MaterialLoadStatus({ ref }: { ref: Ref<ReportMaterialLoad> }) {
  const [update, setUpdate] = useState<Update | null>(null);
  useImperativeHandle(ref, () => setUpdate, []);
  return update && <LoadStatus {...update} />;
}

export function LoadStatus(update: Update) {
  return (
    <div className="material-load-status" role="status" aria-atomic="true">
      <LoaderCircle size={20} aria-hidden="true" />
      <div>
        <strong dir="auto">{update.name}</strong>
        <span>{update.detail}</span>
        {update.total && <progress aria-hidden="true" value={update.page} max={update.total} />}
      </div>
    </div>
  );
}
