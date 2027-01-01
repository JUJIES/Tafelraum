export const canvasAgentProtocol: string;
export type AgentRect = {x:number;y:number;width:number;height:number};
export function isSelectionOnly(command:AgentCommand):boolean;
export type AgentReference = {elementId:string}|{key:string};
export type AgentPoint = {x:number;y:number};
type Stroke = {color?:string;strokeWidth?:number;strokeStyle?:'solid'|'dashed'|'dotted'};
export type AgentLabel = {text:string;fontSize:number;color?:string};
export type AgentOperation =
 | {type:'group'|'ungroup';targets:AgentReference[]}
 | {type:'move';targets:AgentReference[];dx:number;dy:number}
 | ({type:'style';target:AgentReference;fill?:string;fontSize?:number}&Stroke)
 | ({type:'line'|'arrow';key:string;start:AgentPoint|AgentReference;end:AgentPoint|AgentReference}&Stroke)
 | {type:'select';elementIds:string[]}
 | {type:'remove';mode:'erase'|'object'|'placement';elementIds:string[]}
 | {type:'text';key:string;x:number;y:number;text:string;fontSize:number;color?:string}
 | ({type:'shape';key:string;shape:'rectangle'|'ellipse'|'diamond';color?:string;fill:string;label?:AgentLabel}&AgentRect&Stroke)
 | {type:'material';key:string;path:string;replaceElementId?:string;x:number;y:number;width?:number;height?:number}
 | ({type:'transform';elementId:string;angle?:number}&AgentRect)
 | {type:'setText';elementId:string;text:string};
export type AgentCommand = {type:'inspect'}
 | {type:'apply';expectedRevision:string;operations:AgentOperation[];viewport?:{scrollX:number;scrollY:number;zoom:number}}
 | {type:'undo';expectedRevision:string;undoId:string}
 | {type:'clip';expectedRevision:string;number:number;replace:boolean;elementId?:string;rect?:AgentRect};
export function readCanvasAgentCommand(value:unknown):AgentCommand;

export function readClipFrames(value: unknown): import('./src/canvas/clip-frames').PresentationClip[];
export function canvasObjectFields(element: import('@excalidraw/excalidraw/element/types').ExcalidrawElement): {
  id:string; type:string; x:number; y:number; width:number; height:number; angle:number; locked:boolean;
  groupIds:readonly string[]; text?:string; fontSize?:number; containerId?:string; materialPath?:string;
};
