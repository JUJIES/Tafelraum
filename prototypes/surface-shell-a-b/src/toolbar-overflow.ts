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
  return Math.max(48, Math.floor(clientSize / 48) * 48);
}

// 5px padding at each end, grip, visibility control and two page controls.
// The two group separators consume one pixel each in the unpaged layout.
export function toolbarWindow(extent: number, count: number, compact: boolean) {
  const controls = compact ? 1 : 2;
  const usable = extent - 10 - controls * 48;
  return usable >= count * 48 + 2 ? 0 : Math.max(1, Math.floor(usable / 48) - 2) * 48;
}
