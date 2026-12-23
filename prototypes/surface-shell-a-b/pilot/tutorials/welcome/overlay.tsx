import { Monitor } from 'lucide-react';
import type { CueState } from '../../tutorial';
import { board } from './board';
import './welcome.css';

// The preview reuses the actual worksheet with a fixed camera while the teacher
// moves across the canvas. No display discovery or external presentation here.
function Worksheet() {
  return (
    <aside className="welcome-preview welcome-room" data-guide-target="room-preview">
      <strong>
        <Monitor size={18} /> Raumansicht · Vorschau
      </strong>
      <img alt="Arbeitsblatt in der Vorschau" src={board.worksheetImage()} />
    </aside>
  );
}

export function Overlay({ step, beat }: CueState) {
  if (step === 'view' && beat === 'projection') return <Worksheet />;
  const mac = /Mac/.test(navigator.platform);
  if (step === 'zoom' || (step === 'tools' && beat === 'marker'))
    return (
      <div className="welcome-hint">
        {beat === 'pan' ? (
          <>
            <kbd>Leertaste</kbd> halten und ziehen
          </>
        ) : beat === 'zoom' ? (
          <>
            <kbd>{mac ? '⌘' : 'Strg'}</kbd> + Scrollen zum Zoomen
          </>
        ) : (
          <>
            <kbd>M</kbd> Marker
          </>
        )}
      </div>
    );
  return null;
}
