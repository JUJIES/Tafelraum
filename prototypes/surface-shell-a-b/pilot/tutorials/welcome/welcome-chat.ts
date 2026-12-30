import type { PracticeChat } from '../../../src/lesson-chat-client';
import chat from './chat.json';

// The hosted lesson only uses the transcript. The guided player adds its
// temporary prompt and model picker when demonstrating those controls.
export function welcomeChat(): PracticeChat {
  const lessonId = 'lesson-water';
  return {
    lessonId,
    messages: chat.map(({ frage, antwort, materialien, anhaenge }) => ({
      question: frage,
      attachments: anhaenge,
      answer: antwort,
      references: materialien?.map(({ path, title }) => ({
        kind: 'material' as const, lessonId, path, title,
      })),
    })),
  };
}
