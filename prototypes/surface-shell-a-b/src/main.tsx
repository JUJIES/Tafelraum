import { lazy, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import {LessonChatLabSettings} from "./LessonChatSettings";
import { App } from "./App";
import "./teacher-styles";

// Only a desktop host that also serves isolated sessions advertises this entry.
const lessons = import.meta.env.MODE !== "static-preview" && document.querySelector('meta[name="tafelraum-practice"][content="desktop"]')
  ? lazy(async () => ({ default: (await import('../pilot/lessons')).LessonButton }))
  : undefined;

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {document.querySelector('meta[name="tafelraum-lesson-chat-lab"]') ? <LessonChatLabSettings/> : <App lessonButton={lessons}/>}
  </StrictMode>,
);
