import { archiveKey } from "./archive-session.ts";
import { useArchiveLessonSelection } from "./useArchiveLessonSelection";
import { useFileDrop, type FileDropOptions } from "./useFileDrop";
import { Upload, Download } from "lucide-react";
import { beginPanelSlide } from "./panel-motion";
import "./archive-path.css";
import { ArchiveLessonWindow } from "./ArchiveLessonWindow";
import { mountContextMenu, navigateMenu, type MenuAnchor } from "./menu-navigation";
import { t, useUiLocale } from "./i18n";
import { memo, useMemo, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type DragEvent as ReactDragEvent, type KeyboardEvent, type MouseEvent as ReactMouseEvent } from "react";
import { readBrowserCache, writeBrowserCache } from "./browser-cache.ts";
import { Archive, PanelLeftClose, Check, ClipboardPaste, Copy, CopyPlus, Folder, FolderOpen, Pencil, Plus, RotateCcw, Trash2, X } from "lucide-react";
import { AgentActivityMark, type LessonActivities } from "./agent-activity";
import { ClassPicker } from "./ClassPicker";
import { canPasteArchiveItem, archiveTrashDecision, type ArchiveMutableTarget, reorderSiblingGroupIds, reorderSiblingIds, type ArchiveClipboardItem, type ArchivePasteTarget, type ArchiveTrashItem, type CatalogDropPosition, type CatalogOrderLevel, type LessonClass, type LessonSeries, type LessonSubject, type TestLesson } from "./lesson-catalog";
import { formatLessonDate, nextPlanningDate } from "./lesson-labels";

// Navigation owns transient interaction state. Catalog writes and lesson changes
// remain with App through the existing callbacks.
export type ArchiveCreateTarget =
  | { kind: "subject"; classId: string }
  | { kind: "series"; classId: string; subjectId: string }
  | { kind: "lesson"; classId: string; subjectId: string; seriesId: string };

type ArchiveDragItem = {
  level: CatalogOrderLevel;
  id: string;
  parentId: string;
  ids?: string[];
};

type ArchiveContextMenu = MenuAnchor & { target: ArchiveMutableTarget; keyboard: boolean };
type ArchiveFolderRename = { kind: "subject" | "series"; id: string };
export type ArchiveDuplicatePlacement = {
  target: ArchivePasteTarget;
  level: CatalogOrderLevel;
  parentId: string;
  sourceId: string;
  siblingIds: string[];
};

const folderTones = ["blue", "sand", "sage", "lilac"] as const;

function folderToneForId(id: string) {
  let hash = 0;
  for (const character of id) hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  return folderTones[(hash + 1) % folderTones.length];
}

function InlineArchiveCreate({ kind, onCancel, onSubmit }: {
  kind: "subject" | "series";
  onCancel(): void;
  onSubmit(value: string): void;
}) {
  useUiLocale();
  const [value, setValue] = useState("");
  const label = kind === "subject" ? t("Name des Fachs") : t("Name der Reihe");
  const submit = () => {
    const normalizedValue = value.trim();
    if (normalizedValue) onSubmit(normalizedValue);
  };

  return (
    <form
      className={`archive-create-row${kind === "subject" ? " archive-create-root" : ""}`}
      aria-label={kind === "subject" ? t("Fach anlegen") : t("Neue Reihe anlegen")}
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <input
        autoFocus
        type="text"
        aria-label={t(label)}
        placeholder={t(label)}
        maxLength={80}
        value={value}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            submit();
            return;
          }
          if (event.key !== "Escape") return;
          event.preventDefault();
          onCancel();
        }}
      />
      <button type="submit" aria-label={t("Anlegen")} title={t("Anlegen")} disabled={!value.trim()}>
        <Check aria-hidden="true" strokeWidth={2}/>
      </button>
      <button type="button" aria-label={t("Abbrechen")} title={t("Abbrechen")} onClick={onCancel}>
        <X aria-hidden="true" strokeWidth={1.9}/>
      </button>
    </form>
  );
}

function InlineFolderTitle({ initialValue, kind, onCancel, onSubmit }: {
  initialValue: string;
  kind: "subject" | "series";
  onCancel(): void;
  onSubmit(value: string): void;
}) {
  useUiLocale();
  const [value, setValue] = useState(initialValue);
  const inputRef = useRef<HTMLInputElement>(null);
  const submit = () => {
    const normalizedValue = value.trim();
    if (normalizedValue) onSubmit(normalizedValue);
  };

  useEffect(() => inputRef.current?.select(), []);

  return (
    <span className="archive-folder-edit" onClick={(event) => event.stopPropagation()}>
      <input
        ref={inputRef}
        autoFocus
        className="archive-folder-name-input"
        type="text"
        aria-label={kind === "subject" ? t("Fach umbenennen") : t("Reihe umbenennen")}
        maxLength={80}
        value={value}
        onChange={(event) => setValue(event.target.value)}
        onContextMenu={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            submit();
            return;
          }
          if (event.key !== "Escape") return;
          event.preventDefault();
          onCancel();
        }}
      />
      <button
        className="archive-folder-edit-action"
        type="button"
        aria-label={t("Übernehmen")}
        title={t("Übernehmen")}
        disabled={!value.trim()}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          submit();
        }}
      >
        <Check aria-hidden="true" strokeWidth={2}/>
      </button>
      <button
        className="archive-folder-edit-action"
        type="button"
        aria-label={t("Abbrechen")}
        title={t("Abbrechen")}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          onCancel();
        }}
      >
        <X aria-hidden="true" strokeWidth={1.9}/>
      </button>
    </span>
  );
}

function InlineLessonTitle({ initialValue = "", scheduledFor, onCancel, onSubmit }: {
  initialValue?: string;
  scheduledFor: string | null;
  onCancel(): void;
  onSubmit(value: string): void;
}) {
  useUiLocale();
  const [value, setValue] = useState(initialValue);
  const cancelled = useRef(false);
  const submitted = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (initialValue) inputRef.current?.select();
  }, [initialValue]);

  const submit = () => {
    if (cancelled.current || submitted.current) return;
    const normalizedValue = value.trim();
    if (!normalizedValue) {
      onCancel();
      return;
    }
    submitted.current = true;
    onSubmit(normalizedValue);
  };

  return (
    <form
      className="lesson-link lesson-link-editor"
      aria-label={initialValue ? t("Unterricht umbenennen") : t("Neuen Unterricht anlegen")}
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <input
        ref={inputRef}
        autoFocus
        type="text"
        aria-label={initialValue ? t("Unterricht umbenennen") : t("Titel des Unterrichts")}
        placeholder={t("Titel des Unterrichts")}
        maxLength={80}
        value={value}
        onBlur={submit}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            submit();
            return;
          }
          if (event.key !== "Escape") return;
          event.preventDefault();
          cancelled.current = true;
          onCancel();
        }}
      />
      {scheduledFor && (
        <time className="lesson-link-date" dateTime={scheduledFor}>
          {formatLessonDate(scheduledFor)}
        </time>
      )}
    </form>
  );
}

const archiveStateStorageKey = archiveKey("surface-lab-archive-state");

function initialArchiveOpen() {
  const stored = readBrowserCache(archiveStateStorageKey);
  return stored ? stored === "open" : window.innerWidth >= 1000;
}

