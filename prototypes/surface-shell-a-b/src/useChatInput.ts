import {useLayoutEffect, useRef} from 'react';

// Grow with the draft and remeasure after a sidebar resize or a layout switch.
export function useChatInput(value: string, mounted: boolean, fontSize?: number) {
  const input = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const field = input.current;
    if (!field || !mounted) return;
    let width = 0;
    let frame = 0;
    const fit = () => {
      if (!field.clientWidth || field.clientWidth === width) return;
      width = field.clientWidth;
      field.style.height = 'auto';
      field.style.height = field.scrollHeight + 'px';
    };
    fit();
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(fit);
    });
    observer.observe(field);
    return () => { observer.disconnect(); cancelAnimationFrame(frame); };
  }, [value, mounted, fontSize]);
  return input;
}
