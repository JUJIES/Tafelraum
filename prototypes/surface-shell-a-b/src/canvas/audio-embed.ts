export const audioPlayerRoundness = { type: 3 as const, value: 14 };
export const audioPlayerWidth = 460;
export const audioPlayerHeight = 88;

export function getAudioPlayerViewportScale(width: number, height: number) {
  const scale = Math.min(width / audioPlayerWidth, height / audioPlayerHeight);
  if (!Number.isFinite(scale)) return 1;
  return Math.max(Number.EPSILON, scale);
}

// Earlier frames could be stretched independently of the visible player.
// Keep its rendered top-left corner fixed, also for rotated elements.
export function fitAudioPlayerFrame(frame: {x:number; y:number; width:number; height:number; angle:number}) {
  const scale = getAudioPlayerViewportScale(frame.width, frame.height);
  const width = audioPlayerWidth * scale, height = audioPlayerHeight * scale;
  const dx = (width - frame.width) / 2, dy = (height - frame.height) / 2;
  if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) return null;
  const c = Math.cos(frame.angle), s = Math.sin(frame.angle);
  return {x: frame.x + (c - 1) * dx - s * dy, y: frame.y + s * dx + (c - 1) * dy, width, height};
}
