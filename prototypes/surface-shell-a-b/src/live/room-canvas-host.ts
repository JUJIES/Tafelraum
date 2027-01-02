import { rollerFinish } from "../canvas/roller-material.ts";
import { freeCoverIntersection } from "../canvas/canvas-cover-geometry.ts";
import { isFreeCover, roomMaterialElements } from "./room-material-elements.ts";
import { annotationScrollProjection } from "../canvas/annotation-move.ts";
import { applyRollerPreview, type RollerPreview } from "./roller-preview.ts";
import { movingRollers } from "../canvas/roller-motion.ts";
import { isCalculatorWidget, type CalculatorRuntime, type CalculatorWidget, type CalculatorState } from '../widgets/calculator/runtime.ts';
import type { WheelState } from '../widgets/wheel/runtime.ts';
import type { RollerScene } from "./public-projection";
import { canvasBackgrounds } from "../theme-preferences.ts";
import { SceneChangeTracker } from "./scene-change-tracker.ts";
import {reportRoomVideoStatus,clearRoomVideoStatus,pauseRoomVideoStatus,validRoomVideoStatus,validRoomVideoCommand,subscribeRoomVideoCommands,type RoomVideoCommand} from './room-video-status.ts';
import {setAppMirrorRoomActive} from "../canvas/embedded-app-mirror.ts";
import { coveredInk, rollerShields, overlapsRoller } from "../canvas/roller-ink.ts";
import {isErasableInk,withoutTemporaryEraserState,withTemporaryEraserState} from '../canvas/eraser-policy.ts';
import {editedTextNote} from "../canvas/text-box-transform.ts";
import {isMaterialAnnotationTarget,materialContainsPoint} from '../canvas/material-annotation-targets.ts';
import { isWheelWidget, type WheelRuntime, type WheelWidget } from '../widgets/wheel/runtime.ts';
import { timerIntersectsViewport, validRoomCalculatorCommand, type RoomCalculatorCommand, validRoomWheelCommand, type RoomWheelCommand, validRoomTimerCommand, type RoomTimerCommand } from "./room-timer.ts";
import { changesTimerConfig, isTimerWidget, type TimerRuntime, type TimerWidget } from "../widgets/timer.ts";
import { invoke, isTauri } from '@tauri-apps/api/core';
import { hasActiveCanvasEdit } from '../canvas/canvas-edit-state.ts';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import type {ExcalidrawElement} from '@excalidraw/excalidraw/element/types';
import { CaptureUpdateAction, newElementWith } from '@excalidraw/excalidraw';
import type { ClipFrame, ClipScrollAnchor } from '../canvas/clip-frames.ts';
import { getInteractiveHtmlFocus, getInteractiveHtmlScroll, getInteractiveHtmlState, subscribeInteractiveHtmlFocus, subscribeInteractiveHtmlScroll, showInteractiveHtmlRoomFocus, type RoomInteractiveMaterial } from '../canvas/interactive-html-live.ts';
import { getPublicViewport, createPublicProjector, type PublicProjection } from './public-projection.ts';
import type { HostPointerChannel } from './host-pointer-channel.ts';
import type { InkPreviewPatch, PublicElement, Scene, Viewport } from '../../../../shared/live-canvas/protocol.ts';
import { boundedCamera } from './viewer-camera.ts';
import { createHostPointerChannel } from './host-pointer-channel.ts';
import { roomTargetContainsMedia, roomTargetMedia } from './room-media-presentation.ts';
import { isRoomMediaElement, roomMediaFromElement, type RoomMedia, type RoomMediaPlayback } from './room-media.ts';
import { attachNewAnnotationsToCanvasTargets } from '../canvas/image-annotation-groups.ts';
import { roomInkElement, validRoomInkCommand, type RoomInkCommand } from './room-ink.ts';
import { RoomMarkerPreparation, type PreparedMarker } from './room-marker.ts';
import { RoomActionHistory, validRoomHistoryCommand, type RoomHistoryCommand } from './room-history.ts';
import { mergeRoomMaterialState, validRoomMaterialStateCommand, type RoomMaterialStateCommand } from './room-material-state.ts';
import { transformRoomAnnotation, validRoomObjectCommand, type RoomObject, type RoomObjectCommand, type RoomVisibleObject } from './room-object-edit.ts';

import type { RoomHtmlScrollMessage } from './room-html-scroll.ts';
import { readRoomHtmlFocusMessage, type RoomHtmlFocusMessage } from './room-html-focus.ts';
import {RoomHtmlPlaybackHost,type RoomPlaybackMessage} from './room-html-playback.ts';
import {prepareHtmlPlaybackRoom,setHtmlPlaybackRoomActive} from '../canvas/interactive-html-live.ts';

export type RoomPreview = {
  roomWaiting?: boolean; scene: Scene & RollerScene; assets: {id:string;blob:Blob}[];
  renderVersion:number; roomTimers?: TimerWidget[]; roomWheels?: WheelWidget[]; roomCalculators?: CalculatorWidget[]; roomMedia?: RoomMedia | null;
};
export type RoomTarget = {kind:'waiting'} | { kind:'canvas' } | { kind:'clip'; clip:ClipFrame; scrollAnchor?:ClipScrollAnchor } | { kind:'material'; id:string; title:string; cueId?:string; number?:number };
export const nativeMacRoom = () => isTauri() && /Macintosh|Mac OS X/.test(navigator.userAgent);
type CloseAction = 'close'|'closeAndMirror'|'abort';
type DisplayAction = 'reserve'|'isOpen'|'start'|'choose'|'recover'|'boardSettings'|'show'|'confirm'|'abort'|'close'|'closeAndMirror';
type DisplayChoice = {paired:boolean; error:string|null};
function displayTransition(channel:string, action:'choose'):Promise<DisplayChoice>;
function displayTransition(channel:string, action:Exclude<DisplayAction,'choose'>,selection?:[string,string]|null):Promise<boolean>;
function displayTransition(channel:string, action:DisplayAction,selection?:[string,string]|null) {
  return invoke<boolean|DisplayChoice>('room_display_transition',{channel,action,selection});
}

export type RoomState = { active:boolean; ready:boolean; startup:'waiting'|'failed'|null; target:RoomTarget; mediaId:string|null; mediaFullscreenId:string|null; mediaError?:boolean; error:string|null; screen:{width:number;height:number}|null };
type RoomSceneCommand = RoomInkCommand|RoomHistoryCommand|RoomObjectCommand|RoomTimerCommand;
type RoomMessage = {type:'ready'; channel:string;width:number;height:number}
  | {type:'media-status';channel:string;generation:number;revision:number;id:string;sequence:number;status:unknown}
  | {type:'size';channel:string;width:number;height:number}
  | {type:'media-fullscreen-exit';channel:string;generation:number;id:string}
  | {type:'media-error';channel:string;generation:number;id:string;message:string}
  | {type:'shown'; channel:string; generation:number; revision:number} | RoomSceneCommand | RoomCalculatorCommand | RoomWheelCommand | RoomMaterialStateCommand | RoomHtmlFocusMessage | RoomPlaybackMessage;
type RoomFrame = {type:'frame';roomWaiting?:boolean; channel:string; scene:Scene; assets:{id:string;blob:Blob}[]; inkTargetAngle?:number; media?:RoomMedia|null;mediaFullscreen?:boolean;objects:RoomVisibleObject[];timers?:TimerWidget[];wheels?:WheelWidget[];calculators?:CalculatorWidget[]};

const waitingTarget:RoomTarget={kind:'waiting'};
const canvasTarget:RoomTarget = {kind:'canvas'};
const roomStartupTimeoutMs = 8_000;

