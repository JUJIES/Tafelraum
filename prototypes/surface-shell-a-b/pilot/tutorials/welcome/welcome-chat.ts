import type { PracticeChat } from '../../../src/lesson-chat-client';
import german from './chat.json';
import english from './en/chat.json';

// The hosted lesson only uses the transcript. The guided player adds its
// temporary prompt and model picker when demonstrating those controls.
export function welcomeChat(language: string, lessonId = 'lesson-water'): PracticeChat {
  const chat = language === 'en' ? english : german;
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
