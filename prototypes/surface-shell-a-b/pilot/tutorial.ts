import type { ComponentProps, ComponentType } from 'react';
import type { App } from '../src/App';
import type { Timeline } from './timeline';

import type { LessonEffects } from './voice';

export type Tutorial = {
  // Pairs of script time and recorded time, in milliseconds per cue.
  speechTiming?: Record<string, readonly number[][]>;
  wordMs?: number;
  effects?: LessonEffects;
  order?: number;
  format?: 'demo' | 'practice';
  initialLessonId?: string;
  id: string;
  title: string;
  summary: string;
  intro: string;
  duration: string;
  images: { src: string; alt: string }[];
  lines: Record<string, string>;
  aiNarration?: boolean;
  audio: Record<string, string>;
  sentenceStarts?: Partial<Record<string, readonly number[]>>;
  pauseAfterMs?: Partial<Record<string, number>>;
  chapters: { id: string; title: string; cues: string[] }[];
  create: () => TutorialSession;
};

export type CueState = { step: string; beat: string };
export type Highlight = {
  surface?: HTMLElement | null;
  pulse?: 'once' | 'twice';
  // Canvas objects share a DOM surface but have distinct projected bounds.
  region?: { id: string; rect: DOMRect; borderRadius: string };
  icon?: HTMLElement | readonly HTMLElement[] | null;
  canvas?: boolean;
  panel?: boolean;
  dim?: boolean;
};

// Everything mutable belongs to one freshly mounted practice frame.
export type TutorialSession = {
  ready: () => boolean;
  prepare?: () => void;
  pause?: (frozen: boolean) => void;
  practiceChat?: import('../src/lesson-chat-client').PracticeChat;
  onPracticeCanvas?: ComponentProps<typeof App>['onPracticeCanvas'];
  materialDropGuide?: ComponentProps<typeof App>['materialDropGuide'];
  run: (timeline: Timeline) => Promise<void>;
  caption?: (state: CueState) => string | undefined;
  highlight?: (state: CueState) => Highlight;
  pointerMaterial?: (state: CueState) => { source: Element | null; title: string; kind: string; pixels?: ImageBitmap } | undefined;
  Overlay?: ComponentType<CueState & { showHint: boolean }>;
  // A demonstration without a handoff finishes after run(). Otherwise evaluate
  // real workspace state on handoff and every subsequent relevant mutation.
  practice?: {
    evaluate: () => { cue: string; complete?: boolean } | null;
    attributes?: string[];
    // Return true for learner input allowed at the current handoff.
    allow: (event: Event, step: string) => boolean;
    finish?: () => void;
  };
};
