import { t } from '../src/i18n';
import { mountMaterialCard } from '../src/material-motion';
import { PracticeChatContext } from '../src/lesson-chat-client';
import { App } from '../src/App';
import '../src/teacher-styles';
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
import { targets } from './targets';
import { activeLesson as lesson, lessonNumber } from './registry';
import { createTimeline } from './timeline';
import Controls from './controls';
import { Narrator } from './voice';
import { followHighlights } from './highlights';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ArrowRight, Check, GraduationCap, MousePointer2, Play, X } from 'lucide-react';

import './guide.css';

const { lines, chapters } = lesson;
const titles = chapters.map((chapter) => chapter.title);
const chapterOf = (name: string) => chapters.findIndex((chapter) => chapter.cues.includes(name));
const cues = {
  welcome: [lesson.title, lesson.intro],
  error: [t('Die Vorführung hat angehalten'), t('Die Übung war noch nicht bereit. Starte sie erneut.')],
};
const shell = document.getElementById('root')!;
const session = host ? lesson.create() : undefined;
// This is the disposable frame's memory storage, before the app reads it.
if (host && lesson.initialLessonId) localStorage.setItem('surface-lab-active-lesson', lesson.initialLessonId);
createRoot(shell).render(
  <PracticeChatContext.Provider value={session?.practiceChat}>
    <App
      simulateRoom={lesson.format === 'demo'}
      onPracticeCanvas={session?.onPracticeCanvas}
      materialDropGuide={session?.materialDropGuide}
      lessonButton={LessonButton}
    />
  </PracticeChatContext.Provider>,
);