/** One local presenter and one receiver. All edits enter the canonical host scene. */
export class RoomCanvasHost {
  readonly previewPointer=createHostPointerChannel();
  canMirror = false;
  private displayChoiceError:string|null=null;
  private reservation:Promise<boolean>|null=null;
  private nativeClosedChannel='';
  private failedClose:CloseAction|null=null;
  get retryCloseLabel(){return this.failedClose==='closeAndMirror'?'Beenden und Monitor spiegeln':null;}
  private mirrorRetryChannel: string|null = null;
  get canRetryMirroring() { return this.mirrorRetryChannel !== null; }
  state:RoomState = {active:false,ready:false,startup:null,target:waitingTarget,mediaId:null,mediaFullscreenId:null,error:null,screen:null};
  private listeners = new Set<() => void>();
  private previewListeners=new Set<() => void>();
  private preview:RoomPreview|null=null;
  private api:ExcalidrawImperativeAPI|null = null;
  private lessonId = '';
  private unsubscribes:(() => void)[] = [];
  private channel:BroadcastChannel|null = null;
  private htmlPlayback:RoomHtmlPlaybackHost|null=null;
  private stopping:Promise<void>|null=null;
  private starting:Promise<void>|null=null;
  private openingNativeWindow:Promise<void>|null=null;
  private startupTimer:ReturnType<typeof setTimeout>|undefined;
  private channelId = '';
  private browserWindow:Window|null = null;
  private stopVideoCommands:(()=>void)|null=null;
  private mediaLeaseTimer:ReturnType<typeof setInterval>|undefined;
  private windowTimer:ReturnType<typeof setInterval>|undefined;
  private unlisten:UnlistenFn|null = null;
  private stopScroll:(()=>void)|null=null;
  private clipHtmlScroll=new Map<string,{x:number;y:number}>();
  private stopFocus:(()=>void)|null=null;
  private roomFocus:RoomHtmlFocusMessage|null=null;
  private stopPointer:(()=>void)|null=null;
  private projector = createPublicProjector(() => this.materialChanged());
  private readonly materialEdits = new Map<string,RoomMaterialStateCommand[]>();
  private generation = 1;
  private revision = 0;
  private sceneVersion = 0;
  private fullProjection:{version:number;value:PublicProjection}|null = null;
  private materialProjection:{version:number;id:string;value:PublicProjection}|null = null;
  private sceneTracker = new SceneChangeTracker();
  private lastFiles: Map<string,{version?:number;dataURL:string}> | null = null;
  private inspectionTimer:ReturnType<typeof setTimeout>|undefined;
  private rollerFrameId:number|undefined;
  private cameraInspection=false;
  private lastInspectionAt:number|null=null;
  private markerDraft?:ExcalidrawElement;
  private inkPreviewId:string|null=null;
  private inkTimer:ReturnType<typeof setTimeout>|undefined;
  private lastInkAt=0;
  private inkWire:{localId:string;id:string;revision:number;element:PublicElement}|null=null;
  private receiverReady = false;
  private sentAssets = new Set<string>();
  private missingTarget = false;
  private neutralRevision = 0;
  private pendingPreview:{revision:number;value:RoomPreview}|null=null;
  private timer:ReturnType<typeof setTimeout>|undefined;
  private projecting = false;
  private dirty = false;
  private epoch = 0;
  private sharedViewport:Viewport|null = null;
  private mediaPlayback = new Map<string,RoomMediaPlayback>();
  private mediaAttempt = 0;
  private mediaLoading = false;
  private readonly marker = new RoomMarkerPreparation();
  private pendingActions:{command:RoomSceneCommand;receivedAt:number;marker?:PreparedMarker}[]=[];
  private actionFlushTimer:ReturnType<typeof setTimeout>|undefined;
  private roomHistory=new RoomActionHistory();
  private roomHistoryState='';
  private roomObjects:RoomObject[]=[];
  private roomObjectsRevision=0;
  private wheelRuntime:WheelRuntime|null=null;
  private stopWheels?:()=>void;
  attachWheels(runtime:WheelRuntime|null) {
    this.stopWheels?.();
    this.wheelRuntime=runtime;
    this.stopWheels=runtime?.subscribe(()=>this.sendWheels());
    this.sendWheels();
  }
  private calculatorRuntime:CalculatorRuntime|null=null;
  private stopCalculators?:()=>void;
  attachCalculators(runtime:CalculatorRuntime|null) {
    this.stopCalculators?.();
    this.calculatorRuntime=runtime;
    this.stopCalculators=runtime?.subscribe(()=>this.sendCalculators());
    this.sendCalculators();
  }
  private projectedWidgets<T extends CalculatorState | WheelState>(runtime:{getSnapshot():readonly T[]; get(id:string):T|undefined}|null) {
    const {target}=this.state;
    if(!runtime?.getSnapshot().length || target.kind==='waiting')return [];
    return this.roomObjects.flatMap(({sourceId,id,x,y,width,height,angle,version})=>{
      if(target.kind==='material' && target.id!==sourceId)return [];
      const state=runtime.get(sourceId);
      if(!state || target.kind==='clip'&&!timerIntersectsViewport({x,y,width,height,angle},target.clip))return [];
      return [{...state,id,x,y,width,height,angle,version}];
    });
  }
  private wheelFrames(){return this.projectedWidgets(this.wheelRuntime)}
  private calculatorFrames(){return this.projectedWidgets(this.calculatorRuntime)}
  private sendCalculators() {
    const calculators=this.calculatorFrames();
    if(this.state.active&&this.receiverReady)this.channel?.postMessage({type:'calculator-state',channel:this.channelId,
      generation:this.generation,revision:this.revision,calculators});
    if(this.preview)this.setPreview({...this.preview,roomCalculators:calculators});
    if(this.pendingPreview)this.pendingPreview={...this.pendingPreview,value:{...this.pendingPreview.value,roomCalculators:calculators}};
  }
  private applyCalculatorCommand(message:RoomCalculatorCommand) {
    const object=this.roomObjects.find(item=>item.id===message.id);
    if(!this.state.active || !this.state.ready || message.generation!==this.generation || !object
      || !this.calculatorFrames().some(item=>item.id===message.id && item.revision===message.revision)
      || !this.api?.getSceneElements().some(element=>element.id===object.sourceId && isCalculatorWidget(element)))return;
    void this.calculatorRuntime?.apply(object.sourceId,message.key,message.revision,message.sequence);
  }
  private sendWheels() {
    const wheels=this.wheelFrames();
    if(this.state.active&&this.receiverReady)this.channel?.postMessage({type:'wheel-state',channel:this.channelId,
      generation:this.generation,revision:this.revision,wheels});
    if(this.preview)this.setPreview({...this.preview,roomWheels:wheels});
    if(this.pendingPreview)this.pendingPreview={...this.pendingPreview,value:{...this.pendingPreview.value,roomWheels:wheels}};
  }
  private applyWheelCommand(message:RoomWheelCommand) {
    const object=this.roomObjects.find(item=>item.id===message.id);
    if(!this.state.active || !this.state.ready || message.generation!==this.generation || !object
      || !this.wheelFrames().some(wheel=>wheel.id===message.id)
      || !this.api?.getSceneElements().some(element=>element.id===object.sourceId && isWheelWidget(element))
      || !this.wheelRuntime?.apply(object.sourceId,message.action,message.revision))this.sendWheels();
  }
  private timerRuntime:TimerRuntime|null=null;
  private stopTimers:(()=>void)|null=null;
  private roomTimerGeometry:NonNullable<PublicProjection['roomTimers']>=[];

  attachTimers(runtime:TimerRuntime|null) {
    this.stopTimers?.();this.stopTimers=null;this.timerRuntime=runtime;
    if(runtime)this.stopTimers=runtime.subscribe(()=>this.sendTimers());
    this.sendTimers();
  }
  private timerFrames():TimerWidget[] {
    if(this.state.target.kind==='material'&&!this.api?.getSceneElements().some(e=>e.id===(this.state.target as {id:string}).id&&isTimerWidget(e)))return [];
    return this.roomTimerGeometry.flatMap(geometry=>{
      if(this.state.target.kind==='clip'&&!timerIntersectsViewport(geometry,this.state.target.clip))return [];
      const object=this.roomObjects.find(object=>object.id===geometry.id);
      const state=object&&this.timerRuntime?.get(object.sourceId);
      return state?[{...state,...geometry}]:[];
    });
  }
  private applyTimerCommand(message:RoomTimerCommand) {
    const timer=this.timerFrames().find(timer=>timer.id===message.id);
    const object=timer&&this.roomObjects.find(object=>object.id===timer.id);
    const before=object&&this.api?.getSceneElements().find(element=>element.id===object.sourceId);
    if(!this.state.active||!this.state.ready||!this.api||message.generation!==this.generation||!object||!before||!isTimerWidget(before)
      ||!this.timerRuntime?.apply(object.sourceId,message.action,message.revision,'room')){
      this.channel?.postMessage({type:'timer-error',channel:this.channelId,generation:this.generation,error:'Der Timer wurde inzwischen geändert.'});
      this.sendTimers();return;
    }
    if(changesTimerConfig(message.action)){
      const after=this.api?.getSceneElements().find(element=>element.id===object.sourceId);
      if(before&&after&&before.version!==after.version){
        this.roomHistory.recordChanges([{before,after}]);this.sendRoomHistoryState(true);
      }
    }
  }
  private sendTimers() {
    const timers=this.timerFrames();
    if(this.state.active&&this.receiverReady)this.channel?.postMessage({type:'timer-state',channel:this.channelId,
      generation:this.generation,revision:this.revision,timers});
    if(this.preview)this.setPreview({...this.preview,roomTimers:timers});
    if(this.pendingPreview)this.pendingPreview={...this.pendingPreview,value:{...this.pendingPreview.value,roomTimers:timers}};
  }


  subscribe = (listener:() => void) => {this.listeners.add(listener);return () => this.listeners.delete(listener);};
  getSnapshot = () => this.state;
  subscribePreview=(listener:()=>void)=>{this.previewListeners.add(listener);return()=>this.previewListeners.delete(listener);};
  getPreviewSnapshot=()=>this.preview;
  private update(patch:Partial<RoomState>) {
    const wasActive=this.state.active;
    if(patch.error===null)patch={...patch,error:this.failedClose ? this.state.error : this.displayChoiceError};
    if(patch.error!==undefined)patch={mediaError:false,...patch};
    if(patch.mediaId!==undefined&&patch.mediaId!==this.state.mediaId)this.mediaLoading=patch.mediaId!==null;
    this.state={...this.state,...patch};
    if(wasActive!==this.state.active)setAppMirrorRoomActive(this.state.active);
    if(patch.ready===false&&this.state.active)this.channel?.postMessage({
      type:'input-ready',channel:this.channelId,generation:this.generation,revision:this.revision,ready:false,
    });
    this.listeners.forEach(listener=>listener());
  }
  private setPreview(preview:RoomPreview|null){
    this.preview=preview;
    if(this.roomFocus&&!this.focusMaterial(this.roomFocus.instanceId))this.clearRoomFocus();
    this.previewListeners.forEach(listener=>listener());
  }
  private focusMaterial(instanceId:string|null) {
    return this.preview?.scene.generation===this.generation
      ?(this.preview.scene.materials as RoomInteractiveMaterial[]|undefined)?.find(material=>material.instanceId===instanceId
        &&material.roomLocalId&&!(material.cover?.width===1&&material.cover?.height===1)):undefined;
  }
  private clearRoomFocus(){this.roomFocus=null;showInteractiveHtmlRoomFocus(null);}

  private sendRoomHistoryState(force=false) {
    if(!this.api||!this.channel)return;
    const state=this.roomHistory.state(this.api.getSceneElementsIncludingDeleted());
    const signature=`${state.undo}:${state.redo}`;
    if(!force&&signature===this.roomHistoryState)return;
    this.roomHistoryState=signature;
    this.channel.postMessage({type:'history-state',channel:this.channelId,generation:this.generation,...state});
  }

