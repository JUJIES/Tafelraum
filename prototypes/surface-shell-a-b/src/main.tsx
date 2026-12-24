import { lazy, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import {LessonChatLabSettings} from "./LessonChatSettings";
import { App } from "./App";
import "@excalidraw/excalidraw/index.css";
import "./styles.css";
import "./teacher-frame.css";

// Only a desktop host that also serves isolated sessions advertises this entry.
const lessons = document.querySelector('meta[name="tafelraum-practice"][content="desktop"]')
  ? lazy(async () => ({ default: (await import('../pilot/lessons')).LessonButton }))
  : undefined;

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {document.querySelector('meta[name="tafelraum-lesson-chat-lab"]') ? <LessonChatLabSettings/> : <App lessonButton={lessons}/>}
  </StrictMode>,
);
