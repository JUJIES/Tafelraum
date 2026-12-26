import { isCalculatorWidget, type CalculatorState, type CalculatorWidget } from "./calculator/runtime.ts";
import { isTimerWidget, type TimerState, type TimerWidget } from './timer.ts';
import { isWheelWidget, type WheelState, type WheelWidget } from './wheel/runtime.ts';

type Carrier = { id: string; type: string; isDeleted?: boolean; customData?: Record<string, unknown> | null } & Pick<TimerWidget, 'x' | 'y' | 'width' | 'height' | 'angle' | 'version'> & { locked?: boolean };

/** Teacher geometry and stacking come from the scene. Room keeps its projected
 * widgets in wire order and only reads the local interaction locks. */
export function widgetLayerItems(elements: readonly Carrier[], source:
  { states: readonly (TimerState | WheelState | CalculatorState)[] } | { widgets: readonly (TimerWidget | WheelWidget | CalculatorWidget)[] }
) {
  if ('widgets' in source) {
    const locked = new Set<string>();
    for (const element of elements) if (element.locked) locked.add(element.id);
    return source.widgets.map(widget => ({ widget, locked: locked.has(widget.id) }));
  }
  const byId = new Map(source.states.map(state => [state.id, state]));
  const items: { widget: TimerWidget | WheelWidget | CalculatorWidget; locked: boolean }[] = [];
  for (const element of elements) {
    if (!isTimerWidget(element) && !isWheelWidget(element) && !isCalculatorWidget(element)) continue;
    const state = byId.get(element.id);
    if (!state) continue;
    const { x, y, width, height, angle, version, locked } = element;
    items.push({ widget: { ...state, x, y, width, height, angle, version }, locked: !!locked });
  }
  return items;
}
