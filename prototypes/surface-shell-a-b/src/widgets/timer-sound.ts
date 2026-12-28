// “Sanft” uses a sine-squared envelope so both ends meet silence smoothly.
function softTick(context: AudioContext) {
  const duration = 0.15;
  const buffer = context.createBuffer(1, Math.round(duration * context.sampleRate), context.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) {
    const t = i / context.sampleRate;
    samples[i] = 0.082 * Math.sin(2 * Math.PI * 590 * t) * Math.sin(Math.PI * t / duration) ** 2;
  }
  return buffer;
}

/** Teacher audio only. TimerRuntime owns the deadlines for both sounds. */
export class TimerSound {
  private context: AudioContext | null = null;
  private tickBuffer: AudioBuffer | null = null;
  async activate(previewTick = false) {
    try {
      const context = this.context ??= new AudioContext();
      if (context.state !== 'running') await context.resume();
      if (previewTick && context === this.context) this.tick();
      return context.state === 'running';
    } catch { return false; }
  }
  tick() {
    const context = this.context;
    if (!context || context.state !== 'running') return;
    const source = context.createBufferSource();
    source.buffer = this.tickBuffer ??= softTick(context);
    source.connect(context.destination);
    source.onended = () => source.disconnect();
    source.start();
  }
  play(): boolean {
    const context = this.context;
    if (!context || context.state !== 'running') return false;
    for (const [offset, frequency] of [[0, 660], [0.18, 880]] as const) {
      this.pulse(context, context.currentTime + offset, frequency, 0.12, 0.015, 0.7);
    }
    return true;
  }
  private pulse(context: AudioContext, start: number, frequency: number, peak: number, attack: number, duration: number) {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = 'sine'; oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(peak, start + attack);
    gain.gain.exponentialRampToValueAtTime(0.001, start + duration);
    oscillator.connect(gain); gain.connect(context.destination);
    oscillator.start(start); oscillator.stop(start + duration + 0.02);
    oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
  }
  dispose() {
    void this.context?.close().catch(() => undefined);
    this.context = null;
    this.tickBuffer = null;
  }
}
