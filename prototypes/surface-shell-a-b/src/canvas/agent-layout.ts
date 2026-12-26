import type {ExcalidrawElement} from '@excalidraw/excalidraw/element/types';
import type {AgentRect} from '../../canvas-agent-protocol.d.mts';

type View = {scrollX:number;scrollY:number;width:number;height:number;zoom:number};
type Box = AgentRect & {angle:number};

// Linear elements can start at their rightmost point. Use the actual path extent.
export function sceneBox(e:Box):AgentRect {
  let {x,y,width,height}=e;
  if('points' in e && Array.isArray(e.points) && e.points.length){
    let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
    for(const [px,py] of e.points){
      left=Math.min(left,px); top=Math.min(top,py);
      right=Math.max(right,px); bottom=Math.max(bottom,py);
    }
    x+=left; y+=top; width=right-left; height=bottom-top;
  }
  const c=Math.abs(Math.cos(e.angle)),s=Math.abs(Math.sin(e.angle));
  const w=c*width+s*height,h=c*height+s*width;
  return {x:x+(width-w)/2,y:y+(height-h)/2,width:w,height:h};
}

export function canvasLayout(elements:readonly ExcalidrawElement[],v:View){
  const visible={x:-v.scrollX,y:-v.scrollY,width:v.width/v.zoom,height:v.height/v.zoom};
  const cols=32,rows=24,dx=visible.width/cols,dy=visible.height/rows;
  if(!(dx>0&&dy>0))return undefined;
  const occupied=new Uint8Array(cols*rows);
  const clipped:string[]=[],textOverlaps:string[][]=[];
  let outside=0,comparisons=0;
  const texts:{id:string;box:AgentRect}[]=[];
  for(const element of elements){
    const box=sceneBox(element);
    const x=box.x-visible.x,y=box.y-visible.y,r=x+box.width,b=y+box.height;
    if(r<0||b<0||x>visible.width||y>visible.height){outside++;continue;}
    if((x<0||y<0||r>visible.width||b>visible.height)&&clipped.length<12)clipped.push(element.id);
    // Mark whole grid cells including stroke clearance. Never report a partially occupied cell as free.
    const pad=Math.max(2,element.strokeWidth/2);
    const first=Math.max(0,Math.floor((x-pad)/dx)),last=Math.min(cols,Math.ceil((r+pad)/dx));
    for(let i=Math.max(0,Math.floor((y-pad)/dy));i<Math.min(rows,Math.ceil((b+pad)/dy));i++)
      occupied.fill(1,i*cols+first,i*cols+last);
    if(element.type!=='text'||textOverlaps.length>=12||comparisons>=16000)continue;
    for(const other of texts){
      if(++comparisons>16000||textOverlaps.length>=12)break;
      const t=other.box;
      if(box.x<t.x+t.width&&box.x+box.width>t.x&&box.y<t.y+t.height&&box.y+box.height>t.y)
        textOverlaps.push([other.id,element.id]);
    }
    texts.push({id:element.id,box});
  }
  let free:AgentRect|undefined,best=0;
  for(let top=0;top<rows;top++){
    const blocked=new Uint8Array(cols);
    for(let bottom=top;bottom<rows;bottom++){
      let run=0;
      for(let j=0;j<cols;j++){
        blocked[j]|=occupied[bottom*cols+j];
        run=blocked[j]?0:run+1;
        const height=bottom-top+1;
        if(run*height>best){
          best=run*height;
          free={x:visible.x+(j-run+1)*dx,y:visible.y+top*dy,width:run*dx,height:height*dy};
        }
      }
    }
  }
  return {visible,free,clipped,outside,textOverlaps,limited:comparisons>=16000||clipped.length>=12||textOverlaps.length>=12};
}

// A single real anchor is enough. Never infer a destination for a key or a selection.
export function workAnchor(operations:readonly import('../../canvas-agent-protocol.mjs').AgentOperation[],
  elements:readonly ExcalidrawElement[]){
  const byId=new Map(elements.filter(e=>!e.isDeleted).map(e=>[e.id,e]));
  for(const op of operations){
    if(op.type==='shape'||op.type==='text')return {x:op.x,y:op.y};
    const refs=op.type==='line'||op.type==='arrow'?[op.start,op.end]
      :'targets' in op?op.targets:'target' in op?[op.target]:'elementId' in op?[op]:[];
    for(const ref of refs){
      if('x' in ref && !('elementId' in ref))return {x:ref.x,y:ref.y};
      if('elementId' in ref&&typeof ref.elementId==='string'){
        const e=byId.get(ref.elementId);
        if(e){const {x,y}=sceneBox(e);return {x,y};}
      }
    }
  }
}
