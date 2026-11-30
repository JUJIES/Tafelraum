import type { JsonValue } from "../../shared/live-canvas/protocol.ts";
export function mergeMaterialEdit(base:JsonValue, next:JsonValue, current:JsonValue):JsonValue;
export function installInteractiveHtmlStateBridge(mergeEdit:typeof mergeMaterialEdit):void;
