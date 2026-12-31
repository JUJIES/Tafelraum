import { useLayoutEffect, useRef } from "react";

const folder = "M-390 248V-248A60 60 0 0 1-330-308H-176C-103-308-114-212-39-212H246A60 60 0 0 1 306-152V-102C375-102 402-52 386 3L319 248Q310 308 250 308H-330Q-390 308-390 248Z";
const flap = "M-347 299C-300 282-278-102-180-102H306C375-102 402-52 386 3L319 248Q310 308 250 308H-330Q-340 308-347 299Z";

export function HeaderWordmark() {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const mark = ref.current!;
    const bar = mark.parentElement!;
    const title = bar.querySelector(".topbar-lesson-title")!;
    const actions = bar.querySelector(".topbar-actions")!;
    const archive = bar.closest(".app-shell")?.querySelector(".archive-panel");
    const date = bar.querySelector(".topbar-leading")!;

    // The mark never takes a grid track. Keep space on both sides for fading
    // and cut it off immediately if a title or a resize jumps across it.
    const update = () => {
      const box = mark.getBoundingClientRect();
      const gap = Math.min(box.left - title.getBoundingClientRect().right,
        actions.getBoundingClientRect().left - box.right);
      // The panel keeps its expanded width while folded. Predict how far
      // the header center will travel before the opening transition starts.
      const travel = archive ? Math.max(0, archive.getBoundingClientRect().width - bar.offsetLeft) / 2 : 0;
      mark.toggleAttribute("data-tight", gap - travel < 28);
      mark.toggleAttribute("data-fits", gap >= 28);
      mark.toggleAttribute("data-overlap", gap <= 0);
    };
    const observer = new ResizeObserver(update);
    for (const element of [bar, date, title, actions, mark]) observer.observe(element);
    if (archive) observer.observe(archive);
    update();
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={ref} className="header-wordmark" aria-hidden="true">
      <svg width="32" height="34" viewBox="-645 -638 1160 1232" stroke="var(--folder-edge)" strokeWidth="36" strokeLinejoin="round">
        <g transform="rotate(-5.72958)">
          <g transform="translate(-94 34) rotate(-16.647 335 248)" fill="var(--folder-blue)">
            <path d={folder}/><path d={flap}/>
          </g>
          <g transform="translate(-16 -70) rotate(21.343 335 248)" fill="var(--folder-gold)">
            <path d={folder}/><path d={flap}/>
          </g>
          <path fill="var(--folder-green)" d={folder}/>
          <path fill="var(--folder-face)" d={flap}/>
        </g>
      </svg>
      <span>Tafelraum</span>
    </div>
  );
}
