import {KeyRound} from 'lucide-react';
import {t} from './i18n';
import {useEffect, useState} from 'react';
import {AiConnectionSettings} from './AiConnectionSettings';
import {aiWindow, hasNativeAi} from './teacher-ai-action';

export function DistributionSettings({showUnavailable = false}: {showUnavailable?: boolean}) {
  const [available, setAvailable] = useState(false);
  useEffect(()=>{
    let mounted = true;
    if (aiWindow() === 'main') void hasNativeAi().then(value=>{if (mounted) setAvailable(value);});
    return ()=>{mounted=false;};
  },[]);
  if (available) return <AiConnectionSettings/>;
  if (!showUnavailable) return null;
  return <button className="settings-option lesson-chat-unavailable" type="button" disabled
    aria-description={t('Der Medienanschluss ist im Testprofil deaktiviert.')}>
    <span>{t('KI-Anschluss')}<small>{t('Im Testprofil deaktiviert')}</small></span>
    <KeyRound size={20} aria-hidden="true"/>
  </button>;
}
