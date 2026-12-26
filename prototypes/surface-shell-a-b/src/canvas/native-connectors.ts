import * as engine from '@excalidraw/excalidraw';
import type {ExcalidrawElement, ExcalidrawFlowchartNodeElement as Node, ExcalidrawLinearElement, ExcalidrawTextElement} from '@excalidraw/excalidraw/element/types';
import {richTextOf} from './rich-text.ts';
import {isBasicShapeElement} from './shape-colors.ts';

type Point = {x:number;y:number};
type Endpoint = Point | Node;
type Stroke = Pick<ExcalidrawElement,'strokeColor'|'strokeWidth'|'strokeStyle'>;

export function connectorNode(element: ExcalidrawElement): Node {
  if (!isBasicShapeElement(element) || element.width<=0 || element.height<=0)
    throw Error('Pfeile können nur an einfache Formen gebunden werden.');
  return element as Node;
}

function center(point: Endpoint): Point {
  return 'type' in point ? {x:point.x+point.width/2,y:point.y+point.height/2} : point;
}

// Cast the centre ray in the rotated node's local axes. The engine computes
// the actual binding (focus/gap) from the resulting endpoints.
function endpoint(node:Endpoint, other:Point):Point {
  if (!('type' in node)) return node;
  const {x,y}=center(node), dx=other.x-x, dy=other.y-y;
  const c=Math.cos(node.angle), s=Math.sin(node.angle);
  const u=Math.abs(dx*c+dy*s)*2/node.width, v=Math.abs(dy*c-dx*s)*2/node.height;
  const divisor=node.type==='ellipse'?Math.hypot(u,v):node.type==='diamond'?u+v:Math.max(u,v);
  const distance=1/divisor+5/Math.hypot(dx,dy);
  return {x:x+dx*distance,y:y+dy*distance};
}

export function nativeConnector(type:'line'|'arrow', start:Endpoint, end:Endpoint, stroke:Stroke) {
  const a=center(start), b=center(end);
  const from=endpoint(start,b), to=endpoint(end,a);
  const dx=to.x-from.x, dy=to.y-from.y;
  if (!(dx*(b.x-a.x)+dy*(b.y-a.y)>0) || Math.hypot(dx,dy)<1 || Math.max(Math.abs(dx),Math.abs(dy))>20000)
    throw Error('Verbindung zu kurz, zu lang oder Ziele überlappen sich.');
  const nodes=[start,end].filter((point):point is Node=>'type' in point);
  const result=engine.convertToExcalidrawElements([
    ...nodes.map(({id,type,x,y,width,height,angle})=>({id,type,x,y,width,height,angle})),
    {type, id:crypto.randomUUID(), x:from.x,y:from.y,width:Math.abs(dx),height:Math.abs(dy),
      points:[[0,0],[dx,dy]] as ExcalidrawLinearElement['points'],roughness:0,...stroke,
      ...('type' in start?{start:{id:start.id}}:{}),...('type' in end?{end:{id:end.id}}:{})},
  ],{regenerateIds:false});
  const edge=result[nodes.length];
  if ((edge.type!=='arrow'&&edge.type!=='line') ||
      ('type' in start && edge.startBinding?.elementId!==start.id) ||
      ('type' in end && edge.endBinding?.elementId!==end.id)) throw Error('Pfeilbindung fehlgeschlagen.');
  return edge;
}

export function layoutShapeLabel(shape:Node, original:ExcalidrawTextElement, value=original.originalText??original.text) {
  if(original.locked||richTextOf(original)||original.containerId!==shape.id)
    throw Error('Gesperrte oder formatierte Beschriftung.');
  const {x,y,width,height,type,angle}=shape;
  const [box,text]=engine.convertToExcalidrawElements([{type,x,y,width,height,angle,
    label:{text:value,fontFamily:original.fontFamily,fontSize:original.fontSize,
      textAlign:original.textAlign,verticalAlign:original.verticalAlign}}]);
  if(text?.type!=='text'||box.height>height||box.width>width)throw Error('Zu wenig Platz für die Beschriftung.');
  return engine.newElementWith(original,{x:text.x,y:text.y,width:text.width,height:text.height,
    originalText:text.originalText,text:text.text,angle});
}

type Change = {original:ExcalidrawElement;updated:ExcalidrawElement};

// API-driven moves bypass Excalidraw's pointer gesture. Update dependants
// in the same draft so Room history and agent undo see the complete change.
export function followShapeBindings(shape:Node, source:readonly ExcalidrawElement[], changes:Change[]) {
  const live=(id:string)=>source.find(e=>e.id===id&&!e.isDeleted);
  for(const binding of shape.boundElements??[]){
    const original=live(binding.id);
    if(!original)continue;
    if(original.locked)throw Error('Eine Bindung ist gesperrt.');
    if(original.type==='text'&&original.containerId===shape.id){
      const updated=layoutShapeLabel(shape,original);
      const previous=changes.find(change=>change.original===original);
      if(previous)previous.updated=updated;
      else changes.push({original,updated});
    }else if(original.type==='arrow'){
      if(original.points.length!==2||original.angle||('elbowed' in original&&original.elbowed)||original.boundElements?.length)
        throw Error('Komplexen Pfeil über die Lehreransicht bearbeiten.');
      const resolve=(id:string|undefined,index:number)=>{
        if(!id)return {x:original.x+original.points[index][0],y:original.y+original.points[index][1]};
        const node=id===shape.id?shape:live(id);
        if(!node)throw Error('Pfeilziel fehlt.');
        return connectorNode(node);
      };
      const {strokeColor,strokeStyle,strokeWidth}=original;
      const edge=nativeConnector('arrow',resolve(original.startBinding?.elementId,0),
        resolve(original.endBinding?.elementId,1),{strokeColor,strokeStyle,strokeWidth});
      const {x,y,width,height,points,startBinding,endBinding}=edge;
      changes.push({original,updated:engine.newElementWith(original,{x,y,width,height,points,startBinding,endBinding})});
    }
  }
}
