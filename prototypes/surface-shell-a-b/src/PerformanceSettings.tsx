import {useState, useSyncExternalStore} from 'react';
import {ChevronDown, ChevronRight} from 'lucide-react';
import {t} from './i18n';
import {armPerformance, performanceState, startPerformance, stopPerformance, subscribePerformance} from './desktop-performance';

export function PerformanceSettings() {
  const [expanded, setExpanded] = useState(false);
  const status = useSyncExternalStore(subscribePerformance, performanceState);
  const Arrow = expanded ? ChevronDown : ChevronRight;
  return <>
    <button className="settings-option" type="button" aria-expanded={expanded} aria-controls="performance-controls"
      onClick={() => setExpanded(!expanded)}>
      <span>{t('Leistungsdiagnose')}{status.active ? ' · ' + t('Läuft') : status.armed ? ' · ' + t('Vorgemerkt') : ''}</span>
      <Arrow aria-hidden="true"/>
    </button>
    <div id="performance-controls" hidden={!expanded}>
      <p>{t('Misst Bildrate, Ladezeiten und Systemlast für bis zu 60 Minuten. Die letzten acht Berichte bleiben lokal, ohne Unterrichtsinhalte.')}</p>
      {status.active && <p>{t('{0} s · {1} FPS · {2} Pausen ab 50 ms', status.seconds, status.fps ?? '–', status.slow)}</p>}
      <button className="settings-option" type="button" onClick={() => status.active ? stopPerformance() : startPerformance()}>
        {t(status.active ? 'Messung beenden' : 'Jetzt messen')}
      </button>
      <button className="settings-option" role="switch" type="button" aria-checked={status.armed}
        onClick={() => armPerformance(!status.armed)}>
        {t('Beim nächsten Start messen')}<span className="settings-option-switch" aria-hidden="true"><span/></span>
      </button>
      {status.saved && <p role="status">{t('Bericht im App-Datenordner unter „performance“ gespeichert.')}</p>}
      {status.error && <p role="alert">{t('Diagnose konnte nicht gespeichert werden.')}</p>}
    </div>
  </>;
}
