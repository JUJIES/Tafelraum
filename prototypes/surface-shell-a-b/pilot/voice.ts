// A single user-activated context keeps all narration on the same playback clock.
export type LessonEffects = Partial<Record<'click' | 'drop' | 'key1' | 'key2' | 'key3', string>>;
export class Narrator {
  private buffers = new Map<string, AudioBuffer>();
  private readonly activeEffects = new Set<AudioBufferSourceNode>();
  private loading = false;
  private preload(context: AudioContext) {
    if (this.loading) return;
    this.loading = true;
    for (const [name, url] of Object.entries(this.effects)) {
      void fetch(url).then(response => response.arrayBuffer())
        .then(data => context.decodeAudioData(data))
        .then(buffer => this.buffers.set(name, buffer))
        .catch(() => console.warn('Lesson effect unavailable', name));
    }
  }
  // Never wait for decoding or replay a late effect after the gesture.
  effect(name: keyof LessonEffects, level = 1) {
    const buffer = this.buffers.get(name);
    if (!buffer || !this.context || !this.output || this.muted || this.paused || this.failed) return;
    const source = this.context.createBufferSource();
    const gain = this.context.createGain();
    gain.gain.value = level;
    source.buffer = buffer;
    source.connect(gain).connect(this.output);
    this.activeEffects.add(source);
    source.onended = () => {
      source.disconnect();
      gain.disconnect();
      this.activeEffects.delete(source);
    };
    source.start();
  }
  private readonly lines: Record<string, string>;
  private readonly clips: Record<string, string>;
  private muted: boolean;
  private readonly effects: LessonEffects;
  private cue = '';
  private readonly timing?: Record<string, readonly number[][]>;
  constructor(lines: Record<string, string>, clips: Record<string, string>, muted = false, effects: LessonEffects = {}, timing?: Record<string, readonly number[][]>) {
    this.timing = timing;
    this.effects = effects;
    this.lines = lines;
    this.clips = clips;
    this.muted = muted;
  }
  unlock() {
    if (!Object.keys(this.clips).length) return;
    this.blocked = false;
    const context = (this.context ??= new AudioContext());
    void context.resume().catch(() => {});
  }
  private context?: AudioContext;
  private source?: AudioBufferSourceNode;
  private output?: GainNode;
  private started?: number;
  private failed = false;
  private blocked = false;
  private generation = 0;
  private end: Promise<void> = Promise.resolve();
  private cancel?: () => void;

  // Reading, cue marks and dragging can wait concurrently. Only the player
  // accounts for pauses, including when a chapter starts without Web Audio.
  private pausedAt?: number;
  private silentStart = 0;
  get paused() { return this.pausedAt !== undefined; }
  get usingFallback() { return this.failed; }
  // Keep the clip clock running when muted. Pausing suspends the entire clock.
  mute(value: boolean) {
    this.muted = value;
    if (this.output) this.output.gain.value = value ? 0 : 1;
  }
  elapsed() {
    if (this.failed) return (this.pausedAt ?? performance.now()) - this.silentStart;
    if (this.started === undefined || !this.context) return undefined;
    const ms = (this.context.currentTime - this.started) * 1000;
    const points = this.timing?.[this.cue];
    if (!points) return ms;
    // Keep gestures and captions on the shared script clock without retiming audio.
    for (let i = 1; i < points.length; i++) {
      const [x, t] = points[i];
      if (ms > t) continue;
      const [prevX, prevT] = points[i - 1];
      return prevX + (ms - prevT) * (x - prevX) / (t - prevT);
    }
    const [x, t] = points[points.length - 1];
    return x + ms - t;
  }
  pause(value: boolean) {
    if (value === this.paused) return;
    if (this.pausedAt !== undefined) this.silentStart += performance.now() - this.pausedAt;
    this.pausedAt = value ? performance.now() : undefined;
    if (!this.context) return;
    if (value) void this.context.suspend();
    else void this.context.resume();
  }
  stop() {
    for (const effect of this.activeEffects) effect.stop();
    this.activeEffects.clear();
    this.generation++;
    this.cancel?.();
    this.cancel = undefined;
    this.source?.stop();
    this.source?.disconnect();
    this.source = undefined;
  }
  play(name: string, onProblem: (error: boolean) => void) {
    this.stop();
    this.cue = name;
    const silent = (problem: boolean) => {
      this.silentStart = this.pausedAt ?? performance.now();
      this.failed = true;
      onProblem(problem);
    };
    const url = this.clips['./audio/' + name + '.mp3'];
    // A replacement frame after a muted seek has no user activation. Safari
    // can keep resume() pending indefinitely. Use the silent clock immediately.
    if ((this.muted && !this.context) || !Object.hasOwn(this.lines, name) || !url) {
      silent(false);
      return;
    }
    if (this.blocked && this.context?.state === 'suspended') {
      silent(true);
      return;
    }
    const automatic = !this.context;
    this.started = undefined;
    this.failed = false;
    const generation = this.generation;
    const current = () => this.generation === generation;
    const context = (this.context ??= new AudioContext());
    this.preload(context);
    if (!this.output) {
      this.output = context.createGain();
      this.output.gain.value = this.muted ? 0 : 1;
      this.output.connect(context.destination);
    }
    const output = this.output;
    const ready = this.paused ? context.suspend() : context.resume();
    this.end = new Promise<void>((done) => {
      const fallback = () => {
        if (!current()) return;
        this.stop();
        silent(true);
      };
      const timer = window.setTimeout(fallback, 10000);
      // A seek creates a new frame without a user gesture. WebKit may leave
      // resume() pending even after decoding. Do not spend the entire load
      // timeout standing still, then run all missed actions at once.
      const activation = automatic ? window.setTimeout(() => {
        if (!current() || this.paused || context.state !== 'suspended') return;
        this.blocked = true;
        fallback();
      }, 400) : undefined;
      const clearTimers = () => {
        clearTimeout(timer);
        clearTimeout(activation);
      };
      const finish = () => {
        clearTimers();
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
        clearTimers();
        source.onended = finish;
        this.started = context.currentTime;
        source.start();
        onProblem(false);
      })().catch(() => {
        finish();
        if (current()) silent(true);
      });
    });
  }
  finished() {
    return this.end;
  }
}
