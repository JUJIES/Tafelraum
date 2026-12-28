import { markerGeometry, type MarkerPoint } from '../canvas/marker-stroke.ts';

// The teacher owns this worker. Only bounded points and width cross into it.
self.onmessage = ({ data }: MessageEvent<{ points: readonly MarkerPoint[]; width: number }>) => {
  try {
    self.postMessage(markerGeometry(data.points, data.width));
  } catch {
    self.postMessage(null);
  }
};
