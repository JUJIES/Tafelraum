import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import {LessonChatLabSettings} from "./LessonChatSettings";
import { App } from "./App";
import "@excalidraw/excalidraw/index.css";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {document.querySelector('meta[name="tafelraum-lesson-chat-lab"]') ? <LessonChatLabSettings/> : <App/>}
  </StrictMode>,
);
