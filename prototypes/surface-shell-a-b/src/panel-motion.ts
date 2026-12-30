// A resize and a panel toggle can change the same pixel offsets. Only a
// toggle should animate. Follow the existing layout transition, including
// a reversal. The CSS timing is the only clock.
export function beginPanelSlide(control: Element | null, side: "archive" | "lesson-chat") {
  const shell = control?.closest(".app-shell");
  if (!shell) return;
  const attribute = "data-sliding-" + side;
  const active = () => shell.getAnimations().find(animation =>
    animation instanceof CSSTransition && animation.transitionProperty === "--" + side + "-progress");
  shell.setAttribute(attribute, "");
  requestAnimationFrame(() => {
    const slide = active();
    const done = () => {
      if (!active()) shell.removeAttribute(attribute);
    };
    if (slide) slide.finished.then(done, done);
    else shell.removeAttribute(attribute);
  });
}

export function panelTransitions(target: Element | null) {
  const workspace = target?.closest(".workspace");
  const shell = target?.closest(".app-shell");
  const layers = workspace?.hasAttribute("data-docking")
    ? workspace.querySelectorAll(":scope > .canvas-viewport, :scope > .canvas-viewport > .canvas-engine")
    : [];
  return [workspace, shell, ...layers].flatMap(node => node?.getAnimations() ?? [])
    .filter(animation => animation instanceof CSSTransition
      && (animation.transitionProperty.startsWith("--dock-")
        || animation.transitionProperty === "translate"
        || animation.transitionProperty === "--archive-progress"
        || animation.transitionProperty === "--lesson-chat-progress"));
}

// Reversing a slide cancels the previous transition. Recheck its replacement
// without polling the UI or scheduling work in every animation frame.
export async function waitForPanelMotion(workspace: Element | null, signal: AbortSignal) {
  while (!signal.aborted && workspace?.isConnected) {
    const running = panelTransitions(workspace).filter(animation => animation.playState === "running");
    if (!running.length) break;
    await Promise.allSettled(running.map(animation => animation.finished));
  }
}
