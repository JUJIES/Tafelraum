import { App } from '../src/App';
import '@excalidraw/excalidraw/index.css';
import '../src/styles.css';
import { LessonButton, host, leaveLesson } from './lessons';
import lines from './narration.json';
import { Narrator } from './voice';
import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ArrowRight, Check, MousePointer2, Play, RotateCcw, Volume2, VolumeX, X } from 'lucide-react';
import morning from './Morgen.png';
import night from './Nacht.png';
import './guide.css';

const find = (selector: string) => document.querySelector<HTMLElement>(selector);
const panel = '.lesson-material-panel[data-state="open"]';
const row = (name: string) => find(panel + ' [data-material-path="' + name + '.png"]');
const button = () => document.querySelector<HTMLButtonElement>('button[data-chat-archive]');
const board = () => find('.workspace');
const used = (name: string) => row(name)?.dataset.used === 'true';
const rect = (el: HTMLElement) => el.getBoundingClientRect();
const middle = (el: HTMLElement) => {
  const b = rect(el);
  return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
};
function targets() {
  const area = rect(board()!);
  const end = find(panel)?.getBoundingClientRect().left ?? area.right;
  const span = end - area.left;
  const y = area.top + Math.min(area.height * 0.4, (area.height - 132) / 2);
  return {
    first: { x: area.left + Math.max(174, span * 0.265), y },
    second: { x: area.left + Math.min(span - 82, Math.max(406, span * 0.75)), y },
  };
}

