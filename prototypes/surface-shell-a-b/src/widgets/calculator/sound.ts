let audio: AudioContext | undefined;
export function clickSound(up: boolean) {
  if (!window.AudioContext) return;
  try {
    audio ??= new AudioContext();
    if (audio.state === 'suspended') audio.resume();
    const sr = audio.sampleRate,
      b = audio.createBuffer(1, Math.floor(sr * 0.052), sr),
      a = b.getChannelData(0);
    const f = (up ? 980 : 570) * (0.97 + Math.random() * 0.06);
    for (let i = 0; i < a.length; i++) {
      const t = i / sr,
        p = t * f * 2 * Math.PI;
      a[i] =
        (up ? 0.058 : 0.105) *
        (Math.exp(-t * 142) * (Math.sin(p) + 0.46 * Math.sin(p * 2.37)) +
          (Math.random() - 0.5) * Math.exp(-t * 370) * 1.6);
    }
    const src = audio.createBufferSource();
    src.buffer = b;
    src.connect(audio.destination);
    src.start();
  } catch {}
}
