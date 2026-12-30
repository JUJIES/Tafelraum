import {useLayoutEffect,useState,type RefObject} from 'react';

// Only mirror the visible time. TimerFace still owns the accessible timer,
// the clock cadence and the behaviour when editing or pausing.
export function Digits({panel,mode}:{panel:RefObject<HTMLDivElement|null>;mode:string}){
  const [{value,previous},setValue]=useState({value:'',previous:''});
  useLayoutEffect(()=>{
    const source=panel.current?.querySelector('.timer-widget__time>span');
    if(!source)return;
    const sync=()=>{
      const next=source.textContent??'';
      setValue(last=>({value:next,previous:last.value}));
    };
    sync();
    const observer=new MutationObserver(sync);
    observer.observe(source,{characterData:true,childList:true,subtree:true});
    return ()=>observer.disconnect();
  },[panel]);
  return <div aria-hidden="true" className={'digits '+mode+(value.length>5?' long':'')}>
    {[...value].map((c,i)=><span key={(value.length-i)+c} className={previous && previous.at(i-value.length)!==c ? 'changed' : undefined}>{c}</span>)}
  </div>
}
