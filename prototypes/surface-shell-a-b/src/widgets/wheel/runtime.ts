import { choose, mod, roll, studCount, tau } from './wheel.ts';

export const wheelWidth = 396, wheelHeight = 510;
export const defaultNames = ['Mila','Elias','Amira','Jonas','Leonie','Noah','Zoe','Finn'];
type Carrier = { id: string; type: string; isDeleted?: boolean; customData?: Record<string, unknown> | null };
export function isWheelWidget(element: Carrier) {
  return !element.isDeleted && element.type === 'rectangle' && element.customData?.surfaceKind === 'wheel-widget';
}

export function validEntries(value: unknown): value is string[] {
  return Array.isArray(value) && value.length >= 2 && value.length <= 32
    && value.every(name => typeof name === 'string' && name.length <= 60 && name.trim() && !/[\r\n]/.test(name));
}
export type WheelConfig = { id: string; names: string[]; once: boolean; sound: boolean };
type Draw = { index: number; start: number; rebound: boolean; variation: number; started: number; duration: number; end: number };
export type WheelState = WheelConfig & { history: number[]; draw: Draw | null; revision: number };
export type WheelWidget = WheelState & { x: number; y: number; width: number; height: number; angle: number; version: number };
export type WheelAction = {type:'spin' | 'reset'} | {type:'sound'; enabled:boolean}
  | {type:'list'; names:string[]; once:boolean; replace:boolean};

export function available(state: WheelState) {
  return state.names.map((_,i)=>i).filter(i=>!state.once || !state.history.includes(i));
}

export const holdMs=440, shrinkMs=420;

// Keep the closing seam near the winning sector and park between two studs.
export function afterRemoval(end:number, slot:number, count:number) {
  if(count<=1)return 0;
  const step=tau/studCount(count-1);
  const target=end+slot*tau/count-(slot-.5)*tau/(count-1);
  return Math.round(target/step)*step;
}

export function spinPool(state:WheelState) {
  return state.once && state.draw ? available({...state,history:state.history.slice(1)}) : available(state);
}

function remap(state: WheelState, names: string[]) {
  // Match duplicate names by occurrence across insertions and reordering.
  const remaining = names.map((name,index)=>({name,index}));
  const indices = state.names.map(name=>{
    const i = remaining.findIndex(row=>row.name===name);
    return i<0 ? -1 : remaining.splice(i,1)[0].index;
  });
  return state.history.map(i=>indices[i]).filter(i=>i>=0);
}

/** Only the teacher chooses a slot. The two renderers replay the same small draw record. */
export class WheelRuntime {
  private states = new Map<string,WheelState>();
  private snapshot: readonly WheelState[] = [];
  private listeners = new Set<()=>void>();
  private revision = 0;
  private save: (config:WheelConfig)=>void;
  private reducedMotion: ()=>boolean;
  constructor(save:(config:WheelConfig)=>void, reducedMotion=()=>false) {
    this.save=save;
    this.reducedMotion=reducedMotion;
  }
  subscribe = (listener:()=>void) => {
    this.listeners.add(listener);
    return ()=>{ this.listeners.delete(listener); };
  };
  getSnapshot = () => this.snapshot;
  get(id:string) { return this.states.get(id); }
  private publish() {
    this.snapshot = [...this.states.values()];
    this.listeners.forEach(listener=>listener());
  }
  reconcile(elements:readonly Carrier[]) {
    let changed=false;
    const seen=new Set<string>();
    for(const element of elements){
      if(!isWheelWidget(element))continue;
      const {id, customData:data}=element;
      seen.add(id);
      const names=validEntries(data?.wheelEntries)?data.wheelEntries:defaultNames;
      const once=data?.wheelOnce!==false, sound=data?.wheelSoundEnabled===true;
      const old=this.states.get(id);
      const same=old && (old.names===names || old.names.join('\n')===names.join('\n'));
      if(same && old.once===once && old.sound===sound)continue;
      this.states.set(id,{id,names,once,sound,revision:++this.revision,
        history:same && old.once===once?old.history:[],draw:same && old.once===once?old.draw:null});
      changed=true;
    }
    for(const id of this.states.keys())if(!seen.has(id)){this.states.delete(id);changed=true;}
    if(changed)this.publish();
  }
  apply(id:string, action:WheelAction, revision:number, now=Date.now()) {
    const current=this.states.get(id);
    if(!current || current.revision!==revision)return false;
    const {draw,names,history}=current;
    const removal=current.once && draw?.duration ? holdMs+shrinkMs : 0;
    if(action.type!=='sound' && draw && now<draw.started+draw.duration*1000+removal)return false;
    const next={...current};
    if(action.type==='spin'){
      const pool=available(current);
      if(!pool.length)return false;
      let start=draw?.end??0;
      if(draw && current.once){
        const previous=spinPool(current);
        start=mod(afterRemoval(draw.end,previous.indexOf(draw.index),previous.length));
      }
      const index=choose(pool), rebound=Math.random()<.48, variation=Math.random();
      const motion=roll(start,pool.indexOf(index),pool.length,rebound,variation);
      next.draw={index,start,rebound,variation,started:now,duration:this.reducedMotion()?0:motion.duration,end:mod(motion.end)};
      next.history=[index,...history.filter(slot=>slot!==index)];
    }else if(action.type==='reset'){
      if(available(current).length)return false;
      next.history=[];next.draw=null;
    }else if(action.type==='list'){
      if(!validEntries(action.names))return false;
      if(names.join('\n')!==action.names.join('\n')){
        next.history=action.replace?[]:remap(current,action.names);
        next.draw=null;
        next.names=action.names;
      }
      if(current.once!==action.once){
        next.history=[];
        next.draw=null;
        next.once=action.once;
      }
    }else if(action.type==='sound')next.sound=action.enabled;
    else return false;
    next.revision=++this.revision;
    this.states.set(id,next);
    if(action.type==='sound'||action.type==='list'){
      this.save({id,names:next.names,once:next.once,sound:next.sound});
    }
    this.publish();
    return true;
  }
}
