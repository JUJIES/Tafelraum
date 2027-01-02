import { useEffect, useRef, useState } from "react";
import type { ImportContext } from "./LessonImportDestination";
import type { LessonTransfer } from "./LessonPackageDialog";

export type FileDropOptions = ImportContext & {
  available:boolean;
  review(transfer:LessonTransfer):void;
  error(message:string):void;
};
const packageName = (file:File) => /\.tafelraum$/i.test(file.name);
const packageType = "application/vnd.tafelraum.lesson";
const panel = ".lesson-material-panel[data-state=open], button[data-chat-archive]";
const branchSelector = "[data-import-series],[data-import-subject],[data-import-class]";

function destination(node:Element, context:FileDropOptions) {
  const branch = node.closest<HTMLElement>(branchSelector);
  const {importClass,importSubject,importSeries}=branch?.dataset ?? {};
  return {
    activeClassId:importClass ?? context.activeClassId,
    activeLessonId:context.activeLessonId,
    subjectId:importSubject,
    seriesId:importSeries,
    classes:context.classes,
  };
}

// Read the actual drop target again on release. WebKit and Chromium can hide
// filenames until drop, so an unknown file only previews import at the archive.
export function useFileDrop(options:FileDropOptions) {
  const latest=useRef(options);
  latest.current=options;
  const [archive,setArchive]=useState<"class"|"archive"|null>(null);
  useEffect(()=>{
    let marked:Element | null=null;
    let timer:number | undefined;
    let lastMove=0;
    let hover:typeof archive=null;
    function show(target:string|undefined, next:typeof archive=null) {
      const root=document.documentElement.dataset;
      if (root.fileDrop!==target) {
        if (target) root.fileDrop=target;
        else delete root.fileDrop;
      }
      if (hover!==next) { hover=next; setArchive(next); }
    }
    function mark(next:Element|null) {
      if (next===marked) return;
      marked?.removeAttribute("data-file-hover");
      marked=next;
      marked?.setAttribute("data-file-hover","");
    }
    function clear() {
      window.clearTimeout(timer);
      timer=undefined;
      mark(null);
      show(undefined);
    }
    // Some webviews omit dragend for external files. Keep one watchdog
    // per gesture instead of cancelling and allocating a timer on every move.
    function expire() {
      const remaining=1500-(performance.now()-lastMove);
      if (remaining>0) timer=window.setTimeout(expire,Math.ceil(remaining));
      else clear();
    }
    function route(event:DragEvent) {
      const dt=event.dataTransfer;
      if (!dt || (!dt.types.includes("Files") && !dt.files.length) || !(event.target instanceof Element)) return;
      const node=event.target;
      const files=dt.files;
      const dropping=event.type==="drop";
      const items=dt.items;
      let lesson=false;
      for(let i=0;i<files.length && !lesson;i++) lesson=packageName(files[i]);
      if (!dropping && !files.length) {
        for(let i=0;i<items.length && !lesson;i++) lesson=items[i].kind==="file" && items[i].type===packageType;
      }
      const unknown=!dropping && !files.length && items.length<=1 &&
        (!items[0]?.type || items[0].type==="application/octet-stream" || items[0].type==="application/zip");
      const inArchive=node.closest(".archive-panel,.archive-edge");
      const context=latest.current;
      const blocked=!context.available || !!document.querySelector("dialog[open]");
      if (dropping) clear();
      if (lesson || (unknown && (inArchive || event.clientX<48) && !blocked)) {
        event.preventDefault();
        event.stopPropagation();
        const invalid=blocked || !!node.closest(".archive-trash,.archive-trash-list");
        dt.dropEffect=invalid ? "none" : "copy";
        if (invalid) { clear(); return; }
        if (dropping) {
          if (files.length!==1) context.error("Bitte jeweils eine .tafelraum-Datei öffnen.");
          else context.review({kind:"import",file:files[0],...destination(node,context)});
          return;
        }
        show("archive",node.closest(".class-picker") ? "class" : "archive");
        const branch=node.closest(branchSelector);
        mark(branch?.matches("details") ? branch.firstElementChild :
          branch ?? document.querySelector(".archive-import"));
      } else {
        if (inArchive) {
          event.preventDefault();
          dt.dropEffect="none";
          clear();
          return;
        }
        if (blocked) {
          if (dropping) event.preventDefault();
          clear();
          return;
        }
        const shelf=node.closest(panel);
        // Ordinary files continue through useExternalMaterialDrop, including shelf feedback.
        if (dropping) return;
        mark(null);
        const target=unknown ? "unknown" : shelf ? "shelf" : node.closest("[data-ui=assistant]") ? "chat" :
          node.closest(".workspace") ? "canvas" : undefined;
        if (!target) { clear(); return; }
        show(target);
      }
      lastMove=performance.now();
      if (timer===undefined) timer=window.setTimeout(expire,1500);
    }
    function leave(event:DragEvent) {
      if (!event.relatedTarget && (event.clientX<=0 || event.clientY<=0 ||
        event.clientX>=innerWidth || event.clientY>=innerHeight)) clear();
    }
    for (const name of ["dragenter","dragover","drop"] as const) window.addEventListener(name,route,true);
    window.addEventListener("dragleave",leave,true);
    window.addEventListener("dragend",clear,true);
    window.addEventListener("blur",clear);
    return ()=>{
      for (const name of ["dragenter","dragover","drop"] as const) window.removeEventListener(name,route,true);
      window.removeEventListener("dragleave",leave,true);
      window.removeEventListener("dragend",clear,true);
      window.removeEventListener("blur",clear);
      clear();
    };
  },[]);
  return archive;
}
