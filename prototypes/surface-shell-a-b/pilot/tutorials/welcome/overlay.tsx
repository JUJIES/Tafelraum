import { Bot, Monitor, Video } from 'lucide-react';
import type { CueState } from '../../tutorial';
import chat from './chat.json';
import './welcome.css';

// The preview reuses the actual worksheet with a fixed camera while the teacher
// moves across the canvas. No display discovery or external presentation here.
function Worksheet() {
  const frame = document.querySelector<HTMLIFrameElement>('[data-canvas-element-id="sheet"] iframe');
  if (!frame) return null;
  const width = frame.offsetWidth || 794;
  const height = frame.offsetHeight || 1123;
  const scale = Math.min((innerWidth * 0.22) / width, (innerHeight * 0.47) / height);
  return (
    <aside className="welcome-preview welcome-room">
      <strong>
        <Monitor size={18} /> Raumansicht · Vorschau
      </strong>
      <div style={{ width: width * scale, height: height * scale }}>
        <iframe
          sandbox="allow-scripts"
          inert
          title="Arbeitsblatt in der Vorschau"
          src={frame.src}
          style={{ width, height, transform: 'scale(' + scale + ')' }}
        />
      </div>
    </aside>
  );
}

export function Overlay({ step, beat }: CueState) {
  if (step === 'view' && beat === 'projection') return <Worksheet />;
  if (step === 'assistant')
    return (
      <aside className="welcome-preview welcome-assistant">
        <strong>
          <Bot size={20} /> Unterrichtsassistent
        </strong>
        <small>Auszug aus dem Beispielgespräch</small>
        <p>{chat[0].frage.split(' Dazu brauche')[0]} […]</p>
        <strong>
          <Video size={18} /> Animierter Lösungsweg
        </strong>
        <div>{chat[0].antwort.split('**Die Lösung:** ')[1]?.split('\n')[0]}</div>
      </aside>
    );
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
