import type { markerGeometry } from '../canvas/marker-stroke.ts';
import type { RoomInkCommand } from './room-ink.ts';

export type PreparedMarker = ReturnType<typeof markerGeometry> | 'fallback' | null;

// Only the head of the existing Room action queue can use the worker. Leave
// taps and straight strokes synchronous. An unavailable worker uses the same
// geometry function in the host, a failed calculation must not be replayed.
export class RoomMarkerPreparation {
  private worker?: Worker;
  private timer?: ReturnType<typeof setTimeout>;
  get busy() { return this.timer !== undefined; }

  start({points, width}: RoomInkCommand, complete: (result: PreparedMarker) => void) {
    if (points.length <= 2 || typeof Worker === 'undefined') return false;
    try {
      const worker = this.worker ??= new Worker(new URL('./room-marker.worker.ts', import.meta.url), {type:'module'});
      const finish = (result: PreparedMarker) => {
        if (worker !== this.worker || !this.busy) return;
        clearTimeout(this.timer);
        this.timer = undefined;
        worker.onmessage = worker.onerror = worker.onmessageerror = null;
        if (!result || result === 'fallback') this.stop();
        complete(result);
      };
      worker.onmessage = ({data}) => finish(data);
      worker.onerror = event => { event.preventDefault(); finish('fallback'); };
      worker.onmessageerror = () => finish(null);
      this.timer = setTimeout(() => finish(null), 5000);
      worker.postMessage({points, width});
      return true;
    } catch {
      this.stop();
      return false;
    }
  }

  stop() {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.worker?.terminate();
    this.worker = undefined;
  }
}
