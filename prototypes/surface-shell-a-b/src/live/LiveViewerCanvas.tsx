import "../canvas/configure-engine";
import { restorePenProfile } from "../canvas/pen-stroke";
import type { CalculatorWidget, CalculatorAction } from '../widgets/calculator/runtime';
import { canvasUIOptions } from "../canvas/canvas-ui-options";
import { onlyRollersMoved } from "./roller-preview";
import type { RollerScene } from "./public-projection";
import { t, useUiLocale, uiLanguageTag } from "../i18n";
import type {RoomVideoStatus} from './room-video-status';
import { RollerLayer } from "../canvas/RollerLayer";
import { CanvasWidgetLayer, type TimerGeometry } from "../widgets/CanvasWidgetLayer";
import type { WheelWidget } from "../widgets/wheel/runtime";
import type { TimerAction, TimerWidget } from "../widgets/timer";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { CaptureUpdateAction, Excalidraw, newElementWith, restoreElements } from "@excalidraw/excalidraw";
import type { BinaryFileData, DataURL, ExcalidrawImperativeAPI, ExcalidrawProps } from "@excalidraw/excalidraw/types";
import type { ExcalidrawElement, FileId } from "@excalidraw/excalidraw/element/types";
import type { LiveInteractiveMaterial, Scene, Viewport } from "../../../../shared/live-canvas/protocol";
import { HostPointerOverlay } from "./HostPointerOverlay";
import type { HostPointerChannel } from "./host-pointer-channel";
import { cancelZoomRefresh, scheduleZoomRefresh } from "../canvas/zoom-raster-cache";
import { boundedCamera } from "./viewer-camera";
import { interpolateTranslations, translationOrigins } from "./viewer-motion";
import { LiveInteractiveMaterialLayer } from "./LiveInteractiveMaterialLayer";
import type { RoomMaterialEdit } from './room-material-state';
import { RoomMediaLayer } from './RoomMediaLayer';
import type { RoomMedia } from './room-media';
import { incrementalLinearElementIndex, reuseViewerElements } from "./viewer-elements";
import { createViewerRenderScheduler } from './viewer-render-scheduler';

function viewerPadding(state: Pick<Viewport, "width" | "height">, roomClip: boolean) {
  if (roomClip) return 0;
  return 24 * state.width / (state.width > state.height ? 1093 : 820);
}

function fit(api: ExcalidrawImperativeAPI, viewport: Viewport, followCamera: false | "primary" | "preview" = false) {
  const state = api.getAppState();
  if (!state.width || !state.height) return;
  // The receiver may need a smaller scale than the teacher's minimum zoom.
  const next = boundedCamera(state, viewport, true, viewerPadding(state, false));
  const zooming = Math.abs(next.zoom.value - state.zoom.value) >= .00001;
  if (!zooming && Math.abs(next.scrollX-state.scrollX)<.001 && Math.abs(next.scrollY-state.scrollY)<.001) return;
  // Only a moving free camera needs temporary rasters. Initial fits, target
  // changes and window resizes should display their final resolution at once.
  if (zooming && followCamera) scheduleZoomRefresh(api, followCamera);
  else if (!followCamera) cancelZoomRefresh(api);
  api.updateScene({
    appState: {
      ...next, zoom: next.zoom as typeof state.zoom,
      shouldCacheIgnoreZoom: followCamera && (zooming || state.shouldCacheIgnoreZoom),
    },
    captureUpdate: CaptureUpdateAction.NEVER,
  });
}

const preventViewerLink: NonNullable<ExcalidrawProps["onLinkOpen"]> = (_element, event) => event.preventDefault();
const viewerInitial = { appState: { activeTool: { type: "hand" as const, customType: null, lastActiveTool: null, locked: false } } };
type PreparedFile = { file: BinaryFileData; decoded: HTMLImageElement };

