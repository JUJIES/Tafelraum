import type { JsonValue, LiveInteractiveMaterial } from "../../../../shared/live-canvas/protocol";

import { mergeMaterialEdit } from "../../interactive-html-state-bridge.mjs";

export type RemoteMaterialEdit = (material:LiveInteractiveMaterial, state:JsonValue, base:JsonValue)=>Promise<number>;

/** One in-flight edit per frame. While it travels, further keystrokes replace
 * the local draft. The next edit is relative to the last confirmed submission. */
export class RemoteMaterialInput {
  displayed:JsonValue|undefined;
  private base:JsonValue|undefined;
  private sending=false;
  private revision=0;

  discardQueued() { this.base=undefined; }

  projected(value:JsonValue) {
    // An already posted iframe projection may finish between two local keystrokes.
    // Keep only the locally edited paths in the next submission.
    if(this.base!==undefined && this.displayed!==undefined)
      this.base=mergeMaterialEdit(this.displayed,this.base,value);
    this.displayed=value;
  }

  canProject(revision:number) {
    return !this.sending && this.base===undefined && revision>=this.revision;
  }

  change(value:JsonValue) {
    if(this.displayed===undefined || JSON.stringify(this.displayed)===JSON.stringify(value)) return;
    if(this.base===undefined) this.base=this.displayed;
    this.displayed=value;
  }

  async flush(send:(state:JsonValue,base:JsonValue)=>Promise<number>) {
    if(this.sending || this.base===undefined) return false;
    this.sending=true;
    try {
      while(this.base!==undefined && this.displayed!==undefined){
        const base:JsonValue=this.base, value:JsonValue=this.displayed;
        this.base=undefined;
        try { this.revision=await send(value,base); }
        catch(error){ this.base=base;throw error; }
      }
      return true;
    } finally { this.sending=false; }
  }
}
