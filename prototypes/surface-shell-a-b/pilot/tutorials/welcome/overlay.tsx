import { t } from '../../../src/i18n';
import { Monitor } from 'lucide-react';
import type { CueState } from '../../tutorial';
import { board } from './board';
import './welcome.css';

// The preview reuses the actual worksheet with a fixed camera while the teacher
// moves across the canvas. No display discovery or external presentation here.
function Worksheet({ enlarged }: { enlarged: boolean }) {
  const page = board.sheetFrame()?.src;
  return (
    <aside className="welcome-preview welcome-room" data-guide-target="room-preview" data-enlarged={enlarged}>
      <strong>
        <Monitor size={18} /> {t('Raumansicht · Vorschau')}
      </strong>
      <div className="welcome-page"><iframe title={t('Arbeitsblatt in der Vorschau')} sandbox="allow-scripts" src={page} /></div>
    </aside>
  );
}

export function Overlay({ step, beat }: CueState) {
  if ((step === 'view' && ['projection', 'preview', 'frame', 'private'].includes(beat)) || step === 'answers' || (step === 'student' && beat !== 'closing'))
    return <Worksheet enlarged={step === 'student' && beat !== 'back'} />;
  if (beat === 'uncover')
    return <div className="welcome-hint">{t('Zum Aufdecken einmal auf die Abdeckung klicken')}</div>;
  if (step === 'tools' && beat === 'marker')
    return <div className="welcome-hint"><kbd>M</kbd> {t('Marker')}</div>;
  return null;
}
