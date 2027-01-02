import { useCallback, useEffect, useRef } from 'react';
import { getFreeDrawSvgPath, sceneCoordsToViewportCoords } from '@excalidraw/excalidraw';
import type { ExcalidrawFreeDrawElement, ExcalidrawLinearElement } from '@excalidraw/excalidraw/element/types';
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import type { RoomInteractiveMaterial } from '../canvas/interactive-html-live';
import { useInkInput, type ExternalInkCommit } from '../canvas/useInkInput';

import type { InkBounds } from "../canvas/material-annotation-targets";

type InkElement = ExcalidrawFreeDrawElement | ExcalidrawLinearElement;

export function RoomInkInput({bounds,rollerAnchors,api,tool,color,width,materials,pendingInkIds,onCommit}:{
  api:ExcalidrawImperativeAPI|null;
  bounds?:InkBounds;
  rollerAnchors?:import("../canvas/roller-ink").ProjectedRollers;
  tool:'pen'|'marker';
  color:string;
  width:number;
  materials:readonly RoomInteractiveMaterial[];
  pendingInkIds:readonly string[];
  onCommit(stroke:ExternalInkCommit,center:{x:number;y:number}):void;
}){
  const previewId=useRef<string|null>(null);
  const activeId=useRef<string|null>(null);
  const previews=useRef(new Map<string,InkElement>());
  const painted=useRef(false);
  const previewPaths=useRef(new WeakMap<ExcalidrawFreeDrawElement,Path2D>());
  const materialsRef=useRef(materials);materialsRef.current=materials;
  const canvasRef=useRef<HTMLCanvasElement>(null);

  const paint=useCallback(()=>{
    const canvas=canvasRef.current;
    if(!api||!canvas)return;
    const active=activeId.current ? previews.current.get(activeId.current) : undefined;
    const pending=previews.current.size>(active?1:0) && materialsRef.current.length>0;
    const visible=!!active||pending;
    // Clear the last overlay once on release or cancellation.
    if(!visible&&!painted.current)return;
    const rect=canvas.getBoundingClientRect();
    const ratio=window.devicePixelRatio||1;
    const width=Math.max(1,Math.round(rect.width*ratio)),height=Math.max(1,Math.round(rect.height*ratio));
    if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height;}
    const context=canvas.getContext('2d');if(!context)return;
    context.setTransform(ratio,0,0,ratio,0,0);
    context.clearRect(0,0,rect.width,rect.height);
    painted.current=visible;
    if(!visible)return;
    const state=api.getAppState(),zoom=state.zoom.value;
    const draw=(element:InkElement)=>{
      const origin=sceneCoordsToViewportCoords({sceneX:element.x,sceneY:element.y},state);
      context.globalAlpha=element.opacity/100;
      if(element.type==='freedraw'){
        context.save();
        context.translate(origin.x-rect.left,origin.y-rect.top);
        context.scale(zoom,zoom);
        context.fillStyle=element.strokeColor;
        // Each preview update creates a new native element. Reuse its local
        // path across materials and camera changes, keeping transforms live.
        let path=previewPaths.current.get(element);
        if(!path){
          path=new Path2D(getFreeDrawSvgPath(element));
          previewPaths.current.set(element,path);
        }
        context.fill(path);
        context.restore();
        return;
      }
      context.beginPath();
      element.points.forEach(([x,y],index)=>{
        const px=origin.x-rect.left+x*zoom,py=origin.y-rect.top+y*zoom;
        if(index===0)context.moveTo(px,py);else context.lineTo(px,py);
      });
      context.fillStyle=element.backgroundColor;context.fill('evenodd');
    };
    // A released stroke is already in the viewer scene. Only HTML frames
    // obscure it until the confirmed annotations arrive.
    if(pending){
      // A single nonzero clip covers the union of the worksheets. Painting
      // per frame would darken translucent markers where two sheets overlap.
      context.save();
      context.beginPath();
      for(const material of materialsRef.current){
        const center=sceneCoordsToViewportCoords({sceneX:material.x+material.width/2,sceneY:material.y+material.height/2},state);
        context.save();
        context.translate(center.x-rect.left,center.y-rect.top);
        context.rotate(material.angle);
        context.rect(-material.width*zoom/2,-material.height*zoom/2,material.width*zoom,material.height*zoom);
        context.restore();
      }
      context.clip();
      for(const element of previews.current.values())if(element!==active)draw(element);
      context.restore();
    }
    // Draw the live tip once across the board, including any worksheets.
    if(active)draw(active);
  },[api]);

  const onTransient=useCallback((element:InkElement|null)=>{
    if(element)previews.current.set(element.id,element);
    else if(activeId.current)previews.current.delete(activeId.current);
    paint();
  },[paint]);
  const handlePreviewChange=useCallback((id:string|null)=>{
    activeId.current=id;
    if(!id)paint();
  },[paint]);
  const { startInkStroke } = useInkInput(api,tool,color,width,previewId,handlePreviewChange,undefined,{commit:onCommit,preview:onTransient},undefined,bounds,rollerAnchors);

  useEffect(()=>{
    const keep=new Set(pendingInkIds);
    if(activeId.current)keep.add(activeId.current);
    for(const id of previews.current.keys())if(!keep.has(id))previews.current.delete(id);
    paint();
  },[pendingInkIds,paint]);
  useEffect(()=>{
    if(!api)return;
    const change=api.onChange(paint);
    const observer=new ResizeObserver(paint);
    if(canvasRef.current)observer.observe(canvasRef.current);
    paint();
    return()=>{change();observer.disconnect();};
  },[api,paint]);

  return <div className="room-ink-input" onPointerDownCapture={event=>{startInkStroke(event,false);}}>
    <canvas ref={canvasRef} className="interactive"/>
  </div>;
}
