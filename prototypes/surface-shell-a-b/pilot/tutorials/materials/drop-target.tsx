import { Check } from 'lucide-react';
export function DropTarget({ showHint }: { showHint: boolean }) {
  return (
    <>
      <div className="guide-board">
        <div className="guide-target">
          <span>Hier ablegen</span>
          <strong>
            <Check size={20} /> Loslassen
          </strong>
        </div>
      </div>

      {showHint && <small className="guide-message">Alternativ geht’s mit dem Plus neben dem Bild.</small>}
    </>
  );
}
