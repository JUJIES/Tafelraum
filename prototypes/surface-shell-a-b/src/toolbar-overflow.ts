export type ToolbarOverflowState = {
  backward: boolean;
  forward: boolean;
};

type ToolbarOverflowMetrics = {
  clientSize: number;
  reserved?: number;
  scrollOffset: number;
  scrollSize: number;
};

const overflowTolerance = 1;

export function toolbarOverflowState({
  clientSize,
  reserved = 0,
  scrollOffset,
  scrollSize,
}: ToolbarOverflowMetrics): ToolbarOverflowState {
  const maximumOffset = Math.max(0, scrollSize - clientSize);
  // Release both pagers as soon as the unpaged strip fits again.
  if (maximumOffset <= reserved + overflowTolerance) return {backward: false, forward: false};
  return {
    backward: scrollOffset > overflowTolerance,
    forward: scrollOffset < maximumOffset - overflowTolerance,
  };
}

export function toolbarScrollDistance(clientSize: number): number {
  return Math.max(54, Math.round(clientSize * 0.72));
}
