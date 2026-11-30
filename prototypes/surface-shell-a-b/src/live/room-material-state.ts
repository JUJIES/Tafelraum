import { mergeMaterialEdit } from "../../interactive-html-state-bridge.mjs";
import { LIMITS, type JsonValue } from '../../../../shared/live-canvas/protocol.ts';

export type RoomMaterialStateCommand = {
  type:'material-state'; channel:string; generation:number; instanceId:string;
  baseState:JsonValue; state:JsonValue;
};

function boundedState(value:unknown):value is JsonValue {
  try {
    const text=JSON.stringify(value);
    return Boolean(text)&&new TextEncoder().encode(text).byteLength<=LIMITS.interactiveStateBytes
      &&JSON.parse(text)!==undefined;
  } catch { return false; }
}

export function validRoomMaterialStateCommand(value:unknown):value is RoomMaterialStateCommand {
  if(!value||typeof value!=='object')return false;
  const command=value as Partial<RoomMaterialStateCommand>;
  return command.type==='material-state'&&typeof command.channel==='string'
    &&Number.isSafeInteger(command.generation)&&command.generation!>0
    &&typeof command.instanceId==='string'&&command.instanceId.length>0&&command.instanceId.length<=80
    &&boundedState(command.baseState)&&boundedState(command.state);
}

/** Shared with Remote and with the iframe where incoming edits are applied. */
export function mergeRoomMaterialState(base:JsonValue,next:JsonValue,current:JsonValue):JsonValue {
  const merged=mergeMaterialEdit(base,next,current);
  if(!boundedState(merged))throw new Error('Der gemeinsame Materialzustand ist zu groß.');
  return merged;
}