  attach(api:ExcalidrawImperativeAPI|null,lessonId:string) {
    this.unsubscribes.forEach(stop=>stop());this.unsubscribes=[];
    // A replacement editor can have the same lesson ID but a different scene.
    // Invalidate pending projections together with the source sample.
    this.sceneVersion++;this.fullProjection=null;this.materialProjection=null;
    if (lessonId !== this.lessonId) {
      this.htmlPlayback?.clear();
      this.clipHtmlScroll.clear();
      this.generation++;this.revision=0;
      this.sentAssets.clear();this.missingTarget=false;
      this.neutralRevision=0;
      this.projector.stop();this.projector=createPublicProjector(() => this.materialChanged());
      this.sharedViewport=null;
      this.pendingPreview=null;
      this.mediaPlayback.clear();clearRoomVideoStatus();
      this.mediaAttempt=0;
      this.markerDraft=undefined;this.inkPreviewId=null;this.inkWire=null;clearTimeout(this.inkTimer);this.inkTimer=undefined;
      this.clearRoomActions();
      this.roomHistory.clear();this.roomHistoryState='';
      this.roomTimerGeometry=[];this.roomObjects=[];
      this.update({target:waitingTarget,mediaId:null,mediaFullscreenId:null,ready:false,error:null});this.setPreview(null);
      if(this.state.active&&this.receiverReady)this.publishWaiting('lesson-switch');
    }
    this.cancelInspection();
    this.api=api;this.lessonId=lessonId;this.sceneTracker=new SceneChangeTracker();this.lastFiles=null;this.lastInspectionAt=null;
    if (api) {
      this.unsubscribes=[api.onChange((_, __, ___, hint)=>this.changed(hint === "camera")),api.onScrollChange(()=>this.camera())];
      // The neutral frame clears the preceding lesson immediately. Confirm
      // waiting as the new lesson's output once its canvas is attached.
      if(this.state.target.kind==='waiting'&&this.neutralRevision===this.revision&&!this.pendingPreview)this.schedule(0);
    }
    this.changed();
  }

  start():Promise<void>{
    if(this.stopping)return this.stopping.then(()=>this.failedClose?undefined:this.start());
    if(this.failedClose)return Promise.resolve();
    return this.startAttempt(nativeMacRoom() && this.state.active);
  }
  boardBlocked(channel?:string){
    return this.state.active && !!channel && channel===this.channelId;
  }
  async openBoardSettings(){
    if(!this.state.ready || this.stopping || this.failedClose)return false;
    return displayTransition(this.channelId,'boardSettings').catch(()=>false);
  }
  chooseDisplay(){
    if(!this.state.ready || this.stopping || this.failedClose)return Promise.resolve();
    return this.trackStart(()=>this.changeDisplay(this.channelId));
  }
  private async changeDisplay(channel:string){
    this.canMirror=false;
    this.displayChoiceError=null;
    this.update({error:null});
    let paired=false, failure:string|null=null;
    try{
      const result=await displayTransition(channel,'choose');
      paired=result.paired===true;
      failure=result.error;
    }catch(error){failure=String(error);}
    if(this.channelId!==channel || this.stopping || this.failedClose)return;
    this.canMirror=paired;
    this.displayChoiceError=failure;
    this.update({error:failure});
  }
  private startAttempt(restart:boolean){return this.trackStart(()=>this.beginStart(restart));}
  private trackStart(run:()=>Promise<void>){
    if(this.starting)return this.starting;
    const pending=run().finally(()=>{if(this.starting===pending)this.starting=null;});
    this.starting=pending;
    return pending;
  }
  private async beginStart(restart:boolean) {
    if(this.stopping)await this.stopping;
    const restartTarget=restart?this.state.target:null;
    const restartLessonId=this.lessonId;
    if (this.state.active) {
      if(!restart){await this.showWindow();return;}
      // Reuse the window, but never the unconfirmed receiver or its channel.
      await this.stop(false);
    }
    if (!this.api) return;
    const startEpoch=this.epoch;
    try{await prepareHtmlPlaybackRoom();}catch(error){
      this.update({error:error instanceof Error?error.message:'Wiedergabe konnte nicht übernommen werden.'});return;
    }
    if(startEpoch!==this.epoch||!this.api){setHtmlPlaybackRoomActive(false);return;}
    // Prepare host-only audio in this deliberate teacher gesture, before Room commands arrive.
    this.timerRuntime?.prepareSound();
    const channelId=crypto.randomUUID();this.channelId=channelId;this.receiverReady=false;
    let placed = !nativeMacRoom();
    let pendingShown:MessageEvent|null = null;
    let nativeConfirmed = !nativeMacRoom();
    let confirming = false;
    let closedDuringStart = false;
    this.canMirror = false;
    this.mirrorRetryChannel = null;
    const channel=new BroadcastChannel(`tafelraum-room-${channelId}`);this.channel=channel;
    this.htmlPlayback=new RoomHtmlPlaybackHost(channel,channelId,()=>this.state.active&&this.state.ready?this.preview?.scene??null:null);
    channel.onmessage=(event:MessageEvent<RoomMessage>)=>{
      const message=event.data;
      if (!message || message.channel!==this.channelId) return;
      if(message.type==='html-playback'){this.htmlPlayback?.receive(message);return;}
      if (message.type==='room-html-focus') {
        const focus=readRoomHtmlFocusMessage(message);
        if(!focus||!this.state.active||!this.state.ready||focus.generation!==this.generation
          ||focus.revision!==this.preview?.scene.revision)return;
        if(focus.instanceId===null){this.clearRoomFocus();return;}
        const material=this.focusMaterial(focus.instanceId);
        if(!material?.roomLocalId)return;
        // A delayed blur cannot restore a field cleared or replaced in Room.
        if(!focus.active&&(this.roomFocus?.instanceId!==focus.instanceId||this.roomFocus.key!==focus.key))return;
        this.roomFocus=focus;
        showInteractiveHtmlRoomFocus({elementId:material.roomLocalId,key:focus.key!,active:focus.active,presence:focus.presence});
        return;
      }
      if (message.type==='ready') {
        if(this.receiverReady){
          if(this.state.ready)for(const [id,previous] of this.mediaPlayback){
            this.mediaPlayback.set(id,{...previous,playing:false,updatedAt:Date.now()});
            pauseRoomVideoStatus(id);
          }
          // A fresh hello needs a new frame and ACK, even on the same window and channel.
          pendingShown=null;
          this.pendingPreview=null;
          this.clearRoomFocus();
        }
        this.receiverReady=true;
        this.sentAssets.clear();
        this.update({ready:false,screen:{width:message.width,height:message.height}});
        this.sendRoomHistoryState(true);
        this.schedule(0);
        return;
      }
      if (message.type==='size') this.update({screen:{width:message.width,height:message.height}});
      if (message.type==='shown' && message.generation===this.generation && message.revision===this.revision && message.revision!==this.neutralRevision && this.pendingPreview?.revision===message.revision && !this.missingTarget){
        if (!nativeConfirmed) {
          pendingShown = new MessageEvent('message',{data:message});
          if (placed && !confirming) {
            confirming=true;
            void displayTransition(channelId,'confirm').then(paired=>{
              if(this.channel!==channel || this.stopping)return;
              this.canMirror=paired;
              nativeConfirmed=true;
              if(pendingShown)channel.dispatchEvent(pendingShown);
            }).catch(()=>{ /* The startup deadline handles failed native confirmation. */ });
          }
          return;
        }
        const wasReady=this.state.ready;
        const preview=this.pendingPreview?.revision===message.revision?this.pendingPreview.value:null;
        if(preview&&this.inkWire&&preview.scene.elements.some(element=>element.id===this.inkWire?.id))this.inkWire=null;
        clearTimeout(this.startupTimer);this.startupTimer=undefined;
        if(preview?.roomMedia?.id===this.state.mediaId)this.mediaLoading=false;
        if(!wasReady||this.state.error)this.update({ready:true,startup:null,error:null});
        if(preview&&this.preview?.scene.revision!==message.revision)this.setPreview(preview);
        this.channel?.postMessage({type:'input-ready',channel:this.channelId,generation:this.generation,revision:message.revision,ready:true});
        this.sendTeacherFocus();
        if(!wasReady){
          if(this.state.target.kind==='canvas')this.camera();
          this.scheduleInk(0);
        }
      }
      if(message.type==='media-status'&&message.generation===this.generation
        &&message.revision===this.preview?.scene.revision&&message.id===this.state.mediaId
        &&Number.isSafeInteger(message.sequence)&&message.sequence>=(this.mediaPlayback.get(message.id)?.commandSequence??0)
        &&validRoomVideoStatus(message.status)){
        this.mediaPlayback.set(message.id,{playing:message.status.playing,position:message.status.position,volume:message.status.volume,commandSequence:message.sequence,updatedAt:Date.now()});
        reportRoomVideoStatus(message.id,message.status,message.sequence);
      }
      if(message.type==='media-fullscreen-exit'&&message.generation===this.generation
        &&message.id===this.state.mediaFullscreenId)this.setMediaFullscreen(message.id,false);
      if (message.type==='media-error' && message.generation===this.generation
        && this.state.mediaId===message.id){
        pauseRoomVideoStatus(message.id);
        this.update({ready:false,mediaError:true,error:message.message});
      }
      if(message.type==='ink-commit'&&validRoomInkCommand(message))this.queueRoomAction(message);
      if(message.type==='history'&&validRoomHistoryCommand(message))this.queueRoomAction(message);
      if(message.type==='object-edit'&&validRoomObjectCommand(message))this.queueRoomAction(message);
      if(message.type==='calculator-action'&&validRoomCalculatorCommand(message))this.applyCalculatorCommand(message);
      if(message.type==='wheel-action'&&validRoomWheelCommand(message))this.applyWheelCommand(message);
      if(message.type==='timer-action'&&validRoomTimerCommand(message)){
        if(changesTimerConfig(message.action))this.queueRoomAction(message);
        else this.applyTimerCommand(message);
      }
      if(message.type==='material-state'&&validRoomMaterialStateCommand(message))void this.applyMaterialEdit(message);
    };
    this.stopVideoCommands=subscribeRoomVideoCommands((id,action)=>this.commandVideo(id,action));
    this.mediaLeaseTimer=setInterval(()=>{if(this.state.active&&this.state.mediaId&&!this.missingTarget&&!this.state.error
      &&this.api?.getSceneElements().some(element=>element.id===this.state.mediaId&&isRoomMediaElement(element)))this.channel?.postMessage({type:'media-lease',channel:this.channelId,generation:this.generation,id:this.state.mediaId});},500);
    const initialTarget=restartTarget&&restartLessonId===this.lessonId&&this.state.target.kind==='waiting'
      ?restartTarget:this.state.target;
    this.sharedViewport=null;
    this.update({active:true,ready:false,startup:'waiting',target:waitingTarget,error:null});
    if(initialTarget.kind!=='waiting')this.setTarget(initialTarget);
    this.stopScroll=subscribeInteractiveHtmlScroll((localId,offset)=>{
      if(this.state.target.kind==='clip'||this.state.target.kind==='waiting'||this.missingTarget||this.state.mediaFullscreenId)return;
      // The receiver accepts a frame before it acknowledges rendering it.
      const scene=this.pendingPreview?.value.scene;
      if(scene?.generation===this.generation&&scene.revision===this.revision
        &&(scene.materials as RoomInteractiveMaterial[]|undefined)?.some(material=>material.roomLocalId===localId))
        this.sendScroll(scene,localId,offset);
    });
    this.stopFocus=subscribeInteractiveHtmlFocus(()=>this.sendTeacherFocus());
    try {
      if (isTauri()) {
        const mac = nativeMacRoom();
        const unlisten=await listen<string>(mac?'room-display-closed':'room-canvas-closed',event=>{
          if(this.channel!==channel || (mac && event.payload!==channelId))return;
          this.nativeClosedChannel=channelId;
          if(!placed && !this.stopping && !this.failedClose){closedDuringStart=true;return;}
          const finish=()=>{
            if(this.channel!==channel)return;
            if(this.failedClose==='closeAndMirror')void this.endAndMirror();
            else void this.stop(false);
          };
          if(this.stopping)void this.stopping.then(finish);
          else finish();
        });
        if(this.channel!==channel){unlisten();return;}
        this.unlisten=unlisten;
        if(mac){
          if(this.stopping)return;
          this.reservation=displayTransition(channelId,'reserve');
          await this.reservation;
          if(this.channel!==channel || this.stopping)return;
          await displayTransition(channelId,'start');
          if(this.stopping)return;
          if(this.channel!==channel)return;
          if(closedDuringStart){await this.stop(false);return;}
          placed=true;
          if(pendingShown)channel.dispatchEvent(pendingShown);
        }else{
          await this.openNativeWindow();
          if(this.stopping)return;
        }
      } else {
        // The static preview has per-tab storage, so Room needs the same lesson link.
        const previewLesson = import.meta.env?.MODE === 'static-preview' && document.documentElement.lang === 'en'
          ? '&lesson=condensation' : '';
        this.browserWindow=window.open(`/room.html?channel=${channelId}${previewLesson}`,'tafelraum-room-canvas');
        if (!this.browserWindow) throw new Error('Das Raumfenster wurde blockiert.');
        this.windowTimer=setInterval(()=>{if(this.browserWindow?.closed)this.stop(false);},750);
      }
      if(this.channel!==channel)return;
      if(this.state.startup==='waiting')this.startupTimer=setTimeout(()=>{
        this.startupTimer=undefined;
        if(this.channel!==channel||this.state.startup!=='waiting'||this.stopping||this.failedClose)return;
        console.warn('Room Canvas startup timed out', this.receiverReady?'first frame not confirmed':'receiver not connected');
        this.update({startup:'failed'});
        if(nativeMacRoom())void this.stopWithAction(true,'abort').then(()=>{
          if(!this.state.active && !this.state.error)this.update({error:'Room Canvas konnte nicht starten.'});
        });
      },roomStartupTimeoutMs);
      this.schedule(0);
    } catch(error) {
      if(this.channel!==channel || this.stopping)return;
      if(nativeMacRoom() && await displayTransition(channelId,'isOpen').catch(()=>true)){
        if(this.channel!==channel || this.stopping)return;
        // A failed native start may itself be waiting for window destruction.
        await this.stopWithAction(true,'abort');
        if(this.state.active)return;
      }else{
        if(this.channel!==channel || this.stopping)return;
        await this.stop(false);
      }
      const message=typeof error==='string'?error:error instanceof Error?error.message:'Fenster konnte nicht geöffnet werden.';
      if(message!=='Bildschirmauswahl abgebrochen.')this.update({error:message});
    }
  }

