import {useSyncExternalStore} from 'react';

/** Confirmed local output status only; commands and authority stay in RoomCanvasHost. */
export type RoomVideoStatus={playing:boolean;position:number;duration:number;volume:number};
const values=new Map<string,{status:RoomVideoStatus;sequence?:number}>();
const listeners=new Set<()=>void>();
export function validRoomVideoStatus(value:unknown):value is RoomVideoStatus {
  if(!value||typeof value!=='object')return false;
  const s=value as RoomVideoStatus;
  return Object.keys(value).every(key=>['playing','position','duration','volume'].includes(key))&&typeof s.playing==='boolean'&&[s.position,s.duration,s.volume].every(Number.isFinite)
    &&s.position>=0&&s.position<=86400&&s.duration>=0&&s.duration<=86400&&s.volume>=0&&s.volume<=1;
}
export function reportRoomVideoStatus(id:string,status:RoomVideoStatus,sequence?:number){
  const previous=values.get(id);
  // Keep the receiver heartbeat. Repaint paused controls on a change or
  // a new command receipt, including a seek back to the same position.
  if(sequence!==undefined && previous?.sequence===sequence && !status.playing && !previous.status.playing
    && status.position===previous.status.position && status.volume===previous.status.volume
    && status.duration===previous.status.duration)return;
  values.set(id,{status,sequence});
  listeners.forEach(fn=>fn());
}
// A failed or detached player may never report a status. Drop its optimistic
// controls immediately without inventing a confirmed duration or position.
const interruptions=new Set<(id:string)=>void>();
export function subscribeRoomVideoInterruptions(listener:(id:string)=>void){
  interruptions.add(listener);
  return ()=>{interruptions.delete(listener);};
}
export function pauseRoomVideoStatus(id:string){
  const value=getRoomVideoStatus(id);
  if(value)reportRoomVideoStatus(id,{...value,playing:false});
  interruptions.forEach(listener=>listener(id));
}
export function clearRoomVideoStatus(){values.clear();listeners.forEach(fn=>fn());}
export function getRoomVideoStatus(id:string){return values.get(id)?.status??null;}
function subscribeStatus(listener:()=>void){
  listeners.add(listener);
  return ()=>{listeners.delete(listener);};
}
export function useRoomVideoStatus(id:string){
  return useSyncExternalStore(subscribeStatus,()=>getRoomVideoStatus(id));
}

export type RoomVideoCommand={type:'play'|'pause'}|{type:'seek';value:number;playing:boolean}|{type:'volume';value:number};
export function validRoomVideoCommand(value:unknown):value is RoomVideoCommand{
  if(!value||typeof value!=='object')return false;
  const v=value as RoomVideoCommand;
  if(v.type==='play'||v.type==='pause')return Object.keys(v).length===1;
  if(v.type==='volume')return Object.keys(v).length===2&&Number.isFinite(v.value)&&v.value>=0&&v.value<=1;
  return v.type==='seek'&&Object.keys(v).length===3&&Number.isFinite(v.value)&&v.value>=0&&v.value<=86400&&typeof v.playing==='boolean';
}
const commands=new Set<(id:string,command:RoomVideoCommand)=>void>();
export function sendRoomVideoCommand(id:string,command:RoomVideoCommand){commands.forEach(fn=>fn(id,command));}
export function subscribeRoomVideoCommands(fn:(id:string,command:RoomVideoCommand)=>void){commands.add(fn);return()=>{commands.delete(fn);};}
