import { markerCheckpoint, markerGeometry, type MarkerPoint } from "./marker-stroke";

const points: MarkerPoint[] = [];
const cache = {};
// One worker per long gesture. Only new samples cross into the worker.
// Return the reusable prefix separately from the provisional tip.
self.onmessage = ({data}: MessageEvent<{added: MarkerPoint[]; width: number; tip: MarkerPoint}>) => {
  for (const point of data.added) points.push(point);
  const geometry = markerGeometry(points, data.width, cache, data.tip);
  self.postMessage({checkpoint: markerCheckpoint(cache), geometry});
};