  async showWindow() {
    if (!this.state.active) return;
    if (nativeMacRoom()) await displayTransition(this.channelId,'show');
    else if (isTauri()) await this.openNativeWindow();
    else this.browserWindow?.focus();
  }

  private openNativeWindow() {
    if(this.stopping)return;
    return this.openingNativeWindow??=invoke<void>('open_room_canvas',{channel:this.channelId})
      .finally(()=>{this.openingNativeWindow=null;});
  }

  recoverDisconnected(channel:string){
    if(channel!==this.channelId || !this.state.active || !this.canMirror ||
        this.starting || this.stopping || this.failedClose)return;
    return this.trackStart(async()=>{
      let failure:string|null=null;
      try{
        // Native code checks the target again after the disconnect grace period.
        if(!await displayTransition(channel,'recover'))return;
      }catch(error){failure=String(error);}
      if(channel!==this.channelId || this.stopping || this.failedClose)return;
      this.canMirror=false;
      this.displayChoiceError=failure;
      this.update({error:failure});
    });
  }

  private mirrorSelection?:[string,string];
  endAndMirror(selection?:[string,string]){
    if(selection)this.mirrorSelection=selection;
    if(!this.canMirror)return Promise.resolve();
    return this.stopWithAction(true,'closeAndMirror');
  }

  async retryMirroring(){
    const id=this.mirrorRetryChannel;
    if(!id || this.state.active)return;
    try{
      await displayTransition(id,'closeAndMirror',this.mirrorSelection);
      if(this.mirrorRetryChannel===id){this.mirrorRetryChannel=null;this.update({error:null});}
    }catch(error){if(this.mirrorRetryChannel===id)this.update({error:String(error)});}
  }

  end(){
    if(nativeMacRoom() && this.state.startup!==null)return this.stopWithAction(true,'abort');
    return this.stop();
  }

  stop(closeWindow=true){ return this.stopWithAction(closeWindow,'close'); }

  private stopWithAction(closeWindow:boolean,action:CloseAction) {
    return this.stopping??=(this.finishStop(closeWindow,action).finally(()=>{this.stopping=null;}));
  }
  private async finishStop(closeWindow:boolean,action:CloseAction){
    if (!this.state.active && !this.channel) {this.epoch++;this.starting=null;return;}
    const opening=this.openingNativeWindow;
    if(this.htmlPlayback?.hasOutputs)await this.htmlPlayback.pauseAndFlush();
    let closeError:string|null=null;
    this.failedClose=null;
    if(closeWindow && nativeMacRoom()){
      // Keep the receiver, subscriptions and last confirmed target alive until
      // macOS acknowledges that this particular window was destroyed.
      try {
        await this.reservation;
        await displayTransition(this.channelId,action,action==='closeAndMirror'?this.mirrorSelection:undefined);
      } catch(error) {
        closeError=String(error);
        const open=this.nativeClosedChannel!==this.channelId &&
          await displayTransition(this.channelId,'isOpen').catch(()=>true);
        if(open && this.nativeClosedChannel!==this.channelId){
          this.htmlPlayback?.cancelHandoff();
          this.failedClose=action;
          this.update({error:closeError});
          return;
        }
        if(action==='closeAndMirror')this.mirrorRetryChannel=this.channelId;
      }
    }else if(isTauri() && (closeWindow || opening)){
      // The pending IPC can still create the native window after a close.
      if(opening)await opening.catch(()=>undefined);
      await invoke('close_room_canvas').catch(()=>undefined);
    }else if(closeWindow){
      this.browserWindow?.close();
    }
    if(closeWindow)this.starting=null;
    this.reservation=null;
    this.htmlPlayback?.dispose();this.htmlPlayback=null;
    clearTimeout(this.startupTimer);this.startupTimer=undefined;
    this.epoch++;clearTimeout(this.timer);this.timer=undefined;this.cancelInspection();
    clearTimeout(this.inkTimer);this.inkTimer=undefined;this.markerDraft=undefined;this.inkPreviewId=null;this.inkWire=null;
    this.clearRoomActions();
    this.roomHistory.clear();this.roomHistoryState='';
    this.stopVideoCommands?.();this.stopVideoCommands=null;
    clearInterval(this.mediaLeaseTimer);this.mediaLeaseTimer=undefined;
    clearInterval(this.windowTimer);this.windowTimer=undefined;this.dirty=false;
    this.channel?.close();this.channel=null;this.receiverReady=false;
    this.unlisten?.();this.unlisten=null;
    this.stopScroll?.();this.stopScroll=null;
    this.clipHtmlScroll.clear();
    this.stopFocus?.();this.stopFocus=null;
    this.previewPointer.set(null);
    this.canMirror=false;this.displayChoiceError=null;
    this.browserWindow=null;this.channelId='';this.sharedViewport=null;this.sentAssets.clear();this.missingTarget=false;this.neutralRevision=0;this.pendingPreview=null;
    this.mediaPlayback.clear();clearRoomVideoStatus();
    this.mediaAttempt=0;
    this.projector.stop();this.projector=createPublicProjector(() => this.materialChanged());
    this.fullProjection=null;this.materialProjection=null;this.sceneTracker=new SceneChangeTracker();this.lastFiles=null;this.generation++;this.revision=0;
    this.update({active:false,ready:false,startup:null,target:waitingTarget,mediaId:null,mediaFullscreenId:null,screen:null,error:closeError});this.setPreview(null);
    setHtmlPlaybackRoomActive(false);
  }