// A disclosure changes the panel and focus target. Keep the existing tree
// and workspace mounted without rendering every lesson on each toggle.
function ArchivePanel({ children, hovering, clear }: { children: ReactNode; hovering: boolean; clear():void }) {
  useUiLocale();
  const [archiveOpen, setArchiveOpen] = useState(initialArchiveOpen);
  const archiveToggleButtonRef = useRef<HTMLButtonElement>(null);
  const archiveEdgeRef = useRef<HTMLButtonElement>(null);

  const toggleArchive = (event: ReactMouseEvent<HTMLButtonElement>) => {
    const next = archiveOpen ? archiveEdgeRef : archiveToggleButtonRef;
    beginPanelSlide(event.currentTarget, "archive");
    clear();
    setArchiveOpen(!archiveOpen);
    if (!event.detail) requestAnimationFrame(() => next.current?.focus({preventScroll: true}));
  };

  useLayoutEffect(() => {
    document.documentElement.dataset.archive = archiveOpen ? "open" : "closed";
  }, [archiveOpen]);
  useEffect(() => {
    writeBrowserCache(archiveStateStorageKey, archiveOpen ? "open" : "closed");
  }, [archiveOpen]);

  return (
    <>
      <aside className="archive-panel" id="archive-navigation" aria-label={t("Unterricht")} aria-hidden={!archiveOpen && !hovering} inert={!archiveOpen && !hovering}>
        {children}
        <button
          ref={archiveToggleButtonRef}
          className="archive-toggle"
          type="button"
          aria-controls="archive-navigation"
          aria-expanded={archiveOpen}
          inert={!archiveOpen}
          aria-label={t("Unterricht schließen")}
          title={t("Unterricht schließen")}
          onClick={toggleArchive}
        >
          <PanelLeftClose aria-hidden="true" strokeWidth={1.8}/>
        </button>
      </aside>
      <button ref={archiveEdgeRef} className="archive-edge" type="button" inert={archiveOpen}
        aria-controls="archive-navigation" aria-expanded={archiveOpen}
        aria-label={t("Unterricht öffnen")} title={t("Unterricht öffnen")} onClick={toggleArchive}>
        <Archive size={17} aria-hidden="true"/><span>{t("Unterrichtsarchiv")}</span>
      </button>
    </>
  );
}

// Measure the rendered tree, including wrapped labels, editors and dates.
function ArchiveTree({ children, selectAll }: { children: ReactNode; selectAll(event:KeyboardEvent):void }) {
  const ref = useRef<SVGSVGElement>(null);
  useLayoutEffect(() => {
    const svg = ref.current!;
    const tree = svg.parentElement!;
    const [head, tail] = svg.querySelectorAll("path");
    const pin = svg.querySelector("circle")!;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    const style = getComputedStyle(tree);
    const folderClearance = parseFloat(style.getPropertyValue("--archive-icon-half"))
      + parseFloat(style.getPropertyValue("--archive-folder-gap"));
    const turnRadius = 6;
    const inset = folderClearance + turnRadius;

    const probe = document.createElementNS("http://www.w3.org/2000/svg", "path");
    function length(d: string) {
      probe.setAttribute("d", d);
      return probe.getTotalLength();
    }

    // The muted trunk ends at the first line of the last title. The active
    // path supplies its own rounded turn. Read before writing across lists.
    function trimLessonLines() {
      const ends = [...tree.querySelectorAll<HTMLElement>(".archive-series[open] .lesson-list")].map(list => {
        const last = list.lastElementChild;
        const row = last?.matches(".archive-lesson-window") ? last.lastElementChild : last;
        const title = row?.querySelector(".lesson-link-title");
        if (!title || !title.getClientRects().length) return {list, gap: 0};
        const center = title.getBoundingClientRect().top + parseFloat(getComputedStyle(title).lineHeight) / 2;
        const turn = row?.matches('[aria-current="page"]') ? turnRadius : 0;
        return {list, gap: list.getBoundingClientRect().bottom - center + turn};
      });
      for (const {list, gap} of ends) list.style.setProperty("--lesson-line-gap", gap + "px");
    }

    function measure() {
      trimLessonLines();
      const row = tree.querySelector<HTMLElement>('.lesson-link[aria-current="page"]');
      const series = row?.closest<HTMLDetailsElement>(".archive-series");
      const subject = series?.closest<HTMLDetailsElement>(".archive-subject");
      if (!row || !series || !subject?.open) return null;
      const bounds = svg.getBoundingClientRect();
      const folder = (branch: HTMLElement) => {
        const r = branch.querySelector(".archive-folder-icon")!.getBoundingClientRect();
        return { x: r.x + r.width / 2 - bounds.x, y: r.y + r.height / 2 - bounds.y };
      };
      const parent = folder(subject);
      const branch = folder(series);
      const title = row.querySelector(".lesson-link-title")!;
      const endX = row.getBoundingClientRect().left - bounds.x + 1;
      const endY = title.getBoundingClientRect().top + parseFloat(getComputedStyle(title).lineHeight) / 2 - bounds.y;
      const turn = ({ x, y }: { x: number; y: number }, toX: number, toY: number) =>
        `M${x} ${y + folderClearance} V${toY - turnRadius} q0 ${turnRadius} ${turnRadius} ${turnRadius} H${toX}`;
      const first = turn(parent, branch.x - folderClearance, branch.y);
      const last = series.open ? turn(branch, endX, endY) : "";
      const split = length(first);
      return { subject, series, row, parent, branch, first, last, endX, endY, split, length: split + (last ? length(last) : 0) };
    }

    type Route = ReturnType<typeof measure>;
    let current: Route = null;
    let destination: Route = null;
    let distance = 0;
    let alpha = 0;

    function set(node: SVGElement, name: string, value: string) {
      if (node.getAttribute(name) !== value) node.setAttribute(name, value);
    }

    // Only the moving segment needs a new dash pattern. The branch above
    // stays solid while switching between lessons in the same series.
    function draw(path: SVGPathElement, d: string, visible: number, total: number) {
      set(path, "d", visible > 0 ? d : "");
      if (d && visible > 0) set(path, "stroke-dasharray", visible >= total ? "none" : visible + " " + total);
    }

    function paint(route: Route, amount: number, opacity: number) {
      current = route;
      distance = amount;
      alpha = opacity;
      const split = route?.split ?? 0;
      draw(head, route?.first ?? "", amount, split);
      draw(tail, route?.last ?? "", amount - split, (route?.length ?? 0) - split);
      if (route?.last && opacity) {
        set(pin, "cx", String(route.endX));
        set(pin, "cy", String(route.endY));
      }
      set(pin, "opacity", String(opacity));
    }

    function update() {
      const next = measure();
      if (!reduced.matches && next?.row === destination?.row && next?.first === destination?.first && next?.last === destination?.last) return;
      const switching = destination?.row !== next?.row || Boolean(destination?.last) !== Boolean(next?.last);
      destination = next;
      cancelAnimationFrame(frame);
      const finish = () => paint(next, next?.length ?? 0, next?.last ? 1 : 0);
      if (reduced.matches || !switching || !tree.clientWidth) return finish();

      // Retract only to the common part of the old and new paths. Restart
      // interrupted switches at their visible length, without moving the dot.
      const old = current;
      let shared = 0;
      if (old && next && old.subject === next.subject) {
        if (old.series !== next.series) shared = Math.min(old.branch.y, next.branch.y) - old.parent.y - inset;
        else if (old.last && next.last) shared = old.split + Math.min(old.endY, next.endY) - old.branch.y - inset;
        else shared = old.split;
      }
      const from = distance;
      const end = next?.length ?? 0;
      shared = Math.max(0, Math.min(from, end, shared));
      const travel = from + end - 2 * shared;
      const initialAlpha = alpha;
      const fade = 24 * initialAlpha;
      const move = Math.min(114, 64 + travel * .18);
      const start = performance.now();
      function tick(time: number) {
        const t = Math.max(0, time - start);
        if (t < fade) paint(old, from, initialAlpha * (1 - t / fade));
        else if (t < fade + move) {
          const p = (t - fade) / move;
          const step = travel * p * p * (3 - 2 * p);
          paint(step < from - shared ? old : next, shared + Math.abs(from - shared - step), 0);
        } else if (next?.last && t < fade + move + 44) paint(next, end, (t - fade - move) / 44);
        else return finish();
        frame = requestAnimationFrame(tick);
      }
      frame = requestAnimationFrame(tick);
    }

    current = destination = measure();
    paint(current, current?.length ?? 0, current?.last ? 1 : 0);
    const resize = new ResizeObserver(update);
    resize.observe(tree);
    // Batch DOM changes from windowed rows before measuring the decorative path.
    let pending = 0;
    const changes = new MutationObserver(() => {
      if (!pending) pending = requestAnimationFrame(() => { pending = 0; update(); });
    });
    changes.observe(tree, { subtree: true, childList: true, attributeFilter: ["aria-current", "open"] });
    reduced.addEventListener("change", update);
    return () => {
      resize.disconnect();
      cancelAnimationFrame(pending);
      changes.disconnect();
      reduced.removeEventListener("change", update);
      cancelAnimationFrame(frame);
    };
  }, []);
  return (
    <div className="archive-tree" onKeyDown={selectAll} onClick={event => {
      // Only animate an intentional disclosure, never the initial open tree.
      if (event.defaultPrevented || !(event.target instanceof Element)) return;
      const branch = event.target.closest("summary")?.parentElement;
      if (branch instanceof HTMLDetailsElement) branch.dataset.disclosed = "";
    }}>
      <div className="archive-branches">
        <svg ref={ref} className="archive-path" aria-hidden="true">
          <path/><path/><circle r="3.3"/>
        </svg>
        {children}
      </div>
    </div>
  );
}