const cues = {
  welcome: [
    'Tag und Nacht',
    'Ich zeige dir, wie du ein Bild auf die Tafel ziehst. Beim zweiten übernimmst du.',
  ],
  goal: ['Zwei Bilder auf deiner Tafel', lines.goal],
  canvas: ['Deine Arbeitsfläche', lines.canvas],
  tools: ['Die Werkzeugleiste', lines.tools],
  open: ['Materialablage öffnen', lines.open],
  library: ['Material für diese Stunde', lines.library],
  panel: ['Zwei Bilder zur Auswahl', lines.panel],
  compare: ['In der Ablage, noch nicht auf der Tafel', lines.compare],
  purpose: ['Ein Bild zum Zeigen auswählen', lines.purpose],
  pick: ['Anklicken und festhalten', lines.pick],
  drag: ['Auf die Tafel ziehen', lines.drag],
  drop: ['An der gewünschten Stelle loslassen', lines.drop],
  placed: ['Der Morgen ist da', lines.placed],
  try: ['Jetzt bist du dran', lines.try],
  reopen: ['Öffne die Ablage wieder', lines.reopen],
  missing: ['Ein Bild fehlt noch', lines.missing],
  done: ['Beide Bilder sind da', lines.done],
  error: [
    'Die Vorführung hat angehalten',
    'Die Materialablage war noch nicht bereit. Starte die Übung erneut.',
  ],
};
type Step = keyof typeof cues;
function Guide() {
  const [step, setStep] = useState<Step>('welcome');
  const [visible, setVisible] = useState(true);
  const [audio, setAudio] = useState(true);
  const [player] = useState(() => new Narrator());
  const [problem, setProblem] = useState(false);
  const play = (name: Step) => player.play(name, setProblem);
  const [active, setActive] = useState(false);
  const focus = useRef<HTMLDivElement>(null),
    cursor = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const orientation = ['goal', 'canvas', 'tools', 'open'].includes(step);
  const explain = ['library', 'panel', 'compare', 'purpose'].includes(step);
  const demo = orientation || explain || ['pick', 'drag', 'drop', 'placed'].includes(step);
  const practice = ['try', 'reopen', 'missing'].includes(step);
  const intro = step === 'welcome';
  const reset = () => {
    player.stop();
    if (host) window.parent.postMessage('restart', host);
  };
  const exit = () => {
    player.stop();
    leaveLesson();
  };
  useEffect(() => {
    if (visible && audio && step !== 'goal') play(step);
    return () => {
      if (step !== 'welcome') player.stop();
    };
  }, [step, visible]);
  const toggleAudio = () => {
    if (audio && !problem) {
      player.stop();
      setAudio(false);
    } else {
      setAudio(true);
      play(step);
    }
  };
  useEffect(() => {
    if (!visible) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('dialog[open],[data-owns-escape="true"]')) {
        e.preventDefault();
        e.stopImmediatePropagation();
        exit();
      }
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [visible]);
  useEffect(() => {
    const shell = document.getElementById('root')!;
    if (!visible || (!intro && !demo)) return;
    shell.inert = true;
    card.current?.querySelector<HTMLButtonElement>('.guide-main')?.focus();
    return () => {
      shell.inert = false;
    };
  }, [intro, demo, visible]);
  useEffect(() => {
    if (!active) return;
    const control = new AbortController();
    const check = () => control.signal.throwIfAborted();
    const sleep = async (ms: number) => {
      await new Promise((r) => setTimeout(r, ms));
      check();
    };
    async function until<T>(read: () => T) {
      for (let i = 0; i < 140; i++) {
        check();
        const value = read();
        if (value) return value;
        await sleep(60);
      }
      throw Error('Material unavailable');
    }
    // Motion and reading can overlap. A clip may be longer than either.
    async function present(name: keyof typeof lines, motion?: () => Promise<void>) {
      setStep(name);
      const readingTime = Math.max(3000, lines[name].split(/\s+/).length * 350);
      await Promise.all([sleep(readingTime), motion?.()]);
      let line;
      do {
        line = player.finished();
        await line;
        await sleep(900);
      } while (line !== player.finished());
    }
    const pointer = cursor.current!;
    function move(at: { x: number; y: number }) {
      pointer.style.transform = 'translate3d(' + at.x + 'px,' + at.y + 'px,0)';
    }
    async function run() {
      const trigger = await until(() => (button()?.disabled === false ? button() : null));
      document
        .querySelector<HTMLButtonElement>('.archive-toggle[aria-label="Unterricht schließen"]')
        ?.click();
      await present('goal');
      await present('canvas');
      await present('tools');
      trigger.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      await present('open', async () => {
        move({ x: innerWidth * 0.77, y: innerHeight * 0.62 });
        pointer.style.opacity = '1';
        await sleep(780);
        move(middle(trigger));
      });
      move(middle(trigger));
      pointer.classList.add('tap');
      await sleep(250);
      if (!find(panel)) trigger.click();
      const image = await until(() => (row('Morgen')?.draggable ? row('Morgen') : null));
      await until(() => row('Nacht'));
      pointer.classList.remove('tap');
      pointer.style.opacity = '0';
      await present('library');
      await present('panel');
      await present('compare');
      await present('purpose');
      await present('pick', async () => {
        move({ ...middle(image), x: rect(image).left + 28 });
        await sleep(950);
        pointer.style.opacity = '1';
        await sleep(850);
        pointer.classList.add('tap');
      });
      pointer.classList.remove('tap');
      const dataTransfer = new DataTransfer();
      const drag = (type: string, el: HTMLElement, at: { x: number; y: number }) =>
        el.dispatchEvent(
          new DragEvent(type, {
            bubbles: true,
            cancelable: true,
            dataTransfer,
            clientX: at.x,
            clientY: at.y,
          }),
        );
      if (!drag('dragstart', image, middle(image))) throw Error('Drag unavailable');
      try {
        await present('drag', async () => {
          await sleep(750);
          move(targets().first);
          await sleep(2700);
          move(targets().first);
        });
        await present('drop', async () => {
          await sleep(1050);
          drag('drop', board()!, targets().first);
          pointer.style.opacity = '0';
          await until(() => used('Morgen'));
        });
      } finally {
        drag('dragend', image, middle(image));
      }
      await present('placed');
      setStep('try');
      await sleep(100);
      if (card.current?.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
    }
    run().catch((e) => {
      if (!control.signal.aborted) {
        console.warn(e);
        setStep('error');
      }
    });
    return () => control.abort();
  }, [active]);
  useEffect(() => {
    if (!visible || !practice) return;
    const watch = () => {
      if (!find(panel)) {
        setStep('reopen');
        return;
      }
      if (!row('Nacht') || !row('Morgen')) return;
      if (used('Morgen') && used('Nacht')) {
        observer.disconnect();
        find(panel)?.querySelector<HTMLButtonElement>('button[aria-label="Material schließen"]')?.click();
        setStep('done');
      } else setStep(used('Morgen') ? 'try' : 'missing');
    };
    const observer = new MutationObserver(watch);
    observer.observe(document.getElementById('root')!, {
      subtree: true,
      attributes: true,
      childList: true,
      attributeFilter: ['data-state', 'data-used'],
    });
    watch();
    return () => observer.disconnect();
  }, [practice, visible]);
  useEffect(() => {
    if (!visible || intro) return;
    let frame = 0,
      previous = '';
    const update = () => {
      const spot = focus.current;
      if (!spot || !card.current) return;
      const anchor =
        step === 'canvas'
          ? board()
          : step === 'tools'
            ? find('nav.toolbar')
            : step === 'open' || step === 'reopen'
              ? button()
              : step === 'library' || step === 'panel'
                ? find(panel)
                : ['purpose', 'pick', 'placed', 'missing'].includes(step)
                  ? row('Morgen')
                  : step === 'try'
                    ? row('Nacht')
                    : null;
      let r = anchor?.getBoundingClientRect();
      if (step === 'compare' && board() && find(panel)) {
        const area = rect(board()!);
        r = new DOMRect(
          area.left + 18,
          area.top + 18,
          Math.max(0, rect(find(panel)!).left - area.left - 36),
          Math.max(0, area.height - 40),
        );
      }
      const bounds = board() && targets();
      if (bounds) {
        const { x, y } = bounds.second;
        const pos = [r?.x, r?.y, r?.width, r?.height, x, y, innerWidth, innerHeight].join('/');
        if (pos !== previous) {
          previous = pos;
          if (r)
            Object.assign(spot.style, {
              left: r.left - 4 + 'px',
              top: r.top - 4 + 'px',
              width: r.width + 8 + 'px',
              height: r.height + 8 + 'px',
            });
          const target = find('.guide-target');
          if (target) Object.assign(target.style, { left: x + 'px', top: y + 'px' });
          const end = find(panel)?.getBoundingClientRect().left ?? innerWidth;
          card.current!.style.left = Math.max(302, end) / 2 + 'px';
          card.current!.style.maxWidth = Math.max(280, end - 24) + 'px';
        }
      }
      if (spot.style.opacity !== (r ? '1' : '0')) spot.style.opacity = r ? '1' : '0';
      frame = requestAnimationFrame(update);
    };
    update();
    return () => cancelAnimationFrame(frame);
  }, [step, visible, intro]);
  if (!visible) return null;
  const num = intro ? 0 : orientation ? 1 : explain ? 2 : demo ? 3 : practice ? 4 : 5;
  return (
    <div className={'pil ' + step} data-demo={demo} data-practice={practice}>
      {intro && <div className="veil" />}
      <div ref={focus} className="guide-spot" />
      {step === 'try' && <div className="guide-target">Hier ablegen</div>}
      <div className="guide-pointer" ref={cursor}>
        {(step === 'drag' || step === 'drop') && <img src={morning} alt="" />}
        <MousePointer2 size={37} fill="#143a39" color="white" strokeWidth={1.6} />
      </div>
      <div className="guide-card" ref={card} role="region" aria-label="Tafelraum kennenlernen">
        {intro && (
          <div className="duo">
            <img src={morning} alt="Sonnenaufgang am See" />
            <img src={night} alt="Mondnacht am See" />
          </div>
        )}
        <div className="guide-content">
          <div className="guide-row">
            <span>
              {intro
                ? 'Tafelraum kennenlernen'
                : step === 'done'
                  ? 'Übung geschafft'
                  : demo
                    ? orientation
                      ? 'Orientierung'
                      : explain
                        ? 'Material verstehen'
                        : 'Vormachen'
                    : practice
                      ? 'Ausprobieren'
                      : 'Übungsmodus'}
            </span>
            {!intro && (
              <div className="segments">
                {[1, 2, 3, 4, 5].map((i) => (
                  <i key={i} data-lit={i <= num} />
                ))}
              </div>
            )}
            {
              <button
                title="KI-Stimme von OpenAI · Marin"
                aria-label="Vorlesen"
                aria-pressed={audio}
                onClick={toggleAudio}
              >
                {audio ? <Volume2 /> : <VolumeX />}
              </button>
            }
            {!intro && (
              <button title="Von vorne" aria-label="Von vorne" onClick={reset}>
                <RotateCcw />
              </button>
            )}
            <button title="Zurück zur Tafel" aria-label="Zurück zur Tafel" onClick={exit}>
              <X />
            </button>
          </div>
          <div aria-live="polite">
            <h2>{cues[step][0]}</h2>
            <p>{cues[step][1]}</p>
            {step === 'try' && (
              <small className="guide-alternative">Alternativ geht’s mit dem Plus neben dem Bild.</small>
            )}
            {intro && (
              <div className="narration-note">{audio ? 'Mit KI-Stimme · OpenAI Marin' : 'Ohne Ton'}</div>
            )}
            {problem && <div role="status">Ton pausiert. Tippe auf den Lautsprecher.</div>}
          </div>
          {intro && (
            <button
              className="guide-main"
              onClick={() => {
                if (audio) play('goal');
                setStep('goal');
                setActive(true);
              }}
            >
              <Play size={18} fill="currentColor" />
              Übung starten <small>ca. 2 Min.</small>
            </button>
          )}
          {step === 'done' && (
            <button
              className="guide-main"
              onClick={() => {
                setVisible(false);
                setActive(false);
                player.stop();
              }}
            >
              <Check />
              Frei ausprobieren
              <ArrowRight />
            </button>
          )}
          {step === 'error' && (
            <button className="guide-main" onClick={reset}>
              Neu starten
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
createRoot(document.getElementById('root')!).render(<App topbarExtra={<LessonButton />} />);
if (host) createRoot(document.getElementById('guide')!).render(<Guide />);
