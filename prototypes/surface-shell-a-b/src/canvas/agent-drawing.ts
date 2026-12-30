import {convertToExcalidrawElements, FONT_FAMILY, newElementWith} from '@excalidraw/excalidraw';
import type {ExcalidrawElement as Element} from '@excalidraw/excalidraw/element/types';
import type {AgentOperation,AgentReference} from '../../canvas-agent-protocol.mjs';
import {connectorNode,nativeConnector} from './native-connectors.ts';
import {isBasicShapeElement,shapeTextColor} from './shape-colors.ts';
import {richTextOf} from './rich-text-scene.ts';

type Drawing = Extract<AgentOperation,{type:'shape'|'text'|'line'|'arrow'}>;

export function drawNative(op:Drawing, ink:string, resolve:(ref:AgentReference)=>Element) {
  const strokeColor=op.color??ink;
  if(op.type==='text')return convertToExcalidrawElements([{type:'text',x:op.x,y:op.y,text:op.text,
    fontFamily:FONT_FAMILY.Nunito,fontSize:op.fontSize,strokeColor}]);
  const stroke={strokeColor,strokeWidth:op.strokeWidth??1.5,strokeStyle:op.strokeStyle??'solid' as const};
  if(op.type==='shape'){
    const label=op.label && {text:op.label.text,fontFamily:FONT_FAMILY.Nunito,fontSize:op.label.fontSize,
      strokeColor:op.label.color??(op.fill==='transparent'?ink:shapeTextColor('solid',op.fill,ink))};
    const added=convertToExcalidrawElements([{type:op.shape,x:op.x,y:op.y,width:op.width,height:op.height,
      ...stroke,backgroundColor:op.fill,fillStyle:'solid',roughness:0,label}]);
    if(added[0].width>20000||added[0].height>20000)throw Error('Beschriftete Form überschreitet die Canvasgrenze.');
    return added;
  }
  const point=(value:typeof op.start)=>'x' in value?value:connectorNode(resolve(value));
  return [nativeConnector(op.type,point(op.start),point(op.end),stroke)];
}

export function styleNative(element:Element,op:Extract<AgentOperation,{type:'style'}>):Element {
  const {color,strokeWidth,strokeStyle,fill,fontSize}=op;
  if(element.type==='text'&&!element.containerId&&!richTextOf(element)&&!element.customData?.materialKind){
    if(fill||strokeWidth||strokeStyle)throw Error('Text unterstützt nur Farbe und Schriftgröße.');
    if(fontSize && (!element.autoResize || element.boundElements?.length))
      throw Error('Schriftgröße nur für freien Text mit automatischer Breite ändern.');
    const [measurement]=fontSize?convertToExcalidrawElements([{type:'text',x:element.x,y:element.y,
      text:element.originalText??element.text,fontFamily:element.fontFamily,fontSize}]):[];
    return newElementWith(element,{strokeColor:color??element.strokeColor,
      ...(measurement?{fontSize,width:measurement.width,height:measurement.height}:{})});
  }
  const shape=isBasicShapeElement(element);
  const edge=(element.type==='line'||element.type==='arrow')&&!Object.keys(element.customData??{}).length;
  if((!shape&&!edge)||fontSize||(!shape&&fill))throw Error('Stil passt nicht zum Zeichenobjekt.');
  return newElementWith(element,{strokeColor:color??element.strokeColor,strokeWidth:strokeWidth??element.strokeWidth,
    strokeStyle:strokeStyle??element.strokeStyle,...(fill?{backgroundColor:fill,fillStyle:'solid'}:{})});
}

// A group is an ordinary engine group. Take only explicit drawing roots and their
// labels. Never expand a command to other group members, materials or teacher ink.
export function editDrawingSet(
  scene:readonly Element[],op:Extract<AgentOperation,{targets:AgentReference[]}>,
  resolve:(ref:AgentReference)=>Element,
){
  const roots=op.targets.map(resolve);
  const ids=new Set(roots.map(e=>e.id));
  if(ids.size!==roots.length||roots.some(e=>e.type==='text'&&e.containerId))
    throw Error('Jeden Träger genau einmal angeben. Beschriftungen folgen automatisch.');
  for(const e of roots)for(const binding of e.boundElements??[]){
    if(binding.type==='text'){
      const label=resolve({elementId:binding.id});
      if(label.type!=='text'||label.containerId!==e.id)throw Error('Ungültige Beschriftung.');
      ids.add(label.id);
    }
  }
  const group=op.type==='group'?crypto.randomUUID():roots[0].groupIds[0];
  const existing=new Set<string>();
  for(const e of scene){
    if(e.isDeleted||!ids.has(e.id))continue;
    if(e.locked||e.frameId||Object.keys(e.customData??{}).length||
      !(e.type==='line'||e.type==='arrow'||e.type==='text'&&!richTextOf(e)||isBasicShapeElement(e)))
      throw Error('Nur einfache, entsperrte Zeichnungen und Texte ohne Material oder Annotationen gemeinsam bearbeiten.');
    if(e.groupIds.length>1||e.groupIds.some(id=>id.includes(':'))||
      (op.type==='group'&&e.groupIds.length)||(op.type==='ungroup'&&(!group||e.groupIds[0]!==group)))
      throw Error('Nur freie Objekte gruppieren oder eine vollständige einfache Gruppe auflösen.');
    for(const id of e.groupIds)existing.add(id);
    if(e.boundElements?.some(b=>!ids.has(b.id))||e.type==='arrow'&&[e.startBinding,e.endBinding].some(b=>b&&!ids.has(b.elementId)))
      throw Error('Alle verbundenen Formen und Pfeile gemeinsam angeben.');
  }
  if(scene.some(e=>!e.isDeleted&&!ids.has(e.id)&&e.groupIds.some(id=>existing.has(id))))
    throw Error('Die Gruppe ist unvollständig.');
  return scene.map(e=>{
    if(!ids.has(e.id))return e;
    if(op.type==='move'){
      const x=e.x+op.dx,y=e.y+op.dy;
      if(Math.abs(x)>100000||Math.abs(y)>100000)throw Error('Ziel außerhalb der Tafelgrenzen.');
      return newElementWith(e,{x,y});
    }
    return newElementWith(e,{groupIds:op.type==='group'?[group]:[]});
  });
}
