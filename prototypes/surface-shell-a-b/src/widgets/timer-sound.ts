import clockTicks from './clock-ticks.wav?inline';

// Two equal-length strikes from “Clock Ticking” by jstarrcreative (CC0).
// https://freesound.org/people/jstarrcreative/sounds/622733/
// Decode the embedded pair once, never fetch a file from a classroom device.
async function decodeTicks(context: AudioContext) {
  const bytes = atob(clockTicks.slice(clockTicks.indexOf(',') + 1));
  return context.decodeAudioData(Uint8Array.from(bytes, c => c.charCodeAt(0)).buffer);
}

/** Teacher audio only. TimerRuntime owns the deadlines for both sounds. */
export class TimerSound {
  private context: AudioContext | null = null;
  private strikes: AudioBuffer | null = null;
  private decoding: Promise<void> | null = null;
  private secondStrike = false;
  async activate(previewTick = false) {
    try {
      const context = this.context ??= new AudioContext();
      if (context.state !== 'running') await context.resume();
      this.decoding ??= decodeTicks(context).then(buffer => {
        if (context === this.context) this.strikes = buffer;
      }).catch(() => { /* Keep the synthesized fallback available. */ });
      if (previewTick) {
        await this.decoding;
        if (context === this.context) this.tick();
      }
      return context.state === 'running';
    } catch { return false; }
  }
  tick() {
    const context = this.context;
    if (!context || context.state !== 'running') return;
    if (!this.strikes) {
      this.pulse(context, context.currentTime, 740, 0.06, 0.002, 0.055);
      return;
    }
    const source = context.createBufferSource();
    source.buffer = this.strikes;
    const duration = this.strikes.duration / 2;
    source.connect(context.destination);
    source.onended = () => source.disconnect();
    source.start(context.currentTime, this.secondStrike ? duration : 0, duration);
    this.secondStrike = !this.secondStrike;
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
    this.strikes = null;
    this.decoding = null;
    this.secondStrike = false;
  }
}