  dispose() {this.stop();this.unsubscribes.forEach(stop=>stop());this.unsubscribes=[];this.projector.stop();this.attachTimers(null);this.attachWheels(null);this.attachCalculators(null);}
  private engineScene(elements:readonly ExcalidrawElement[]){
    return this.api?.getAppState().activeTool?.type==='eraser'?withTemporaryEraserState(elements):elements;
  }
  private rejectRoomAction(command:RoomSceneCommand,error:string){
    const reply={channel:this.channelId,generation:command.generation,error};
    if(command.type==='ink-commit'){
      this.channel?.postMessage({...reply,type:'ink-result',id:command.id,accepted:false,afterRevision:this.revision});
    }else{
      const type=command.type==='object-edit'?'object-error':command.type==='timer-action'?'timer-error':'history-error';
      this.channel?.postMessage({...reply,type});
    }
  }
  private clearRoomActions(){
    this.marker.stop();
    clearTimeout(this.actionFlushTimer);this.actionFlushTimer=undefined;this.pendingActions=[];
  }
  private queueRoomAction(command:RoomSceneCommand){
    if(this.pendingActions.length>=32){
      this.rejectRoomAction(command,command.type==='ink-commit'?'Zu viele Striche warten auf die Übernahme.'
        :command.type==='history'?'Zu viele Schritte warten. Bitte kurz warten.':'Zu viele Raumaktionen warten. Bitte kurz warten.');
      return;
    }
    this.pendingActions.push({command,receivedAt:Date.now()});
    this.flushRoomActions();
  }
  private flushRoomActions() {
    if(this.actionFlushTimer!==undefined||this.marker.busy)return;
    // Pointer-up may run before a delayed retry. Check the deadline even
    // when the teacher is no longer editing, using one cutoff for the batch.
    const cutoff=Date.now()-5_000;
    while(this.pendingActions.length&&this.pendingActions[0].receivedAt<cutoff){
      const {command}=this.pendingActions.shift()!;
      this.rejectRoomAction(command,command.type==='ink-commit'
        ?'Die Lehrkraft bearbeitet gerade die Fläche. Bitte erneut zeichnen.'
        :'Die Lehrkraft bearbeitet gerade die Fläche. Bitte erneut versuchen.');
    }
    if(!this.pendingActions.length)return;
    const api=this.api;
    if(api&&(this.inkPreviewId||this.timerRuntime?.isConfigurationBusy()||hasActiveCanvasEdit(api.getAppState()))){
      this.actionFlushTimer=setTimeout(()=>{this.actionFlushTimer=undefined;this.flushRoomActions();},32);
      return;
    }
    while(this.pendingActions.length){
      const pending=this.pendingActions.shift()!;
      const {command}=pending;
      if(command.type==='timer-action'){this.applyTimerCommand(command);continue;}
      if(command.type==='history'){
        let error:string|null=null;
        try{
          if(!this.state.active||!api||command.generation!==this.generation)throw new Error('Die Raumansicht hat sich geändert.');
          const source=withoutTemporaryEraserState(api.getSceneElementsIncludingDeleted());
          const next=this.roomHistory.apply(command.action,source);
          if(next){
            api.updateScene({elements:this.engineScene(attachNewAnnotationsToCanvasTargets(next,new Set()).elements),
              captureUpdate:CaptureUpdateAction.NEVER});
            this.inspectChanged(0);
          }
        }catch(failure){error=failure instanceof Error?failure.message:'Der Schritt konnte nicht zurückgesetzt werden.';}
        if(error)this.channel?.postMessage({type:'history-error',channel:this.channelId,generation:command.generation,error});
        this.sendRoomHistoryState(true);
        continue;
      }
      if(command.type==='object-edit'){
        let error:string|null=null;
        try{
          if(!this.state.active||!api||command.generation!==this.generation||!this.state.ready)
            throw new Error('Die Raumansicht hat sich geändert.');
          const target=this.state.target;
          const targetId=target.kind==='clip'?target.clip.id:target.kind==='material'?target.id:null;
          if(target.kind==='waiting'||this.missingTarget||command.target.mode!==(target.kind==='canvas'?'free':'clip')||command.target.id!==targetId
            ||command.revision!==this.roomObjectsRevision)
            throw new Error('Der gezeigte Ausschnitt hat sich geändert.');
          const visible=new Map(this.roomObjects.map(object=>[object.id,object]));
          const source=withoutTemporaryEraserState(api.getSceneElementsIncludingDeleted());
          const htmlIds=new Set(this.roomObjects.map(object=>object.sourceId));
          const scrollOffsets=new Map((command.htmlScroll??[]).map(entry=>{
            if(!htmlIds.has(entry.materialId)||!source.some(element=>element.id===entry.materialId&&element.customData?.materialKind==='interactive-html'))
              throw new Error('Das Arbeitsblatt ist nicht mehr sichtbar.');
            return [entry.materialId,entry.offset] as const;
          }));
          const shields=rollerShields(roomMaterialElements(source,target.kind==="material"?target.id:undefined),undefined,false,scrollOffsets);
          const changes=command.objects.flatMap(({id,version})=>{
            const projected=visible.get(id);
            const original=projected&&source.find(element=>element.id===projected.sourceId&&!element.isDeleted);
            if(!projected||!original||original.version!==version||projected.version!==version)
              throw new Error('Das Objekt wurde inzwischen verändert. Bitte erneut auswählen.');
            const delta=shields.length&&projected.annotation?.materialId
              ?annotationScrollProjection(original,source,scrollOffsets).translation:null;
            const displayed=delta?{...original,x:original.x+delta.x,y:original.y+delta.y}:original;
            if(original.type==='text'&&overlapsRoller(shields,displayed))
              throw new Error('Diese Textnotiz kann nicht bearbeitet werden.');
            if(command.action==='text'){
              if(original.type!=='text'||original.containerId||original.locked||!projected.textContent)
                throw new Error('Diese Textnotiz kann nicht bearbeitet werden.');
              return [{original,updated:newElementWith(original,editedTextNote(original,command.text!))}];
            }
            if(command.action==='erase'){
              if(!projected.erasable||!isErasableInk(original)||coveredInk(shields,displayed))throw new Error('Der Radierer entfernt nur Stift- und Markerstriche.');
              return [{original,updated:newElementWith(original,{isDeleted:true})}];
            }
            const targets=source.filter(element=>!isMaterialAnnotationTarget(element)||htmlIds.has(element.id));
            return transformRoomAnnotation(original,source,command.geometry!,scrollOffsets,targets);
          });
          const replacements=new Map(changes.map(({original,updated})=>[original.id,updated]));
          const next=source.map(element=>replacements.get(element.id)??element);
          api.updateScene({elements:this.engineScene(next),captureUpdate:CaptureUpdateAction.NEVER});
          this.roomHistory.recordChanges(changes.map(({original,updated})=>({before:original,after:updated})));
          this.sendRoomHistoryState(true);
          this.inspectChanged(0);
        }catch(failure){error=failure instanceof Error?failure.message:'Das Objekt konnte nicht bearbeitet werden.';}
        if(error)this.channel?.postMessage({type:'object-error',channel:this.channelId,generation:command.generation,error});
        continue;
      }
      let error:string|null=null;
      try{
        if(!this.state.active||!api||command.generation!==this.generation)throw new Error('Die Raumansicht hat sich geändert.');
        const target=this.state.target;
        const targetId=target.kind==='clip'?target.clip.id:target.kind==='material'?target.id:null;
        if(target.kind==='waiting'||this.missingTarget||command.target.mode!==(target.kind==='canvas'?'free':'clip')||command.target.id!==targetId)
          throw new Error('Der gezeigte Ausschnitt hat sich geändert.');
        const source=withoutTemporaryEraserState(api.getSceneElementsIncludingDeleted());
        if(!source.some(element=>element.id===command.id)){
          const material=target.kind==='material'?source.find(element=>element.id===target.id&&!element.isDeleted):null;
          if(target.kind==='material'&&!material)throw new Error('Das Material ist nicht mehr auf der Fläche.');
          const clip=target.kind==='clip'?target.clip:null;
          if(command.points.some(([x,y])=>material ? !materialContainsPoint(material,{x,y},1)
            : clip && (x<clip.x-1||y<clip.y-1||x>clip.x+clip.width+1||y>clip.y+clip.height+1)))
            throw new Error('Der Strich liegt außerhalb des gezeigten Bereichs.');
          // Never accept geometry from the receiver. Re-enter through the same
          // queue so age, target, teacher edits and bounds are checked again.
          if(command.kind==='marker' && pending.marker===undefined && this.marker.start(command,result=>{
            pending.marker=result;
            this.flushRoomActions();
          })){
            this.pendingActions.unshift(pending);
            return;
          }
          if(pending.marker===null)throw new Error('Der Strich konnte nicht übernommen werden.');
          const element=roomInkElement(command,pending.marker==='fallback'?undefined:pending.marker);
          const scrollOffsets=new Map<string,{x:number;y:number}>();
          if(material?.customData?.materialKind==='interactive-html')
            scrollOffsets.set(material.id,getInteractiveHtmlScroll(material.id));
          // Attachment resolves the actual owner against the canonical scene.
          // Only that owner's entry can become the persisted scroll anchor.
          if(command.htmlScroll)scrollOffsets.set(command.htmlScroll.materialId,command.htmlScroll.offset);
          if(coveredInk(rollerShields(roomMaterialElements(source,material?.id),undefined,false,scrollOffsets),element))
            throw new Error('Der Strich liegt unter einem Rollo.');
          const next=attachNewAnnotationsToCanvasTargets([...source,element],new Set([element.id]),scrollOffsets).elements;
          api.updateScene({elements:this.engineScene(next),captureUpdate:CaptureUpdateAction.NEVER});
          this.roomHistory.record(next.find(candidate=>candidate.id===element.id)!);
          this.sendRoomHistoryState(true);
          this.inspectChanged(0);
        }
      }catch(failure){error=failure instanceof Error?failure.message:'Der Strich konnte nicht übernommen werden.';}
      this.channel?.postMessage({type:'ink-result',channel:this.channelId,generation:command.generation,
        id:command.id,accepted:!error,error,afterRevision:this.revision});
    }
  }
  attachPointer(pointer:HostPointerChannel) {
    this.stopPointer?.();
    const send=()=>{
      const value=pointer.current?.pointer?.tool==='laser'?pointer.current.pointer:null;
      this.previewPointer.set(this.state.active?{type:'pointer',generation:this.generation,pointer:value}:null);
      if(!this.state.active||!this.receiverReady)return;
      this.channel?.postMessage({type:'pointer',channel:this.channelId,generation:this.generation,pointer:value});
    };
    this.stopPointer=pointer.subscribe(send);
    return()=>{this.stopPointer?.();this.stopPointer=null;};
  }

