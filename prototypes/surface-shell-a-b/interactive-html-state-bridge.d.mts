import type { JsonValue } from "../../shared/live-canvas/protocol.ts";
export function mergeMaterialEdit(base:JsonValue, next:JsonValue, current:JsonValue):JsonValue;
export function installInteractiveHtmlStateBridge():void;
export function installInteractiveHtmlStateBridge(inertRoot:DocumentFragment):{
  controls:Array<{element:HTMLElement; explicit:boolean; base:string; key:string}>;
  getState?():{version:1; fields:Record<string, JsonValue>};
  applyState?(state:JsonValue):void;
};