export default function CanvasViewer({ isPreview=false, scene, renderVersion=0, hostPointer, previewAssets, onMaterialAction, roomInputReady=true, roomPlaybackOutput=false, roomMedia, onRoomVideoStatus, onRoomMediaError, onSceneReady, roomCameraIndependent=false, roomPendingInkIds=[], roomInkOverlay, onRoomApi, roomTimers=[], roomWheels=[], roomCalculators=[], onCalculatorAction, onWheelAction, onTimerAction, onTimerTransform }: {
  scene: Scene & RollerScene;
  renderVersion?:number;
  isPreview?: boolean;
  hostPointer: HostPointerChannel; previewAssets: Record<string,string>;
  onMaterialAction?(material:LiveInteractiveMaterial,edit:RoomMaterialEdit):void;
  roomInputReady?:boolean; roomPlaybackOutput?:boolean; roomMedia?:RoomMedia|null; onRoomMediaError?(id:string,message:string):void; onRoomVideoStatus?(id:string,status:RoomVideoStatus,sequence:number):void;
  onSceneReady?(generation:number,revision:number):void;
  roomCameraIndependent?:boolean;
  roomPendingInkIds?:readonly string[];
  roomInkOverlay?:ReactNode;
  roomCalculators?:readonly CalculatorWidget[];
  onCalculatorAction?:CalculatorAction;
  roomWheels?:readonly WheelWidget[];
  onWheelAction?(id:string,action:{type:'spin'|'reset'},revision:number):boolean;
  roomTimers?:readonly TimerWidget[];
  onTimerAction?(id:string,action:TimerAction,revision:number):void;
  onTimerTransform?(id:string,version:number,geometry:TimerGeometry):void;
  onRoomApi?(api:ExcalidrawImperativeAPI|null):void;
}) {
  useUiLocale();
  const { presentation } = scene;
  const [api, setApi] = useState<ExcalidrawImperativeAPI | null>(null);
  const roomPendingInkIdsRef=useRef(new Set(roomPendingInkIds));roomPendingInkIdsRef.current=new Set(roomPendingInkIds);
  useEffect(()=>{
    onRoomApi?.(api);
    return()=>{onRoomApi?.(null);};
  },[api,onRoomApi]);
  const [clip,setClip] = useState(presentation?.mode === "clip" ? presentation.clip : null);
  const clipRef = useRef(clip); clipRef.current = clip;
  const sceneRef = useRef(scene);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [ready, setReady] = useState(false);
  const assets = useRef(new Map<string, Promise<PreparedFile>>());
  const rendered = useRef({ generation: 0, revision: 0, renderVersion:0 });
  const renderVersionRef=useRef(renderVersion);renderVersionRef.current=renderVersion;
  const renderedWireElements = useRef<Readonly<Scene["elements"]> | null>(null);
  const renderedNativeElements = useRef<readonly ExcalidrawElement[] | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const [clipInset,setClipInset] = useState<string | undefined>();
  useEffect(() => {
    const node = root.current;
    if (!node) return;
    const wheel = (event: WheelEvent) => {
      if (!(event.target instanceof Element && event.target.closest('.canvas-widget-layer'))) return;
      if (roomCameraIndependent) api?.applyWheel(event);
      event.preventDefault(); event.stopPropagation();
    };
    node.addEventListener('wheel', wheel, { capture: true, passive: false });
    return () => node.removeEventListener('wheel', wheel, true);
  }, [api, roomCameraIndependent]);
  const previewAssetsRef = useRef(previewAssets);
  previewAssetsRef.current = previewAssets;
  const requestContent = useRef<() => void>(() => {});
  const loadedRoomMaterials=useRef(new Set<string>());
  const loadedRoomMedia=useRef<string|null>(null);
  const reportedRoomReady=useRef<{generation:number;revision:number}|null>(null);
  const roomMediaRef=useRef(roomMedia);
  roomMediaRef.current=roomMedia;
  const dockedVideo=roomMedia?.outsideTarget&&roomMedia.kind==='youtube';
  const reportRoomReady=useCallback(()=>{
    if(!onSceneReady)return;
    const current=sceneRef.current;
    if(rendered.current.generation!==current.generation||rendered.current.revision!==current.revision)return;
    if(current.materials?.some(material=>!loadedRoomMaterials.current.has(material.instanceId)))return;
    const media=roomMediaRef.current;
    if(media&&!media.outsideTarget&&loadedRoomMedia.current!==`${current.generation}:${media.id}:${media.attempt??0}`)return;
    // Cosmetic ink/object previews keep the canonical scene revision. Repeating
    // its ACK also repeats Room focus/HTML-scroll restoration and host traffic.
    if(reportedRoomReady.current?.generation===current.generation&&reportedRoomReady.current.revision===current.revision)return;
    reportedRoomReady.current={generation:current.generation,revision:current.revision};
    onSceneReady(current.generation,current.revision);
  },[onSceneReady]);
  const reportRoomReadyRef=useRef(reportRoomReady);reportRoomReadyRef.current=reportRoomReady;
  const materialReadiness=useCallback((id:string, ready:boolean)=>{
    if (!ready) {
      loadedRoomMaterials.current.delete(id);
      return;
    }
    loadedRoomMaterials.current.add(id);
    reportRoomReadyRef.current();
  },[]);
  const mediaLoaded=useCallback(()=>{
    if(roomMedia)loadedRoomMedia.current=`${sceneRef.current.generation}:${roomMedia.id}:${roomMedia.attempt??0}`;
    reportRoomReady();
  },[roomMedia?.id,roomMedia?.attempt,reportRoomReady]);
  sceneRef.current = scene;

  useEffect(() => {
    if (!api) return;
    // A new viewer API or explicit render retry must be able to confirm the
    // current scene again, after its normal asset/material readiness barriers.
    reportedRoomReady.current=null;
    let cancelled = false;
    let running = false;
    let frame = 0, motionFrame = 0;
    const nextFrame = () => new Promise<void>(resolve => { frame = requestAnimationFrame(() => resolve()); });
    const apply = async (content: Scene,contentVersion:number) => {
      if (rendered.current.revision === content.revision && rendered.current.generation === content.generation&&rendered.current.renderVersion===contentVersion) return;
      const canTransition = !window.matchMedia("(prefers-reduced-motion: reduce)").matches
        && rendered.current.generation === content.generation && rendered.current.revision > 0
        && rendered.current.revision !== content.revision;
      const previewAssets = previewAssetsRef.current;
      const prepared = await Promise.all(content.assetIds.map((id) => {
        if (!assets.current.has(id)) {
          const dataURL = previewAssets[id] as DataURL;
          if (!dataURL) throw new Error(t("Vorschau wird geladen."));
          const loading = (async () => {
            const decoded = new Image(); decoded.src = dataURL;
            await decoded.decode();
            return { file: { id: id as FileId, dataURL, mimeType: (dataURL.startsWith("data:image/webp;") ? "image/webp" : "image/png") as BinaryFileData["mimeType"], created: Date.now() }, decoded };
          })().catch((failure) => { assets.current.delete(id); throw failure; });
          assets.current.set(id, loading);
        }
        return assets.current.get(id)!;
      }));
      if (cancelled || content.generation !== sceneRef.current.generation) return;
      const sameGeneration = rendered.current.generation === content.generation;
      const incrementalIndex = sameGeneration
        ? incrementalLinearElementIndex(renderedWireElements.current, content.elements, renderedNativeElements.current)
        : null;
      const elements = incrementalIndex === null
        ? reuseViewerElements(
            sameGeneration ? renderedNativeElements.current : null,
            restoreElements(content.elements.map(restorePenProfile) as unknown as ExcalidrawElement[], null, { refreshDimensions: false, repairBindings: true }),
          )
        : renderedNativeElements.current!.map((element, index) => index === incrementalIndex
          // This is an already restored, unbound ink element of the same type.
          // Apply its validated live geometry like the teacher does, instead of
          // repeating import-time linear-point normalization on every preview.
          ? newElementWith(element, restorePenProfile(content.elements[index]) as unknown as Partial<typeof element>)
          : element);
      // addFiles scans the CURRENT scene to start native image-cache loading.
      // Reversing these calls falls back to Excalidraw's 500ms image-refresh timer.
      cancelAnimationFrame(motionFrame);
      const origins = canTransition ? translationOrigins(api.getSceneElements(), elements) : [];
      const moving = origins.some(Boolean);
      // Capture the revision before scheduling transitions. Their later
      // frames already see the new revision in rendered.current.
      const previewId = incrementalIndex !== null && rendered.current.revision === content.revision
        ? elements[incrementalIndex]?.id : undefined;
      const display = (next: ExcalidrawElement[]) => {
        const localInk=api.getSceneElements().filter(element=>roomPendingInkIdsRef.current.has(element.id));
        api.updateScene({ inkPreviewId: localInk.length ? undefined : previewId, elements: localInk.length
          ? [...next,...localInk.filter(element=>!next.some(candidate=>candidate.id===element.id))] : next,
          appState: { viewBackgroundColor: content.background }, captureUpdate: CaptureUpdateAction.NEVER });
      };
      display(moving ? interpolateTranslations(elements, origins, 0) : elements);
      renderedWireElements.current = content.elements;
      renderedNativeElements.current = elements;
      // Stable asset identities on moves avoid needless native image cache work.
      const existingFiles = api.getFiles();
      const additions = prepared.map(asset => asset.file).filter(file => !existingFiles[file.id]);
      if (additions.length) api.addFiles(additions);
      if (moving) {
        const motionStart = performance.now();
        const animate = (now: number) => {
          if (cancelled || content.generation !== sceneRef.current.generation) return;
          const progress = Math.min(1, (now - motionStart) / 40);
          display(interpolateTranslations(elements, origins, progress));
          if (progress < 1) motionFrame = requestAnimationFrame(animate);
        };
        motionFrame = requestAnimationFrame(animate);
      }
      const firstCommit = rendered.current.revision === 0;
      rendered.current = { generation: content.generation, revision: content.revision,renderVersion:contentVersion };
      // The API callback precedes native initialData hydration. A mount-time
      // fit alone can be overwritten by that hydration's default camera.
      // Establish the initial clip only once the first safe scene is applied;
      // subsequent content updates must preserve the Room zoom.
      const currentClip = clipRef.current;
      if (firstCommit) {
        const state = api.getAppState();
        const target = currentClip ?? sceneRef.current.viewport;
        const padding = viewerPadding(state, Boolean(currentClip));
        api.updateScene({ appState: boundedCamera(state, target, true, padding) as Pick<typeof state, "scrollX" | "scrollY" | "zoom">,
          captureUpdate: CaptureUpdateAction.NEVER });
      }
      if(firstCommit) { await nextFrame();if(cancelled)return;await nextFrame();if(cancelled)return; }
      setError(null); setReady(true);
      reportRoomReadyRef.current();
      // Prune on content commit, not after an interruptible visual transition.
      // Rapid toggles must not retain a growing trail of decoded safe rasters.
      for (const id of assets.current.keys()) if (!content.assetIds.includes(id) && !sceneRef.current.assetIds.includes(id)) assets.current.delete(id);
    };
    const pump = async () => {
      if (running || cancelled) return;
      running = true;
      try {
        while (!cancelled) {
          const content = sceneRef.current;
          const contentVersion=renderVersionRef.current;
          if (rendered.current.generation === content.generation && rendered.current.revision === content.revision&&rendered.current.renderVersion===contentVersion) break;
          try {
            await apply(content,contentVersion);
            // A preview that arrived during asset work is still only a newer
            // view of this canonical scene. Yield to paint instead of draining
            // cosmetic updates in an uninterrupted asynchronous loop.
            if (rendered.current.generation === sceneRef.current.generation
              && rendered.current.revision === sceneRef.current.revision
              && rendered.current.renderVersion !== renderVersionRef.current) {
              requestContent.current();
              break;
            }
          }
          catch {
            if (cancelled) break;
            if (sceneRef.current.generation !== content.generation || sceneRef.current.revision !== content.revision) continue;
            setError("Material konnte nicht geladen werden."); break;
          }
        }
      } finally { running = false; }
    };
    const scheduler = createViewerRenderScheduler(() => { void pump(); }, requestAnimationFrame, cancelAnimationFrame);
    requestContent.current = () => {
      const scene=sceneRef.current, renderVersion=renderVersionRef.current;
      const last=rendered.current, native=renderedNativeElements.current, wire=renderedWireElements.current;
      if (!running && native && wire && last.generation===scene.generation && last.revision===scene.revision &&
          native.length===wire.length && !roomPendingInkIdsRef.current.size && onlyRollersMoved(wire,scene) &&
          native.every((e,i)=>e.id===wire[i].id)) {
        // Room already has the assets and binding repairs for this revision.
        // Repaint just the changed masks before the next browser paint.
        const elements=native.map((e,i)=>{
          if(wire[i]===scene.elements[i])return e;
          const {x,y,width,height}=scene.elements[i];
          return newElementWith(e,{x,y,width,height});
        });
        cancelAnimationFrame(motionFrame);
        api.updateScene({elements,captureUpdate:CaptureUpdateAction.NEVER});
        renderedNativeElements.current=elements;
        renderedWireElements.current=scene.elements;
        rendered.current={...last,renderVersion};
        return;
      }
      scheduler.request(rendered.current.generation === sceneRef.current.generation
        && rendered.current.revision === sceneRef.current.revision);
    };
    void pump();
    return () => {
      cancelled = true; cancelAnimationFrame(frame); cancelAnimationFrame(motionFrame);
      scheduler.dispose();
      requestContent.current = () => {};
    };
    // Camera updates can share this revision and must not restart asset preparation.
  }, [api, retry]);

  useEffect(() => {
    if (api) return () => cancelZoomRefresh(api);
  }, [api]);

  useLayoutEffect(() => {
    requestContent.current();
  }, [api, scene.generation, scene.revision, renderVersion]);

  const lastFreeRevision = useRef<number | null>(null);
  useEffect(() => {
    const following = ready && !clip && !roomCameraIndependent;
    const continuous = following && lastFreeRevision.current === scene.revision;
    lastFreeRevision.current = following ? scene.revision : null;
    if (!clip && !roomCameraIndependent && api && rendered.current.generation === scene.generation
      && rendered.current.revision === scene.revision) {
      const surface = isPreview ? "preview" : "primary";
      fit(api, scene.viewport, continuous && surface);
    }
  }, [clip, api, ready, isPreview, scene.viewport, scene.generation, scene.revision, roomCameraIndependent]);
  useEffect(() => {
    if (!api || !root.current) return;
    const observer = new ResizeObserver(() => requestAnimationFrame(() => {
      if (!clipRef.current && !roomCameraIndependent) fit(api, sceneRef.current.viewport);
    }));
    observer.observe(root.current);
    return () => observer.disconnect();
  }, [api, roomCameraIndependent]);

  useLayoutEffect(() => {
    const next = presentation?.mode === "clip" ? presentation.clip : null;
    if (JSON.stringify(next) === JSON.stringify(clipRef.current)) return;
    clipRef.current = next;
    setClip(next);
    if (!api) return;
    if (next) {
      const state = api.getAppState();
      const padding = 0;
      cancelZoomRefresh(api);
      api.updateScene({ appState: { ...boundedCamera(state, next, true, padding), shouldCacheIgnoreZoom: false } as Pick<typeof state, "scrollX" | "scrollY" | "zoom" | "shouldCacheIgnoreZoom">,
        captureUpdate: CaptureUpdateAction.NEVER });
    }
  }, [api, presentation?.mode, presentation?.clip?.id, presentation?.clip?.x, presentation?.clip?.y,
    presentation?.clip?.width, presentation?.clip?.height]);

  useEffect(() => {
    if (!api || roomCameraIndependent) return;
    const target=clipRef.current ?? sceneRef.current.viewport;
    const state = api.getAppState();
    const padding = viewerPadding(state, Boolean(clipRef.current));
    api.updateScene({ appState: boundedCamera(state, target, true, padding) as Pick<typeof state, "scrollX" | "scrollY" | "zoom">,
      captureUpdate: CaptureUpdateAction.NEVER });
  }, [api, presentation?.reset, previewAssets, roomCameraIndependent]);
  useLayoutEffect(() => {
    const stage = root.current;
    if (!api || !clip || !stage) {
      setClipInset(undefined);
      return;
    }
    const fixedCamera = !roomCameraIndependent;
    let previousWidth = stage.clientWidth, previousHeight = stage.clientHeight;
    let updating = false;
    const constrain = () => {
      if (updating) return;
      const width = stage.clientWidth, height = stage.clientHeight;
      if (!width || !height) return;
      // The engine can still report the old dimensions during a DOM resize.
      // Fit and mask the same physical stage, including the space left by a docked video.
      const state = api.getAppState();
      const resized = width !== previousWidth || height !== previousHeight;
      previousWidth = width;
      previousHeight = height;
      const camera = { width, height, zoom: state.zoom, scrollX: state.scrollX, scrollY: state.scrollY };
      const padding = 0;
      const next = boundedCamera(camera, clip, fixedCamera || resized, padding);
      if (Math.abs(next.scrollX-state.scrollX) >= .001 || Math.abs(next.scrollY-state.scrollY) >= .001 ||
        Math.abs(next.zoom.value-state.zoom.value) >= .00001) {
        updating = true;
        try {
          api.updateScene({appState: next as Pick<typeof state, "scrollX" | "scrollY" | "zoom">,
            captureUpdate: CaptureUpdateAction.NEVER});
        } finally { updating = false; }
      }
      const zoom = next.zoom.value;
      const left = Math.max(0, (clip.x + next.scrollX) * zoom);
      const top = Math.max(0, (clip.y + next.scrollY) * zoom);
      const right = Math.max(0, width - (clip.x + clip.width + next.scrollX) * zoom);
      const bottom = Math.max(0, height - (clip.y + clip.height + next.scrollY) * zoom);
      setClipInset(`inset(${top}px ${right}px ${bottom}px ${left}px)`);
    };
    const stop = api.onScrollChange(constrain);
    const resize = new ResizeObserver(constrain);
    resize.observe(stage);
    constrain();
    return () => { stop(); resize.disconnect(); };
  }, [api, clip, roomCameraIndependent]);

  const dark = /^#[0-4][0-9a-f][0-4][0-9a-f][0-4][0-9a-f]$/i.test(scene.background);
  const live = ready && !error;
  const contentClip = clip && !clipInset ? "inset(50%)" : clipInset;
  return <main className={`live-view ${dark ? "is-dark" : ""}${dockedVideo?' has-docked-video':''}`} style={{ background: clip ? "#000" : scene.background } as CSSProperties}>
    <div className={`live-view-canvas ${clip ? "is-clip" : ""} ${ready ? "is-ready" : "is-preparing"}`} ref={root} style={dockedVideo?undefined:{clipPath:contentClip}}
      onContextMenu={(event) => event.preventDefault()}
      onDropCapture={(event) => { event.preventDefault(); event.stopPropagation(); }}>
      <div className="live-view-content" style={dockedVideo?{clipPath:contentClip}:undefined}>
      <Excalidraw autoFocus={false} excalidrawAPI={setApi} initialData={viewerInitial} viewModeEnabled zenModeEnabled
        langCode={uiLanguageTag()} theme="light" handleKeyboardGlobally={false}
        onLinkOpen={preventViewerLink}
        UIOptions={canvasUIOptions}/>
      {api && scene.materials?.length ? <LiveInteractiveMaterialLayer materials={scene.materials} api={api} onAction={onMaterialAction} inputReady={roomInputReady} playbackOutput={roomPlaybackOutput} onReadyChange={materialReadiness}/> : null}
      {/* RoomView gates input on its confirmed target. A cosmetic native
          re-render of that same scene must not unmount the active gesture. */}
      {api && ready && <RollerLayer api={api} projected={scene.rollerAnchors??{}}/>}
      {roomInkOverlay}
      {api&&ready&&(roomTimers.length>0||roomWheels.length>0||roomCalculators.length>0)&&<CanvasWidgetLayer api={api} widgets={roomTimers} wheels={roomWheels}
        calculators={roomCalculators} onCalculatorAction={onCalculatorAction}
        onWheelAction={onWheelAction && ((id,action,revision)=>(action.type==='spin'||action.type==='reset') && onWheelAction(id,{type:action.type},revision))}
        onAction={onTimerAction} onTransform={onTimerTransform}/>}
      </div>
      {api && roomMedia ? <RoomMediaLayer key={`${scene.generation}:${roomMedia.id}:${roomMedia.attempt??0}:${roomMedia.sourceUrl??roomMedia.videoId}`} media={roomMedia} api={api}
        output={roomPlaybackOutput} onStatus={(status,sequence)=>onRoomVideoStatus?.(roomMedia.id,status,sequence)} onReady={mediaLoaded} onError={message=>onRoomMediaError?.(roomMedia.id,message)}/> : null}
    </div>
    {api && <HostPointerOverlay api={api} channel={hostPointer} generation={scene.generation} enabled={live} bounds={clip}/>}
    {error && <div className="live-view-error" role="alert">{t(error)}<button onClick={() => setRetry((value) => value + 1)}>{t("Erneut versuchen")}</button></div>}
  </main>;
}
