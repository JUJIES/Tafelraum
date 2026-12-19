import { App } from '../src/App';
import '@excalidraw/excalidraw/index.css';
import '../src/styles.css';
import {
  LessonButton,
  host,
  initialStep,
  initialCaption,
  initialAudio,
  readyLesson,
  seekLesson,
  restartLesson,
  leaveLesson,
} from './lessons';
import { activeLesson as lesson, lessonNumber } from './registry';
import { createTimeline } from './timeline';
import Controls from './controls';
import { Narrator } from './voice';
import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ArrowRight, Check, GraduationCap, MousePointer2, Play, X } from 'lucide-react';

import './guide.css';

const { lines, chapters } = lesson;
const titles = chapters.map((chapter) => chapter.title);
const chapterOf = (name: string) => chapters.findIndex((chapter) => chapter.cues.includes(name));
const cues = {
  welcome: [lesson.title, lesson.intro],
  error: ['Die Vorführung hat angehalten', 'Die Übung war noch nicht bereit. Starte sie erneut.'],
};
const shell = document.getElementById('root')!;
const session = host ? lesson.create() : undefined;
// This is the disposable frame's memory storage, before the app reads it.
if (host && lesson.initialLessonId) localStorage.setItem('surface-lab-active-lesson', lesson.initialLessonId);
createRoot(shell).render(
  <App
    onPracticeCanvas={session?.onPracticeCanvas}
    materialDropGuide={session?.materialDropGuide}
    topbarExtra={<LessonButton />}
  />,
);

