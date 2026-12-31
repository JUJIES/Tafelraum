import type { PracticeChat } from '../../../src/lesson-chat-client';
import englishChat from './en/chat.json';
import chat from './chat.json';

// The hosted lesson only uses the transcript. The guided player adds its
// temporary prompt and model picker when demonstrating those controls.
export function welcomeChat(english = false): PracticeChat {
  const lessonId = 'lesson-water';
  return {
    lessonId,
    messages: (english ? englishChat : chat).map(({ frage, antwort, materialien, anhaenge }) => ({
      question: frage,
      attachments: anhaenge,
      answer: antwort,
      references: materialien?.map(({ path, title }) => ({
        kind: 'material' as const, lessonId, path, title,
      })),
    })),
  };
}
