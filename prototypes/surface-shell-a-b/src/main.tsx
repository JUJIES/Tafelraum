import {archiveId} from "./archive-session.ts";
import {ArchiveRecovery} from "./ArchiveManager";
import { lazy, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import {LessonChatLabSettings} from "./LessonChatSettings";
import {loadApprovedDesktopApp} from "./embedded-apps";
import { App } from "./App";
import { PracticeChatContext } from "./lesson-chat-client";
import { welcomeChat } from "../pilot/tutorials/welcome/welcome-chat";
import "./teacher-styles";

// Only a desktop host that also serves isolated sessions advertises this entry.
const lessons = import.meta.env.MODE !== "static-preview" && document.querySelector('meta[name="tafelraum-practice"][content="desktop"]')
  ? lazy(async () => ({ default: (await import('../pilot/lessons')).LessonButton }))
  : undefined;

async function start() {
  if (import.meta.env.MODE !== "static-preview") await loadApprovedDesktopApp();
  const teacher = archiveId === "recovery" ? <ArchiveRecovery/> : <App lessonButton={lessons}/>;
  const entry = import.meta.env.MODE === "static-preview"
    ? <PracticeChatContext.Provider value={welcomeChat(document.documentElement.lang, document.documentElement.lang === 'en' ? 'lesson-water-en' : 'lesson-water')}>{teacher}</PracticeChatContext.Provider>
    : teacher;

  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      {document.querySelector('meta[name="tafelraum-lesson-chat-lab"]') ? <LessonChatLabSettings/> : entry}
    </StrictMode>,
  );
}

void start();
