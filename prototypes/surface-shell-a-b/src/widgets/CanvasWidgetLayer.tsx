import { surfaceClientRect, surfaceScale } from '../canvas/surface-scale';
import { calculatorWidth, calculatorHeight, type CalculatorAction, type CalculatorRuntime, type CalculatorWidget } from './calculator/runtime';
import { CalculatorFace } from './calculator/CalculatorFace';
import { t, useUiLocale } from "../i18n";
import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import { sceneCoordsToViewportCoords, viewportCoordsToSceneCoords } from '@excalidraw/excalidraw';
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import { MonitorUp } from 'lucide-react';
import { WheelFace } from './wheel/WheelFace';
import { widgetLayerItems } from './widget-layer';
import { wheelWidth, wheelHeight, type WheelRuntime, type WheelAction, type WheelWidget } from './wheel/runtime';
import { timerHeight, timerWidth,
  type TimerAction, type TimerRuntime, type TimerState, type TimerWidget } from './timer';
import { TimerFace } from './TimerFace';
import './timer-widget.css';

const emptyStates: readonly TimerState[] = [];
const noWidgets = () => emptyWidgets;
const emptyWidgets = [] as const;
const noSubscribe = () => () => undefined;
const emptySnapshot = () => emptyStates;
export type TimerGeometry = Pick<TimerWidget, 'x' | 'y' | 'width' | 'height' | 'angle'>;
type Props = {
  api: ExcalidrawImperativeAPI;
  runtime?: TimerRuntime;
  calculatorRuntime?: CalculatorRuntime;
  calculators?: readonly CalculatorWidget[];
  onCalculatorAction?: CalculatorAction;
  wheelRuntime?: WheelRuntime;
  wheels?: readonly WheelWidget[];
  onWheelAction?(id: string, action: WheelAction, revision: number): boolean;
  widgets?: readonly TimerWidget[];
  disabled?: boolean;
  readOnly?: boolean;
  shownMaterialId?: string | null;
  onShow?(id:string, title:string):void;
  onAction?(id: string, action: TimerAction, revision: number): void;
  onMoveStart?(event: ReactPointerEvent<HTMLElement>, id: string): void;
  onTransform?(id: string, version: number, geometry: TimerGeometry): void;
  onContextMenu?(event: React.MouseEvent<HTMLDivElement>, id: string): void;
};