  /** The editor's live stroke is sent as a bounded public point delta. A full
   * projection at pointer-up remains the authoritative scene. */
  setInkPreview=(id:string|null,draft?:ExcalidrawElement)=>{
    // The local mask is never sent. Project only the latest native outline
    // through the existing public sanitizer. Release reads the committed scene.
    this.markerDraft=draft;
    if(this.inkPreviewId===id){if(draft)this.scheduleInk();return;}
    if(!this.state.active){this.inkPreviewId=id;return;}
    const previous=this.inkPreviewId;
    clearTimeout(this.inkTimer);this.inkTimer=undefined;
    this.cancelInspection();
    if(id){this.inkPreviewId=id;this.scheduleInk(0);return;}
    this.flushInk();this.inkPreviewId=null;
    if(previous&&!this.api?.getSceneElements().some(element=>element.id===previous&&!element.isDeleted)
      &&this.inkWire?.localId===previous){
      this.channel?.postMessage({type:'ink',channel:this.channelId,patch:{type:'patch',channel:'ink',generation:this.generation,
        id:this.inkWire.id,baseRevision:this.inkWire.revision,revision:this.inkWire.revision+1,operation:'cancel'} satisfies InkPreviewPatch});
      this.inkWire=null;
    }
    this.lastInspectionAt=Date.now();
    this.inspectionTimer=setTimeout(()=>{
      this.inspectionTimer=undefined;this.inspectChanged();
      if(this.dirty)this.schedule(0);
    },0);
  };

  private scheduleInk(delay?:number){
    if(!this.inkPreviewId||this.inkTimer!==undefined||!this.state.active||!this.receiverReady||!this.state.ready
      ||this.state.target.kind==='material'||this.state.target.kind==='waiting')return;
    const wait=delay??Math.max(0,34-(performance.now()-this.lastInkAt));
    this.inkTimer=setTimeout(()=>{this.inkTimer=undefined;this.flushInk();},wait);
  }

  private flushInk(){
    if(!this.api||!this.inkPreviewId||!this.state.active||!this.receiverReady||!this.state.ready
      ||this.state.target.kind==='material'||this.state.target.kind==='waiting')return;
    const source=this.markerDraft?.id===this.inkPreviewId?this.markerDraft:this.api.getSceneElements().find(element=>element.id===this.inkPreviewId&&!element.isDeleted);
    if(!source||!('points' in source))return;
    let element:PublicElement;
    try{element=this.projector.projectInk(source);}catch{return;}
    const previous=this.inkWire?.localId===source.id?this.inkWire:null;
    let start=0,endBefore=0,endAfter=element.points?.length??0;
    if(previous&&previous.element.type===element.type){
      const before=previous.element.points??[],after=element.points??[];
      const same=(index:number)=>before[index][0]===after[index][0]&&before[index][1]===after[index][1]
        &&previous.element.pressures?.[index]===element.pressures?.[index];
      while(start<before.length&&start<after.length&&same(start))start++;
      endBefore=before.length;endAfter=after.length;
      if(start===before.length&&start===after.length&&previous.element.version===element.version)return;
    }
    const revision=(previous?.revision??0)+1;
    const replacement:PublicElement={...element,points:(element.points??[]).slice(start,endAfter),
      ...(element.pressures?{pressures:element.pressures.slice(start,endAfter)}:{})};
    const patch:InkPreviewPatch={type:'patch',channel:'ink',generation:this.generation,id:element.id,
      baseRevision:previous?.revision??0,revision,operation:'upsert',pointStart:start,
      pointDeleteCount:previous?endBefore-start:0,element:replacement};
    this.channel?.postMessage({type:'ink',channel:this.channelId,patch});
    this.inkWire={localId:source.id,id:element.id,revision,element};this.lastInkAt=performance.now();
  }

  showClip(clip:ClipFrame,scrollAnchor?:ClipScrollAnchor) {this.setTarget({kind:'clip',clip,scrollAnchor});}
  moveClip(clip:ClipFrame,scrollAnchor?:ClipScrollAnchor) {if(this.state.target.kind==='clip'&&this.state.target.clip.id===clip.id)this.setTarget({kind:'clip',clip,scrollAnchor});}
  showMaterial(id:string,title:string,cueId?:string,number?:number) {
    this.setTarget({kind:'material',id,title,...(cueId?{cueId,number}:{})});
  }
  setMediaFullscreen(id:string,active:boolean) {
    if(!this.state.active||!this.api)return;
    const element=this.api.getSceneElements().find(element=>element.id===id&&!element.isDeleted);
    if(active&&(!element||!isRoomMediaElement(element)))return;
    if(!active&&this.state.mediaFullscreenId!==id)return;
    if(active)this.selectMedia(id);
    this.update({mediaFullscreenId:active?id:null,ready:false,error:null});
    this.schedule(0);
  }
  private commandVideo(id:string,action:RoomVideoCommand){
    if(!this.state.active||!this.api||!validRoomVideoCommand(action))return;
    const element=this.api.getSceneElements().find(e=>e.id===id&&isRoomMediaElement(e));if(!element)return;
    if(action.type==='play')this.startMedia(element);
    const reload=action.type==='play'&&this.state.mediaId===id&&this.state.mediaError&&element.customData?.materialKind==='video';
    const advancing=!reload&&!(this.mediaLoading&&this.state.mediaId===id);
    const previous=this.mediaPlayback.get(id)??{playing:false,position:0,updatedAt:Date.now(),volume:1};
    const sequence=(previous.commandSequence??0)+1;
    const position=action.type==='seek'?Math.max(0,Math.min(86400,action.value))
      :previous.position+(previous.playing&&advancing?Math.max(0,(Date.now()-previous.updatedAt)/1000):0);
    const next={playing:action.type==='play'?true:action.type==='pause'?false:action.type==='seek'?action.playing:previous.playing,
      position,volume:action.type==='volume'?Math.max(0,Math.min(1,action.value)):previous.volume??1,
      updatedAt:Date.now(),commandSequence:sequence};
    this.mediaPlayback.set(id,next);
    // A replacement player receives the intent in its initial frame. Never command the failed one.
    if(reload){this.retry();return;}
    if(this.state.mediaId===id)this.channel?.postMessage({type:'media-command',channel:this.channelId,generation:this.generation,id,sequence,action});
  }
  playMedia(id:string,playing:boolean,position:number,volume?:number) {
    if(!this.state.active||!this.api)return;
    const element=this.api.getSceneElements().find(element=>element.id===id&&!element.isDeleted);
    if(!element||!isRoomMediaElement(element))return;
    if(playing&&!this.mediaPlayback.get(id)?.playing)this.startMedia(element);
    this.setMediaPlayback(id,playing,position,volume);
  }
  private startMedia(element:ExcalidrawElement){
    if(this.state.mediaId===element.id)return;
    if(!roomTargetContainsMedia(this.state.target,element)||this.state.mediaFullscreenId)
      this.showMaterial(element.id,String(element.customData?.sourceTitle??'Material'));
    this.selectMedia(element.id);
  }
  private selectMedia(id:string|null){
    const previousId=this.state.mediaId;
    if(previousId===id)return;
    if(previousId){
      const previous=this.mediaPlayback.get(previousId);
      if(previous?.playing){
        const now=Date.now();
        this.mediaPlayback.set(previousId,{...previous,playing:false,
          position:previous.position+(this.mediaLoading?0:Math.max(0,(now-previous.updatedAt)/1000)),updatedAt:now});
      }
      pauseRoomVideoStatus(previousId);
    }
    this.update({mediaId:id});
    this.schedule(0);
  }
  setMediaPlayback(id:string, playing:boolean, position:number,volume?:number) {
    if(!this.state.active || !Number.isFinite(position) || position<0)return;
    const playback={playing,position,updatedAt:Date.now(),volume:Math.max(0,Math.min(1,volume??this.mediaPlayback.get(id)?.volume??1))};
    this.mediaPlayback.set(id,playback);
    if(this.state.mediaId!==id)return;
    // Direct player reports describe actual playback, unlike a pending Play command.
    if(playing)this.mediaLoading=false;
    this.channel?.postMessage({type:'media-playback',channel:this.channelId,generation:this.generation,id,...playback});
    if(this.preview?.roomMedia?.id===id)this.setPreview({...this.preview,roomMedia:{...this.preview.roomMedia,...playback}});
    if(this.pendingPreview?.value.roomMedia?.id===id)this.pendingPreview={...this.pendingPreview,
      value:{...this.pendingPreview.value,roomMedia:{...this.pendingPreview.value.roomMedia,...playback}}};
  }
  removed(id:string) {
    if(!this.state.active && this.state.target.kind==='clip' && this.state.target.clip.id===id){this.waitForClip();return;}
    if(this.state.target.kind==='clip'&&this.state.target.clip.id===id) {
      this.missingTarget=true;this.update({ready:false,error:'Der gezeigte Clip wurde entfernt.'});this.setPreview(null);this.schedule(0);
    }
    if(this.state.target.kind==='material'&&this.state.target.id===id) {
      this.missingTarget=true;this.update({ready:false,error:'Das gezeigte Material wurde entfernt.'});this.setPreview(null);this.schedule(0);
    }
  }
  waitForClip() {this.setTarget(waitingTarget);}
  setCanvas() {this.setTarget(canvasTarget);}
  retry() {
    if(this.failedClose)return this.stopWithAction(true,this.failedClose);
    if(!this.state.active)return this.start();
    if(this.displayChoiceError)return this.chooseDisplay();
    if(this.state.startup==='failed')return this.startAttempt(true);
    if(this.missingTarget)return;
    this.mediaLoading=this.state.mediaId!==null;
    this.mediaAttempt++;
    this.fullProjection=null;this.materialProjection=null;
    this.update({ready:false,error:null});this.schedule(0);
  }
  private setTarget(target:RoomTarget) {
    if(!this.state.active){this.update({target});return;}
    const current=this.state.target;
    const targetChanged=current.kind!==target.kind
      || current.kind==='material'&&target.kind==='material'&&current.id!==target.id
      || current.kind==='clip'&&target.kind==='clip'&&current.clip.id!==target.clip.id;
    if(targetChanged){
      this.clipHtmlScroll.clear();
      if(target.kind==='clip')for(const element of this.api?.getSceneElements()??[]){
        if(!element.isDeleted&&element.customData?.materialKind==='interactive-html')
          this.clipHtmlScroll.set(element.id,getInteractiveHtmlScroll(element.id));
      }
    }
    if(target.kind==='clip'&&target.scrollAnchor){
      const {elementId,x,y}=target.scrollAnchor;
      this.clipHtmlScroll.set(elementId,{x,y});
    }
    // Moving/resizing the same clip only changes its camera bounds. Keep live
    // HTML leases and the confirmed output intact until its next frame arrives.
    if(targetChanged)this.htmlPlayback?.clear();
    this.missingTarget=false;
    if(targetChanged){this.inkWire=null;this.channel?.postMessage({type:'ink-clear',channel:this.channelId,generation:this.generation});}
    // A preview is the last confirmed receiver frame. Once its display target
    // changes it must not masquerade as the currently selected material/clip.
    if(targetChanged){this.pendingPreview=null;this.setPreview(null);}
    if(this.state.target.kind==='canvas'&&target.kind!=='canvas'&&this.api)this.sharedViewport=getPublicViewport(this.api);
    if(this.state.target.kind!=='canvas'&&target.kind==='canvas'&&this.api&&this.sharedViewport){
      const appState=this.api.getAppState();
      if(appState.width&&appState.height)this.api.updateScene({
        appState:boundedCamera(appState,this.sharedViewport,true,0) as Pick<typeof appState,'scrollX'|'scrollY'|'zoom'>,
        captureUpdate:CaptureUpdateAction.NEVER,
      });
    }
    const elements=this.api?.getSceneElements()??[];
    const currentMedia=elements.find(element=>element.id===this.state.mediaId&&isRoomMediaElement(element));
    const visibleMedia=roomTargetMedia(elements,target,this.state.mediaId);
    // A clip changes the view. Keep the selected output available for Pause/Play
    // even when its video is outside the crop. Opening a specific video selects it.
    const playback=currentMedia&&this.mediaPlayback.get(currentMedia.id);
    // A queued Play is not yet a running soundtrack. Leave it behind on a clip switch.
    const running=playback?.playing&&!(this.mediaLoading&&currentMedia?.customData?.materialKind==='video');
    const keepOutput=currentMedia&&(!targetChanged||running);
    this.selectMedia(target.kind==='waiting'?null:target.kind==='material'&&visibleMedia?visibleMedia.id
      :keepOutput?currentMedia.id:visibleMedia?.id??null);
    this.update({target,mediaFullscreenId:null,ready:targetChanged?false:this.state.ready,error:null});
    if(target.kind==='waiting'&&this.receiverReady){
      clearTimeout(this.timer);this.timer=undefined;this.dirty=false;this.publishWaiting();
    }else this.schedule(0);
  }

