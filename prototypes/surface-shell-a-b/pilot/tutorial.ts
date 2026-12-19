import type { ComponentProps, ComponentType } from 'react';
import type { App } from '../src/App';
import type { Timeline } from './timeline';

export type Tutorial = {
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
  audio: Record<string, string>;
  chapters: { id: string; title: string; cues: string[] }[];
  create: () => TutorialSession;
};

export type CueState = { step: string; beat: string };
export type Highlight = {
  surface?: HTMLElement | null;
  icon?: HTMLElement | null;
  canvas?: boolean;
  dim?: boolean;
};

// Everything mutable belongs to one freshly mounted practice frame.
export type TutorialSession = {
  ready: () => boolean;
  prepare?: () => void;
  pause?: (frozen: boolean) => void;
  onPracticeCanvas?: ComponentProps<typeof App>['onPracticeCanvas'];
  materialDropGuide?: ComponentProps<typeof App>['materialDropGuide'];
  run: (timeline: Timeline) => Promise<void>;
  highlight?: (state: CueState) => Highlight;
  pointerImage?: (state: CueState) => string | undefined;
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