type LessonActions = {
  mark:ReturnType<typeof useArchiveLessonSelection>["click"];
  onLessonSelect(lesson: TestLesson): Promise<boolean>;
  onLessonRename(lesson: TestLesson, title: string): void;
  setRenamingLessonId(id: string | null): void;
  beginArchiveDrag(event: ReactDragEvent<HTMLElement>, item: ArchiveDragItem): void;
  updateArchiveDropTarget(event: ReactDragEvent<HTMLElement>, item: ArchiveDragItem): void;
  clearDropTarget(event: ReactDragEvent<HTMLElement>, item: ArchiveDragItem): void;
  finishArchiveDrop(event: ReactDragEvent<HTMLElement>, item: ArchiveDragItem, siblings: readonly TestLesson[]): void;
  endArchiveDrag(): void;
  openContextMenuFromPointer(event: ReactMouseEvent<HTMLElement>, target: ArchiveMutableTarget): void;
  openContextMenuFromKeyboard(event: KeyboardEvent<HTMLElement>, target: ArchiveMutableTarget): void;
};

type DropTarget = ArchiveDragItem & { position: CatalogDropPosition };
const noActivities: LessonActivities = new Map();

function archiveDragState(item: ArchiveDragItem, draggedItem: ArchiveDragItem | null, dropTarget: DropTarget | null) {
  return {
    dragging: draggedItem?.level === item.level && draggedItem.parentId === item.parentId && Boolean(draggedItem.ids?.includes(item.id)),
    dropPosition: dropTarget?.level === item.level && dropTarget.id === item.id && dropTarget.parentId === item.parentId
      ? dropTarget.position
      : undefined,
  };
}

// Subscribe once per series. Canvas and chat updates can reuse the whole list.
const LessonRows = memo(function LessonRows({ series, windowed, menuLessonId, activeLessonId, archiveEditing, activities,
  renamingLessonId, markedIds, copiedIds, draggedItem, dropTarget, actions }: {
  series: LessonSeries;
  windowed: boolean;
  menuLessonId?: string;
  activeLessonId: string;
  archiveEditing: boolean;
  activities: LessonActivities;
  renamingLessonId: string | null;
  markedIds: Set<string>;
  copiedIds?: Set<string>;
  draggedItem: ArchiveDragItem | null;
  dropTarget: DropTarget | null;
  actions: React.RefObject<LessonActions>;
}) {
  useUiLocale();
  const groups = useMemo(() => {
    if (!windowed) return;
    const chunks: TestLesson[][] = [];
    const byLesson = new Map<string, number>();
    for (let i = 0; i < series.lessons.length; i += 16) {
      const chunk = series.lessons.slice(i, i + 16);
      for (const lesson of chunk) byLesson.set(lesson.id, chunks.length);
      chunks.push(chunk);
    }
    return {chunks, byLesson};
  }, [series.lessons, windowed]);
  const renderRow = (lesson: TestLesson) => {
    if (renamingLessonId === lesson.id) return (
      <InlineLessonTitle key={lesson.id} initialValue={lesson.title} scheduledFor={lesson.metadata.scheduledFor}
        onCancel={() => actions.current.setRenamingLessonId(null)}
        onSubmit={title => {
          actions.current.onLessonRename(lesson, title);
          actions.current.setRenamingLessonId(null);
        }}/>
    );
    return <LessonRow key={lesson.id} lesson={lesson} series={series} actions={actions}
      active={lesson.id === activeLessonId} copied={Boolean(copiedIds?.has(lesson.id))} marked={markedIds.has(lesson.id)} batch={markedIds.size>1}
      date={lesson.metadata.scheduledFor && formatLessonDate(lesson.metadata.scheduledFor)}
      activity={activities.get(lesson.id)} archiveEditing={archiveEditing}
      draggedItem={draggedItem} dropTarget={dropTarget}/>;
  };
  if (!groups) return series.lessons.map(renderRow);
  const selected = groups.byLesson.get(activeLessonId);
  const editing = renamingLessonId && groups.byLesson.get(renamingLessonId);
  const menu = menuLessonId && groups.byLesson.get(menuLessonId);
  const dragging = draggedItem?.level === "lesson" && groups.byLesson.get(draggedItem.id);
  return groups.chunks.map((group, index) => {
    const pinned = index === editing || index === menu || index === dragging;
    return <ArchiveLessonWindow key={index} count={group.length} pinned={pinned}
      active={selected === index ? activeLessonId : undefined}>
      {() => group.map(renderRow)}
    </ArchiveLessonWindow>;
  });
});