  private cancelInspection() {
    if(this.rollerFrameId!==undefined)cancelAnimationFrame(this.rollerFrameId);
    this.rollerFrameId=undefined;
    clearTimeout(this.inspectionTimer);
    this.inspectionTimer=undefined;
    this.cameraInspection=false;
  }
  private changed(cameraOnly=false) {
    if(!this.state.active||!this.api)return;
    if(this.inkPreviewId){this.scheduleInk();return;}
    // camera() sends the viewport immediately. Still sample exact points and
    // file bytes periodically, including after the final pan. An edit always
    // preempts a deferred check and a camera cannot delay a scheduled edit.
    const defer=cameraOnly && this.lastFiles!==null && !hasActiveCanvasEdit(this.api.getAppState());
    // Coalesce a moving rail into one inspection per paint. Two chained
    // timers can defer moving geometry beyond the next scene revision.
    if(!defer && movingRollers.has(this.api) && !document.hidden){
      if(this.rollerFrameId!==undefined)return;
      this.cancelInspection();
      this.rollerFrameId=requestAnimationFrame(()=>{
        this.rollerFrameId=undefined;
        this.lastInspectionAt=Date.now();
        this.inspectChanged(0);
        if(this.dirty){
          clearTimeout(this.timer);
          this.timer=undefined;
          void this.publish();
        }
      });
      return;
    }
    if(this.inspectionTimer!==undefined){
      if(!this.cameraInspection||defer)return;
      this.cancelInspection();
    }
    const moving = !defer && movingRollers.has(this.api);
    const interval=defer?200:moving?16:33;
    const elapsed=this.lastInspectionAt===null?0:Math.max(0,Date.now()-this.lastInspectionAt);
    this.cameraInspection=defer;
    this.inspectionTimer=setTimeout(()=>{
      this.inspectionTimer=undefined;
      this.cameraInspection=false;
      this.lastInspectionAt=Date.now();
      this.inspectChanged(moving ? 0 : undefined);
    },Math.max(0,interval-elapsed));
  }
  private sampleProjectionSource(api:ExcalidrawImperativeAPI,elements:readonly ExcalidrawElement[],changes?:ExcalidrawElement[]) {
    const lastFiles=this.lastFiles;
    const fileEntries=Object.entries(api.getFiles());
    const filesChanged=lastFiles?.size!==fileEntries.length||fileEntries.some(([id,file])=>{
      const previous=lastFiles.get(id);
      return !previous||previous.version!==file.version||previous.dataURL!==file.dataURL;
    });
    const sceneChanged=this.sceneTracker.changed(elements,api.getAppState().viewBackgroundColor,filesChanged?undefined:changes);
    if(!sceneChanged&&!filesChanged)return false;
    this.lastFiles=new Map(fileEntries.map(([id,file])=>[id,{version:file.version,dataURL:file.dataURL}]));
    return true;
  }
  // Reuse the last published drawing only for an uninterrupted rail movement.
  // Material clipping, HTML input gates and docked players require full frames.
  private previewRollers(changes: ExcalidrawElement[]) {
    const base=this.pendingPreview?.value;
    if(!base || !changes.length || this.projecting || this.dirty || !this.state.ready ||
      this.inkPreviewId || this.state.mediaId || this.state.mediaFullscreenId || this.missingTarget ||
      base.scene.revision!==this.revision || base.scene.generation!==this.generation ||
      base.scene.materials?.length || !base.scene.rollerAnchors || base.roomMedia) return false;
    const positions:RollerPreview["positions"]=[];
    for(const e of changes){
      const d=e.customData;
      if(e.type!=="rectangle" || e.isDeleted || d?.role!=="image-cover" || d.roller!==1 || e.opacity!==100)return false;
      const id=this.projector.projectRollerId(e.id);
      const anchor=base.scene.rollerAnchors[id];
      if(!anchor || anchor.direction!==d.coverEdge || anchor.clippedLength!==undefined)return false;
      const finish=rollerFinish(d.finish);
      if(anchor.finish?.color!==finish.color || anchor.finish.fabric!==finish.fabric)return false;
      positions.push({id,x:e.x,y:e.y,width:e.width,height:e.height});
    }
    const patch:RollerPreview={type:"roller-preview",channel:this.channelId,generation:this.generation,revision:this.revision,positions};
    const scene=applyRollerPreview(base.scene,patch);
    if(!scene)return false;
    this.channel?.postMessage(patch);
    const value={...base,scene,renderVersion:base.renderVersion+1};
    this.pendingPreview={revision:this.revision,value};
    if(this.preview?.scene.revision===this.revision)this.setPreview(value);
    return true;
  }
  // Group ordinary editor changes. For completed Room actions, publish on
  // the next task so the receiver can replace its temporary local feedback.
  private inspectChanged(delay?:number) {
    if(!this.state.active||!this.api)return;
    this.sendRoomHistoryState();
    const elements=this.api.getSceneElements();
    if(this.state.mediaFullscreenId&&!elements.some(element=>element.id===this.state.mediaFullscreenId&&!element.isDeleted))
      this.setMediaFullscreen(this.state.mediaFullscreenId,false);
    const currentTarget=this.state.target;
    if(currentTarget.kind==='material'&&!elements.some(element=>element.id===currentTarget.id&&!element.isDeleted)){
      this.missingTarget=true;this.update({ready:false,error:'Das gezeigte Material wurde entfernt.'});this.setPreview(null);
    }
    const changes=movingRollers.has(this.api)?[] as ExcalidrawElement[]:undefined;
    // A drag can commit exactly the last sampled geometry. Still publish a
    // complete revision once the gesture ends.
    const settling=!changes && this.pendingPreview && this.pendingPreview.value.renderVersion!==this.pendingPreview.revision;
    if(!this.sampleProjectionSource(this.api,elements,changes) && !settling)return;
    this.sceneVersion++;this.fullProjection=null;this.materialProjection=null;
    if(this.state.target.kind==='waiting')return;
    if(changes && this.previewRollers(changes))return;
    this.schedule(delay);
  }
  private reportMaterialEditError(edit:RoomMaterialStateCommand,error:string) {
    if(edit.channel!==this.channelId||edit.generation!==this.generation)return;
    this.channel?.postMessage({type:'material-error',channel:this.channelId,generation:edit.generation,
      instanceId:edit.instanceId,error});
    this.schedule(0);
  }
  private async applyMaterialEdit(edit:RoomMaterialStateCommand) {
    const pending=this.materialEdits.get(edit.instanceId);
    if(pending){
      if(pending.length>=32)this.reportMaterialEditError(edit,'Zu viele Raumaktionen warten. Bitte kurz warten.');
      else pending.push(edit);
      return;
    }
    const queue=[edit];
    this.materialEdits.set(edit.instanceId,queue);
    // Merge each edit after the teacher iframe has reported the preceding result.
    // Other worksheets can continue independently.
    while(queue.length){
      const next=queue[0];
      try {
        if(!this.state.active||!this.state.ready||next.channel!==this.channelId||next.generation!==this.generation)
          throw new Error('Die Raumansicht hat sich geändert.');
        const visible=this.preview?.scene.generation===this.generation
          ?(this.preview.scene.materials as RoomInteractiveMaterial[]|undefined)?.find(material=>material.instanceId===next.instanceId):null;
        if(!visible?.roomLocalId)throw new Error('Das Arbeitsblatt wird vorne nicht mehr gezeigt.');
        const current=getInteractiveHtmlState(visible.roomLocalId);
        if(current===null)throw new Error('Das Arbeitsblatt ist auf der Lehrerfläche noch nicht bereit.');
        const merged=mergeRoomMaterialState(next.baseState,next.state,current);
        if(JSON.stringify(merged)!==JSON.stringify(current)&&!await this.projector.applyMaterialState(next.instanceId,merged,next)){
          // A lost frame or receipt invalidates the baseline of the queued edits.
          this.reportMaterialEditError(next,'Das Arbeitsblatt konnte nicht aktualisiert werden.');
          break;
        }
      }catch(failure){
        this.reportMaterialEditError(next,failure instanceof Error?failure.message:'Die Eingabe konnte nicht übernommen werden.');
      }
      queue.shift();
    }
    this.materialEdits.delete(edit.instanceId);
  }
  private materialChanged() {
    if(!this.state.active)return;
    this.sceneVersion++;this.fullProjection=null;this.materialProjection=null;
    if(this.state.target.kind==='waiting')return;
    this.schedule(0);
  }
  private camera() {
    if(!this.state.active||!this.receiverReady||!this.api||this.state.target.kind!=='canvas')return;
    const viewport=getPublicViewport(this.api);
    this.sharedViewport=viewport;
    this.channel?.postMessage({type:'camera',channel:this.channelId,generation:this.generation,viewport});
    const preview=this.preview;
    if(preview&&preview.scene.generation===this.generation&&preview.scene.presentation?.mode==='free')
      this.setPreview({...preview,scene:{...preview.scene,viewport}});
    if(this.pendingPreview?.value.scene.presentation?.mode==='free')
      this.pendingPreview={...this.pendingPreview,value:{...this.pendingPreview.value,
        scene:{...this.pendingPreview.value.scene,viewport}}};
  }
  private sendScroll(scene:Scene,localId:string,offset:{x:number;y:number}) {
    if(!this.state.active||!this.receiverReady)return;
    this.channel?.postMessage({type:'html-scroll',channel:this.channelId,
      generation:scene.generation,revision:scene.revision,localId,offset} satisfies RoomHtmlScrollMessage);
  }
  private sendTeacherFocus() {
    if(!this.state.active||!this.receiverReady||!this.state.ready)return;
    const focus=getInteractiveHtmlFocus();
    const visible=this.preview?.scene.generation===this.generation
      ?(this.preview.scene.materials as RoomInteractiveMaterial[]|undefined)?.find(material=>material.roomLocalId===focus?.elementId):null;
    this.channel?.postMessage({type:'teacher-html-focus',channel:this.channelId,generation:this.generation,
      localId:visible?.roomLocalId??null,key:visible?focus?.key??null:null,
      active:visible?focus?.active??false:false,presence:visible?focus?.presence??null:null});
  }
  private schedule(delay=45) {
    if(!this.state.active||!this.receiverReady||!this.api)return;
    this.dirty=true;
    if(this.timer!==undefined)return;
    this.timer=setTimeout(()=>{this.timer=undefined;void this.publish();},delay);
  }
  private publishWaiting(reason:'lesson-switch'|'presentation'='presentation'){
    const revision=++this.revision;
    const scene:Scene={generation:this.generation,revision,elements:[],assetIds:[],materials:[],
    viewport:{x:0,y:0,width:1,height:1},background:reason==='lesson-switch'?canvasBackgrounds.light:'#182126',presentation:{mode:'free',clip:null,revision,reset:revision}};
    this.roomObjects=[];this.roomObjectsRevision=revision;this.roomTimerGeometry=[];
    // The neutral frame hides the previous lesson before the next API attaches.
    // Its acknowledgement must never mark the new lesson ready.
    if(reason==='lesson-switch')this.neutralRevision=revision;
    else this.pendingPreview={revision,value:{roomWaiting:true,scene,assets:[],renderVersion:revision}};
    // The waiting screen can unmount the receiver's viewer before the next frame.
    this.sentAssets.clear();
    this.channel?.postMessage({type:'frame',roomWaiting:true,channel:this.channelId,scene,assets:[],objects:[]} satisfies RoomFrame);
  }
  private async publish() {
    if(this.projecting||!this.dirty||!this.api||!this.receiverReady||!this.state.active)return;
    // A queued/asynchronous full projection must not publish an unfinished
    // teacher stroke as canonical content. Keep dirty work for pointer-up;
    // the existing ink channel carries its expendable previews meanwhile.
    if(this.inkPreviewId && this.state.target.kind!=='waiting')return;
    this.projecting=true;this.dirty=false;
    const epoch=this.epoch,api=this.api,baseTarget=this.state.target,fullscreenId=this.state.mediaFullscreenId,version=this.sceneVersion;
    const target:RoomTarget=fullscreenId?{kind:'material',id:fullscreenId,title:'Video'}:baseTarget;
    const isCurrentProjection=()=>epoch===this.epoch&&this.state.active&&version===this.sceneVersion
      &&JSON.stringify(baseTarget)===JSON.stringify(this.state.target)&&fullscreenId===this.state.mediaFullscreenId;
    try {
      if(target.kind==='waiting'){this.publishWaiting();return;}
      if(this.missingTarget){
        const bounds=target.kind==='clip'?target.clip:target.kind==='material'
          ? this.sharedViewport??getPublicViewport(api):getPublicViewport(api);
        const revision=++this.revision;
        const scene:Scene={generation:this.generation,revision,elements:[],assetIds:[],viewport:bounds,
          background:api.getAppState().viewBackgroundColor,materials:[],presentation:{mode:'clip',clip:{id:'missing',...bounds},revision,reset:revision}};
        this.pendingPreview=null;
        this.roomObjects=[];this.roomObjectsRevision=revision;
        this.channel?.postMessage({type:'frame',channel:this.channelId,scene,assets:[],objects:[]} satisfies RoomFrame);
        return;
      }
      // A quiet editor may never have emitted a change before Room opens.
      // Sample before awaiting projection so edits during asset work stay visible.
      if(!this.lastFiles)this.sampleProjectionSource(api,api.getSceneElements());
      let projection:PublicProjection;
      if(target.kind==='material') {
        if(this.materialProjection?.version===version&&this.materialProjection.id===target.id)projection=this.materialProjection.value;
        else {projection=await this.projector.project(api,target.id);this.materialProjection={version,id:target.id,value:projection};}
      } else if(this.fullProjection?.version===version)projection=this.fullProjection.value;
      else {projection=await this.projector.project(api);this.fullProjection={version,value:projection};}
      if(this.inkPreviewId||!isCurrentProjection()) {this.dirty=true;return;}
      const selected=target.kind==='material'?api.getSceneElements().find(element=>element.id===target.id&&!element.isDeleted):null;
      if(target.kind==='material'&&!selected){this.removed(target.id);return;}
      const elements=api.getSceneElements();
      const mediaElement=elements.find(element=>element.id===this.state.mediaId&&isRoomMediaElement(element))
        ??roomTargetMedia(elements,target,null);
      const currentMedia=mediaElement?roomMediaFromElement(mediaElement,elements,this.mediaPlayback.get(mediaElement.id)??{playing:false,position:0,updatedAt:Date.now()}):null;
      const outsideTarget=Boolean(mediaElement&&!roomTargetContainsMedia(target,mediaElement)
        &&(target.kind!=='canvas'||currentMedia?.kind==='youtube'));
      // A docked YouTube embed must stay visible. Do not reveal an intentional
      // cover just to move the player into the dock.
      const hiddenDock=outsideTarget&&currentMedia?.kind==='youtube'&&
        (currentMedia.cover||elements.some(e=>!e.isDeleted&&isFreeCover(e)&&!freeCoverIntersection(e,currentMedia).empty));
      const canShowMedia=currentMedia&&!hiddenDock;
      const media=canShowMedia?{...currentMedia,attempt:this.mediaAttempt,outsideTarget}:null;
      this.selectMedia(media?.id??null);
      if(selected && ['audio','video','youtube'].includes(String(selected.customData?.materialKind)) && media?.id!==selected.id)
        throw new Error('Das Medium konnte nicht für Room Canvas vorbereitet werden.');
      const bounds:Viewport=target.kind==='clip'?target.clip:selected
        ? {x:selected.x,y:selected.y,width:selected.width,height:selected.height}:getPublicViewport(api);
      const revision=++this.revision;
      const scene:Scene & RollerScene={rollerAnchors:projection.rollerAnchors,
        generation:this.generation,revision,elements:projection.elements as unknown as Scene['elements'],
        assetIds:projection.assetIds,viewport:bounds,background:projection.background,materials:projection.materials,
        presentation:target.kind==='canvas'?{mode:'free',clip:null,revision,reset:revision}
          :{mode:'clip',clip:{id:target.kind==='clip'?target.clip.id:target.id,x:bounds.x,y:bounds.y,width:bounds.width,height:bounds.height},revision,reset:revision}};
      const newAssets=projection.assets.filter(asset=>!this.sentAssets.has(asset.id));
      this.roomObjects=projection.roomObjects??[];this.roomObjectsRevision=revision;
      this.roomTimerGeometry=projection.roomTimers??[];
      const timers=this.timerFrames(),wheels=this.wheelFrames(),calculators=this.calculatorFrames();
      // StudentPreview owns blob URLs for the lifetime of this list. A move
      // can change the scene while reusing every projected asset.
      const previousAssets=this.preview?.scene.generation===scene.generation ? this.preview.assets : null;
      const assets=previousAssets && previousAssets.length===projection.assets.length
        && previousAssets.every(({id,blob},i)=>id===projection.assets[i].id&&blob===projection.assets[i].blob)
        ? previousAssets : projection.assets;
      this.pendingPreview={revision,value:{scene,assets,renderVersion:revision,roomMedia:media,roomTimers:timers,roomWheels:wheels,roomCalculators:calculators}};
      this.channel?.postMessage({type:'frame',channel:this.channelId,scene,assets:newAssets,media,mediaFullscreen:Boolean(fullscreenId),
        inkTargetAngle:selected?.angle??0,objects:this.roomObjects.map(({sourceId:_sourceId,...object})=>object),timers,wheels,calculators} satisfies RoomFrame);
      newAssets.forEach(asset=>this.sentAssets.add(asset.id));
      if(target.kind==='canvas')this.camera();
      for(const {roomLocalId} of projection.materials){
        if(!roomLocalId)continue;
        let offset=getInteractiveHtmlScroll(roomLocalId);
        if(target.kind==='clip'){
          offset=this.clipHtmlScroll.get(roomLocalId)??offset;
          this.clipHtmlScroll.set(roomLocalId,offset);
        }
        this.sendScroll(scene,roomLocalId,offset);
      }
    } catch(error) {
      if(!isCurrentProjection())return;
      console.error('Room Canvas projection failed',error);
      this.update({ready:false,error:error instanceof Error?error.message:'Ansicht konnte nicht aktualisiert werden.'});
    } finally {this.projecting=false;if(this.dirty&&!this.inkPreviewId)this.schedule(0);}
  }
}
