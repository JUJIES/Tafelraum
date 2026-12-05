import {useEffect, useState} from 'react';
import {AiConnectionSettings} from './AiConnectionSettings';
import {aiWindow, hasNativeAi} from './teacher-ai-action';

export function DistributionSettings(){
  const [available, setAvailable] = useState(false);
  useEffect(()=>{
    let mounted = true;
    if (aiWindow() === 'main') void hasNativeAi().then(value=>{if (mounted) setAvailable(value);});
    return ()=>{mounted=false;};
  },[]);
  return available ? <AiConnectionSettings/> : null;
}