function Guide({ session }: { session: ReturnType<typeof lesson.create> }) {
  const [step, setStep] = useState(initialStep === null ? 'welcome' : 'preparing');
  const [practice, handoff] = useState(false);
  const [complete, finish] = useState(false);
  const [beat, mark] = useState('');
  const [visible, setVisible] = useState(true);
  const [audio, setAudio] = useState(initialAudio);
  const [player] = useState(() => new Narrator(lines, lesson.audio, !initialAudio));
  const [problem, setProblem] = useState(false);
  const play = (name: string) => player.play(name, setProblem);
  const [runFrom, start] = useState<{ index: number } | null>(null);
  const [paused, pause] = useState(false);
  const [caption, read] = useState(initialCaption);
  const [menu, show] = useState(false);
  const [asking, ask] = useState(false);
  const confirmExit = useRef<HTMLDialogElement>(null);
  const frozen = paused || menu || asking;
  const demo = !session.practice;
  const endTitle = demo ? 'Vorführung beenden' : 'Übung beenden';
  const stopped = useRef(false);

  const [destination, seek] = useState(initialStep ?? 0);
  const chapter = step === 'preparing' ? destination : chapterOf(step);
  const jump = (index: number) => {
    show(false);
    player.stop();
    start(null);
    handoff(false);
    finish(false);
    seek(index);
    mark('');
    setStep('preparing');
    seekLesson(index, audio, caption);
  };
  const focus = useRef<HTMLDivElement>(null),
    cursor = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let frame = 0;
    let active = true;
    const ready = () => {
      if (!session.ready()) {
        frame = requestAnimationFrame(ready);
        return;
      }
      session.prepare?.();
      frame = requestAnimationFrame(() => {
        readyLesson();
        if (initialStep !== null) start({ index: initialStep });
      });
    };
    const images = Array.from(card.current?.querySelectorAll('img') ?? []);
    void Promise.allSettled(images.map((image) => image.decode())).then(() => {
      if (active) frame = requestAnimationFrame(ready);
    });
    return () => {
      active = false;
      cancelAnimationFrame(frame);
    };
  }, [session]);
  const intro = step === 'welcome';
  const reset = () => {
    player.stop();
    start(null);
    restartLesson();
  };
  const exit = () => {
    if (intro) return leaveLesson();
    show(false);
    ask(true);
    confirmExit.current?.showModal();
  };
  const leave = () => {
    player.stop();
    start(null);
    leaveLesson();
  };

  useEffect(() => () => player.stop(), [player]);
  useEffect(() => {
    stopped.current = frozen;
    player.pause(frozen);
    session.pause?.(frozen);
    const animations = cursor.current?.getAnimations({ subtree: true }) ?? [];
    if (frozen) for (const animation of animations) animation.pause();
    return () => {
      if (frozen) for (const animation of animations) if (animation.playState === 'paused') animation.play();
    };
  }, [frozen, player, session]);
  const toggleAudio = () => {
    const enabled = !audio || problem;
    player.mute(!enabled);
    setAudio(enabled);
    if (problem) play(step);
  };
  useEffect(() => {
    if (!visible) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !menu && !document.querySelector('dialog[open],[data-owns-escape="true"]')) {
        e.preventDefault();
        e.stopImmediatePropagation();
        exit();
      }
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [visible, menu, intro]);
  useEffect(() => {
    if (!visible) return;
    const intercept = (event: Event) => {
      // The guide itself dispatches actions through normal app handlers.
      if (!event.isTrusted) return;
      // The inert workspace cannot react, but Controls must see outside clicks.
      if (menu && event.type === 'pointerdown') return;
      const keyboard = event instanceof KeyboardEvent;
      if (keyboard && (event.key === 'Escape' || event.key === 'Tab')) return;
      const inGuide = event.target instanceof Element && event.target.closest('#guide');
      if (inGuide && (!keyboard || event.key === 'Enter' || event.key === ' ')) return;
      if (!inGuide && !frozen && practice && session.practice?.allow(event, step)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    const types = [
      'keydown',
      'keyup',
      'click',
      'dblclick',
      'contextmenu',
      'pointerdown',
      'mousedown',
      'touchstart',
      'dragstart',
      'drop',
      'paste',
      'cut',
      'beforeinput',
    ];
    for (const type of types) window.addEventListener(type, intercept, { capture: true, passive: false });
    return () => {
      for (const type of types) window.removeEventListener(type, intercept, true);
    };
  }, [visible, practice, step, session, frozen, menu]);
  useEffect(() => {
    if (!visible || (practice && !frozen)) return;
    shell.inert = true;
    card.current?.querySelector<HTMLButtonElement>('.guide-main')?.focus();
    return () => {
      shell.inert = false;
    };
  }, [intro, practice, frozen, visible]);
  useEffect(() => {
    if (!runFrom) return;

    const control = new AbortController();

    const pointer = cursor.current!;
    const timeline = createTimeline({
      signal: control.signal,
      player,
      pointer,
      stopped,
      lines,
      chapterOf,
      from: runFrom.index,
      mark,
      setStep,
      play,
    });
    session
      .run(timeline)
      .then(() => {
        if (control.signal.aborted) return;
        mark('');
        if (session.practice) handoff(true);
        else finish(true);
      })
      .catch((e) => {
        if (!control.signal.aborted) {
          console.warn(e);
          player.stop();
          setStep('error');
        }
      });
    return () => {
      control.abort();
      pointer.classList.remove('tap');
      pointer.style.opacity = '0';
    };
  }, [runFrom, session]);
  useEffect(() => {
    const policy = session.practice;
    if (!policy || !visible || !practice || frozen) return;
    const watch = () => {
      const outcome = policy.evaluate();
      if (!outcome) return;
      if (chapterOf(outcome.cue) < 0) {
        observer.disconnect();
        handoff(false);
        setStep('error');
        return;
      }
      if (outcome.complete) {
        observer.disconnect();
        policy.finish?.();
        handoff(false);
        finish(true);
      }
      if (step !== outcome.cue) {
        setStep(outcome.cue);
        play(outcome.cue);
      }
    };
    const observer = new MutationObserver(watch);
    observer.observe(shell, {
      subtree: true,
      attributes: true,
      childList: true,
      attributeFilter: policy.attributes,
    });
    watch();
    return () => observer.disconnect();
  }, [session, practice, visible, frozen, step]);
  useEffect(() => {
    if (!visible || intro) return;
    const spot = focus.current!;
    let highlighted: HTMLElement | null = null,
      frame = 0,
      previous = '';
    const update = () => {
      const { surface, icon, canvas, dim } = session.highlight?.({ step, beat }) ?? {};
      if (highlighted !== (icon ?? null)) {
        highlighted?.removeAttribute('data-guide-icon');
        highlighted = icon ?? null;
        highlighted?.setAttribute('data-guide-icon', '');
      }
      const r = surface?.getBoundingClientRect();
      const bounds = [r?.x, r?.y, r?.width, r?.height, canvas, dim].join('/');
      if (bounds !== previous) {
        previous = bounds;
        spot.parentElement!.toggleAttribute('data-canvas', !!canvas);
        spot.parentElement!.toggleAttribute('data-no-dim', dim === false);
        if (r && surface)
          Object.assign(spot.style, {
            left: r.x + 'px',
            top: r.y + 'px',
            width: r.width + 'px',
            height: r.height + 'px',
            borderRadius: getComputedStyle(surface).borderRadius,
          });
        spot.style.opacity = r ? '1' : '0';
      }
      frame = requestAnimationFrame(update);
    };
    update();
    return () => {
      cancelAnimationFrame(frame);
      highlighted?.removeAttribute('data-guide-icon');
    };
  }, [session, step, beat, visible, intro]);
  if (!visible) return null;
  const { Overlay } = session;
  const image = session.pointerImage?.({ step, beat });
  const first = step === chapters[0].cues[0];
  return (
    <>
      {chapter >= 0 && (
        <Controls
          hasAudio={Object.keys(lesson.audio).length > 0}
          title={lesson.title}
          caption={caption}
          read={read}
          step={chapter}
          steps={titles}
          busy={step === 'preparing'}
          text={
            step === 'preparing'
              ? 'Schritt wird vorbereitet …'
              : step === 'welcome' || step === 'error'
                ? ''
                : lines[step]
          }
          open={menu}
          show={show}
          setStep={jump}
          reset={reset}
          paused={paused}
          togglePause={() => pause(!paused)}
          muted={!audio || problem}
          toggleMute={toggleAudio}
          exit={exit}
          endTitle={endTitle}
        />
      )}
      <dialog
        className="interactive-reset-dialog lesson-confirm"
        ref={confirmExit}
        onClose={() => ask(false)}
        aria-labelledby="lesson-exit-title"
        aria-describedby="lesson-exit-description"
      >
        <GraduationCap className="lesson-confirm-icon" size={22} aria-hidden="true" />
        <div className="interactive-reset-dialog__copy">
          <h2 id="lesson-exit-title">{endTitle}?</h2>
          <p id="lesson-exit-description">
            Du kehrst zu deiner Tafel zurück. Änderungen aus der Übung werden verworfen.
          </p>
        </div>
        <div className="interactive-reset-dialog__actions">
          <button onClick={() => confirmExit.current?.close()}>
            {demo ? 'Weiter ansehen' : 'Weiter üben'}
          </button>
          <button onClick={leave}>{endTitle}</button>
        </div>
      </dialog>
      <div
        className={'pil ' + step}
        data-tutorial={lesson.id}
        data-practice={practice}
        data-beat={beat}
        data-paused={frozen}
      >
        {(intro || first) && <div className="veil" />}
        <div ref={focus} className="guide-spot" />

        {Overlay && <Overlay step={step} beat={beat} showHint={caption && !menu} />}
        <div className="guide-pointer" ref={cursor}>
          {image && <img src={image} alt="" />}
          <MousePointer2 size={37} fill="#143a39" color="white" strokeWidth={1.6} />
        </div>

        {problem && !intro && (
          <div role="status" className="guide-message">
            Ton pausiert. Tippe auf den Lautsprecher.
          </div>
        )}

        {complete && !menu && (
          <button
            className="guide-main guide-free"
            onClick={() => {
              if (demo) return leave();
              setVisible(false);
              start(null);
              player.stop();
            }}
          >
            <Check /> {demo ? 'Zurück zur Tafel' : 'Frei ausprobieren'} <ArrowRight />
          </button>
        )}
        {(intro || step === 'error') && (
          <div className="guide-card" ref={card} role="region" aria-labelledby="guide-card-title">
            {intro && lesson.images.length > 0 && (
              <div className="duo">
                {lesson.images.map(({ src, alt }) => (
                  <img key={src} src={src} alt={alt} />
                ))}
              </div>
            )}
            <div className="guide-content">
              <div className="guide-row">
                <span>
                  Lektion {lessonNumber} · {lesson.duration}
                </span>
                <button title="Zurück zur Tafel" aria-label="Zurück zur Tafel" onClick={exit}>
                  <X />
                </button>
              </div>
              <div aria-live="polite">
                <h2 id="guide-card-title">{cues[intro ? 'welcome' : 'error'][0]}</h2>
                <p>{cues[intro ? 'welcome' : 'error'][1]}</p>
              </div>
              {intro && (
                <button
                  className="guide-main"
                  onClick={() => {
                    player.unlock();
                    setStep('preparing');
                    start({ index: 0 });
                  }}
                >
                  <Play size={18} fill="currentColor" />
                  {demo ? 'Vorführung starten' : 'Übung starten'}
                </button>
              )}
              {step === 'error' && (
                <button className="guide-main" onClick={reset}>
                  Neu starten
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </>
  );
}

if (session) createRoot(document.getElementById('guide')!).render(<Guide session={session} />);