// During a lesson switch only the old and new selection need fresh buttons.
// The ref still supplies the latest committed handlers to unchanged rows.
const LessonRow = memo(function LessonRow({lesson, series, actions, active, copied, marked, batch, date, activity,
  archiveEditing, draggedItem, dropTarget}: {
  lesson: TestLesson;
  series: LessonSeries;
  actions: React.RefObject<LessonActions>;
  active: boolean;
  copied: boolean;
  marked:boolean; batch:boolean;
  date?: string | null;
  activity: ReturnType<LessonActivities['get']>;
  archiveEditing: boolean;
  draggedItem: ArchiveDragItem | null;
  dropTarget: DropTarget | null;
}) {
  const [opening, setOpening] = useState(false);
  const item: ArchiveDragItem = { level: "lesson", id: lesson.id, parentId: series.id };
  const state = archiveDragState(item, draggedItem, dropTarget);
  return (
    <button
      aria-pressed={marked}
      className={`lesson-link archive-sortable${marked ? " is-archive-selected" : ""}${state.dragging ? " is-archive-dragging" : ""}${copied ? " is-copy-source" : ""}`}
      type="button"
      draggable={!archiveEditing && !(marked && batch)}
      data-lesson-id={lesson.id}
      data-drop-position={state.dropPosition}
      aria-current={active ? "page" : undefined}
      aria-busy={opening || undefined}
      onClick={async event => {
        if (actions.current.mark(event,lesson) || opening) return;
        setOpening(true);
        try { await actions.current.onLessonSelect(lesson); }
        finally { setOpening(false); }
      }}
      onDragStart={event => actions.current.beginArchiveDrag(event, item)}
      onDragEnter={event => actions.current.updateArchiveDropTarget(event, item)}
      onDragOver={event => actions.current.updateArchiveDropTarget(event, item)}
      onDragLeave={event => actions.current.clearDropTarget(event, item)}
      onDrop={event => actions.current.finishArchiveDrop(event, item, series.lessons)}
      onDragEnd={() => actions.current.endArchiveDrag()}
      onContextMenu={event => actions.current.openContextMenuFromPointer(event, { kind: "lesson", lesson })}
      onKeyDown={event => actions.current.openContextMenuFromKeyboard(event, { kind: "lesson", lesson })}
    >
      {marked && <Check className="lesson-selection-check" size={15} aria-hidden="true"/>}
      <span className="lesson-link-title">{lesson.title}{activity && <AgentActivityMark compact item={activity}/>}</span>
      {lesson.metadata.scheduledFor && (
        <time className="lesson-link-date" dateTime={lesson.metadata.scheduledFor}>{date}</time>
      )}
    </button>
  );
});

type ArchiveProps = {
  fileDrop: FileDropOptions;
  archivePicker?: {name:string;open():void};
  onTransfer(transfer:import("./LessonPackageDialog").LessonTransfer):void;
  activities: LessonActivities;
  classesEditable: boolean;
  onClassSave(id: string, label: string, previousLabel?: string): Promise<void>;
  activeClassId: string;
  activeLessonId: string;
  lessonClasses: LessonClass[];
  onArchiveItemTrash(target: ArchiveMutableTarget): void;
  onClassSelect(classId: string): void;
  onDuplicateArchiveItem(item: ArchiveClipboardItem, placement: ArchiveDuplicatePlacement): Promise<boolean>;
  onLessonCreate(target: Extract<ArchiveCreateTarget, { kind: "lesson" }>, title: string): void;
  onLessonRename(lesson: TestLesson, title: string): void;
  onLessonSelect(lesson: TestLesson): Promise<boolean>;
  onOrderChange(level: CatalogOrderLevel, parentId: string, orderedIds: string[]): void;
  onPasteArchiveItem(item: ArchiveClipboardItem, target: ArchivePasteTarget): Promise<boolean>;
  onSeriesCreate(target: Extract<ArchiveCreateTarget, { kind: "series" }>, label: string): void;
  onSeriesRename(series: LessonSeries, classId: string, subjectId: string, label: string): void;
  onSubjectCreate(target: Extract<ArchiveCreateTarget, { kind: "subject" }>, label: string): void;
  onSubjectRename(subject: LessonSubject, classId: string, label: string): void;
  onTrashRestore(item: ArchiveTrashItem): void;
  trashItems: ArchiveTrashItem[];
};

// Canvas, chat and status updates recreate the parent's callbacks. Keep the
// tree tied to its visible inputs and route events to the latest committed
// handlers, including the save and presentation guards.
export function ArchiveNavigation(props: ArchiveProps) {
  const latest = useRef(props);
  useLayoutEffect(() => { latest.current = props; });
  const actions = useMemo<Pick<ArchiveProps, `on${string}` & keyof ArchiveProps>>(() => ({
    onTransfer: (...args) => latest.current.onTransfer(...args),
    onClassSave: (...args) => latest.current.onClassSave(...args),
    onArchiveItemTrash: (...args) => latest.current.onArchiveItemTrash(...args),
    onClassSelect: (...args) => latest.current.onClassSelect(...args),
    onDuplicateArchiveItem: (...args) => latest.current.onDuplicateArchiveItem(...args),
    onLessonCreate: (...args) => latest.current.onLessonCreate(...args),
    onLessonRename: (...args) => latest.current.onLessonRename(...args),
    onLessonSelect: (...args) => latest.current.onLessonSelect(...args),
    onOrderChange: (...args) => latest.current.onOrderChange(...args),
    onPasteArchiveItem: (...args) => latest.current.onPasteArchiveItem(...args),
    onSeriesCreate: (...args) => latest.current.onSeriesCreate(...args),
    onSeriesRename: (...args) => latest.current.onSeriesRename(...args),
    onSubjectCreate: (...args) => latest.current.onSubjectCreate(...args),
    onSubjectRename: (...args) => latest.current.onSubjectRename(...args),
    onTrashRestore: (...args) => latest.current.onTrashRestore(...args),
  }), []);
  const {fileDrop, archivePicker, ...view} = props;
  const hover = useFileDrop(fileDrop);
  const name = archivePicker?.name;
  const picker = useMemo(() => name ? {name, open: () => latest.current.archivePicker?.open()} : undefined, [name]);
  return <ArchiveView {...view} {...actions} hover={hover} archivePicker={picker} activities={props.activities.size ? props.activities : noActivities}/>;
}

