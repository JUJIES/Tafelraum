import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { GripVertical } from 'lucide-react';
import { t } from '../i18n';
import { clampRoomToolbarPosition, type RoomToolbarPosition, type RoomToolbarSize } from './room-toolbar-position';

// Keep position across waiting frames. Dragging the grip should update only
// the toolbar, even when the selection tool projects many editable objects.
export function RoomToolbar({visible, toolsOpen, hasKeypad, onMoveStart, controls, children}: {
  visible: boolean;
  toolsOpen: boolean;
  hasKeypad: boolean;
  onMoveStart(): void;
  controls: ReactNode;
  children: ReactNode;
}) {
  const [toolbarPosition,setToolbarPosition]=useState<RoomToolbarPosition|null>(null);
  const [toolbarDragging,setToolbarDragging]=useState(false);
  const toolbarRef=useRef<HTMLDivElement>(null);
  const toolbarDrag=useRef<{pointerId:number;startX:number;startY:number;origin:RoomToolbarPosition;size:RoomToolbarSize}|null>(null);
  const toolbarSize=():RoomToolbarSize=>({width:toolbarRef.current?.offsetWidth??0,height:toolbarRef.current?.offsetHeight??0});
  const viewportSize=():RoomToolbarSize=>({width:window.innerWidth,height:window.innerHeight});
  const startToolbarDrag=(event:ReactPointerEvent<HTMLButtonElement>)=>{
    if(event.button!==0||!toolbarRef.current)return;
    event.preventDefault();event.stopPropagation();
    const rect=toolbarRef.current.getBoundingClientRect();
    toolbarDrag.current={pointerId:event.pointerId,startX:event.clientX,startY:event.clientY,
      origin:{x:rect.left,y:rect.top},size:{width:rect.width,height:rect.height}};
    event.currentTarget.setPointerCapture(event.pointerId);
    setToolbarPosition({x:rect.left,y:rect.top});setToolbarDragging(true);onMoveStart();
  };
  const moveToolbar=(event:ReactPointerEvent<HTMLButtonElement>)=>{
    const drag=toolbarDrag.current;
    if(!drag||drag.pointerId!==event.pointerId)return;
    event.preventDefault();event.stopPropagation();
    setToolbarPosition(clampRoomToolbarPosition({x:drag.origin.x+event.clientX-drag.startX,
      y:drag.origin.y+event.clientY-drag.startY},drag.size,viewportSize()));
  };
  const finishToolbarDrag=(event:ReactPointerEvent<HTMLButtonElement>)=>{
    if(toolbarDrag.current?.pointerId!==event.pointerId)return;
    event.preventDefault();event.stopPropagation();
    toolbarDrag.current=null;setToolbarDragging(false);
    if(event.currentTarget.hasPointerCapture(event.pointerId))event.currentTarget.releasePointerCapture(event.pointerId);
  };
  const moveToolbarWithKeyboard=(event:ReactKeyboardEvent<HTMLButtonElement>)=>{
    const direction:Record<string,RoomToolbarPosition>={ArrowLeft:{x:-1,y:0},ArrowRight:{x:1,y:0},ArrowUp:{x:0,y:-1},ArrowDown:{x:0,y:1}};
    const step=direction[event.key];
    if(!step||!toolbarRef.current)return;
    event.preventDefault();onMoveStart();
    const rect=toolbarRef.current.getBoundingClientRect(),distance=event.shiftKey?48:24;
    setToolbarPosition(clampRoomToolbarPosition({x:rect.left+step.x*distance,y:rect.top+step.y*distance},
      {width:rect.width,height:rect.height},viewportSize()));
  };
  useEffect(()=>{
    const keepVisible=()=>setToolbarPosition(position=>position
      ?clampRoomToolbarPosition(position,toolbarSize(),viewportSize()):null);
    window.addEventListener('resize',keepVisible);
    return()=>window.removeEventListener('resize',keepVisible);
  },[]);
  if (!visible) return null;
  return <div ref={toolbarRef} className={`room-tools${!toolbarPosition&&hasKeypad?' has-keypad':''}${toolsOpen?' is-open':''}${toolbarDragging?' is-dragging':''}${toolbarPosition&&toolbarPosition.y<76?' is-near-top':''}`}
    style={toolbarPosition?{left:toolbarPosition.x,top:toolbarPosition.y,bottom:'auto',transform:'none'}:undefined}>
    <div className="room-tools__items" role="toolbar" aria-label={t("Werkzeuge vorne")} aria-hidden={!toolsOpen} inert={!toolsOpen}>
      <button className="room-tools__drag" type="button" aria-label={t("Werkzeugleiste verschieben")} title={t("Werkzeugleiste verschieben")}
        onPointerDown={startToolbarDrag} onPointerMove={moveToolbar} onPointerUp={finishToolbarDrag} onPointerCancel={finishToolbarDrag}
        onLostPointerCapture={finishToolbarDrag} onKeyDown={moveToolbarWithKeyboard}><GripVertical aria-hidden="true" strokeWidth={2}/></button>
      {controls}
    </div>
    {children}
  </div>;
}