/** Both windows derive every pixel from native scene geometry, never a second stored frame. */
export function CanvasWidgetLayer({ api, runtime, wheelRuntime, calculatorRuntime, calculators = [], onCalculatorAction, widgets = [], wheels = [], onWheelAction, onAction, onMoveStart, onTransform, onContextMenu, disabled = false, readOnly = false, shownMaterialId, onShow }: Props) {
  useUiLocale();
  const states = useSyncExternalStore(runtime?.subscribe ?? noSubscribe, runtime?.getSnapshot ?? emptySnapshot);
  const calculatorStates = useSyncExternalStore(calculatorRuntime?.subscribe ?? noSubscribe, calculatorRuntime?.getSnapshot ?? noWidgets);
  const wheelStates = useSyncExternalStore(wheelRuntime?.subscribe ?? noSubscribe, wheelRuntime?.getSnapshot ?? noWidgets);
  const [, refresh] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ widget: TimerWidget | WheelWidget | CalculatorWidget; pointerId: number; startX: number; startY: number; dx: number; dy: number } | null>(null);
  const hasWidgets = (runtime ? states : widgets).length + (wheelRuntime ? wheelStates : wheels).length + (calculatorRuntime ? calculatorStates : calculators).length > 0;
  useEffect(() => {
    if (!hasWidgets) return;
    const changed = () => refresh(version => version + 1);
    const change = api.onChange(changed);
    let gestureFrame = 0;
    const finishedGesture = () => {
      cancelAnimationFrame(gestureFrame);
      gestureFrame = requestAnimationFrame(changed);
    };
    window.addEventListener('pointerup', finishedGesture, true);
    window.addEventListener('pointercancel', finishedGesture, true);
    window.addEventListener('blur', finishedGesture);
    const observer = new ResizeObserver(changed);
    if (root.current) observer.observe(root.current);
    return () => {
      change(); observer.disconnect(); cancelAnimationFrame(gestureFrame);
      window.removeEventListener('pointerup', finishedGesture, true);
      window.removeEventListener('pointercancel', finishedGesture, true);
      window.removeEventListener('blur', finishedGesture);
    };
  }, [api, hasWidgets]);
  // The runtime subscription above also wakes the layer for the first widget.
  if (!hasWidgets) return <div ref={root} className="canvas-widget-layer"/>;
  const current = widgetLayerItems(api.getSceneElements(), runtime ? { states: [...states,...wheelStates,...calculatorStates] } : { widgets: [...widgets,...wheels,...calculators] });
  const state = api.getAppState();
  const rect = root.current?.getBoundingClientRect();
  return <div ref={root} className="canvas-widget-layer">
    {current.map(({ widget, locked }) => {
      const display = drag?.widget.id === widget.id ? { ...widget, x: widget.x + drag.dx, y: widget.y + drag.dy } : widget;
      const center = sceneCoordsToViewportCoords({ sceneX: display.x + display.width / 2, sceneY: display.y + display.height / 2 }, state);
      const wheel = 'names' in widget;
      const calculator = 'tokens' in widget;
      const width = calculator ? calculatorWidth : wheel ? wheelWidth : timerWidth;
      const height = calculator ? calculatorHeight : wheel ? wheelHeight : timerHeight;
      const title = calculator ? t('Taschenrechner') : wheel ? t('Glücksrad') : 'Timer';
      const show = calculator ? t('Taschenrechner zeigen') : wheel ? t('Glücksrad zeigen') : t('Timer zeigen');
      const scale = Math.min(display.width / width, display.height / height) * state.zoom.value;
      const { zoom, transformScale } = surfaceScale(scale);
      // Centre in layout. A half-size translation can resample the whole
      // painted widget at fractional CSS zoom in WKWebView.
      const style = {
        left: (center.x - (rect?.left ?? 0)) / zoom - width / 2,
        top: (center.y - (rect?.top ?? 0)) / zoom - height / 2,
        zoom,
        width, height,
        '--timer-edge-scale': 1 / scale,
        transform: `rotate(${display.angle}rad) scale(${transformScale})` } as CSSProperties;
      const movable = !readOnly && !disabled && !locked && Boolean(onMoveStart || onTransform);
      const selectionMode = onTransform ? true : state.activeTool.type === 'selection';
      const selected = Boolean(state.selectedElementIds[widget.id]);
      const startMove = (event: ReactPointerEvent<HTMLElement>) => {
        if (!movable || !selectionMode || event.button !== 0 || !event.isPrimary) return;
        event.preventDefault(); event.stopPropagation();
        if (onMoveStart) { onMoveStart(event, widget.id); return; }
        if (!onTransform) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        const point = viewportCoordsToSceneCoords(event, api.getAppState());
        setDrag({ widget, pointerId: event.pointerId, startX: point.x, startY: point.y, dx: 0, dy: 0 });
      };
      return <div key={widget.id} data-surface-zoom={zoom} data-calculator-id={calculator ? widget.id : undefined} className={calculator ? 'calculator-widget' : wheel ? 'wheel-widget' : `timer-widget${readOnly ? ' is-readonly' : ' is-jade'}`} data-timer-id={wheel || calculator ? undefined : widget.id} data-wheel-id={wheel ? widget.id : undefined} style={style}
        onPointerDownCapture={event => {
          const target = event.target as Element;
          if (target.closest('button,input,form,select,textarea,.timer-widget__move-edge')) return;
          if (wheel || calculator) { startMove(event); return; }
          const rect = surfaceClientRect(event.currentTarget);
          const matrix = new DOMMatrix().rotate(display.angle * 180 / Math.PI).scale(scale);
          const inverse = matrix.inverse();
          const point = new DOMPoint(event.clientX - (rect.left + rect.width / 2), event.clientY - (rect.top + rect.height / 2)).matrixTransform(inverse);
          const x = point.x + timerWidth / 2, y = point.y + timerHeight / 2;
          // Keep the complete dial and its labels reserved for time selection.
          if (y < 292 && Math.hypot(x - 150, y - 146) <= 150) return;
          startMove(event);
        }}
        onPointerDown={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()} onKeyUp={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()}
        onContextMenu={event => { event.preventDefault(); event.stopPropagation(); onContextMenu?.(event, widget.id); }}
        onPointerMove={event => {
            if (!drag || drag.pointerId !== event.pointerId) return;
            const point = viewportCoordsToSceneCoords(event, api.getAppState());
            setDrag({ ...drag, dx: point.x - drag.startX, dy: point.y - drag.startY });
          }} onPointerUp={event => {
            if (!drag || drag.pointerId !== event.pointerId) return;
            event.currentTarget.releasePointerCapture(event.pointerId);
            const point = viewportCoordsToSceneCoords(event, api.getAppState());
            const dx = point.x - drag.startX, dy = point.y - drag.startY;
            if (Math.hypot(dx, dy) * state.zoom.value > 3) onTransform?.(widget.id, drag.widget.version,
              { x: drag.widget.x + dx, y: drag.widget.y + dy, width: drag.widget.width, height: drag.widget.height, angle: drag.widget.angle });
            setDrag(null);
          }} onPointerCancel={() => setDrag(null)}>
        {movable && selectionMode && selected && <div className="timer-widget__move-outline" aria-hidden="true">
          {['n','e','s','w'].flatMap(edge => ['before','after'].map(half => <span key={`${edge}-${half}`}
            className={`timer-widget__move-edge at-${edge} is-${half}`} onPointerDown={startMove}/>))}
        </div>}
        {!readOnly&&onShow&&<button type="button" className="timer-widget__show" aria-pressed={shownMaterialId === widget.id} aria-label={show} title={show}
          disabled={disabled} onClick={()=>onShow(widget.id, title)}><MonitorUp aria-hidden="true"/></button>}
        {calculator ? <CalculatorFace widget={widget} onAction={disabled || readOnly ? undefined : calculatorRuntime
          ? (item,key) => { void calculatorRuntime.apply(item.id,key,item.revision); } : onCalculatorAction}/> :
        wheel ? <WheelFace scale={scale} widget={widget} teacher={!!wheelRuntime} onAction={disabled || readOnly ? undefined : onWheelAction}/> :
        <TimerFace scale={scale} jade={!readOnly} widget={widget} readOnly={readOnly} disabled={disabled || !onAction} configurationDisabled={runtime?.isConfigurationBusy() ?? false} onAction={onAction}/>}
      </div>;
    })}
  </div>;
}