const ArchiveView = memo(function ArchiveView({ hover, archivePicker, onTransfer, activities, classesEditable, onClassSave, activeClassId, activeLessonId, lessonClasses, onArchiveItemTrash, onClassSelect, onDuplicateArchiveItem, onLessonCreate, onLessonRename, onLessonSelect, onOrderChange, onPasteArchiveItem, onSeriesCreate, onSeriesRename, onSubjectCreate, onSubjectRename, onTrashRestore, trashItems }: Omit<ArchiveProps, "fileDrop"> & {hover: ReturnType<typeof useFileDrop>}) {
  useUiLocale();
  const [createTarget, setCreateTarget] = useState<ArchiveCreateTarget | null>(null);
  const [renamingLessonId, setRenamingLessonId] = useState<string | null>(null);
  const [renamingFolder, setRenamingFolder] = useState<ArchiveFolderRename | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [anchor, setAnchor] = useState<ArchiveContextMenu | null>(null);
  const contextMenu = anchor?.target;
  const [clipboardItem, setClipboardItem] = useState<ArchiveClipboardItem | null>(null);
  const [copyModeError, setCopyModeError] = useState<string | null>(null);
  const [isPasting, setIsPasting] = useState(false);
  const [selectedSubjectIds, setSelectedSubjectIds] = useState<string[]>([]);
  const [draggedItem, setDraggedItem] = useState<ArchiveDragItem | null>(null);
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);
  const draggedItemRef = useRef<ArchiveDragItem | null>(null);
  const subjectSelectionAnchorRef = useRef<string | null>(null);
  const activeClass = lessonClasses.find((lessonClass) => lessonClass.id === activeClassId) ?? lessonClasses[0];
  const windowed = useMemo(() => activeClass.subjects.reduce((sum, subject) =>
    sum + subject.series.reduce((n, series) => n + series.lessons.length, 0), 0) > 80, [activeClass]);
  const [trashOpen,setTrashOpen] = useState(false);
  const selection=useArchiveLessonSelection(activeClass);
  useEffect(()=>{selection.clear();setAnchor(null);setTrashOpen(false);},[activeClass.id]);
  function chooseLessonFile(seriesId?:string) {
    const input = document.createElement("input");
    input.type="file";
    input.accept=".tafelraum";
    input.onchange=()=>{
      const file = input.files?.[0];
      if (file) onTransfer({kind:"import",file,seriesId,activeClassId:activeClass.id,activeLessonId,classes:lessonClasses});
    };
    input.click();
  }

  const archiveEditing = Boolean(createTarget || renamingLessonId || renamingFolder);

  useLayoutEffect(() => {
    const node = menuRef.current;
    if (!node || !anchor) return;
    const cleanup = mountContextMenu(node, anchor, () => setAnchor(null));
    if (anchor.keyboard) node.querySelector<HTMLButtonElement>("button:enabled")?.focus({preventScroll: true});
    return cleanup;
  }, [anchor]);

  function dismissMenu() {
    setAnchor(null);
    anchor?.trigger.focus({preventScroll: true});
  }

  useEffect(() => {
    const closeOnEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (contextMenu) {
        event.preventDefault();
        event.stopPropagation();
        dismissMenu();
        return;
      }
      // Window-level popovers own Escape even when focus remains outside them.
      if (document.querySelector("dialog[open], [data-owns-escape]")) return;
      if (event.target instanceof Element && (event.target.closest('input, textarea, select, [role="dialog"]')
        || event.target.closest(".class-picker")?.querySelector(".class-picker-popover"))) return;
      selection.clear();
      setSelectedSubjectIds([]);
      subjectSelectionAnchorRef.current = null;
      setClipboardItem(null);
      setCopyModeError(null);
    };
    window.addEventListener("keydown", closeOnEscape, true);
    return () => {
      window.removeEventListener("keydown", closeOnEscape, true);
    };
  }, [clipboardItem, anchor, selectedSubjectIds.length, selection.ids.size]);

  useEffect(() => {
    const visibleSubjectIds = new Set(activeClass.subjects.map((subject) => subject.id));
    setSelectedSubjectIds((currentIds) => {
      const nextIds = currentIds.filter((id) => visibleSubjectIds.has(id));
      return nextIds.length === currentIds.length ? currentIds : nextIds;
    });
    if (subjectSelectionAnchorRef.current && !visibleSubjectIds.has(subjectSelectionAnchorRef.current)) {
      subjectSelectionAnchorRef.current = null;
    }
  }, [activeClass.id, activeClass.subjects]);

  const beginCreate = (event: ReactMouseEvent<HTMLButtonElement>, target: ArchiveCreateTarget) => {
    event.preventDefault();
    event.stopPropagation();
    const branch = event.currentTarget.closest("details") as HTMLDetailsElement | null;
    if (branch) branch.open = true;
    setSelectedSubjectIds([]);
    subjectSelectionAnchorRef.current = null;
    setRenamingLessonId(null);
    setRenamingFolder(null);
    setCreateTarget(target);
  };

  const openArchiveMenu = (menu: ArchiveContextMenu) => {
    setSelectedSubjectIds([]);
    subjectSelectionAnchorRef.current = null;
    setCreateTarget(null);
    setRenamingLessonId(null);
    setRenamingFolder(null);
    const target=menu.target;
    if(target.kind==="lesson" && selection.ids.has(target.lesson.id)) {
      if(selection.selected.length>1) menu={...menu,target:{...target,selected:selection.selected}};
    } else selection.clear();
    setAnchor(menu);
  };

  const clipboardItemForContext = (context: ArchiveMutableTarget): ArchiveClipboardItem | null => {
    if (context.kind === "subject") return { kind: "subject", subject: context.subject };
    if (context.kind === "series") return { kind: "series", series: context.series };
    if (context.kind === "lesson") return context;
    return null;
  };

  const pasteTargetForContext = (context: ArchiveMutableTarget): ArchivePasteTarget | null => {
    if (context.kind === "class") return { kind: "class", classId: context.lessonClass.id };
    if (context.kind === "subject") {
      return { kind: "subject", classId: context.lessonClass.id, subjectId: context.subject.id };
    }
    if (context.kind === "series") {
      return {
        kind: "series",
        classId: context.lessonClass.id,
        subjectId: context.subject.id,
        seriesId: context.series.id,
      };
    }
    return null;
  };

  const duplicatePlacementForContext = (context: ArchiveMutableTarget): ArchiveDuplicatePlacement | null => {
    if (context.kind === "subject") {
      return {
        target: { kind: "class", classId: context.lessonClass.id },
        level: "subject",
        parentId: context.lessonClass.id,
        sourceId: context.subject.id,
        siblingIds: context.lessonClass.subjects.map((subject) => subject.id),
      };
    }
    if (context.kind === "series") {
      return {
        target: { kind: "subject", classId: context.lessonClass.id, subjectId: context.subject.id },
        level: "series",
        parentId: context.subject.id,
        sourceId: context.series.id,
        siblingIds: context.subject.series.map((series) => series.id),
      };
    }
    if (context.kind === "lesson") {
      const lessonClass = lessonClasses.find((candidate) => candidate.id === context.lesson.classId);
      const subject = lessonClass?.subjects.find((candidate) => candidate.id === context.lesson.subjectId);
      const series = subject?.series.find((candidate) => candidate.id === context.lesson.seriesId);
      if (!lessonClass || !subject || !series) return null;
      return {
        target: {
          kind: "series",
          classId: lessonClass.id,
          subjectId: subject.id,
          seriesId: series.id,
        },
        level: "lesson",
        parentId: series.id,
        sourceId: context.lesson.id,
        siblingIds: series.lessons.map((lesson) => lesson.id),
      };
    }
    return null;
  };

  const pendingCopyMessage = "Kopie lokal vorgemerkt. Die Speicherung im Archiv ist noch nicht bestätigt.";
  const copyContextItem = (context: ArchiveMutableTarget) => {
    const item = clipboardItemForContext(context);
    if (!item) return;
    selection.clear();
    setClipboardItem(item);
    setCopyModeError(null);
    dismissMenu();
  };

  const pasteContextItem = async (context: ArchiveMutableTarget) => {
    const target = pasteTargetForContext(context);
    if (!clipboardItem || !target || !canPasteArchiveItem(clipboardItem, target) || isPasting) return;
    dismissMenu();
    setCopyModeError(null);
    setIsPasting(true);
    try {
      if (!await onPasteArchiveItem(clipboardItem, target)) setCopyModeError(pendingCopyMessage);
    } catch (error) {
      console.error(t("Archivkopie konnte nicht eingefügt werden."), error);
      setCopyModeError("Einfügen fehlgeschlagen");
    } finally {
      setIsPasting(false);
    }
  };

  const duplicateContextItem = async (context: ArchiveMutableTarget) => {
    const item = clipboardItemForContext(context);
    const placement = duplicatePlacementForContext(context);
    if (!item || !placement || isPasting) return;
    dismissMenu();
    setCopyModeError(null);
    setIsPasting(true);
    try {
      if (!await onDuplicateArchiveItem(item, placement)) setCopyModeError(pendingCopyMessage);
    } catch (error) {
      console.error(t("Archivelement konnte nicht dupliziert werden."), error);
      setCopyModeError("Duplizieren fehlgeschlagen");
    } finally {
      setIsPasting(false);
    }
  };

  const contextLabel = (context: ArchiveMutableTarget) => {
    if (context.kind === "class") return context.lessonClass.label;
    if (context.kind === "subject") return context.subject.label;
    if (context.kind === "series") return context.series.label;
    return context.lesson.title;
  };

  const openContextMenuFromPointer = (event: ReactMouseEvent<HTMLElement>, target: ArchiveMutableTarget) => {
    event.preventDefault();
    event.stopPropagation();
    openArchiveMenu({target, trigger: event.currentTarget, keyboard: false, x: event.clientX, y: event.clientY});
  };

  const openContextMenuFromKeyboard = (event: KeyboardEvent<HTMLElement>, target: ArchiveMutableTarget) => {
    if (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10")) return;
    event.preventDefault();
    event.stopPropagation();
    const bounds = event.currentTarget.getBoundingClientRect();
    openArchiveMenu({target, trigger: event.currentTarget, keyboard: true, x: bounds.right - 8, y: bounds.top + 8});
  };

  const selectSubjectFromPointer = (event: ReactMouseEvent<HTMLElement>, subjectId: string) => {
    const additive = event.metaKey || event.ctrlKey;
    if (!additive && !event.shiftKey) {
      if (selectedSubjectIds.length) setSelectedSubjectIds([]);
      subjectSelectionAnchorRef.current = subjectId;
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    if (event.shiftKey) {
      const siblingIds = activeClass.subjects.map(subject => subject.id);
      const anchorId = subjectSelectionAnchorRef.current ?? subjectId;
      const anchorIndex = siblingIds.indexOf(anchorId);
      const subjectIndex = siblingIds.indexOf(subjectId);
      const rangeStart = Math.min(anchorIndex, subjectIndex);
      const rangeEnd = Math.max(anchorIndex, subjectIndex);
      setSelectedSubjectIds(siblingIds.slice(rangeStart, rangeEnd + 1));
      return;
    }

    setSelectedSubjectIds((currentIds) => currentIds.includes(subjectId)
      ? currentIds.filter((id) => id !== subjectId)
      : [...currentIds, subjectId]);
    subjectSelectionAnchorRef.current = subjectId;
  };

  const beginArchiveDrag = (event: ReactDragEvent<HTMLElement>, item: ArchiveDragItem) => {
    const target = event.target instanceof Element ? event.target : null;
    if (archiveEditing || target?.closest(".archive-add-button, input")) {
      event.preventDefault();
      return;
    }
    const ids = item.level === "subject" && selectedSubjectIds.includes(item.id)
      ? activeClass.subjects.map((subject) => subject.id).filter((id) => selectedSubjectIds.includes(id))
      : [item.id];
    const dragItem = { ...item, ids };
    if (item.level === "subject" && !selectedSubjectIds.includes(item.id)) {
      setSelectedSubjectIds([]);
      subjectSelectionAnchorRef.current = item.id;
    }
    draggedItemRef.current = dragItem;
    setDraggedItem(dragItem);
    setDropTarget(null);
    setAnchor(null);
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", ids.join(","));
  };

  const updateArchiveDropTarget = (event: ReactDragEvent<HTMLElement>, target: ArchiveDragItem) => {
    const source = draggedItemRef.current;
    if (!source || source.ids?.includes(target.id) || source.level !== target.level || source.parentId !== target.parentId) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = "move";
    const bounds = event.currentTarget.getBoundingClientRect();
    const position = event.clientY < bounds.top + bounds.height / 2 ? "before" : "after";
    setDropTarget(current => current?.level === target.level && current.parentId === target.parentId &&
      current.id === target.id && current.position === position ? current : { ...target, position });
  };

  const finishArchiveDrop = (event: ReactDragEvent<HTMLElement>, target: ArchiveDragItem, siblings: readonly { id: string }[]) => {
    const source = draggedItemRef.current;
    if (!source || source.ids?.includes(target.id) || source.level !== target.level || source.parentId !== target.parentId) return;
    event.preventDefault();
    event.stopPropagation();
    const bounds = event.currentTarget.getBoundingClientRect();
    const position = event.clientY < bounds.top + bounds.height / 2 ? "before" : "after";
    const siblingIds = siblings.map(item => item.id);
    const orderedIds = source.ids && source.ids.length > 1
      ? reorderSiblingGroupIds(siblingIds, source.ids, target.id, position)
      : reorderSiblingIds(siblingIds, source.id, target.id, position);
    if (orderedIds.some((id, index) => id !== siblingIds[index])) onOrderChange(source.level, source.parentId, orderedIds);
    draggedItemRef.current = null;
    setDraggedItem(null);
    setDropTarget(null);
  };

  const endArchiveDrag = () => {
    draggedItemRef.current = null;
    setDraggedItem(null);
    setDropTarget(null);
  };

  const clearDropTarget = (event: ReactDragEvent<HTMLElement>, item: ArchiveDragItem) => {
    if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
    // A previous row can receive dragleave after the next row's dragenter.
    setDropTarget(current => current?.level === item.level && current.parentId === item.parentId &&
      current.id === item.id ? null : current);
  };

  // Only event handlers read this ref. Use the latest committed canvas and
  // catalog callbacks even when the visible rows did not need a render.
  const actions = { mark:selection.click, onLessonSelect, onLessonRename, setRenamingLessonId, beginArchiveDrag,
    updateArchiveDropTarget, clearDropTarget, finishArchiveDrop, endArchiveDrag,
    openContextMenuFromPointer, openContextMenuFromKeyboard };
  const lessonActions = useRef<LessonActions>(actions);
  useLayoutEffect(() => { lessonActions.current = actions; });
  useEffect(() => {
    if (contextMenu?.kind !== "lesson") return;
    if (contextMenu.selected && (contextMenu.selected.length !== selection.selected.length ||
        contextMenu.selected.some(lesson => !selection.ids.has(lesson.id)))) setAnchor(null);
  }, [contextMenu, selection.ids, selection.selected.length]);
  const batch = contextMenu?.kind === "lesson" ? contextMenu.selected : undefined;
  const trashReason = contextMenu
    ? archiveTrashDecision(lessonClasses, contextMenu, activeLessonId).unavailableReason
    : undefined;
  const contextCopyItem = contextMenu ? clipboardItemForContext(contextMenu) : null;
  const contextDuplicatePlacement = contextMenu ? duplicatePlacementForContext(contextMenu) : null;
  const contextPasteTarget = contextMenu ? pasteTargetForContext(contextMenu) : null;
  const contextCanPaste = Boolean(clipboardItem && contextPasteTarget && canPasteArchiveItem(clipboardItem, contextPasteTarget));
  const copiedLessonIds=useMemo(()=>clipboardItem?.kind==="lesson" ?
    new Set((clipboardItem.selected??[clipboardItem.lesson]).map(item=>item.id)):undefined,[clipboardItem]);
  const isClipboardSource = (kind: ArchiveClipboardItem["kind"], id: string) => {
    if (!clipboardItem || clipboardItem.kind !== kind) return false;
    if (clipboardItem.kind === "subject") return clipboardItem.subject.id === id;
    if (clipboardItem.kind === "series") return clipboardItem.series.id === id;
    return copiedLessonIds?.has(id) ?? false;
  };
  const contextIsClipboardSource = Boolean(
    contextCopyItem && (!batch || (copiedLessonIds?.size===batch.length && batch.every(l=>copiedLessonIds.has(l.id)))) && (
      (contextCopyItem.kind === "subject" && isClipboardSource("subject", contextCopyItem.subject.id))
      || (contextCopyItem.kind === "series" && isClipboardSource("series", contextCopyItem.series.id))
      || (contextCopyItem.kind === "lesson" && isClipboardSource("lesson", contextCopyItem.lesson.id))
    ),
  );

  return (
    <>
    <ArchivePanel hovering={!!hover} clear={selection.clear}>
      <div className="archive-panel-header">
        {archivePicker && (
          <button type="button" className="archive-picker-trigger" aria-haspopup="dialog"
            aria-label={t("Unterrichtsarchive") + " · " + archivePicker.name}
            title={archivePicker.name} onClick={archivePicker.open}>
            <Archive size={17} aria-hidden="true"/>
            <span dir="auto">{archivePicker.name}</span>
          </button>
        )}
        <ClassPicker dragOpen={hover==="class"} classes={lessonClasses} activeId={activeClass.id} enabled={classesEditable} onSave={onClassSave}
          getTrashUnavailableReason={() => archiveTrashDecision(lessonClasses, { kind: "class", lessonClass: activeClass }, activeLessonId).unavailableReason}
          onTrash={() => onArchiveItemTrash({ kind: "class", lessonClass: activeClass })}
          onSelect={(id) => {
            setCreateTarget(null);
            setRenamingLessonId(null);
            setRenamingFolder(null);
            setSelectedSubjectIds([]);
            subjectSelectionAnchorRef.current = null;
            setAnchor(null);
            onClassSelect(id);
          }}
          onContextMenu={(event) => {
            if (clipboardItem?.kind === "subject") openContextMenuFromPointer(event, { kind: "class", lessonClass: activeClass });
          }}
          onContextKey={(event) => {
            if (clipboardItem?.kind === "subject") openContextMenuFromKeyboard(event, { kind: "class", lessonClass: activeClass });
          }}
        />
        <span className="archive-panel-toggle-slot" aria-hidden="true"/>
      </div>

      {copyModeError && <p className="archive-copy-error" role="alert">{t(copyModeError)}</p>}

      <ArchiveTree selectAll={e=>{if(selection.selectAll(e))setSelectedSubjectIds([])}}>
        {activeClass.subjects.map((subject) => {
          const subjectDragItem: ArchiveDragItem = { level: "subject", id: subject.id, parentId: activeClass.id };
          const subjectDragState = archiveDragState(subjectDragItem, draggedItem, dropTarget);
          const subjectSelected = selectedSubjectIds.includes(subject.id);
          return (
            <details className="archive-branch archive-subject" data-import-subject={subject.id} key={subject.id} open>
              <summary
                className={`archive-sortable${subjectDragState.dragging ? " is-archive-dragging" : ""}${subjectSelected ? " is-archive-selected" : ""}${isClipboardSource("subject", subject.id) ? " is-copy-source" : ""}`}
                draggable={!archiveEditing}
                aria-label={subjectSelected ? t("{0}, ausgewählt", subject.label) : subject.label}
                data-subject-id={subject.id}
                data-drop-position={subjectDragState.dropPosition}
                data-selected={subjectSelected || undefined}
                onClick={(event) => selectSubjectFromPointer(event, subject.id)}
                onDragStart={(event) => beginArchiveDrag(event, subjectDragItem)}
                onDragEnter={(event) => updateArchiveDropTarget(event, subjectDragItem)}
                onDragOver={(event) => updateArchiveDropTarget(event, subjectDragItem)}
                onDragLeave={event => clearDropTarget(event, subjectDragItem)}
                onDrop={(event) => finishArchiveDrop(event, subjectDragItem, activeClass.subjects)}
                onDragEnd={endArchiveDrag}
                onContextMenu={(event) => openContextMenuFromPointer(event, { kind: "subject", lessonClass: activeClass, subject })}
                onKeyDown={(event) => openContextMenuFromKeyboard(event, { kind: "subject", lessonClass: activeClass, subject })}
              >
                <span className={`archive-folder-icon folder-tone-${folderToneForId(subject.id)}`}>
                  <Folder className="archive-folder-closed" aria-hidden="true" strokeWidth={1.8}/>
                  <FolderOpen className="archive-folder-open" aria-hidden="true" strokeWidth={1.8}/>
                </span>
                {renamingFolder?.kind === "subject" && renamingFolder.id === subject.id ? (
                  <InlineFolderTitle
                    kind="subject"
                    initialValue={subject.label}
                    onCancel={() => setRenamingFolder(null)}
                    onSubmit={(label) => {
                      onSubjectRename(subject, activeClass.id, label);
                      setRenamingFolder(null);
                    }}
                  />
                ) : (
                  <>
                    <span className="archive-branch-label">{subject.label}</span>
                    <button
                      className="archive-add-button"
                      type="button"
                      aria-label={t("Neue Reihe in {0}", subject.label)}
                      title={t("Neue Reihe")}
                      onClick={(event) => beginCreate(event, { kind: "series", classId: activeClass.id, subjectId: subject.id })}
                    >
                      <Plus aria-hidden="true" strokeWidth={1.9}/>
                    </button>
                  </>
                )}
              </summary>
              <div className="archive-branch-content">
                {createTarget?.kind === "series" && createTarget.subjectId === subject.id && (
                  <InlineArchiveCreate
                    kind="series"
                    onCancel={() => setCreateTarget(null)}
                    onSubmit={(label) => {
                      onSeriesCreate(createTarget, label);
                      setCreateTarget(null);
                    }}
                  />
                )}
                {subject.series.map((series) => {
                  const seriesDragItem: ArchiveDragItem = { level: "series", id: series.id, parentId: subject.id };
                  const seriesDragState = archiveDragState(seriesDragItem, draggedItem, dropTarget);
                  return (
                    <details className="archive-branch archive-series" data-import-series={series.id} key={series.id} open>
                      <summary
                        className={`archive-sortable${seriesDragState.dragging ? " is-archive-dragging" : ""}${isClipboardSource("series", series.id) ? " is-copy-source" : ""}`}
                        draggable={!archiveEditing}
                        data-series-id={series.id}
                        data-drop-position={seriesDragState.dropPosition}
                        onDragStart={(event) => beginArchiveDrag(event, seriesDragItem)}
                        onDragEnter={(event) => updateArchiveDropTarget(event, seriesDragItem)}
                        onDragOver={(event) => updateArchiveDropTarget(event, seriesDragItem)}
                        onDragLeave={event => clearDropTarget(event, seriesDragItem)}
                        onDrop={(event) => finishArchiveDrop(event, seriesDragItem, subject.series)}
                        onDragEnd={endArchiveDrag}
                        onContextMenu={(event) => openContextMenuFromPointer(event, {
                          kind: "series",
                          lessonClass: activeClass,
                          subject,
                          series,
                        })}
                        onKeyDown={(event) => openContextMenuFromKeyboard(event, {
                          kind: "series",
                          lessonClass: activeClass,
                          subject,
                          series,
                        })}
                      >
                        <span className={`archive-folder-icon folder-tone-${folderToneForId(series.id)}`}>
                          <Folder className="archive-folder-closed" aria-hidden="true" strokeWidth={1.8}/>
                          <FolderOpen className="archive-folder-open" aria-hidden="true" strokeWidth={1.8}/>
                        </span>
                        {renamingFolder?.kind === "series" && renamingFolder.id === series.id ? (
                          <InlineFolderTitle
                            kind="series"
                            initialValue={series.label}
                            onCancel={() => setRenamingFolder(null)}
                            onSubmit={(label) => {
                              onSeriesRename(series, activeClass.id, subject.id, label);
                              setRenamingFolder(null);
                            }}
                          />
                        ) : (
                          <>
                            <span className="archive-branch-label">{series.label}</span>
                            <button
                              className="archive-add-button"
                              type="button"
                              aria-label={t("Neuer Unterricht in {0}", series.label)}
                              title={t("Neuer Unterricht")}
                              onClick={(event) => beginCreate(event, {
                                kind: "lesson",
                                classId: activeClass.id,
                                subjectId: subject.id,
                                seriesId: series.id,
                              })}
                            >
                              <Plus aria-hidden="true" strokeWidth={1.9}/>
                            </button>
                          </>
                        )}
                      </summary>
                      <div className="lesson-list">
                        {createTarget?.kind === "lesson" && createTarget.seriesId === series.id && (
                          <InlineLessonTitle
                            scheduledFor={nextPlanningDate()}
                            onCancel={() => setCreateTarget(null)}
                            onSubmit={(title) => {
                              onLessonCreate(createTarget, title);
                              setCreateTarget(null);
                            }}
                          />
                        )}
                        <LessonRows series={series} windowed={windowed}
                          menuLessonId={contextMenu?.kind === "lesson" ? contextMenu.lesson.id : undefined}
                          activeLessonId={activeLessonId} archiveEditing={archiveEditing}
                          activities={activities}
                          renamingLessonId={renamingLessonId} markedIds={selection.ids} copiedIds={copiedLessonIds}
                          draggedItem={draggedItem} dropTarget={dropTarget} actions={lessonActions}/>
                      </div>
                    </details>
                  );
                })}
              </div>
            </details>
          );
        })}
        {createTarget?.kind === "subject" ? (
          <InlineArchiveCreate
            kind="subject"
            onCancel={() => setCreateTarget(null)}
            onSubmit={(label) => {
              onSubjectCreate(createTarget, label);
              setCreateTarget(null);
            }}
          />
        ) : (
          <button
            className="archive-subject-create"
            type="button"
            aria-label={t("Fach in {0} anlegen", activeClass.label)}
            onClick={(event) => beginCreate(event, { kind: "subject", classId: activeClass.id })}
          >
            <Plus aria-hidden="true" strokeWidth={1.9}/>
            <span>{t("Fach anlegen")}</span>
          </button>
        )}
      </ArchiveTree>
      <div className="archive-footer">
        {trashOpen && (
          <div className="archive-trash-list" id="archive-trash-list">
            {!trashItems.length && <span>{t("Der Papierkorb ist leer.")}</span>}
            {[...trashItems].reverse().map((item) => (
              <div className="archive-trash-item" key={`${item.kind}-${item.id}`}>
                <span className="archive-trash-copy">
                  <span>{item.label}</span>
                  <small>{item.kind === "class" ? t("Klasse / Kurs") : item.kind === "subject" ? t("Fach") : item.kind === "series" ? t("Reihe") : t("Unterricht")}</small>
                </span>
                <button
                  type="button"
                  aria-label={t("{0} wiederherstellen", item.label)}
                  title={t("Wiederherstellen")}
                  onClick={() => onTrashRestore(item)}
                >
                  <RotateCcw aria-hidden="true" strokeWidth={1.8}/>
                </button>
              </div>
            ))}
          </div>
        )}
        {classesEditable && <button className="archive-import" type="button" onClick={()=>chooseLessonFile()}>
          <Upload aria-hidden="true" strokeWidth={1.8}/>
          <span className="import-default-label">{t("Stunde importieren")}</span>
          <span className="import-drop-label">{t("Hier ablegen")}</span>
        </button>}
        <button type="button" className="archive-trash" aria-expanded={trashOpen}
          aria-controls={trashOpen ? "archive-trash-list" : undefined} onClick={()=>setTrashOpen(!trashOpen)}>
          <Trash2 aria-hidden="true" strokeWidth={1.8}/>
          {t("Papierkorb")}
          {trashItems.length>0 && <span>{trashItems.length}</span>}
        </button>
      </div>
    </ArchivePanel>
    {contextMenu && (
      <div
        ref={menuRef}
        className="archive-context-menu"
        onKeyDown={event=>{
          if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==="a"&&contextMenu.kind==="lesson"){
            event.preventDefault();event.stopPropagation();selection.markClass();anchor?.trigger.focus({preventScroll:true});setAnchor(null);
          }else navigateMenu(event);
        }}
        onBlur={event => {
          if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setAnchor(null);
        }}
        role="menu"
        aria-label={t("Aktionen für {0}", contextLabel(contextMenu))}
      >
        {batch && <strong className="archive-selection-count">{t("{0} Stunden ausgewählt", batch.length)}</strong>}
        {contextCanPaste && (
          <button
            type="button"
            role="menuitem"
            disabled={isPasting}
            onClick={() => void pasteContextItem(contextMenu)}
          >
            <ClipboardPaste aria-hidden="true" strokeWidth={1.8}/>
            <span>{t("Hier einfügen")}</span>
          </button>
        )}
        {contextCopyItem && (
          <button
            type="button"
            role="menuitem"
            disabled={isPasting}
            onClick={() => {
              if (contextIsClipboardSource) {
                setClipboardItem(null);
                setCopyModeError(null);
                dismissMenu();
                return;
              }
              copyContextItem(contextMenu);
            }}
          >
            {contextIsClipboardSource
              ? <X aria-hidden="true" strokeWidth={1.8}/>
              : <Copy aria-hidden="true" strokeWidth={1.8}/>
            }
            <span>{contextIsClipboardSource ? t("Kopieren beenden") : t("Kopieren")}</span>
          </button>
        )}
        {!batch && contextCopyItem && contextDuplicatePlacement && (
          <button
            type="button"
            role="menuitem"
            disabled={isPasting}
            onClick={() => void duplicateContextItem(contextMenu)}
          >
            <CopyPlus aria-hidden="true" strokeWidth={1.8}/>
            <span>{t("Duplizieren")}</span>
          </button>
        )}
        {classesEditable && contextMenu.kind === "lesson" && (
          <button type="button" role="menuitem" disabled={isPasting} onClick={()=>{
            dismissMenu();
            onTransfer({kind:"export",id:contextMenu.lesson.id,ids:batch?.map(lesson => lesson.id),titles:batch?.map(lesson => lesson.title)});
          }}>
            <Download aria-hidden="true" strokeWidth={1.8}/>
            <span>{batch ? t("Stunden exportieren …") : t("Stunde exportieren …")}</span>
          </button>
        )}
        {classesEditable && contextMenu.kind === "series" && (
          <button type="button" role="menuitem" disabled={isPasting} onClick={()=>{
            setAnchor(null);
            chooseLessonFile(contextMenu.series.id);
          }}>
            <Upload aria-hidden="true" strokeWidth={1.8}/>
            <span>{t("Stunde importieren …")}</span>
          </button>
        )}
        {contextMenu.kind !== "class" && (
          <>
            <span className="archive-context-menu-divider" role="separator"/>
            {!batch && <button
              type="button"
              role="menuitem"
              onClick={() => {
                if (contextMenu.kind === "lesson") setRenamingLessonId(contextMenu.lesson.id);
                else setRenamingFolder({ kind: contextMenu.kind, id: contextMenu.kind === "subject" ? contextMenu.subject.id : contextMenu.series.id });
                setAnchor(null);
              }}
            >
              <Pencil aria-hidden="true" strokeWidth={1.8}/>
              <span>{t("Umbenennen")}</span>
            </button>}
            <button
              className="is-destructive"
              disabled={Boolean(trashReason)}
              title={trashReason ? t(trashReason) : undefined}
              type="button"
              role="menuitem"
              onClick={() => {
                const target = contextMenu;
                setAnchor(null);
                onArchiveItemTrash(target);
              }}
            >
              <Trash2 aria-hidden="true" strokeWidth={1.8}/>
              <span>{t("Löschen")}</span>
            </button>
          </>
        )}
      </div>
    )}
    </>
  );
});
