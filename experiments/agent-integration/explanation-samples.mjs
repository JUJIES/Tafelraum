// Both the developer CLI and the isolated chat browser sample the same render states.
export function* sceneSamples(first, end) {
  for (let index = first; index < end; index++) {
    for (const progress of [0, 0.5, 1]) yield {index, progress};
  }
  for (let index = end - 1; index >= first; index--) yield {index, progress: 0, reverse: true};
}

// Runs in the material document. Only the local developer CLI may use raw diagnostics.
export async function renderSample([index, progress, countsOnly = false]) {
  const failures = [];
  window.lesson.render(document.getElementById('stage'), index, progress);
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  await Promise.all([...document.querySelectorAll('img, svg image')].map(async node => {
    const img = node instanceof HTMLImageElement ? node : new Image();
    if (img !== node) img.src = node.href.baseVal;
    try { await img.decode(); }
    catch { failures.push(countsOnly ? 1 : img.currentSrc || img.src || node.outerHTML); }
  }));
  const issue = document.getElementById('issue');
  if (countsOnly) return {decodeErrors: failures.length, playerWarning: Boolean(issue && !issue.hidden)};
  if (issue && !issue.hidden) failures.push(issue.textContent);
  return failures;
}
