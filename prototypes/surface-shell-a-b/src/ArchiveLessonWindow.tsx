import {useLayoutEffect, useRef, useState, type ReactNode} from "react";

// Keep native scrolling, folder disclosure and variable-height rows. One
// observer per tree also handles movement caused by folding a sibling branch.
const trees = new WeakMap<Element, {
  observer: IntersectionObserver;
  listeners: Map<Element, (visible: boolean) => void>;
}>();

function observe(block: HTMLElement, notify: (visible: boolean) => void) {
  const tree = block.closest(".archive-tree")!;
  let group = trees.get(tree);
  if (!group) {
    const listeners = new Map<Element, (visible: boolean) => void>();
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) listeners.get(entry.target)?.(entry.isIntersecting);
    }, {root: tree, rootMargin: "480px 0px"});
    group = {observer, listeners};
    trees.set(tree, group);
  }
  const {observer, listeners} = group;
  listeners.set(block, notify);
  observer.observe(block);
  return () => {
    observer.unobserve(block);
    listeners.delete(block);
    if (!listeners.size) {
      observer.disconnect();
      trees.delete(tree);
    }
  };
}

export function ArchiveLessonWindow({count, pinned, active, children}: {
  count: number;
  pinned: boolean;
  active?: string;
  children: () => ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const height = useRef<number | null>(null);
  const enter = useRef<"first" | "last" | null>(null);
  const [near, setNear] = useState(false);
  const [focused, setFocused] = useState(false);
  const mounted = near || focused || pinned || !!active;

  useLayoutEffect(() => observe(ref.current!, setNear), []);
  useLayoutEffect(() => {
    if (!mounted) return;
    const block = ref.current!;
    const size = new ResizeObserver(([entry]) => {
      // A folded folder reports zero. Retain the last expanded measurement.
      if (entry.contentRect.height) height.current = entry.contentRect.height;
    });
    size.observe(block);
    return () => size.disconnect();
  }, [mounted]);

  useLayoutEffect(() => {
    if (!active) return;
    const block = ref.current!;
    if (block.closest("details:not([open]), [inert]")) return;
    const row = block.querySelector<HTMLElement>('[aria-current="page"]');
    if (!row) return;
    // A teacher normally selects a fully visible lesson. Let layout finish
    // before bringing an offscreen selection (e.g. from the agent) into view.
    const visibility = new IntersectionObserver(([entry]) => {
      visibility.disconnect();
      if (entry.intersectionRatio < 1 && row.isConnected && row.matches('[aria-current="page"]')
        && !row.closest("details:not([open]), [inert]")) {
        row.scrollIntoView({block: "nearest", behavior: "instant"});
      }
    }, {root: block.closest(".archive-tree"), threshold: 1});
    visibility.observe(row);
    return () => visibility.disconnect();
  }, [active]);

  useLayoutEffect(() => {
    // Inline editors can disappear without a blur event.
    if (!enter.current) {
      if (focused && !ref.current?.contains(document.activeElement)) setFocused(false);
      return;
    }
    const controls = ref.current!.querySelectorAll<HTMLElement>("button, input");
    const control = controls[enter.current === "last" ? controls.length - 1 : 0];
    enter.current = null;
    control?.focus();
  });

  return <div ref={ref} className="archive-lesson-window"
    style={mounted ? undefined : {height: height.current ?? count * 48 + (count - 1) * 3}}
    tabIndex={mounted ? undefined : 0}
    onFocus={event => {
      // A keyboard user can enter a distant block before it intersects.
      if (event.target === event.currentTarget) {
        const previous = event.relatedTarget;
        enter.current = previous instanceof Node && (event.currentTarget.compareDocumentPosition(previous)
          & Node.DOCUMENT_POSITION_FOLLOWING) ? "last" : "first";
      }
      setFocused(true);
    }}
    onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
    }}>
    {mounted && children()}
  </div>;
}