function Guide({ session }: { session: ReturnType<typeof lesson.create> }) {
  const [step, setStep] = useState(initialStep === null ? 'welcome' : 'preparing');
  const [practice, handoff] = useState(false);
  const [complete, finish] = useState(false);
  const [beat, mark] = useState('');
  const [visible, setVisible] = useState(true);
  const [audio, setAudio] = useState(initialAudio);
  const [player] = useState(() => new Narrator(lines, lesson.audio, !initialAudio, lesson.effects, lesson.speechTiming));
  const [problem, setProblem] = useState(false);
  const play = (name: string) => player.play(name, setProblem);
  const [runFrom, start] = useState<{ index: number } | null>(null);
  const [paused, pause] = useState(false);
  const [sentence, setSentence] = useState<string>();
  const [caption, read] = useState(initialCaption);
  const [menu, show] = useState<boolean | 'preview'>(false);
  const [asking, ask] = useState(false);
  const confirmExit = useRef<HTMLDialogElement>(null);
  const frozen = paused || menu === true || asking;
  const demo = !session.practice;
  const ended = demo && complete;
  const endTitle = ended ? t('Zur Tafel') : demo ? t('Vorführung beenden') : t('Übung beenden');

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
  const restLayer = useRef<HTMLDivElement>(null);
  const focus = useRef<HTMLDivElement>(null),
    cursor = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // A hidden WebKit frame may not paint until the parent reveals it.
    // Readiness depends on the real workspace, never on a decorative image.
    let timer: number | undefined;
    const ready = () => {
      if (!session.ready() || document.hidden) {
        timer = window.setTimeout(ready, 80);
        return;
      }
      session.prepare?.();
      readyLesson();
      if (initialStep !== null) start({ index: initialStep });
    };
    ready();
    return () => clearTimeout(timer);
  }, [session]);
  const intro = step === 'welcome';
  const reset = () => {
    player.stop();
    start(null);
    restartLesson();
  };
  const exit = () => {
    if (intro || ended) return leaveLesson();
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
    if (enabled && player.usingFallback) {
      player.unlock();
      play(step);
    }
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
  }, [visible, menu, intro, ended]);
  useEffect(() => {
    if (!visible) return;
    const intercept = (event: Event) => {
      // The guide itself dispatches actions through normal app handlers.
      if (!event.isTrusted) return;
      // The inert workspace cannot react, but Controls must see outside clicks.
      if (menu && event.type === 'pointerdown') return;
      const keyboard = event instanceof KeyboardEvent;
      if (keyboard && (event.key === 'Escape' || event.key === 'Tab')) return;
      const inGuide = event.target instanceof Element && event.target.closest(ended ? '#guide, ' + targets.lessons : '#guide');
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
  }, [visible, practice, step, session, frozen, menu, ended]);
  useLayoutEffect(() => {
    if (!visible || (practice && !frozen)) return;
    // At the end keep only the original lesson button reachable in the application.
    const cap = ended && shell.querySelector<HTMLButtonElement>(targets.lessons);
    if (!cap) {
      shell.inert = true;
      card.current?.querySelector<HTMLButtonElement>('.guide-main')?.focus();
      return () => { shell.inert = false; };
    }
    const blocked: HTMLElement[] = [];
    for (let node: HTMLElement = cap; node !== shell && node.parentElement; node = node.parentElement) {
      for (const other of node.parentElement.children) {
        if (other !== node && other instanceof HTMLElement && !other.inert) {
          other.inert = true;
          blocked.push(other);
        }
      }
    }
    const rest = restLayer.current!;
    const position = () => {
      const r = cap.getBoundingClientRect();
      rest.style.setProperty('--cap-centre', (r.x + r.width / 2) + 'px ' + (r.y + r.height / 2) + 'px');
    };
    position();
    window.addEventListener('resize', position);
    const picker = (event: MessageEvent) => {
      if (event.source === window.parent && event.origin === host && event.data?.type === 'lesson-picker')
        document.body.toggleAttribute('data-picker-open', event.data.open === true);
    };
    window.addEventListener('message', picker);
    cap.dataset.lessonReady = '';
    cap.focus({preventScroll: true});
    return () => {
      window.removeEventListener('resize', position);
      window.removeEventListener('message', picker);
      document.body.removeAttribute('data-picker-open');
      delete cap.dataset.lessonReady;
      for (const other of blocked) other.inert = false;
    };
  }, [intro, practice, frozen, visible, ended]);
  useEffect(() => {
    if (!runFrom) return;

    const control = new AbortController();

    const pointer = cursor.current!;
    const timeline = createTimeline({
      signal: control.signal,
      player,
      pointer,
      lines,
      wordMs: lesson.wordMs,
      sentenceStarts: lesson.sentenceStarts,
      setSentence,
      pauseAfterMs: lesson.pauseAfterMs,
      chapterOf,
      from: runFrom.index,
      mark,
      // A guided peek must neither freeze its own clock nor close a manually opened menu.
      previewSteps: (open) => show(current => {
        if (current === true) return current;
        return open ? 'preview' : false;
      }),
      setStep,
      play,
    });
    session
      .run(timeline)
      .then(() => {
        if (control.signal.aborted) return;
        timeline.hide();
        if (session.practice) {
          mark('');
          handoff(true);
        } else {
          mark('');
          finish(true);
        }
      })
      .catch((e) => {
        if (!control.signal.aborted) {
          timeline.hide();
          console.warn(e);
          player.stop();
          show(false);
          setStep('error');
        }
      });
    return () => {
      control.abort();
      pointer.classList.remove('tap', 'arrive');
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
  const cue = useRef({ step, beat });
  useLayoutEffect(() => { cue.current = { step, beat }; }, [step, beat]);
  useEffect(() => {
    if (!visible || intro) return;
    return followHighlights(focus.current!, () => session.highlight?.(cue.current) ?? {});
  }, [session, visible, intro]);
  const grip = useRef<HTMLSpanElement>(null);
  const material = visible ? session.pointerMaterial?.({ step, beat }) : undefined;
  const { source, title, kind, pixels } = material ?? {};
  useLayoutEffect(() => {
    if (!grip.current || !source || !title || !kind) return;
    const card = mountMaterialCard(source, title, kind, grip.current, pixels);
    return () => card.remove();
  }, [source, title, kind, pixels]);
  if (!visible) return null;
  const { Overlay } = session;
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
              ? t('Schritt wird vorbereitet …')
              : step === 'welcome' || step === 'error'
                ? ''
                : sentence ?? session.caption?.({ step, beat }) ?? lines[step]
          }
          open={menu}
          show={show}
          setStep={jump}
          reset={reset}
          ended={ended}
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
            {t('Du kehrst zu deiner Tafel zurück. Änderungen aus der Übung werden verworfen.')}
          </p>
        </div>
        <div className="interactive-reset-dialog__actions">
          <button onClick={() => confirmExit.current?.close()}>
            {demo ? t('Weiter ansehen') : t('Weiter üben')}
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
          <span className="guide-glint" aria-hidden="true" />
          <span ref={grip} className="guide-grip" aria-hidden="true" />
          <MousePointer2 size={37} fill="#143a39" color="white" strokeWidth={1.6} />
        </div>

        <div ref={restLayer} className="guide-rest" aria-hidden="true"
          data-state={complete ? 'ended' : paused || menu === true ? 'paused' : undefined} />

        {problem && audio && !intro && (
          <div role="status" className="guide-message">
            {t('Ton pausiert. Tippe auf den Lautsprecher.')}
          </div>
        )}

        {complete && !demo && !menu && (
          <button
            className="guide-main guide-free"
            onClick={() => {
              setVisible(false);
              start(null);
              player.stop();
            }}
          >
            <Check /> {t('Frei ausprobieren')} <ArrowRight />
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
                  {t('Lektion {0}', lessonNumber)} · {lesson.duration}
                </span>
                <button className="icon-hover-button" title={t('Zurück zur Tafel')} aria-label={t('Zurück zur Tafel')} onClick={exit}>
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
                  {demo ? t('Vorführung starten') : t('Übung starten')}
                </button>
              )}
              {step === 'error' && (
                <button className="guide-main" onClick={reset}>
                  {t('Neu starten')}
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
