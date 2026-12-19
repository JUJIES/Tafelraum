// A single user-activated context keeps all narration on the same playback clock.
export class Narrator {
  private readonly lines: Record<string, string>;
  private readonly clips: Record<string, string>;
  private muted: boolean;
  constructor(lines: Record<string, string>, clips: Record<string, string>, muted = false) {
    this.lines = lines;
    this.clips = clips;
    this.muted = muted;
  }
  unlock() {
    if (!Object.keys(this.clips).length) return;
    const context = (this.context ??= new AudioContext());
    void context.resume().catch(() => {});
  }
  private context?: AudioContext;
  private source?: AudioBufferSourceNode;
  private output?: GainNode;
  private started?: number;
  private failed = false;
  private generation = 0;
  private end: Promise<void> = Promise.resolve();
  private cancel?: () => void;

  private paused = false;
  // Keep the clip clock running when muted. Pausing suspends the entire clock.
  mute(value: boolean) {
    this.muted = value;
    if (this.output) this.output.gain.value = value ? 0 : 1;
  }
  elapsed() {
    if (this.failed) return null;
    if (this.started === undefined || !this.context) return undefined;
    return (this.context.currentTime - this.started) * 1000;
  }
  pause(value: boolean) {
    this.paused = value;
    if (!this.context) return;
    if (value) void this.context.suspend();
    else void this.context.resume();
  }
  stop() {
    this.generation++;
    this.cancel?.();
    this.cancel = undefined;
    this.source?.stop();
    this.source?.disconnect();
    this.source = undefined;
  }
  play(name: string, onProblem: (error: boolean) => void) {
    this.stop();
    const url = this.clips['./audio/' + name + '.mp3'];
    if (!Object.hasOwn(this.lines, name) || !url) {
      this.failed = true;
      onProblem(false);
      return;
    }
    this.started = undefined;
    this.failed = false;
    const generation = this.generation;
    const current = () => this.generation === generation;
    const context = (this.context ??= new AudioContext());
    if (!this.output) {
      this.output = context.createGain();
      this.output.gain.value = this.muted ? 0 : 1;
      this.output.connect(context.destination);
    }
    const output = this.output;
    const ready = this.paused ? context.suspend() : context.resume();
    this.end = new Promise<void>((done) => {
      const timer = window.setTimeout(() => {
        if (current()) {
          this.stop();
          this.failed = true;
          onProblem(true);
        }
      }, 10000);
      const finish = () => {
        clearTimeout(timer);
        done();
      };
      this.cancel = finish;
      void (async () => {
        const reply = await fetch(url);
        if (!reply.ok) throw Error();
        const buffer = await context.decodeAudioData(await reply.arrayBuffer());
        await ready;
        if (!current()) return;
        const source = (this.source = context.createBufferSource());
        source.buffer = buffer;
        source.connect(output);
        clearTimeout(timer);
        source.onended = finish;
        this.started = context.currentTime;
        source.start();
        onProblem(false);
      })().catch(() => {
        finish();
        if (current()) {
          this.failed = true;
          onProblem(true);
        }
      });
    });
  }
  finished() {
    return this.end;
  }
}
