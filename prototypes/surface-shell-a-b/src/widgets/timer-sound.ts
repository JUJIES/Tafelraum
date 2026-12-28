/** Host-only synthetic chime: no file asset and no Room audio instance. */
export class TimerSound {
  private context: AudioContext | null = null;
  async activate() {
    try {
      this.context ??= new AudioContext();
      if (this.context.state !== 'running') await this.context.resume();
      return this.context.state === 'running';
    } catch { return false; }
  }
  tick() {
    const context = this.context;
    if (!context || context.state !== 'running') return;
    this.pulse(context, context.currentTime, 520, 0.016, 0.003, 0.045);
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
  dispose() { void this.context?.close().catch(() => undefined); this.context = null; }
}
