import {chatMaterialDragMime, type ChatMaterialOffer} from './chat-material-transfer';
import {audioPlayerHeight, audioPlayerWidth} from './canvas/audio-embed';
import {videoPlayerHeight, videoPlayerWidth} from './canvas/video-embed';
import {displaySize} from './canvas/material-elements';
import {LessonChatPanel, lessonChatWidth} from './LessonChatPanel';
import {AgentRightsDialog} from './AgentRightsDialog';
import {LessonChatSettings} from './LessonChatSettings';
import {chatAction, lessonChatMode, lessonChatSettingsReturn, useLessonChat, type ChatReference, type LessonChat} from './lesson-chat-client';
import { useLessonCatalog } from "./useLessonCatalog";
import { readBrowserCache, writeBrowserCache } from "./browser-cache.ts";
import { NativeUiLanguage } from "./NativeUiLanguage";
import { LanguageSettings } from "./LanguageSettings";
import { t, useUiLocale } from "./i18n";
import { DistributionSettings } from "./DistributionSettings";
import { ArchiveNavigation, type ArchiveCreateTarget, type ArchiveDuplicatePlacement } from "./ArchiveNavigation";
import { formatLessonDate, nextPlanningDate } from "./lesson-labels";
import { useTeachingAgent } from "./teaching-agent-client";
import { teachingCatalog } from "../teaching-agent-protocol.mjs";
import {AgentActivityDock,useAgentActivity} from './agent-activity';
import {hasArchivedMaterial} from './agent-work';
import { useCanvasAgent } from "./canvas-agent-client";
import { isTauri } from "@tauri-apps/api/core";
import { DesktopPersistenceGuard } from "./DesktopPersistenceGuard";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { ToolbarTooltip } from "./ToolbarTooltip";
import { ShortcutHelp } from "./ShortcutHelp";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent as ReactClipboardEvent, type CSSProperties, type DragEvent as ReactDragEvent, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import {
  AlertTriangle,
  Blend,
  CalendarDays,
  Check,
  Circle,
  CircleCheck,
  ChevronDown,
  CloudOff,
  Diamond,
  Download,
  FilePlus2,
  Focus,
  GripVertical,
  Link2,
  LoaderCircle,
  Maximize,
  Minus,
  Moon,
  NotebookPen,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Redo2,
  RectangleHorizontal,
  Settings,
  Timer,
  Square,
  SquareSlash,
  Sun,
  Undo2,
  X,
  type LucideIcon,
} from "lucide-react";
import { maxToolbarZoomPercent, minToolbarZoomPercent } from "./canvas/canvas-zoom";
import { CanvasSurface } from "./canvas/CanvasSurface";
import { ToolInkOptions, markerColors, penColors, type ToolColor, type ToolColorId, type ToolColorAnchor } from "./ToolInkOptions";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { LiveCanvasControls, LiveClipTool, useLiveCanvas } from "./live/LiveCanvasControls";
import { useLaserTool, LaserToolButton } from "./live/LaserTool";
import { useHostPointer } from "./live/useHostPointer";
import {
  clearCanvasFiles, clearCanvasSnapshot, copyCanvasLessonState,
  discardStagedLessonMaterialCopy, stageLessonMaterialCopy, type CopiedMaterialReference,
} from "./canvas/canvas-persistence";
import type { BasicShape, CanvasImageAsset, CanvasPort, CanvasViewportPoint, CanvasTool, CanvasToolContext, ShapeFillMode } from "./canvas/canvas-port";
import {
  defaultToolStrokeSizeId,
  toolStrokeWidth,
  type InkTool,
  type ToolStrokeSizeId,
} from "./canvas/tool-stroke-widths";
import { emptyCanvasMaterialUsage, type CanvasMaterialUsage } from "./canvas/material-usage";
import { shapeColorOptions, type ShapeColorId, type ShapeColorOption } from "./canvas/shape-colors";
import { hasCanvasClipboardData, imageFilesFromClipboard, webLinkFromClipboard, youtubeLinkFromClipboard } from "./clipboard-import";
import { internalSceneForPastedImage } from "./canvas/internal-image-clipboard";
import { archiveImagePaste, readImageClipboardScene } from "./canvas/archive-image-paste";
import { LessonMaterialPanel } from "./LessonMaterialPanel";
import { useMaterialPosition } from "./useMaterialPosition";
import { MobileCaptureControls, useMobileCapture } from "./MobileCaptureControls";
import { CourseStudentsEditor, StudentNotes, type NotesAnchor } from "./StudentNotes";
import { flushNotes, notesStatus, subscribeNotes } from "./student-notes";
import { DesktopUpdateMenu, useDesktopUpdate } from "./DesktopUpdateMenu";
import {
  buildLessonClasses,
  copyArchiveItem,
  defaultLesson,
  findLesson,
  findVisibleLesson,
  moveArchiveItemToTrash,
  archiveTrashDecision,
  type ArchiveMutableTarget,
  reorderSiblingIds,
  restoreArchiveItem,
  withCatalogOrder,
  type ArchiveClipboardItem,
  type ArchivePasteTarget,
  type ArchiveTrashItem,
  type CatalogOrderLevel,
  type LessonClass,
  type LessonSeries,
  type LessonSubject,
  type LocalLessonCatalog,
  type TestLesson,
} from "./lesson-catalog";
import {
  loadFileArchiveProfile,
  saveFileArchiveClass,
  subscribeArchiveFileState,
  flushArchiveWrites,
  hasCanvasRevisionConflict,
  type ArchiveFileState,
} from "./archive-file-persistence";
import {
  loadMaterialRemovals,
  loadLessonMaterials,
  removeLessonMaterial,
  lessonMaterialDisplayName,
  lessonMaterialDragMime,
  lessonMaterialToFile,
  parseLessonMaterialDragPayload,
  saveLessonMaterialLink,
  uploadLessonMaterial,
  lessonMaterialIdentities,
  type MaterialDeletionRequest,
  type LessonMaterial,
} from "./lesson-materials";
import { materialFilesToCanvasImages } from "./material-import";
import { isDocxFileName, wordDocumentImportHint } from "../material-upload.mjs";
import { nearestDock, type ToolbarPosition } from "./toolbar-docking";
import { toolbarOverflowState, toolbarScrollDistance, type ToolbarOverflowState } from "./toolbar-overflow";
import { desktopClipShortcutDecision, desktopFullscreenShortcutDecision, desktopSelectionRotationShortcutDecision, desktopToolbarShortcutDecision, desktopToolShortcutDecision, desktopToolShortcuts } from "./tool-shortcuts";
import { planWorkspaceChromeLayout, type WorkspaceChromeLayout } from "./workspace-chrome-layout";
import { ColoredPencilIcon } from "./icons/ColoredPencilIcon";
import {
  FluentHighlighterIcon,
  FluentShapeIcon,
  FluentToolbarIcon,
  type FluentToolbarIconName,
} from "./icons/FluentToolbarIcon";
import type { TimerRuntime } from "./widgets/timer";
import { embeddedApps } from "./embedded-apps";
import {
  canvasBackgrounds,
  isTheme,
  readThemeVariants,
  themeVariantOptions,
  themeVariantStorageKey,
  type Theme,
  type ThemeVariant,
  type ThemeVariants,
} from "./theme-preferences";

type ToolId = CanvasTool;
type DragPoint = { startX: number; startY: number; pointerId: number; dock: ToolbarPosition };
type InsertMenuAnchor = { x: number; y: number };
type ShapeToolAppearance = { color: string; fillMode: ShapeFillMode; shape: BasicShape };
type PendingCanvasLink = {
  anchor: { x: number; y: number };
  label: string;
  point: { clientX: number; clientY: number };
  url: string;
};

type IconName =
  | "undo"
  | "redo"
  | "material"
  | "fit"
  | "fullscreen"
  | BasicShape
  | "sun"
  | "moon"
  | "archiveOpen"
  | "archiveClose"
  | "calendar"
  | "settings";

type ArchiveSaveFeedback = Exclude<ArchiveFileState, "saved"> | "recovered";

const tools: Array<{ id: ToolId; label: string }> = [
  { id: "hand", label: "Hand" },
  { id: "selection", label: "Auswahl" },
  { id: "pen", label: "Stift" },
  { id: "marker", label: "Marker" },
  { id: "eraser", label: "Radierer" },
  { id: "text", label: "Text" },
  { id: "shape", label: "Form" },
];

function isToolShortcutTextTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(target.closest("input, textarea, select, [contenteditable='true'], dialog[open], .student-notes-popup"));
}

const icons: Record<IconName, LucideIcon> = {
  undo: Undo2,
  redo: Redo2,
  material: FilePlus2,
  fit: Focus,
  fullscreen: Maximize,
  rectangle: RectangleHorizontal,
  ellipse: Circle,
  diamond: Diamond,
  sun: Sun,
  moon: Moon,
  archiveOpen: PanelLeftOpen,
  archiveClose: PanelLeftClose,
  calendar: CalendarDays,
  settings: Settings,
};

const validToolbar = (value: string | null): value is ToolbarPosition => value === "top" || value === "right" || value === "bottom" || value === "left";

function initialTheme(): Theme {
  const queryValue = new URLSearchParams(window.location.search).get("theme");
  if (isTheme(queryValue)) return queryValue;

  const storedValue = readBrowserCache("surface-lab-theme");
  if (isTheme(storedValue)) return storedValue;

  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function initialToolbar(): ToolbarPosition {
  const queryValue = new URLSearchParams(window.location.search).get("toolbar");
  if (validToolbar(queryValue)) return queryValue;

  const storedValue = readBrowserCache("surface-lab-toolbar");
  return validToolbar(storedValue) ? storedValue : "bottom";
}

const activeLessonStorageKey = "surface-lab-active-lesson";
const archiveStateStorageKey = "surface-lab-archive-state";
const archiveSaveFeedbackCopy: Record<ArchiveSaveFeedback, string> = {
  checking: "Archiv wird geprüft …",
  saving: "Wird gespeichert …",
  "browser-only": "Nur im Browser gespeichert",
  error: "Änderungen nicht gespeichert",
  recovered: "Wieder gespeichert",
};

const archiveSaveFeedbackIcon: Record<ArchiveSaveFeedback, LucideIcon> = {
  checking: LoaderCircle,
  saving: LoaderCircle,
  "browser-only": CloudOff,
  error: AlertTriangle,
  recovered: CircleCheck,
};

function initialActiveLesson(classes: LessonClass[]) {
  const storedId = readBrowserCache(activeLessonStorageKey);
  return storedId ? findLesson(storedId, classes) : defaultLesson;
}

function initialArchiveOpen() {
  return readBrowserCache(archiveStateStorageKey) !== "closed";
}

function Icon({ name }: { name: IconName }) {
  const LucideIcon = icons[name];
  return <LucideIcon aria-hidden="true" strokeWidth={1.8} />;
}

function ToolInkIcon({ name }: { name: InkTool }) {
  if (name === "pen") {
    return (
      <span className="tool-ink-icon is-pen" aria-hidden="true">
        <ColoredPencilIcon/>
      </span>
    );
  }

  return (
    <span className={`tool-ink-icon is-${name}`} aria-hidden="true">
      <FluentHighlighterIcon/>
    </span>
  );
}

function ShapeToolIcon({ color, fillMode, shape }: ShapeToolAppearance) {
  return <FluentShapeIcon color={color} fillMode={fillMode} shape={shape}/>;
}

function ToolbarToolIcon({ id }: { id: Exclude<ToolId, InkTool | "shape"> }) {
  return <FluentToolbarIcon name={id}/>;
}

function ToolButton({ id, label, active, color, optionsOpen, shapeAppearance, onSelect }: { id: ToolId; label: string; active: boolean; color?: string; optionsOpen?: boolean; shapeAppearance?: ShapeToolAppearance; onSelect: (id: ToolId, trigger: HTMLButtonElement) => void }) {
  useUiLocale();
  const style = color ? { "--tool-color": color } as CSSProperties : undefined;
  const shortcut = desktopToolShortcuts[id];
  return (
    <button
      className={`tool-button${color ? " has-tool-color" : ""}`}
      type="button"
      aria-expanded={color ? optionsOpen : undefined}
      aria-haspopup={color ? "dialog" : undefined}
      aria-keyshortcuts={shortcut?.aria}
      aria-label={t(label)}
      aria-pressed={active}
      data-color-tool={color ? id : undefined}
      data-tool-color={color === "#111111" ? "black" : undefined}
      style={style}
      data-shortcut={shortcut?.mode === "temporary" ? t("Leertaste halten") : shortcut?.display}
      onClick={(event) => onSelect(id, event.currentTarget)}
    >
      {color && (id === "pen" || id === "marker")
        ? <ToolInkIcon name={id}/>
        : shapeAppearance
          ? <ShapeToolIcon {...shapeAppearance}/>
          : <ToolbarToolIcon id={id as Exclude<ToolId, InkTool | "shape">}/>
      }
    </button>
  );
}

function ActionButton({ icon, fluentIcon, label, shortcut, disabled = false, expanded, onClick }: { icon: IconName; fluentIcon?: FluentToolbarIconName; label: string; shortcut?: { aria: string; display: string }; disabled?: boolean; expanded?: boolean; onClick?: () => void }) {
  useUiLocale();
  return (
    <button data-chat-archive={fluentIcon === 'material' || undefined} className="action-button icon-only" type="button" aria-expanded={expanded} aria-keyshortcuts={shortcut?.aria} aria-label={t(label)} data-shortcut={shortcut?.display} title={icon === "fullscreen" ? `${t(label)} (${shortcut?.display})` : undefined} disabled={disabled} onClick={onClick}>
      {fluentIcon ? <FluentToolbarIcon name={fluentIcon}/> : <Icon name={icon}/>} 
    </button>
  );
}

function SettingsMenu({ onTheme, onThemeVariant, theme, themeVariant, presenting, lessonChat, onAgentRights }: {
  lessonChat: LessonChat;
  onAgentRights(trigger: HTMLButtonElement): void;
  presenting: boolean;
  onTheme(theme: Theme): void;
  onThemeVariant(variant: ThemeVariant): void;
  theme: Theme;
  themeVariant: ThemeVariant;
}) {
  useUiLocale();
  const [open, setOpen] = useState(lessonChatSettingsReturn);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const update = useDesktopUpdate(presenting);
  const availableUpdate = update.updatesEnabled ? update.overview.availableVersion : null;
  useEffect(() => { if (update.open) setOpen(false); }, [update.open]);

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)
        && !document.querySelector(".agent-rights-dialog[open]")) setOpen(false);
    };
    const closeWithEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape" && !rootRef.current?.querySelector("dialog[open]")
        && !document.querySelector(".agent-rights-dialog[open]")) setOpen(false);
    };
    window.addEventListener("pointerdown", closeOutside, true);
    window.addEventListener("keydown", closeWithEscape, true);
    return () => {
      window.removeEventListener("pointerdown", closeOutside, true);
      window.removeEventListener("keydown", closeWithEscape, true);
    };
  }, [open]);

  return (
    <div className="settings-menu" ref={rootRef}>
      <button
        ref={triggerRef}
        className="action-button icon-only settings-trigger"
        type="button"
        aria-expanded={open}
        aria-haspopup="true"
        aria-label={t("Einstellungen")}
        title={availableUpdate ? `${t("Einstellungen")} · ${t("Update {0} verfügbar", availableUpdate)}` : t("Einstellungen")}
        aria-description={availableUpdate ? t("Update {0} verfügbar", availableUpdate) : undefined}
        onClick={() => { update.close(); setOpen((current) => !current); }}
      >
        <Icon name="settings" />
        {availableUpdate && <span className="settings-update-dot" aria-hidden="true"/>}
      </button>
      {open && (
        <div className="settings-popover" role="group" aria-label={t("Einstellungen")}>
          <section className="settings-section" aria-labelledby="settings-appearance-title">
            <h2 id="settings-appearance-title">{t("Darstellung")}</h2>
            <ThemeSwitch theme={theme} onTheme={onTheme}/>
            <label className="settings-select-row settings-theme-variant">
              <span>{t("Design")}</span>
              <span className="settings-select-control">
                <select
                  aria-label={t(theme === "light" ? "Helles Design" : "Dunkles Design")}
                  value={themeVariant}
                  onChange={(event) => onThemeVariant(event.target.value as ThemeVariant)}
                >
                  {themeVariantOptions[theme].map((option) => (
                    <option key={option.value} value={option.value}>{t(option.label)}</option>
                  ))}
                </select>
                <ChevronDown aria-hidden="true"/>
              </span>
            </label>
            <LanguageSettings/>
          </section>
          <section className="settings-section" aria-labelledby="settings-assistant-title">
            <h2 id="settings-assistant-title">{t("Unterrichtsassistent")}</h2>
            <LessonChatSettings chat={lessonChat} onAgentRights={onAgentRights}/>
            <DistributionSettings showUnavailable={Boolean(lessonChatMode && lessonChatMode !== 'personal')}/>
          </section>
          <div className="settings-section">
            <ShortcutHelp/>
            <button className="settings-option settings-version" type="button" aria-haspopup="dialog"
              onClick={() => { setOpen(false); update.show(); }}>
              <span>{t(update.updatesEnabled ? "Version und Updates" : "Version")}</span>
              {availableUpdate && <Download size={18} aria-hidden="true"/>}
            </button>
          </div>
        </div>
      )}
      <DesktopUpdateMenu update={update} returnFocusRef={triggerRef}/>
    </div>
  );
}

function ShapeOptions({ activeShape, color, fillMode, onColorSelect, onFillSelect, onSelect }: {
  activeShape: BasicShape;
  color: ShapeColorId;
  fillMode: ShapeFillMode;
  onColorSelect: (color: ShapeColorOption) => void;
  onFillSelect: (fillMode: ShapeFillMode) => void;
  onSelect: (shape: BasicShape) => void;
}) {
  useUiLocale();
  const shapes: Array<{ id: BasicShape; label: string }> = [
    { id: "rectangle", label: t("Rechteck") },
    { id: "ellipse", label: t("Ellipse") },
    { id: "diamond", label: t("Raute") },
  ];

  return (
    <div className="shape-options" role="group" aria-label={t("Grundformen")}>
      {shapes.map((shape) => (
        <button
          className="shape-option"
          type="button"
          key={shape.id}
          aria-label={t(shape.label)}
          aria-pressed={activeShape === shape.id}
          title={t(shape.label)}
          onClick={() => onSelect(shape.id)}
        >
          <Icon name={shape.id}/>
        </button>
      ))}
      <span className="shape-options-divider" aria-hidden="true"/>
      <button
        className="shape-option"
        type="button"
        aria-label={t("Form ohne Füllung")}
        aria-pressed={fillMode === "empty"}
        title={t("Ohne Füllung")}
        onClick={() => onFillSelect("empty")}
      >
        <SquareSlash aria-hidden="true" strokeWidth={1.9}/>
      </button>
      <button
        className="shape-option is-translucent"
        type="button"
        aria-label={t("Form transparent gefüllt")}
        aria-pressed={fillMode === "translucent"}
        title={t("Transparent")}
        onClick={() => onFillSelect("translucent")}
      >
        <Blend aria-hidden="true" strokeWidth={1.9}/>
      </button>
      <button
        className="shape-option is-solid"
        type="button"
        aria-label={t("Form deckend gefüllt")}
        aria-pressed={fillMode === "solid"}
        title={t("Deckend")}
        onClick={() => onFillSelect("solid")}
      >
        <Square aria-hidden="true" strokeWidth={1.9}/>
      </button>
      <span className="shape-options-divider" aria-hidden="true"/>
      <div className="shape-color-options" role="radiogroup" aria-label={t("Formfarbe")}>
        {shapeColorOptions.map((option) => (
          <button
            className="tool-color-option"
            type="button"
            key={option.id}
            role="radio"
            aria-label={t("Formfarbe: {0}", t(option.label))}
            aria-checked={color === option.id}
            title={t(option.label)}
            style={{ "--swatch-color": option.value } as CSSProperties}
            onClick={() => onColorSelect(option)}
          >
            {color === option.id && <Check aria-hidden="true" strokeWidth={2.6}/>} 
          </button>
        ))}
      </div>
    </div>
  );
}

function ThemeSwitch({ theme, onTheme }: { theme: Theme; onTheme: (theme: Theme) => void }) {
  useUiLocale();
  const isDark = theme === "dark";
  const switchLabel = isDark ? t("Helles Design aktivieren") : t("Dunkles Design aktivieren");

  return (
    <button
      className="settings-option theme-switch"
      type="button"
      role="switch"
      aria-checked={isDark}
      aria-label={t(switchLabel)}
      title={t(switchLabel)}
      onClick={() => onTheme(isDark ? "light" : "dark")}
    >
      <span>{t("Hell / Dunkel")}</span>
      <span className="theme-switch-control" aria-hidden="true">
        <span className="theme-switch-icon theme-switch-sun"><Icon name="sun"/></span>
        <span className="theme-switch-icon theme-switch-moon"><Icon name="moon"/></span>
        <span className="theme-switch-thumb"/>
      </span>
    </button>
  );
}

type LessonSwitchOptions = { agentGuard?: () => void; pendingTrash?: ArchiveTrashItem };

type FilePlacement = { controller: AbortController; finished: Promise<boolean> };
type LessonSwitchFiles = { placement: FilePlacement | null };

async function waitForFilePlacement(placement: FilePlacement) {
  const timeout = window.setTimeout(() => placement.controller.abort(new Error(
    t("Der Dateiimport dauert zu lange. Bitte den Materialbestand prüfen und den Stundenwechsel erneut versuchen."),
  )), 120_000);
  try { return await placement.finished; }
  finally { window.clearTimeout(timeout); }
}

export function App() {
  useUiLocale();
  // Remember the requested lesson until file-defined classes have loaded.
  const initialStoredLessonId = useRef(readBrowserCache(activeLessonStorageKey));
  const {
    localLessonCatalog, getCurrentCatalog, archiveClassDefinitions, browserStartClasses, setArchiveClassDefinitions,
    catalogSaveFailed, persistLessonCatalog, adoptArchiveProfile, restoreInitialProfile, hasPendingCatalogWrite,
  } = useLessonCatalog();
  const lessonClasses = useMemo(
    () => buildLessonClasses(localLessonCatalog, archiveClassDefinitions ?? browserStartClasses),
    [archiveClassDefinitions, browserStartClasses, localLessonCatalog],
  );
  const [activeLesson, setActiveLesson] = useState(() => initialActiveLesson(lessonClasses));
  const lessonTitle = useMemo(
    () => findVisibleLesson(activeLesson.id, lessonClasses)?.title ?? activeLesson.title,
    [activeLesson, lessonClasses],
  );
  const [activeClassId, setActiveClassId] = useState(activeLesson.classId);
  const [archiveOpen, setArchiveOpen] = useState(initialArchiveOpen);
  const archiveToggleButtonRef = useRef<HTMLButtonElement>(null);
  const [theme, setTheme] = useState<Theme>(initialTheme);
  const [themeVariants, setThemeVariants] = useState<ThemeVariants>(() => (
    readThemeVariants(readBrowserCache(themeVariantStorageKey))
  ));
  const [toolbar, setToolbar] = useState<ToolbarPosition>(initialToolbar);
  const [toolbarVisible, setToolbarVisible] = useState(true);
  const [dragPoint, setDragPoint] = useState<DragPoint | null>(null);
  const dragPointRef = useRef<DragPoint | null>(null);

  const toggleArchive = () => setArchiveOpen((isOpen) => !isOpen);
  const [activeTool, setActiveTool] = useState<ToolId>("hand");
  const [temporaryHandActive, setTemporaryHandActive] = useState(false);
  const [activeShape, setActiveShape] = useState<BasicShape>("rectangle");
  const [shapeFill, setShapeFill] = useState<ShapeFillMode>("empty");
  const [shapeColorId, setShapeColorId] = useState<ShapeColorId>("blue");
  const [penColorId, setPenColorId] = useState<ToolColorId>("neutral");
  const [markerColorId, setMarkerColorId] = useState<ToolColorId>("yellow");
  const [penStrokeSizeId, setPenStrokeSizeId] = useState<ToolStrokeSizeId>(defaultToolStrokeSizeId);
  const [markerStrokeSizeId, setMarkerStrokeSizeId] = useState<ToolStrokeSizeId>(defaultToolStrokeSizeId);
  const [openColorTool, setOpenColorTool] = useState<InkTool | null>(null);
  const [toolColorAnchor, setToolColorAnchor] = useState<ToolColorAnchor | null>(null);
  const [canvasPort, setCanvasPort] = useState<CanvasPort | null>(null);
  const activity=useAgentActivity();
  const agentStatus = activity.featured;
  const agentTarget = agentStatus && lessonClasses
    .flatMap(group => group.subjects.flatMap(subject => subject.series.flatMap(series => series.lessons)))
    .find(lesson => lesson.id === agentStatus.lessonId);
  useCanvasAgent(canvasPort, activeLesson.id, lessonTitle,activity.show);
  const [liveApi, setLiveApi] = useState<ExcalidrawImperativeAPI | null>(null);
  const liveCanvas = useLiveCanvas(liveApi, activeLesson.id);
  const onTimerRuntimeReady = useCallback((runtime: TimerRuntime | null) => liveCanvas.room.attachTimers(runtime), [liveCanvas.room]);
  const [zoomPercent, setZoomPercent] = useState(100);
  const [isImportingMaterial, setIsImportingMaterial] = useState(false);
  const [isMaterialDragActive, setIsMaterialDragActive] = useState(false);
  const [deletionRequest, setDeletionRequest] = useState<MaterialDeletionRequest>();
  useEffect(() => { setDeletionRequest(undefined); }, [activeLesson.id]);
  const [materialPanelOpen, setMaterialPanelOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatWorkspace, setChatWorkspace] = useState(false);
  const [chatWidth, setChatWidth] = useState(lessonChatWidth.default);
  const [chatReference, setChatReference] = useState<{reference: ChatReference; resolve(): void; reject(error: Error): void}>();
  const [requestedMaterial, setRequestedMaterial] = useState<{lessonId: string; path: string}>();
  const [agentRightsTrigger, setAgentRightsTrigger] = useState<HTMLButtonElement>();
  const chatViewLessonId = canvasPort?.initialScene.ready && findVisibleLesson(activeLesson.id, lessonClasses)
    ? activeLesson.id : undefined;
  const lessonChat = useLessonChat(activeLesson.id, chatViewLessonId);
  const chatWorkspaceVisible = lessonChat.enabled && chatWorkspace;
  useEffect(() => {
    if (!lessonChat.enabled) setChatWorkspace(false);
  }, [lessonChat.enabled]);
  const [notesAnchor, setNotesAnchor] = useState<NotesAnchor | null>(null);
  const [studentsEditor, setStudentsEditor] = useState<{ classId: string; anchor: NotesAnchor } | null>(null);
  const [privateNotesStatus, setPrivateNotesStatus] = useState(notesStatus);
  useEffect(() => subscribeNotes(() => setPrivateNotesStatus(notesStatus())), []);
  useEffect(() => { setNotesAnchor(null); setStudentsEditor(null); }, [activeLesson.id]);
  const [insertMenu, setInsertMenu] = useState<"apps" | "widgets" | null>(null);
  const [insertMenuAnchor, setInsertMenuAnchor] = useState<InsertMenuAnchor | null>(null);
  const [compactDock, setCompactDock] = useState(false);
  const [toolbarOverflow, setToolbarOverflow] = useState<ToolbarOverflowState>({ backward: false, forward: false });
  const [materialPanelPresent, setMaterialPanelPresent] = useState(false);
  const [materialRefreshRevision, setMaterialRefreshRevision] = useState(0);
  const mobileCapture = useMobileCapture();
  const [mobileCaptureOpen, setMobileCaptureOpen] = useState(false);
  useEffect(() => {
    if (mobileCapture.state.revision > 0 && mobileCapture.state.lastReceivedLessonId === activeLesson.id) {
      setMaterialRefreshRevision(revision => revision + 1);
    }
  }, [mobileCapture.state.revision, mobileCapture.state.lastReceivedLessonId, activeLesson.id]);
  const [focusedMaterialUsage, setFocusedMaterialUsage] = useState<CanvasMaterialUsage>(emptyCanvasMaterialUsage);
  const [canvasMaterialUsage, setCanvasMaterialUsage] = useState<CanvasMaterialUsage>(emptyCanvasMaterialUsage);
  const [chatTransferNotice, setChatTransferNotice] = useState<{message: string; lessonId?: string; paths?: string[]}>();
  const repeatsChatNotice = agentStatus?.phase === 'done' && agentStatus.label === 'Material archiviert'
    && agentStatus.lessonId === chatTransferNotice?.lessonId && agentStatus.materialPath
    && chatTransferNotice?.paths?.includes(agentStatus.materialPath);
  useEffect(() => {
    if (!chatTransferNotice) return;
    const timer = window.setTimeout(() => setChatTransferNotice(undefined), 3500);
    return () => window.clearTimeout(timer);
  }, [chatTransferNotice]);
  const [materialImportError, setMaterialImportError] = useState<string | null>(null);
  const [pendingMaterialDuplicate, setPendingMaterialDuplicate] = useState<{
    lessonId: string; sourceLessonId: string; material: LessonMaterial; archiveMaterialPath: string;
    point?: { clientX: number; clientY: number };
  } | null>(null);
  const duplicateDialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { setPendingMaterialDuplicate(null); }, [activeLesson.id]);
  useEffect(() => {
    if (pendingMaterialDuplicate) duplicateDialog.current?.showModal();
    else duplicateDialog.current?.close();
  }, [pendingMaterialDuplicate]);
  const [pendingCanvasLink, setPendingCanvasLink] = useState<PendingCanvasLink | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(Boolean(document.fullscreenElement));
  const [archiveFileState, setArchiveFileState] = useState<ArchiveFileState>("checking");
  const [archiveSaveFeedback, setArchiveSaveFeedback] = useState<ArchiveSaveFeedback | null>(null);
  const archiveSaveFailurePendingRef = useRef(false);
  const activeFilePlacement = useRef<FilePlacement | null>(null);
  const [waitingForSourceScene, setWaitingForSourceScene] = useState(false);
  const lessonSwitchFiles = useRef<LessonSwitchFiles | null>(null);
  const teacherSwitchRevision = useRef(0);
  const materialInputRef = useRef<HTMLInputElement>(null);
  const workspaceRef = useRef<HTMLElement>(null);
  const toolbarRef = useRef<HTMLElement>(null);
  const toolbarDragHandleRef = useRef<HTMLButtonElement>(null);
  const toolbarRecallRef = useRef<HTMLButtonElement>(null);
  const toolbarItemsRef = useRef<HTMLDivElement>(null);
  const appsMenuRef = useRef<HTMLDivElement>(null);
  const widgetsMenuRef = useRef<HTMLDivElement>(null);
  const insertPopoverRef = useRef<HTMLDivElement>(null);
  const agentActivityDockRef = useRef<HTMLDivElement>(null);
  const materialPanelRef = useRef<HTMLElement>(null);
  const { position: materialPosition, handle: materialPositionHandle } = useMaterialPosition(
    materialPanelRef, materialPanelOpen ? activeLesson.id : undefined,
  );
  const [workspaceChromeLayout, setWorkspaceChromeLayout] = useState<WorkspaceChromeLayout | null>(null);
  const lastCanvasPointerRef = useRef<{ clientX: number; clientY: number } | null>(null);
  const materialDragDepth = useRef(0);
  const draggedChatMaterial = useRef<ChatMaterialOffer | undefined>(undefined);
  const placingChatMaterial = useRef(false);
  const [chatMaterialDragging, setChatMaterialDragging] = useState(false);
  const [chatDropOutline, setChatDropOutline] = useState<{left: number; top: number; width: number; height: number}>();
  const forwardedCanvasPastes = useRef(new WeakSet<ClipboardEvent>());
  const archivingImagePaste = useRef(false);
  const showDevControls = useMemo(() => new URLSearchParams(window.location.search).get("dev") === "1", []);
  const currentPenColors = penColors[theme];
  const themeVariant = themeVariants[theme];
  const canvasBackgroundColor = canvasBackgrounds[theme][themeVariant];
  const penColor = currentPenColors.find((color) => color.id === penColorId) ?? currentPenColors[0];
  const markerColor = markerColors.find((color) => color.id === markerColorId) ?? markerColors[0];
  const shapeColor = shapeColorOptions.find((color) => color.id === shapeColorId) ?? shapeColorOptions[0];
  const laser = useLaserTool(liveApi, liveCanvas.creatingClip, temporaryHandActive);
  useEffect(()=>liveCanvas.room.attachPointer(laser.channel),[liveCanvas.room,laser.channel]);
  useHostPointer(laser.channel, liveApi, laser.active, "laser", "#08a9da", laser.style);
  const toolContext = useMemo<CanvasToolContext>(() => ({
    markerColor: markerColor.value,
    markerStrokeWidth: toolStrokeWidth("marker", markerStrokeSizeId),
    penColor: penColor.value,
    penStrokeWidth: toolStrokeWidth("pen", penStrokeSizeId),
    shape: activeShape,
    shapeColor: shapeColor.value,
    shapeFill,
    theme,
  }), [activeShape, markerColor.value, markerStrokeSizeId, penColor.value, penStrokeSizeId, shapeColor.value, shapeFill, theme]);

  const isToolbarDragging = dragPoint !== null;

  useEffect(() => {
    if (!insertMenu) return;
    const closeOutside = (event: PointerEvent) => {
      if (
        event.target instanceof Node
        && !appsMenuRef.current?.contains(event.target)
        && !widgetsMenuRef.current?.contains(event.target)
        && !insertPopoverRef.current?.contains(event.target)
      ) setInsertMenu(null);
    };
    const closeWithEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") setInsertMenu(null);
    };
    window.addEventListener("pointerdown", closeOutside, true);
    window.addEventListener("keydown", closeWithEscape, true);
    return () => {
      window.removeEventListener("pointerdown", closeOutside, true);
      window.removeEventListener("keydown", closeWithEscape, true);
    };
  }, [insertMenu]);

  const updateToolbarOverflow = useCallback(() => {
    const node = toolbarItemsRef.current;
    if (!node) return;
    const vertical = toolbar === "left" || toolbar === "right";
    const dock = toolbarRef.current;
    if (!dock) return;
    // At the narrowest split, let the hide button scroll with the actions.
    // Keep room for the grip, both paging buttons and one full touch target.
    setCompactDock(!vertical && dock.clientWidth < 5 * 48 + 10);
    const pager = dock.querySelector<HTMLElement>(".toolbar-overflow-button");
    const next = toolbarOverflowState({
      reserved: pager ? 2 * (vertical ? pager.offsetHeight : pager.offsetWidth) : 0,
      clientSize: vertical ? node.clientHeight : node.clientWidth,
      scrollOffset: vertical ? node.scrollTop : node.scrollLeft,
      scrollSize: vertical ? node.scrollHeight : node.scrollWidth,
    });
    setToolbarOverflow((current) => (
      current.backward === next.backward && current.forward === next.forward ? current : next
    ));
  }, [toolbar]);

  useLayoutEffect(() => {
    const node = toolbarItemsRef.current;
    const toolbarNode = toolbarRef.current;
    if (!node || !toolbarNode) return;
    node.scrollTo({ left: 0, top: 0 });
    let frame = window.requestAnimationFrame(updateToolbarOverflow);
    const observer = new ResizeObserver(() => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(updateToolbarOverflow);
    });
    observer.observe(node);
    observer.observe(toolbarNode);
    for (const group of node.children) observer.observe(group);
    const handleScroll = () => {
      laser.setOptions(false);
      setOpenColorTool(null);
      setInsertMenu(null);
      updateToolbarOverflow();
    };
    node.addEventListener("scroll", handleScroll, { passive: true });
    window.addEventListener("resize", updateToolbarOverflow);
    return () => {
      window.cancelAnimationFrame(frame);
      observer.disconnect();
      node.removeEventListener("scroll", handleScroll);
      window.removeEventListener("resize", updateToolbarOverflow);
    };
  }, [updateToolbarOverflow, compactDock]);

  useEffect(() => {
    if (materialPanelOpen) {
      setMaterialPanelPresent(true);
      return;
    }
    if (!materialPanelPresent) return;
    const exitDelay = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 180;
    const timer = window.setTimeout(() => setMaterialPanelPresent(false), exitDelay);
    return () => window.clearTimeout(timer);
  }, [materialPanelOpen, materialPanelPresent]);

  useLayoutEffect(() => {
    const workspace = workspaceRef.current;
    if (!workspace || !materialPanelPresent) return;
    const updateChromeLayout = () => {
      const bounds = workspace.getBoundingClientRect();
      const obstacles = [toolbarRecallRef.current, agentActivityDockRef.current].flatMap(node => {
        if (!node || !node.offsetHeight) return [];
        const rect = node.getBoundingClientRect();
        return [{x: rect.left - bounds.left, y: rect.top - bounds.top, width: rect.width, height: rect.height}];
      });
      const next = planWorkspaceChromeLayout({
        workspaceHeight: bounds.height, workspaceWidth: bounds.width, materialPosition, obstacles,
      });
      setWorkspaceChromeLayout(current => current
        && current.materialHeight === next.materialHeight && current.materialRight === next.materialRight
        && current.materialTop === next.materialTop && current.materialWidth === next.materialWidth ? current : next);
    };
    updateChromeLayout();
    const observer = new ResizeObserver(updateChromeLayout);
    observer.observe(workspace);
    if (agentActivityDockRef.current) observer.observe(agentActivityDockRef.current);
    return () => observer.disconnect();
  }, [materialPanelPresent, materialPosition, toolbar, toolbarVisible]);

  const toggleToolbarVisibility = () => {
    const focusIsInToolbar = toolbarRef.current?.contains(document.activeElement);
    const focusIsOnRecall = document.activeElement === toolbarRecallRef.current;
    setToolbarVisible((current) => !current);
    laser.setOptions(false);
    setInsertMenu(null);
    setOpenColorTool(null);
    if (focusIsInToolbar) window.requestAnimationFrame(() => toolbarRecallRef.current?.focus());
    if (focusIsOnRecall) window.requestAnimationFrame(() => toolbarDragHandleRef.current?.focus());
  };

  const toggleFullscreen = () => {
    if (isTauri()) {
      const window = getCurrentWindow();
      void window.isFullscreen().then(value => window.setFullscreen(!value)).then(() => window.isFullscreen()).then(setIsFullscreen)
        .catch(error => console.error(t("Vollbildmodus konnte nicht umgeschaltet werden."), error));
      return;
    }
    const fullscreenChange = document.fullscreenElement
      ? document.exitFullscreen()
      : document.documentElement.requestFullscreen();
    void fullscreenChange.catch((error: unknown) => {
      console.error(t("Vollbildmodus konnte nicht umgeschaltet werden."), error);
    });
  };

  useEffect(() => {
    const handleDesktopShortcut = (event: globalThis.KeyboardEvent) => {
      if (chatWorkspaceVisible || (event.target instanceof Element && event.target.closest('.lesson-chat-panel'))) return;
      if (event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey && !event.repeat
        && /^[1-9]$/.test(event.key) && !isToolShortcutTextTarget(event.target)
        && !isToolShortcutTextTarget(document.activeElement) && !document.querySelector("dialog[open]")
        && liveCanvas.clipControls.addSelected.current?.(Number(event.key))) {
        event.preventDefault(); event.stopImmediatePropagation(); return;
      }
      if (
        event.altKey
        || event.ctrlKey
        || event.metaKey
        || isToolShortcutTextTarget(event.target)
        || isToolShortcutTextTarget(document.activeElement)
      ) return;

      const toolbarShortcut = desktopToolbarShortcutDecision({
        code: event.code,
        key: event.key,
        repeat: event.repeat,
      });
      if (toolbarShortcut.suppress && !document.querySelector("dialog[open]") && !isToolbarDragging) {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (toolbarShortcut.toggle) toggleToolbarVisibility();
        return;
      }

      if (!event.shiftKey && !event.repeat && /^[1-9]$/.test(event.key)
        && !document.querySelector("dialog[open]") && liveCanvas.clipControls.shortcut.current?.(Number(event.key))) {
        event.preventDefault(); event.stopImmediatePropagation(); return;
      }
      const clipShortcut = desktopClipShortcutDecision({
        code: event.code,
        repeat: event.repeat,
        shiftKey: event.shiftKey,
      });
      if (clipShortcut.suppress && !document.querySelector("dialog[open]")) {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (clipShortcut.select && liveCanvas.ready) {
          laser.cancel();
          setOpenColorTool(null);
          liveCanvas.setCreatingClip(true);
        }
        return;
      }
      const fullscreenShortcut = desktopFullscreenShortcutDecision({
        code: event.code,
        repeat: event.repeat,
        shiftKey: event.shiftKey,
      });
      if (fullscreenShortcut.suppress) {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (fullscreenShortcut.toggle) toggleFullscreen();
        return;
      }

      const rotationShortcut = desktopSelectionRotationShortcutDecision({
        code: event.code,
        shiftKey: event.shiftKey,
      });
      if (rotationShortcut.suppress) {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (rotationShortcut.direction) canvasPort?.rotateSelection(rotationShortcut.direction);
        return;
      }

      const shortcut = desktopToolShortcutDecision({
        code: event.code,
        repeat: event.repeat,
        shiftKey: event.shiftKey,
      });
      if (!shortcut.suppress) return;
      // The reset layer owns tool keys even while focus is moving to its Cancel button.
      if (shortcut.tool && document.querySelector('.interactive-reset-dialog-layer [role="dialog"][aria-modal="true"]')) return;

      event.preventDefault();
      event.stopImmediatePropagation();
      if (!shortcut.tool) return;

      laser.cancel();
      liveCanvas.setCreatingClip(false);
      setActiveTool(shortcut.tool);
      setOpenColorTool(null);
      canvasPort?.selectTool(shortcut.tool, toolContext);
    };

    window.addEventListener("keydown", handleDesktopShortcut, true);
    return () => window.removeEventListener("keydown", handleDesktopShortcut, true);
  }, [canvasPort, toolContext, isToolbarDragging, toolbarVisible, chatWorkspaceVisible]);

  useLayoutEffect(() => {
    const protectCanvasSelection = (event: globalThis.KeyboardEvent) => {
      // Canvas also listens on window and may handle Backspace for selected annotations.
      if (event.key === "Backspace" && event.target instanceof Element
        && event.target.closest(".lesson-chat-panel")
        && !event.target.closest("input, textarea, [contenteditable='true']")) event.preventDefault();
    };
    window.addEventListener("keydown", protectCanvasSelection, true);
    return () => window.removeEventListener("keydown", protectCanvasSelection, true);
  }, []);

  const persistLessonTitle = (lesson: TestLesson, title: string) => {
    const replacement: TestLesson = { ...lesson, title, metadata: { ...lesson.metadata }, seed: { ...lesson.seed } };
    const catalog = getCurrentCatalog();
    const exists = catalog.lessons.some((candidate) => candidate.id === lesson.id);
    const nextCatalog: LocalLessonCatalog = {
      ...catalog,
      lessons: exists
        ? catalog.lessons.map((candidate) => candidate.id === lesson.id ? replacement : candidate)
        : [...catalog.lessons, replacement],
    };
    persistLessonCatalog(nextCatalog);
    if (lesson.id === activeLesson.id) {
      setActiveLesson(replacement);
    }
  };

  const [canvasRevisionConflict, setCanvasRevisionConflict] = useState(false);
  useEffect(() => subscribeArchiveFileState(state => {
    setArchiveFileState(state);
    setCanvasRevisionConflict(hasCanvasRevisionConflict(activeLesson.id));
  }), [activeLesson.id]);

  useEffect(() => {
    let timer: number | undefined;
    if (archiveFileState === "error" || archiveFileState === "browser-only") {
      archiveSaveFailurePendingRef.current = true;
      setArchiveSaveFeedback(archiveFileState);
    } else if (archiveFileState === "saved") {
      if (archiveSaveFailurePendingRef.current) {
        archiveSaveFailurePendingRef.current = false;
        setArchiveSaveFeedback("recovered");
        timer = window.setTimeout(() => setArchiveSaveFeedback(null), 2400);
      } else {
        setArchiveSaveFeedback(null);
      }
    } else if (!archiveSaveFailurePendingRef.current) {
      // Fast archive checks and writes are the normal case and stay silent.
      timer = window.setTimeout(() => setArchiveSaveFeedback(archiveFileState), 1000);
    }
    // While retrying after a failure, retain the warning until a write is
    // actually confirmed instead of implying safety during the attempt.
    return () => {
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [archiveFileState]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const fileProfile = await loadFileArchiveProfile();
      if (cancelled || !fileProfile) return;
      const mergedCatalog = restoreInitialProfile(fileProfile);
      const activeClasses = buildLessonClasses(mergedCatalog, fileProfile.classes);
      const activeMatch = activeClasses
        .flatMap((lessonClass) => lessonClass.subjects.flatMap((subject) => subject.series.flatMap((series) => series.lessons)))
        .find((lesson) => lesson.id === (initialStoredLessonId.current ?? activeLesson.id))
        ?? activeClasses.flatMap((lessonClass) => lessonClass.subjects.flatMap((subject) => subject.series.flatMap((series) => series.lessons)))[0];
      if (activeMatch) {
        setActiveLesson(activeMatch);
        setActiveClassId(activeMatch.classId);
      }
      const storedClassId = readBrowserCache("tafelraum-active-class");
      if (storedClassId && activeClasses.some((entry) => entry.id === storedClassId)) setActiveClassId(storedClassId);
    })().catch((error: unknown) => {
      console.error(t("Browserbestand konnte nicht mit dem Unterrichtsarchiv zusammengeführt werden."), error);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.dataset.themeVariant = themeVariant;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", canvasBackgroundColor);
    writeBrowserCache("surface-lab-theme", theme);
    writeBrowserCache(themeVariantStorageKey, JSON.stringify(themeVariants));
  }, [canvasBackgroundColor, theme, themeVariant, themeVariants]);

  useLayoutEffect(() => {
    document.documentElement.dataset.toolbar = toolbar;
    writeBrowserCache("surface-lab-toolbar", toolbar);
  }, [toolbar]);

  useEffect(() => {
    document.documentElement.dataset.archive = archiveOpen ? "open" : "closed";
    writeBrowserCache(archiveStateStorageKey, archiveOpen ? "open" : "closed");
  }, [archiveOpen]);

  useEffect(() => {
    writeBrowserCache(activeLessonStorageKey, activeLesson.id);
  }, [activeLesson.id]);

  useEffect(() => {
    if (isTauri()) {
      const window = getCurrentWindow();
      let disposed = false;
      let unlisten = () => {};
      const refresh = () => { void window.isFullscreen().then(value => { if (!disposed) setIsFullscreen(value); }); };
      refresh();
      void window.onResized(refresh).then(stop => { if (disposed) stop(); else unlisten = stop; });
      return () => { disposed = true; unlisten(); };
    }
    const handleFullscreen = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", handleFullscreen);
    return () => document.removeEventListener("fullscreenchange", handleFullscreen);
  }, []);

  useEffect(() => {
    if (!materialImportError) return;
    const timer = window.setTimeout(() => setMaterialImportError(null), 7000);
    return () => window.clearTimeout(timer);
  }, [materialImportError]);

  useEffect(() => {
    if (!openColorTool) return;
    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (event.target instanceof Element && event.target.closest(".tool-ink-options")) return;
      if (event.target instanceof Element && event.target.closest(".tool-button[data-color-tool]")) return;
      setOpenColorTool(null);
    };
    const closeOnEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") setOpenColorTool(null);
    };
    window.addEventListener("pointerdown", closeOnOutsidePointer);
    window.addEventListener("keydown", closeOnEscape, true);
    return () => {
      window.removeEventListener("pointerdown", closeOnOutsidePointer);
      window.removeEventListener("keydown", closeOnEscape, true);
    };
  }, [openColorTool]);

  useEffect(() => {
    const handlePointerMove = (event: PointerEvent) => {
      const currentDrag = dragPointRef.current;
      if (currentDrag?.pointerId !== event.pointerId) return;
      const workspaceBounds = workspaceRef.current?.getBoundingClientRect();
      const nextPoint = {
        ...currentDrag,
        dock: workspaceBounds
          ? nearestDock(event.clientX, event.clientY, workspaceBounds)
          : currentDrag.dock,
      };
      if (nextPoint.dock === currentDrag.dock) return;
      dragPointRef.current = nextPoint;
      setDragPoint(nextPoint);
    };

    const handlePointerUp = (event: PointerEvent) => {
      const currentDrag = dragPointRef.current;
      if (currentDrag?.pointerId !== event.pointerId) return;
      const workspaceBounds = workspaceRef.current?.getBoundingClientRect();
      if (Math.hypot(event.clientX - currentDrag.startX, event.clientY - currentDrag.startY) >= 4) {
        setToolbar(workspaceBounds
          ? nearestDock(event.clientX, event.clientY, workspaceBounds)
          : currentDrag.dock);
      }
      dragPointRef.current = null;
      setDragPoint(null);
    };

    const handlePointerCancel = (event: PointerEvent) => {
      if (dragPointRef.current?.pointerId !== event.pointerId) return;
      dragPointRef.current = null;
      setDragPoint(null);
    };

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("pointercancel", handlePointerCancel);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", handlePointerCancel);
    };
  }, []);

  const startToolbarDrag = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (!event.isPrimary || event.button !== 0 || dragPointRef.current) return;
    event.preventDefault();
    setInsertMenu(null);
    setOpenColorTool(null);
    event.currentTarget.setPointerCapture(event.pointerId);
    const nextPoint = { startX: event.clientX, startY: event.clientY, pointerId: event.pointerId, dock: toolbar };
    dragPointRef.current = nextPoint;
    setDragPoint(nextPoint);
  };

  const dockToolbarWithKeyboard = (event: KeyboardEvent<HTMLButtonElement>) => {
    const dockByKey: Partial<Record<string, ToolbarPosition>> = {
      ArrowUp: "top",
      ArrowRight: "right",
      ArrowDown: "bottom",
      ArrowLeft: "left",
    };
    const nextDock = dockByKey[event.key];
    if (!nextDock) return;
    event.preventDefault();
    setOpenColorTool(null);
    setInsertMenu(null);
    setToolbar(nextDock);
  };

  const hasOverflow = toolbarOverflow.forward || toolbarOverflow.backward;
  const isVerticalToolbar = toolbar === "left" || toolbar === "right";
  const pendingDock = dragPoint?.dock ?? null;

  const scrollToolbar = (direction: -1 | 1) => {
    const node = toolbarItemsRef.current;
    if (!node) return;
    setInsertMenu(null);
    const clientSize = isVerticalToolbar ? node.clientHeight : node.clientWidth;
    const distance = toolbarScrollDistance(clientSize) * direction;
    node.scrollBy({
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
      left: isVerticalToolbar ? 0 : distance,
      top: isVerticalToolbar ? distance : 0,
    });
  };

  const toggleInsertMenu = (kind: "apps" | "widgets") => {
    const menuBounds = (kind === "apps" ? appsMenuRef : widgetsMenuRef).current?.getBoundingClientRect();
    const toolbarBounds = toolbarRef.current?.getBoundingClientRect();
    if (menuBounds && toolbarBounds) {
      setInsertMenuAnchor({
        x: menuBounds.left - toolbarBounds.left + menuBounds.width / 2,
        y: menuBounds.top - toolbarBounds.top + menuBounds.height / 2,
      });
    }
    setInsertMenu(current => current === kind ? null : kind);
  };

  const insertMenuStyle = insertMenuAnchor ? {
    "--embedded-app-anchor-x": `${insertMenuAnchor.x}px`,
    "--embedded-app-anchor-y": `${insertMenuAnchor.y}px`,
  } as CSSProperties : undefined;

  const selectTool = (tool: ToolId, trigger: HTMLButtonElement) => {
    setActiveTool(tool);
    if (tool === "pen" || tool === "marker") {
      const toolbarBounds = trigger.closest<HTMLElement>(".toolbar")?.getBoundingClientRect();
      const triggerBounds = trigger.getBoundingClientRect();
      if (toolbarBounds) {
        setToolColorAnchor({
          x: triggerBounds.left - toolbarBounds.left + triggerBounds.width / 2,
          y: triggerBounds.top - toolbarBounds.top + triggerBounds.height / 2,
        });
      }
      setOpenColorTool(tool);
    } else {
      setOpenColorTool(null);
    }
    canvasPort?.selectTool(tool, toolContext);
  };

  const syncToolFromCanvas = (tool: ToolId) => {
    setActiveTool(tool);
    setOpenColorTool(null);
  };

  const selectToolColor = (tool: InkTool, color: ToolColor) => {
    if (tool === "pen") setPenColorId(color.id);
    else setMarkerColorId(color.id);
    setActiveTool(tool);
    setOpenColorTool(null);
    canvasPort?.selectTool(tool, {
      ...toolContext,
      [tool === "marker" ? "markerColor" : "penColor"]: color.value,
    });
  };

  const selectToolStrokeSize = (tool: InkTool, sizeId: ToolStrokeSizeId) => {
    if (tool === "pen") setPenStrokeSizeId(sizeId);
    else setMarkerStrokeSizeId(sizeId);
    setActiveTool(tool);
    setOpenColorTool(null);
    canvasPort?.selectTool(tool, {
      ...toolContext,
      [tool === "marker" ? "markerStrokeWidth" : "penStrokeWidth"]: toolStrokeWidth(tool, sizeId),
    });
  };

  const selectShape = (shape: BasicShape) => {
    setActiveShape(shape);
    setActiveTool("shape");
    setOpenColorTool(null);
    canvasPort?.selectTool("shape", { ...toolContext, shape });
  };

  const selectShapeFill = (fillMode: ShapeFillMode) => {
    setShapeFill(fillMode);
    setActiveTool("shape");
    setOpenColorTool(null);
    canvasPort?.selectTool("shape", {
      ...toolContext,
      shapeFill: fillMode,
    });
  };

  const selectShapeColor = (color: ShapeColorOption) => {
    setShapeColorId(color.id);
    setActiveTool("shape");
    setOpenColorTool(null);
    canvasPort?.selectTool("shape", {
      ...toolContext,
      shapeColor: color.value,
    });
  };

  const createSeries = (target: Extract<ArchiveCreateTarget, { kind: "series" }>, label: string) => {
    const nextCatalog: LocalLessonCatalog = {
      ...localLessonCatalog,
      series: [...localLessonCatalog.series, {
        id: `series-${crypto.randomUUID()}`,
        classId: target.classId,
        subjectId: target.subjectId,
        label,
      }],
    };
    persistLessonCatalog(nextCatalog);
  };

  const createSubject = (target: Extract<ArchiveCreateTarget, { kind: "subject" }>, label: string) => {
    const nextCatalog: LocalLessonCatalog = {
      ...localLessonCatalog,
      subjects: [...localLessonCatalog.subjects, {
        id: `subject-${crypto.randomUUID()}`,
        classId: target.classId,
        label,
      }],
    };
    persistLessonCatalog(nextCatalog);
  };

  const createLesson = (target: Extract<ArchiveCreateTarget, { kind: "lesson" }>, title: string) => {
    const lesson: TestLesson = {
      id: `lesson-${crypto.randomUUID()}`,
      classId: target.classId,
      subjectId: target.subjectId,
      seriesId: target.seriesId,
      title,
      metadata: { scheduledFor: nextPlanningDate() },
      seed: { prompt: "", showTransportImage: false },
    };
    const nextCatalog: LocalLessonCatalog = {
      ...localLessonCatalog,
      lessons: [...localLessonCatalog.lessons, lesson],
    };
    persistLessonCatalog(nextCatalog);
    openLesson(lesson);
  };

  const changeArchiveOrder = (level: CatalogOrderLevel, parentId: string, orderedIds: string[]) => {
    const nextCatalog = withCatalogOrder(localLessonCatalog, level, parentId, orderedIds);
    persistLessonCatalog(nextCatalog);
  };

  const copyArchiveItemWithState = async (item: ArchiveClipboardItem, target: ArchivePasteTarget) => {
    const sourceLessons = item.kind === "subject"
      ? item.subject.series.flatMap((series) => series.lessons)
      : item.kind === "series"
        ? item.series.lessons
        : [item.lesson];
    if (sourceLessons.some((lesson) => lesson.id === activeLesson.id)) await canvasPort?.flushPersistence();

    const result = copyArchiveItem(
      localLessonCatalog,
      lessonClasses,
      item,
      target,
      (prefix) => `${prefix}-${crypto.randomUUID()}`,
    );

    const stagedMaterialIds: string[] = [];
    try {
      const copiedPaths = new Map<string, CopiedMaterialReference>();
      const copiedMaterialRoots: string[] = [];
      if (archiveClassDefinitions !== null) {
        for (const { sourceLessonId, targetLessonId } of result.lessonCopies) {
          const targetLesson = result.catalog.lessons.find(lesson => lesson.id === targetLessonId);
          if (!targetLesson) throw new Error(t("Unterricht wurde im Archiv nicht gefunden."));
          const { sourceArchivePath, copiedPaths: paths } = await stageLessonMaterialCopy(sourceLessonId, targetLesson);
          if (sourceArchivePath) copiedMaterialRoots.push(sourceArchivePath);
          if (paths.size) stagedMaterialIds.push(targetLessonId);
          for (const [source, target] of paths) copiedPaths.set(source, target);
        }
      }
      for (const { sourceLessonId, targetLessonId } of result.lessonCopies) {
        await copyCanvasLessonState(sourceLessonId, targetLessonId, copiedPaths, copiedMaterialRoots);
      }
      if (getCurrentCatalog() !== localLessonCatalog) {
        throw new Error(t("Unterrichtsorganisation wurde während des Kopierens geändert. Bitte erneut versuchen."));
      }
    } catch (error) {
      await Promise.allSettled([
        ...stagedMaterialIds.map(discardStagedLessonMaterialCopy),
        ...result.lessonCopies.flatMap(copy => [
          clearCanvasSnapshot(copy.targetLessonId), clearCanvasFiles(copy.targetLessonId),
        ]),
      ]);
      throw error;
    }

    return result;
  };

  const pasteArchiveItem = async (item: ArchiveClipboardItem, target: ArchivePasteTarget) => {
    const result = await copyArchiveItemWithState(item, target);
    if (!await persistLessonCatalog(result.catalog)) throw new Error(t("Unterrichtsarchiv konnte nicht gespeichert werden."));
    setActiveClassId(target.classId);
  };

  const duplicateArchiveItem = async (item: ArchiveClipboardItem, placement: ArchiveDuplicatePlacement) => {
    const result = await copyArchiveItemWithState(item, placement.target);
    const orderedIds = reorderSiblingIds(
      [...placement.siblingIds, result.rootCopyId],
      result.rootCopyId,
      placement.sourceId,
      "after",
    );
    const nextCatalog = withCatalogOrder(result.catalog, placement.level, placement.parentId, orderedIds);
    if (!await persistLessonCatalog(nextCatalog)) throw new Error(t("Unterrichtsarchiv konnte nicht gespeichert werden."));
    setActiveClassId(placement.target.classId);
  };

  const renameLesson = (lesson: TestLesson, title: string) => {
    persistLessonTitle(lesson, title);
  };

  const renameSubject = (subject: LessonSubject, classId: string, label: string) => {
    const replacement = { id: subject.id, classId, label };
    const exists = localLessonCatalog.subjects.some((candidate) => candidate.id === subject.id);
    const nextCatalog: LocalLessonCatalog = {
      ...localLessonCatalog,
      subjects: exists
        ? localLessonCatalog.subjects.map((candidate) => candidate.id === subject.id ? replacement : candidate)
        : [...localLessonCatalog.subjects, replacement],
    };
    persistLessonCatalog(nextCatalog);
  };

  const renameSeries = (series: LessonSeries, classId: string, subjectId: string, label: string) => {
    const exists = localLessonCatalog.series.some((candidate) => candidate.id === series.id);
    const nextCatalog: LocalLessonCatalog = {
      ...localLessonCatalog,
      series: exists
        ? localLessonCatalog.series.map((candidate) => candidate.id === series.id
          ? { ...candidate, classId, subjectId, label }
          : candidate)
        : [...localLessonCatalog.series, {
            id: series.id,
            classId,
            subjectId,
            label,
            archiveRole: "navigation",
          }],
    };
    persistLessonCatalog(nextCatalog);
  };

  // An in-flight switch can outlive a render or a refresh of the archive profile.
  const currentClassDefinitions = useRef(archiveClassDefinitions);
  currentClassDefinitions.current = archiveClassDefinitions;
  const currentClasses = (pendingTrash?: ArchiveTrashItem) => {
    const catalog = getCurrentCatalog();
    return buildLessonClasses(pendingTrash ? moveArchiveItemToTrash(catalog, pendingTrash) : catalog,
      currentClassDefinitions.current ?? browserStartClasses);
  };

  const trashArchiveItem = async (target: ArchiveMutableTarget) => {
    const decision = archiveTrashDecision(currentClasses(), target, activeLesson.id);
    if (decision.unavailableReason) return;
    const deletedAt = new Date().toISOString();
    const trashItem: ArchiveTrashItem = target.kind === "class"
      ? { kind: "class", id: target.lessonClass.id, classId: target.lessonClass.id, label: target.lessonClass.label, deletedAt }
      : target.kind === "subject"
      ? {
          kind: "subject",
          id: target.subject.id,
          label: target.subject.label,
          classId: target.lessonClass.id,
          deletedAt,
        }
      : target.kind === "series"
        ? {
            kind: "series",
            id: target.series.id,
            label: target.series.label,
            classId: target.lessonClass.id,
            subjectId: target.subject.id,
            deletedAt,
          }
        : {
            kind: "lesson",
            id: target.lesson.id,
            label: target.lesson.title,
            classId: target.lesson.classId,
            subjectId: target.lesson.subjectId,
            seriesId: target.lesson.seriesId,
            deletedAt,
          };
    const typeLabel = trashItem.kind === "class" ? t("Klasse / Kurs") : trashItem.kind === "subject" ? t("Fach") : trashItem.kind === "series" ? t("Reihe") : t("Unterricht");
    const consequence = trashItem.kind === "class" ? t("\n\nAlle zugehörigen Fächer, Reihen und Stunden werden ausgeblendet. Du kannst sie zusammen im Papierkorb wiederherstellen.") : "";
    if (!window.confirm(t("{0} „{1}“ in den Papierkorb verschieben?{2}", typeLabel, trashItem.label, consequence))) return;

    const fallback = decision.fallback;
    if (fallback && !await openLesson(fallback, { pendingTrash: trashItem })) return;
    persistLessonCatalog(moveArchiveItemToTrash(getCurrentCatalog(), trashItem));
    if (target.kind === "class" && activeClassId === trashItem.classId) {
      const nextClassId = fallback?.classId ?? decision.remainingLessons[0]?.classId ?? currentClasses()[0].id;
      setActiveClassId(nextClassId);
      writeBrowserCache("tafelraum-active-class", nextClassId);
    }
  };

  const restoreTrashItem = (item: ArchiveTrashItem) => {
    const nextCatalog = restoreArchiveItem(localLessonCatalog, item.kind, item.id);
    persistLessonCatalog(nextCatalog);
    setActiveClassId(item.classId);
    writeBrowserCache("tafelraum-active-class", item.classId);
  };

  const switchLesson = async (
    lesson: TestLesson, { agentGuard: guard, pendingTrash }: LessonSwitchOptions, filesDuringSwitch?: LessonSwitchFiles,
  ) => {
    guard?.();
    if (lesson.id === activeLesson.id) return true;
    const blockForActiveInk = () => {
      setMaterialImportError("Eine Canvasaktion läuft noch. Bitte danach erneut versuchen.");
      return false;
    };
    if (canvasPort?.getInkInputState().active) return blockForActiveInk();
    if (!await liveCanvas.confirmSourceChange(lesson.title)) return false;
    const unsavedInteractiveHtmlCount = canvasPort?.getUnsavedInteractiveHtmlChangeCount() ?? 0;
    if (unsavedInteractiveHtmlCount > 0) {
      const materialLabel = unsavedInteractiveHtmlCount === 1
        ? t("einem interaktiven Material")
        : t("{0} interaktiven Materialien", unsavedInteractiveHtmlCount);
      if (!window.confirm(
        t("Ungespeicherte Inhalte in {0}\n\nBeim Stundenwechsel gehen dort Eingaben oder Spielstände verloren, weil das Speichern ausgeschaltet ist. Trotzdem wechseln?", materialLabel),
      )) return false;
    }
    // A teacher switch is accepted after the presentation and HTML prompts, before saving.
    if (guard) guard();
    else teacherSwitchRevision.current += 1;
    let savingInkRevision: number | undefined;
    const flushBoard = async () => {
      const ink = canvasPort?.getInkInputState();
      if (ink?.active) return blockForActiveInk();
      savingInkRevision = ink?.commitRevision;
      // An agent can leave an initial scene that has never been editable.
      // Its guard still checks the source again before committing the switch.
      if (!guard || canvasPort?.initialScene.ready) await canvasPort?.flushPersistence();
      return true;
    };
    try {
      await flushNotes();
      if (!await flushBoard()) return false;
      // The first snapshot can predate a file accepted while A was still on screen.
      if (filesDuringSwitch?.placement) {
        if (!await waitForFilePlacement(filesDuringSwitch.placement)) return false;
        if (!await flushBoard()) return false;
      }
    } catch { setMaterialImportError("Die aktuelle Stunde konnte nicht gespeichert werden. Bitte erneut versuchen."); return false; }
    const ink = canvasPort?.getInkInputState();
    if (ink?.active) return blockForActiveInk();
    if (ink?.commitRevision !== savingInkRevision) {
      setMaterialImportError("Der Canvas wurde inzwischen verändert. Bitte erneut versuchen.");
      return false;
    }
    // The agent validates its fetched archive profile; teacher targets come from the current navigation.
    if (guard) guard();
    else if (!findVisibleLesson(lesson.id, currentClasses(pendingTrash))) return false;
    setLiveApi(null);
    setCanvasPort(null);
    setCanvasMaterialUsage(emptyCanvasMaterialUsage);
    setOpenColorTool(null);
    setActiveTool("hand");
    setActiveClassId(lesson.classId);
    setMaterialImportError(null);
    setActiveLesson(lesson);
    return true;
  };

  // Check presentation, HTML drafts and the Canvas port as they are when the import settles.
  const currentSwitchLesson = useRef(switchLesson);
  currentSwitchLesson.current = switchLesson;
  const openLesson = async (lesson: TestLesson, options: LessonSwitchOptions = {}) => {
    if (lessonSwitchFiles.current) return false;
    const pending = activeFilePlacement.current;
    // An agent waiting for an archive ACK must still yield to an accepted teacher switch.
    if (options.agentGuard && !pending) return switchLesson(lesson, options);
    options.agentGuard?.();
    if (lesson.id === activeLesson.id) return true;
    const files: LessonSwitchFiles = { placement: pending };
    lessonSwitchFiles.current = files;
    try {
      if (pending && !await waitForFilePlacement(pending)) return false;
      const source = teachingStateRef.current;
      const scene = source.port?.initialScene;
      if (!options.agentGuard && !scene?.ready) {
        const notReady = "Die Tafel ist noch nicht bereit. Bitte erneut versuchen oder die Ansicht neu laden.";
        if (!scene) { setMaterialImportError(notReady); return false; }
        setMaterialImportError(current => current === notReady ? null : current);
        setWaitingForSourceScene(true);
        const ready = await scene.waitUntilReady(8_000);
        setWaitingForSourceScene(false);
        const current = teachingStateRef.current;
        if (current.lessonId !== source.lessonId || current.port?.initialScene !== scene) return false;
        if (!ready) { setMaterialImportError(notReady); return false; }
        if (!findVisibleLesson(lesson.id, currentClasses(options.pendingTrash))) return false;
      }
      return await currentSwitchLesson.current(lesson, options, pending ? undefined : files);
    } finally {
      lessonSwitchFiles.current = null;
    }
  };

  async function followChatReference(reference: ChatReference) {
    const lesson = findVisibleLesson(reference.lessonId, currentClasses());
    if (!lesson || !await openLesson(lesson)) throw Error(t("Stundenwechsel wurde nicht ausgeführt."));
    if (reference.kind === 'lesson') return;
    await new Promise<void>((resolve, reject) => {
      setChatReference(current => {
        current?.reject(Error(t('Ein neuer Verweis wurde geöffnet.')));
        return {reference, resolve, reject};
      });
    });
  }

  const focusChatClip = liveCanvas.focusArea;
  useEffect(() => {
    if (!chatReference) return;
    const {reference, resolve, reject} = chatReference;
    if (activeLesson.id !== reference.lessonId) {
      reject(Error(t('Die Stunde wurde gewechselt.')));
      setChatReference(undefined);
      return;
    }
    if (!canvasPort) return;
    let current = true;
    void canvasPort.initialScene.waitUntilReady(8000).then(ready => {
      if (!current) return;
      try {
        if (!ready) throw Error(t('Die Fläche ist noch nicht bereit.'));
        if (reference.kind === 'material' && reference.archivePath) {
          if (!canvasPort.focusArchiveMaterial(reference.archivePath, reference.legacyFileName)) {
            setNotesAnchor(null);
            setRequestedMaterial({lessonId: reference.lessonId, path: reference.path});
            setMaterialPanelOpen(true);
          }
        } else if (reference.kind === 'clip') {
          const clip = canvasPort.inspectAgentCanvas().clips.find(item => item.id === reference.clipId);
          if (!clip) throw Error(t('Dieser Clip ist nicht mehr verfügbar.'));
          if ('elementId' in clip) {
            if (!canvasPort.focusMaterialElement(clip.elementId)) throw Error(t('Dieses Clipmaterial ist nicht mehr verfügbar.'));
          } else focusChatClip(clip);
        }
        resolve();
      } catch (reason) { reject(reason as Error); }
      finally { setChatReference(undefined); }
    });
    return () => { current = false; };
  }, [activeLesson.id, canvasPort, chatReference, focusChatClip]);

  // Read current app state after every asynchronous step; another user action wins.
  const teachingStateRef = useRef({lessonId:activeLesson.id,port:canvasPort,presenting:liveCanvas.presenting,importing:isImportingMaterial});
  teachingStateRef.current = {lessonId:activeLesson.id,port:canvasPort,presenting:liveCanvas.presenting,importing:isImportingMaterial};
  useTeachingAgent(archiveClassDefinitions !== null, async (command, expiresAt) => {
    const readyCanvas = (port: CanvasPort | null) => port?.initialScene.ready ? port.inspectAgentCanvas() : undefined;
    const context = () => {
      const state = teachingStateRef.current;
      const canvas = readyCanvas(state.port);
      return {lessonId:state.lessonId,revision:canvas?.revision ?? null,ready:Boolean(canvas),busy:canvas?.busy ?? true,
        presenting:state.presenting,persistence:canvas?.persistence ?? null};
    };
    if(command.type==='materialActivity'){
      const labels={begin:'Archiviert Material',added:'Material archiviert',clear:null,unconfirmed:'Ergebnis unbestätigt',saved:'Gespeichert · Ansicht nicht aktualisiert',failed:'Nicht übernommen'};
      const phase=command.phase==='begin'?'working':command.phase==='added'||(command.phase==='saved'&&command.materialPath)?'done':'error';
      activity.show(command.lessonId,command.operationId,labels[command.phase],phase,expiresAt,
        {source:'material',workId:command.workId,materialPath:command.materialPath});
      return {ok:true};
    }
    if (command.type === 'context') return {ok:true,context:context()};
    const initialTeacherSwitch = teacherSwitchRevision.current;
    const initialCatalog = getCurrentCatalog();
    const guardCatalog = () => {
      if (Date.now() > expiresAt) throw new Error(t("Organisationsauftrag abgelaufen."));
      if (hasPendingCatalogWrite() || getCurrentCatalog() !== initialCatalog)
        throw new Error(t("Archivnavigation wird gerade geändert oder ist noch nicht gespeichert. Erneut prüfen."));
    };
    guardCatalog();
    const profile = await loadFileArchiveProfile();
    if (!profile) throw new Error(t("Aktives Archiv ist nicht erreichbar."));
    guardCatalog();
    if(command.type==='workPhase'){
      if(!teachingCatalog(profile).lessons.some(item=>item.id===command.lessonId))throw new Error('Zielstunde fehlt oder liegt im Papierkorb.');
      if(command.action!=='finish'){
        const apply=()=>activity.work.command(command);
        const work=command.action==='start'?activity.beginWork(command.lessonId,apply):apply();
        activity.updateWork();
        return {ok:true,work:{id:work.id,lessonId:work.lessonId,scope:work.scope,outcome:work.outcome,expiresAt:work.until}};
      }
      const previous=activity.work.requireWork(command.lessonId,command.workId);
      if(previous.outcome==='finished')return {ok:true,persisted:true,work:{id:previous.id,lessonId:previous.lessonId,scope:previous.scope,outcome:previous.outcome}};
      const version=activity.work.check(command.lessonId,command.workId);
      const complete = (paths?: ReadonlySet<string>) => {
        const work=activity.work.finish(command.lessonId,command.workId,version,paths);
        activity.updateWork();
        return {ok:true,persisted:true,work:{id:work.id,lessonId:work.lessonId,scope:work.scope,outcome:work.outcome}};
      };
      if(previous.scope==='archive'){
        activity.work.archivePaths(command.lessonId,command.workId);
        const collection=await loadLessonMaterials(command.lessonId,AbortSignal.timeout(Math.max(1,expiresAt-Date.now())));
        guardCatalog();
        return complete(new Set(collection.materials.map(material=>material.path)));
      }
      const initial=teachingStateRef.current, port=initial.port;
      const revision=port?.inspectAgentCanvas().revision;
      const guard=()=>{
        guardCatalog();
        const state=teachingStateRef.current;
        if(!port||state.port!==port||state.lessonId!==command.lessonId||state.presenting||state.importing||
          port.inspectAgentCanvas().busy||port.inspectAgentCanvas().revision!==revision||port.getUnsavedInteractiveHtmlChangeCount())
          throw new Error('Zielstunde öffnen und laufende Bearbeitung oder Präsentation beenden. Stand vor Abschluss erneut prüfen.');
        if(activity.work.check(command.lessonId,command.workId)!==version)throw new Error('Arbeitsphase während des Abschlusses verändert.');
      };
      guard();
      try{await port!.flushPersistence();}catch(error){
        activity.work.fail(command.lessonId,command.workId,hasArchivedMaterial(previous)?
          'Material archiviert · Canvas noch nicht bestätigt':'Übernommen · noch nicht gespeichert');
        activity.updateWork();throw error;
      }
      guard();
      const persistence=port!.inspectAgentCanvas().persistence;
      if(persistence.pending||persistence.state!=='saved'||!persistence.archiveRevision)throw new Error('Speicherung der Unterrichtsfläche noch nicht bestätigt.');
      return complete();
    }
    if (command.type === 'requestMaterialDeletion') {
      const guard = () => {
        guardCatalog();
        const state = teachingStateRef.current;
        const canvas = readyCanvas(state.port);
        if (!state.port || state.lessonId !== command.lessonId || canvas?.revision !== command.expectedRevision
          || canvas.busy || state.presenting || state.importing || initialTeacherSwitch !== teacherSwitchRevision.current
          || deletionRequest || document.querySelector('dialog[open]')
          || !teachingCatalog(profile).lessons.some(item => item.id === command.lessonId)) {
          throw new Error(t("Lehreransicht wurde verändert oder wird gerade bedient. Kontext erneut lesen."));
        }
        return state.port;
      };
      guard();
      const {basis, materials} = await loadLessonMaterials(command.lessonId, AbortSignal.timeout(Math.max(1, expiresAt - Date.now())));
      const material = materials.find(item => item.path === command.path);
      if (!material) throw new Error(t("Das Material wurde geändert. Bitte erneut prüfen."));
      const identity = lessonMaterialIdentities(materials, basis.archivePath)(material);
      const placements = guard().countArchiveMaterial(identity.archivePath, identity.legacyFileName);
      setDeletionRequest({lessonId: command.lessonId, basis, material, placements, revision: command.expectedRevision});
      setMaterialPanelOpen(true);
      return {ok: true, confirmationRequested: true, persisted: false};
    }
    if (command.type === 'openLesson') {
      const target = teachingCatalog(profile).lessons.find(item => item.id === command.lessonId);
      if (!target) throw new Error(t("Zielstunde fehlt oder liegt im Papierkorb."));
      const lesson = profile.catalog.lessons.find(item => item.id === target.id)!;
      const guard = () => {
        guardCatalog();
        const state = teachingStateRef.current, current = readyCanvas(state.port);
        if (teacherSwitchRevision.current !== initialTeacherSwitch || state.lessonId !== command.expectedLessonId
          || (current?.revision ?? null) !== command.expectedRevision || current?.busy || state.importing)
          throw new Error(t("Lehreransicht wurde verändert oder wird gerade bedient. Kontext erneut lesen."));
        if (state.lessonId !== target.id && (liveCanvas.room.state.active || state.port?.getUnsavedInteractiveHtmlChangeCount()))
          throw new Error(t("Stundenwechsel benötigt eine Entscheidung in der App: laufende Präsentation oder ungespeicherte HTML-Eingaben."));
      };
      guard();
      if (!await openLesson(lesson, { agentGuard: guard })) throw new Error(t("Stundenwechsel wurde nicht ausgeführt."));
      adoptArchiveProfile(profile);
      setMaterialRefreshRevision(revision => revision + 1);
      return {ok:true,opened:true,lesson:target};
    }
    adoptArchiveProfile(profile);
    setMaterialRefreshRevision(revision => revision + 1);
    return {ok:true,refreshed:true,context:context()};
  },activity.disconnectWork);

  const importMaterialFiles = async (files: readonly File[], point?: { clientX: number; clientY: number }, signal?: AbortSignal) => {
    if (!canvasPort || isImportingMaterial || files.length === 0) return false;
    if (files.some(file => isDocxFileName(file.name))) {
      setMaterialImportError(wordDocumentImportHint);
      return false;
    }
    setIsImportingMaterial(true);
    setMaterialImportError(null);
    const placeFiles = async () => {
      const visualAssets: CanvasImageAsset[] = [];
      let mediaIndex = 0;
      for (const file of files) {
        signal?.throwIfAborted();
        const uploaded = await uploadLessonMaterial(activeLesson.id, file, signal);
        const removals = await loadMaterialRemovals(signal);
        signal?.throwIfAborted();
        await canvasPort.applyArchiveMaterialRemovals(removals);
        signal?.throwIfAborted();
        if (uploaded.material.kind === "audio") {
          canvasPort.placeAudio({
            archiveMaterialPath: uploaded.archiveMaterialPath,
            fileName: uploaded.material.name,
            lessonId: activeLesson.id,
            materialPath: uploaded.material.path,
            mimeType: uploaded.material.mimeType,
          }, point ? { clientX: point.clientX + mediaIndex * 28, clientY: point.clientY + mediaIndex * 28 } : undefined);
          mediaIndex += 1;
          continue;
        }
        if (uploaded.material.kind === "video") {
          canvasPort.placeVideo({
            archiveMaterialPath: uploaded.archiveMaterialPath,
            fileName: uploaded.material.name,
            lessonId: activeLesson.id,
            materialPath: uploaded.material.path,
            mimeType: uploaded.material.mimeType,
          }, point ? { clientX: point.clientX + mediaIndex * 28, clientY: point.clientY + mediaIndex * 28 } : undefined);
          mediaIndex += 1;
          continue;
        }
        if (uploaded.material.kind !== "image" && uploaded.material.kind !== "pdf") {
          throw new Error(t("Die Datei wurde nicht als unterstütztes Material erkannt."));
        }
        const archivedFile = new File([file], uploaded.material.name, {
          type: uploaded.material.mimeType,
          lastModified: file.lastModified,
        });
        const assets = await materialFilesToCanvasImages([archivedFile]);
        visualAssets.push(...assets.map((asset) => ({
          ...asset,
          source: {
            ...asset.source,
            archiveMaterialPath: uploaded.archiveMaterialPath,
            fileName: uploaded.material.name,
          },
        })));
      }
      signal?.throwIfAborted();
      if (visualAssets.length > 0) await canvasPort.placeImages(visualAssets, point, signal);
    };

    // Decoding and browser storage can outlive a network abort. Late results must not place an image.
    let rejectOnAbort: (() => void) | undefined;
    try {
      if (signal) {
        const aborted = new Promise<never>((_, reject) => {
          rejectOnAbort = () => reject(signal.reason);
          signal.addEventListener("abort", rejectOnAbort, { once: true });
        });
        await Promise.race([placeFiles(), aborted]);
      } else {
        await placeFiles();
      }
      setMaterialRefreshRevision((revision) => revision + 1);
      return true;
    } catch (error) {
      console.error(t("Material konnte nicht importiert werden."), error);
      setMaterialImportError(error instanceof Error
        ? error.message
        : "Das Material konnte nicht in die Stunde übernommen werden.");
      if (signal) setMaterialRefreshRevision(revision => revision + 1);
      return false;
    } finally {
      if (rejectOnAbort) signal?.removeEventListener("abort", rejectOnAbort);
      setIsImportingMaterial(false);
    }
  };

  const startFilePlacement = (files: readonly File[], point?: { clientX: number; clientY: number }) => {
    const switching = lessonSwitchFiles.current;
    if (!canvasPort || isImportingMaterial || placingChatMaterial.current || !files.length || activeFilePlacement.current || switching?.placement) return;
    const controller = new AbortController();
    const placement = { controller, finished: importMaterialFiles(files, point, controller.signal) };
    activeFilePlacement.current = placement;
    // Keep the accepted operation on the switch even if it finishes before the first board ACK.
    if (switching) switching.placement = placement;
    void placement.finished.finally(() => { activeFilePlacement.current = null; });
  };

  const importLessonMaterial = async (
    sourceLessonId: string,
    material: LessonMaterial,
    point?: CanvasViewportPoint | (() => CanvasViewportPoint | undefined),
    archiveMaterialPath?: string,
  ) => {
    if (!canvasPort || isImportingMaterial || (typeof point !== 'function' && placingChatMaterial.current)) {
      if (typeof point === 'function') throw Error(t("Die Fläche ist noch nicht bereit."));
      return;
    }
    setIsImportingMaterial(true);
    setMaterialImportError(null);
    const placementPoint = () => typeof point === 'function' ? point() : point;
    try {
      await canvasPort.applyArchiveMaterialRemovals(await loadMaterialRemovals());
      if (material.kind === "audio") {
        if (!archiveMaterialPath) throw new Error(t("Dem Audiomaterial fehlt der Archivpfad."));
        canvasPort.placeAudio({
          archiveMaterialPath,
          fileName: material.name,
          lessonId: sourceLessonId,
          materialPath: material.path,
          mimeType: material.mimeType,
        }, placementPoint());
        return;
      }
      if (material.kind === "video") {
        if (!archiveMaterialPath) throw new Error(t("Dem Videomaterial fehlt der Archivpfad."));
        canvasPort.placeVideo({
          archiveMaterialPath,
          fileName: material.name,
          lessonId: sourceLessonId,
          materialPath: material.path,
          mimeType: material.mimeType,
        }, placementPoint());
        return;
      }
      if (material.kind === "interactive") {
        if (!archiveMaterialPath) throw new Error(t("Dem interaktiven Material fehlt der Archivpfad."));
        canvasPort.placeInteractiveHtml({
          archiveMaterialPath,
          id: material.id,
          title: material.name,
          lessonId: sourceLessonId,
          entry: material.entry,
          print: material.print,
          defaultViewport: material.defaultViewport,
        }, placementPoint());
        return;
      }
      if (material.kind === "link") {
        if (!archiveMaterialPath) throw new Error(t("Dem Link fehlt der Archivpfad."));
        if (material.provider === "youtube") {
          canvasPort.placeYouTube({
            archiveMaterialPath,
            title: material.name,
            url: material.url,
            videoId: material.videoId,
          }, placementPoint());
        } else {
          canvasPort.placeLink({
            archiveMaterialPath,
            label: material.name,
            url: material.url,
          }, placementPoint());
        }
        return;
      }
      const file = await lessonMaterialToFile(sourceLessonId, material);
      const assets = await materialFilesToCanvasImages([file]);
      await canvasPort.placeImages(assets.map((asset) => ({
        ...asset,
        source: {
          ...asset.source,
          ...(archiveMaterialPath ? { archiveMaterialPath } : {}),
        },
      })), point);
    } catch (error) {
      if (typeof point === "function") throw error;
      console.error(t("Archivmaterial konnte nicht geöffnet werden."), error);
      setMaterialImportError(error instanceof Error
        ? error.message
        : "Das Archivmaterial konnte nicht geöffnet werden.");
    } finally {
      setIsImportingMaterial(false);
    }
  };

  const addLessonMaterialLink = async (
    url: string,
    point?: { clientX: number; clientY: number },
    label?: string,
  ) => {
    if (!canvasPort || isImportingMaterial) throw new Error(t("Die Fläche ist noch nicht bereit."));
    setIsImportingMaterial(true);
    setMaterialImportError(null);
    try {
      const saved = await saveLessonMaterialLink(activeLesson.id, url);
      await canvasPort.applyArchiveMaterialRemovals(await loadMaterialRemovals());
      if (saved.material.provider === "youtube") {
        canvasPort.placeYouTube({
          archiveMaterialPath: saved.archiveMaterialPath,
          title: saved.material.name,
          url: saved.material.url,
          videoId: saved.material.videoId,
        }, point);
      } else {
        canvasPort.placeLink({
          archiveMaterialPath: saved.archiveMaterialPath,
          label: label?.trim() || saved.material.name,
          url: saved.material.url,
        }, point);
      }
      setMaterialRefreshRevision((revision) => revision + 1);
    } catch (error) {
      console.error(t("Link konnte nicht hinzugefügt werden."), error);
      const materialError = error instanceof Error ? error : new Error(t("Link konnte nicht hinzugefügt werden."));
      setMaterialImportError(materialError.message);
      throw materialError;
    } finally {
      setIsImportingMaterial(false);
    }
  };

  function setChatMaterialDrag(offer?: ChatMaterialOffer) {
    draggedChatMaterial.current = offer;
    setChatMaterialDragging(Boolean(offer));
    setChatDropOutline(undefined);
  }

  function canPlaceChatMaterial(offer: ChatMaterialOffer) {
    const current = teachingStateRef.current;
    return current.lessonId === offer.lessonId && !!current.port?.initialScene.ready
      && !current.presenting && !current.importing && !lessonSwitchFiles.current
      && lessonChat.isCurrent(offer.conversationId, offer.connectionId, offer.lessonId);
  }

  async function placeChatMaterial(offer: ChatMaterialOffer, point?: CanvasViewportPoint, archiveOnly = false) {
    const port = canvasPort;
    const switchRevision = teacherSwitchRevision.current;
    if (!port || !canPlaceChatMaterial(offer) || placingChatMaterial.current) {
      throw Error(t('Übernahme nicht bestätigt. Prüfe zuerst die Zielstunde.'));
    }
    function checkTarget() {
      if (teacherSwitchRevision.current !== switchRevision || teachingStateRef.current.port?.initialScene !== port?.initialScene
        || lessonSwitchFiles.current || teachingStateRef.current.presenting
        || !lessonChat.isCurrent(offer.conversationId, offer.connectionId, offer.lessonId)) {
        throw Error(t('Die Stunde wurde gewechselt.'));
      }
    }
    const anchor = point && port.anchorMaterialDrop(point);
    placingChatMaterial.current = true;
    setMaterialImportError(null);
    try {
      let targetPath: string;
      let adoptedPaths: string[] | undefined;
      let existing = false;
      const source = offer.source;
      if (source && 'path' in source) {
        targetPath = source.path;
        existing = true;
      } else if (source) {
        const draft = 'file' in source ? source.file : await chatAction<{name: string; data: string; type: string}>(
          'context-read', {lessonId: offer.lessonId, id: source.savedId}, offer.connectionId);
        checkTarget();
        const file = new File([Uint8Array.from(atob(draft.data), byte => byte.charCodeAt(0))], draft.name, {type: draft.type});
        const upload = await uploadLessonMaterial(offer.lessonId, file);
        targetPath = upload.material.path;
        existing = !upload.created;
      } else {
        const {artifact, alreadyArchived} = await chatAction<{artifact: {references?: ChatReference[]}; alreadyArchived?: boolean}>('artifact-adopt',
          {conversationId: offer.conversationId, artifactId: offer.artifactId, lessonId: offer.lessonId, recoverMaterial: offer.recoverMaterial}, offer.connectionId);
        // The default is the student material. A drag can also select the solution.
        const reference = artifact.references?.[offer.referenceIndex ?? 0];
        adoptedPaths = artifact.references?.flatMap(ref => ref.kind === 'material' ? [ref.path] : []);
        if (reference?.kind !== 'material' || reference.lessonId !== offer.lessonId) throw Error(t('Ergebnis nicht verfügbar'));
        targetPath = reference.path;
        existing = !!alreadyArchived;
      }
      checkTarget();
      const collection = await loadLessonMaterials(offer.lessonId);
      checkTarget();
      const material = collection.materials.find(candidate => candidate.path === targetPath);
      if (!material || collection.lessonId !== offer.lessonId) throw Error(t('Ergebnis nicht verfügbar'));
      if (archiveOnly) {
        setChatTransferNotice({message: existing ? t('Bereits im Materialarchiv') : t('Im Materialarchiv gespeichert'),
          lessonId: offer.lessonId, paths: adoptedPaths});
        return;
      }
      const identity = lessonMaterialIdentities(collection.materials, collection.basis.archivePath)(material);
      const path = identity.archivePath;
      if (teachingStateRef.current.importing) throw Error(t("Die Fläche ist noch nicht bereit."));
      if ([identity, ...identity.copies ?? []].some(item => port.hasArchiveMaterial(item.archivePath, item.legacyFileName))) {
        setPendingMaterialDuplicate({lessonId: offer.lessonId, sourceLessonId: offer.lessonId, material,
          archiveMaterialPath: path, point: point && {clientX: point.clientX, clientY: point.clientY}});
        return;
      }
      await importLessonMaterial(offer.lessonId, material, () => {
        checkTarget();
        return anchor?.();
      }, path);
    } finally {
      placingChatMaterial.current = false;
      setMaterialRefreshRevision(revision => revision + 1);
      lessonChat.refresh();
    }
  }

  async function transferChatMaterial(offer: ChatMaterialOffer, archiveOnly: boolean, point?: CanvasViewportPoint) {
    setChatTransferNotice(undefined);
    try { await placeChatMaterial(offer, point, archiveOnly); }
    catch (error) {
      setChatTransferNotice({message: error instanceof Error ? error.message : t('Ergebnis nicht verfügbar')});
      throw error;
    }
  }

  function chatTargetDrag(event: ReactDragEvent<HTMLElement>) {
    if (!event.dataTransfer.types.includes(chatMaterialDragMime) || !(event.target instanceof Element)) return;
    const target = event.target.closest('.lesson-material-panel[data-state="open"], [data-chat-archive], [data-chat-board]');
    if (!target || target.closest('[inert]')) return;
    event.preventDefault();
    event.stopPropagation();
    setChatDropOutline(undefined);
    const offer = draggedChatMaterial.current;
    if (!offer || placingChatMaterial.current || !canPlaceChatMaterial(offer)) {
      event.dataTransfer.dropEffect = 'none';
      return;
    }
    event.dataTransfer.dropEffect = 'copy';
    if (event.type !== 'drop') return;
    setChatMaterialDrag();
    if (event.dataTransfer.getData(chatMaterialDragMime) === offer.artifactId) {
      void transferChatMaterial(offer, !target.hasAttribute('data-chat-board')).catch(() => {});
    }
  }

  function isChatMaterialTarget(event: ReactDragEvent<HTMLElement>) {
    return event.target instanceof Element && !!event.target.closest('.canvas-engine')
      && !event.target.closest('[inert], button, input, textarea, select, [role=dialog], [contenteditable=true]');
  }

  const isSupportedMaterialTransfer = (event: ReactDragEvent<HTMLElement>) => (
    event.dataTransfer.types.includes("Files") || event.dataTransfer.types.includes(lessonMaterialDragMime)
  );

  const handleMaterialDragEnter = (event: ReactDragEvent<HTMLElement>) => {
    if (!isSupportedMaterialTransfer(event)) return;
    if (event.target instanceof Element && event.target.closest(".lesson-material-panel")) return;
    event.preventDefault();
    event.stopPropagation();
    materialDragDepth.current += 1;
    setIsMaterialDragActive(true);
  };

  const handleMaterialDragLeave = (event: ReactDragEvent<HTMLElement>) => {
    if (!isSupportedMaterialTransfer(event)) return;
    event.preventDefault();
    event.stopPropagation();
    materialDragDepth.current = Math.max(0, materialDragDepth.current - 1);
    if (materialDragDepth.current === 0) setIsMaterialDragActive(false);
  };

  const handleMaterialDrop = (event: ReactDragEvent<HTMLElement>) => {
    if (event.dataTransfer.types.includes(chatMaterialDragMime)) {
      event.preventDefault();
      event.stopPropagation();
      const offer = draggedChatMaterial.current;
      setChatMaterialDrag();
      if (!offer || !isChatMaterialTarget(event) || event.dataTransfer.getData(chatMaterialDragMime) !== offer.artifactId) return;
      void transferChatMaterial(offer, false, event).catch(() => {});
      return;
    }
    if (!isSupportedMaterialTransfer(event)) return;
    if (event.target instanceof Element && event.target.closest(".lesson-material-panel")) return;
    event.preventDefault();
    event.stopPropagation();
    materialDragDepth.current = 0;
    setIsMaterialDragActive(false);
    const point = { clientX: event.clientX, clientY: event.clientY };
    const materialPayload = parseLessonMaterialDragPayload(event.dataTransfer.getData(lessonMaterialDragMime));
    if (materialPayload) {
      if (materialPayload.archiveMaterialPath && canvasPort?.hasArchiveMaterial(materialPayload.archiveMaterialPath, materialPayload.legacyFileName)) {
        setPendingMaterialDuplicate({ lessonId: activeLesson.id, sourceLessonId: materialPayload.lessonId,
          material: materialPayload.material, archiveMaterialPath: materialPayload.archiveMaterialPath, point });
        return;
      }
      void importLessonMaterial(
        materialPayload.lessonId,
        materialPayload.material,
        point,
        materialPayload.archiveMaterialPath,
      );
      return;
    }
    startFilePlacement(Array.from(event.dataTransfer.files), point);
  };

  const forwardCanvasPaste = (target: Element, sceneText: string) => {
    const data = new DataTransfer();
    data.setData("text/plain", sceneText);
    const event = new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: data });
    forwardedCanvasPastes.current.add(event);
    target.dispatchEvent(event);
  };

  const pasteEditableImages = async (
    target: Element,
    scene: NonNullable<ReturnType<typeof readImageClipboardScene>>,
    sourceLessonId?: string,
  ) => {
    if (!canvasPort || isImportingMaterial || archivingImagePaste.current) return;
    const targetIsCurrent = () => target.isConnected && teachingStateRef.current.lessonId === activeLesson.id;
    if (!targetIsCurrent()) return;
    archivingImagePaste.current = true;
    setIsImportingMaterial(true);
    setMaterialImportError(null);
    try {
      const sceneText = await archiveImagePaste(scene, activeLesson.id, sourceLessonId);
      if (!targetIsCurrent()) return;
      await canvasPort.applyArchiveMaterialRemovals(await loadMaterialRemovals());
      if (targetIsCurrent()) forwardCanvasPaste(target, sceneText);
    } catch (error) {
      console.error(t("Material konnte nicht importiert werden."), error);
      setMaterialImportError(error instanceof Error ? error.message : t("Material konnte nicht importiert werden."));
    } finally {
      setMaterialRefreshRevision(revision => revision + 1);
      setIsImportingMaterial(false);
      archivingImagePaste.current = false;
    }
  };

  const handleMaterialPaste = (event: ReactClipboardEvent<HTMLElement>) => {
    if (forwardedCanvasPastes.current.has(event.nativeEvent)) return;
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest("input, textarea, [contenteditable='true']")) return;
    const canvasTarget = target?.closest(".canvas-engine") ? target : null;
    const sceneText = event.clipboardData.getData("text/plain");
    // Legacy clipboards may contain editable scene data and an exported PNG.
    if (hasCanvasClipboardData(sceneText)) {
      if (!canvasTarget) return;
      const scene = readImageClipboardScene(sceneText);
      if (!scene && event.clipboardData.files.length === 0) return;
      event.preventDefault();
      event.stopPropagation();
      if (scene) void pasteEditableImages(canvasTarget, scene);
      else forwardCanvasPaste(canvasTarget, sceneText);
      return;
    }
    const files = imageFilesFromClipboard(event.clipboardData);
    if (files.length > 0) {
      // Capture external images before Excalidraw's document-level paste handler;
      // its image tool stays hidden while Tafelraum owns asset persistence.
      event.preventDefault();
      event.stopPropagation();
      void (async () => {
        if (files.length === 1 && canvasTarget) {
          const copy = await internalSceneForPastedImage(files[0]);
          if (!canvasTarget.isConnected || teachingStateRef.current.lessonId !== activeLesson.id) return;
          if (copy?.lessonId === activeLesson.id) {
            forwardCanvasPaste(canvasTarget, copy.sceneText);
            return;
          }
          const scene = copy && readImageClipboardScene(copy.sceneText);
          if (scene) {
            await pasteEditableImages(canvasTarget, scene, copy.lessonId);
            return;
          }
        }
        await importMaterialFiles(files);
      })();
      return;
    }

    if (!target?.closest(".canvas-engine")) return;
    const webUrl = webLinkFromClipboard(event.clipboardData);
    if (!webUrl) return;
    event.preventDefault();
    event.stopPropagation();
    const point = lastCanvasPointerRef.current ?? {
      clientX: window.innerWidth / 2,
      clientY: window.innerHeight / 2,
    };
    if (youtubeLinkFromClipboard(event.clipboardData)) {
      void addLessonMaterialLink(webUrl, point).catch(() => undefined);
      return;
    }
    const workspaceRect = workspaceRef.current?.getBoundingClientRect();
    const editorWidth = 340;
    const editorHeight = 58;
    const margin = 16;
    const localX = workspaceRect ? point.clientX - workspaceRect.left : point.clientX;
    const localY = workspaceRect ? point.clientY - workspaceRect.top : point.clientY;
    const availableWidth = workspaceRect?.width ?? window.innerWidth;
    const availableHeight = workspaceRect?.height ?? window.innerHeight;
    const preferredY = localY + 14;
    setPendingCanvasLink({
      anchor: {
        x: Math.min(Math.max(localX, margin), Math.max(margin, availableWidth - editorWidth - margin)),
        y: Math.min(
          Math.max(preferredY + editorHeight > availableHeight - margin ? localY - editorHeight - 14 : preferredY, margin),
          Math.max(margin, availableHeight - editorHeight - margin),
        ),
      },
      label: "",
      point,
      url: webUrl,
    });
  };

  // Fast Refresh can retain the pre-metadata lesson object while replacing the catalog module.
  const activeLessonDate = activeLesson.metadata
    ? activeLesson.metadata.scheduledFor
    : findLesson(activeLesson.id, lessonClasses).metadata.scheduledFor;
  const combinedSaveFeedback = (catalogSaveFailed || privateNotesStatus === 'error') ? 'error'
    : privateNotesStatus === 'saving' && !['error', 'browser-only'].includes(archiveSaveFeedback ?? '') ? 'saving' : archiveSaveFeedback;
  const showSceneLoading = waitingForSourceScene && (!combinedSaveFeedback || combinedSaveFeedback === "checking");
  const ArchiveFeedbackIcon = showSceneLoading ? LoaderCircle : combinedSaveFeedback ? archiveSaveFeedbackIcon[combinedSaveFeedback] : null;

  const mac = /Mac|iPhone|iPad/.test(navigator.platform);
  const command = mac ? "⌘" : t("Strg");
  const visibilityButton = (
    <button
      className="toolbar-visibility-button"
      type="button"
      aria-label={t("Werkzeugleiste ausblenden")}
      aria-keyshortcuts="^"
      onClick={toggleToolbarVisibility}
    >
      <FluentToolbarIcon name={toolbar === "top" ? "chevronUp" : toolbar === "left" ? "chevronLeft" : toolbar === "right" ? "chevronRight" : "chevronDown"}/>
    </button>
  );

  return (
    <main className="app-shell" onDragOverCapture={chatTargetDrag} onDropCapture={chatTargetDrag} data-lesson-chat={lessonChat.enabled ? (chatOpen ? "open" : "closed") : undefined}
      style={lessonChat.enabled ? {"--lesson-chat-expanded-width":
        `min(${chatWidth}px, 43vw, max(250px, calc(100vw - var(--archive-offset) - ${toolbar === "left" || toolbar === "right" ? 344 : 260}px)))`} as CSSProperties : undefined}>
      <div className="lesson-chat-teacher-shell" data-dock={toolbarVisible ? toolbar : undefined} inert={chatWorkspaceVisible} data-chat-drag={chatMaterialDragging || undefined}>
      <DesktopPersistenceGuard draftsSaved={lessonChat.draftsSaved} flush={async () => {
        if (!canvasPort || isImportingMaterial || canvasPort.inspectAgentCanvas().busy) {
          throw new Error(t("Eine Canvasaktion läuft noch. Bitte danach erneut beenden."));
        }
        if (canvasPort.getUnsavedInteractiveHtmlChangeCount() > 0 && !window.confirm(t("Nicht gespeicherte Eingaben in interaktiven Materialien verwerfen und beenden?"))) {
          throw new Error(t("Beenden abgebrochen."));
        }
        liveCanvas.room.stop();
        await flushNotes();
        await canvasPort.flushPersistence();
        await flushArchiveWrites();
        if (hasPendingCatalogWrite()) throw new Error(t("Die Unterrichtsorganisation ist noch nicht gespeichert."));
      }}/>
      <NativeUiLanguage/>
      <header className="topbar">
        <div className="topbar-leading">
          {activeLessonDate && (
            <time
              className="lesson-date-meta"
              dateTime={activeLessonDate}
              aria-label={t("Unterrichtsdatum {0}", formatLessonDate(activeLessonDate))}
            >
              <Icon name="calendar"/>
              <span>{formatLessonDate(activeLessonDate)}</span>
            </time>
          )}
        </div>
        <h1 className="topbar-lesson-title" title={lessonTitle}>{lessonTitle}</h1>
        <div className="topbar-actions">
          <div className="presentation-actions" role="group" aria-label={t("Präsentationswerkzeuge")}>
            <LiveCanvasControls live={liveCanvas}/>
          </div>
          {ArchiveFeedbackIcon && <div
              className="save-status"
              data-state={showSceneLoading ? "checking" : combinedSaveFeedback}
              role={combinedSaveFeedback === "error" ? "alert" : "status"}
              aria-label={combinedSaveFeedback === "browser-only"
                ? t("Änderungen konnten nicht in das Unterrichtsarchiv geschrieben werden.")
                : undefined}
            >
              <ArchiveFeedbackIcon aria-hidden="true"/>
              <span>{showSceneLoading ? t("Tafel wird geladen …") : combinedSaveFeedback && t(archiveSaveFeedbackCopy[combinedSaveFeedback])}</span>
              {canvasRevisionConflict && <button className="action-button" type="button"
                title={t("Aktuellen Entwurf sichern, Stunde neu laden und eine Fassung wählen")}
                onClick={async () => {
                  try {
                    if (!canvasPort || isImportingMaterial) throw new Error(t("Eine Canvasaktion läuft noch. Bitte danach erneut versuchen."));
                    if (canvasPort.getUnsavedInteractiveHtmlChangeCount() > 0 && !window.confirm(t("Nicht gespeicherte Eingaben in interaktiven Materialien verwerfen und neu laden?"))) return;
                    liveCanvas.room.stop();
                    await flushNotes();
                    if (hasPendingCatalogWrite()) throw new Error(t("Die Unterrichtsorganisation ist noch nicht gespeichert."));
                    await canvasPort.cacheRecoveryDraft();
                    window.location.reload();
                  } catch (error) { window.alert(error instanceof Error ? error.message : t("Entwurf konnte nicht gesichert werden. Die Stunde bleibt geöffnet.")); }
                }}>{t("Konflikt lösen")}</button>}
            </div>}
          <span className="topbar-utility-divider" aria-hidden="true"/>
          <div className="topbar-utility-group">
            <SettingsMenu
              lessonChat={lessonChat}
              onAgentRights={setAgentRightsTrigger}
              presenting={liveCanvas.presenting}
              onTheme={setTheme}
              onThemeVariant={(variant) => setThemeVariants((current) => ({ ...current, [theme]: variant }))}
              theme={theme}
              themeVariant={themeVariant}
            />
            <ActionButton icon="fullscreen" label={isFullscreen ? t("Vollbild verlassen") : t("Vollbild")} shortcut={{ aria: "V", display: "V" }} onClick={toggleFullscreen}/>
          </div>
        </div>
      </header>

      {studentsEditor && <CourseStudentsEditor key={studentsEditor.classId} classId={studentsEditor.classId} anchor={studentsEditor.anchor}
        onClose={() => setStudentsEditor(null)}/>}
      {notesAnchor && <StudentNotes key={activeLesson.id} lessonId={activeLesson.id} anchor={notesAnchor}
        onClose={() => setNotesAnchor(null)} onEditStudents={classId => {
          setStudentsEditor({ classId, anchor: notesAnchor }); setNotesAnchor(null);
        }}/>}
      <ArchiveNavigation
        activities={activity.byLesson}
        onEditStudents={(classId, anchor) => { setNotesAnchor(null); setMaterialPanelOpen(false); setStudentsEditor({ classId, anchor }); }}
        classesEditable={archiveClassDefinitions !== null}
        onClassSave={async (id, label, previousLabel) => {
          const classes = await saveFileArchiveClass(id, label, previousLabel);
          setArchiveClassDefinitions(classes);
          setActiveClassId(id);
          writeBrowserCache("tafelraum-active-class", id);
        }}
        activeClassId={activeClassId}
        activeLessonId={activeLesson.id}
        isOpen={archiveOpen}
        lessonClasses={lessonClasses}
        onArchiveItemTrash={trashArchiveItem}
        onClassSelect={(id) => { setActiveClassId(id); writeBrowserCache("tafelraum-active-class", id); }}
        onDuplicateArchiveItem={duplicateArchiveItem}
        onLessonCreate={createLesson}
        onLessonRename={renameLesson}
        onLessonSelect={openLesson}
        onOrderChange={changeArchiveOrder}
        onPasteArchiveItem={pasteArchiveItem}
        onSeriesCreate={createSeries}
        onSeriesRename={renameSeries}
        onSubjectCreate={createSubject}
        onSubjectRename={renameSubject}
        onTrashRestore={restoreTrashItem}
        trashItems={localLessonCatalog.trash}
      />

      <button
        ref={archiveToggleButtonRef}
        className="archive-toggle"
        type="button"
        aria-controls="archive-navigation"
        aria-expanded={archiveOpen}
        aria-label={archiveOpen ? t("Unterricht schließen") : t("Unterricht öffnen")}
        title={archiveOpen ? t("Unterricht schließen") : t("Unterricht öffnen")}
        onClick={toggleArchive}
      >
        <span className="archive-toggle-icon archive-toggle-icon-close" aria-hidden="true">
          <Icon name="archiveClose"/>
        </span>
        <span className="archive-toggle-icon archive-toggle-icon-open" aria-hidden="true">
          <Icon name="archiveOpen"/>
        </span>
      </button>

      <section
        ref={workspaceRef}
        className={`workspace${isMaterialDragActive ? " is-material-dragging" : ""}${materialPanelOpen ? " is-material-panel-open" : ""}`}
        data-chat-material-drag={chatMaterialDragging || undefined}
        aria-label={t("Arbeitsfläche")}
        onDragEnterCapture={handleMaterialDragEnter}
        onDragLeaveCapture={event => {
          if (event.dataTransfer.types.includes(chatMaterialDragMime)) {
            if (!(event.relatedTarget instanceof Element) || !event.relatedTarget.closest('.canvas-engine')) setChatDropOutline(undefined);
          } else handleMaterialDragLeave(event);
        }}
        onDragOverCapture={(event) => {
          if (event.dataTransfer.types.includes(chatMaterialDragMime)) {
            const offer = draggedChatMaterial.current;
            if (!offer || !isChatMaterialTarget(event) || placingChatMaterial.current || !canPlaceChatMaterial(offer)) {
              setChatDropOutline(undefined);
              return;
            }
            event.preventDefault();
            event.stopPropagation();
            event.dataTransfer.dropEffect = 'copy';
            const bounds = event.currentTarget.getBoundingClientRect();
            const size = offer.kind === 'audio' ? {width: audioPlayerWidth, height: audioPlayerHeight}
              : offer.kind === 'video' ? {width: videoPlayerWidth, height: videoPlayerHeight}
              : offer.imageSize ? displaySize({pixelWidth: offer.imageSize.width, pixelHeight: offer.imageSize.height})
              : offer.kind === 'worksheet' || offer.pdf ? {width: 480, height: 680} : {width: 480, height: 320};
            const zoom = zoomPercent / 100;
            const width = size.width * zoom, height = size.height * zoom;
            setChatDropOutline({left: event.clientX - bounds.left - width / 2, top: event.clientY - bounds.top - height / 2, width, height});
            return;
          }
          if (!isSupportedMaterialTransfer(event)) return;
          if (event.target instanceof Element && event.target.closest(".lesson-material-panel")) return;
          event.preventDefault();
          event.stopPropagation();
          event.dataTransfer.dropEffect = "copy";
        }}
        onDropCapture={handleMaterialDrop}
        onPasteCapture={handleMaterialPaste}
        onPointerMoveCapture={(event) => {
          if (!(event.target instanceof Element) || !event.target.closest(".canvas-engine")) return;
          lastCanvasPointerRef.current = { clientX: event.clientX, clientY: event.clientY };
        }}
      >
        {chatDropOutline && <div className="chat-material-drop-outline" style={chatDropOutline} aria-hidden="true"/>}
        <CanvasSurface
          key={activeLesson.id}
          activeShape={activeShape}
          activeTool={activeTool}
          canvasBackgroundColor={canvasBackgroundColor}
          lessonId={activeLesson.id}
          lessonSeed={activeLesson.seed}
          markerColor={markerColor.value}
          markerStrokeWidth={toolContext.markerStrokeWidth}
          materialShadows={true}
          getFocusViewport={() => {
            const bounds = workspaceRef.current?.getBoundingClientRect();
            const panel = workspaceRef.current?.querySelector('.lesson-material-panel[data-state="open"]')?.getBoundingClientRect();
            return bounds ? { left: bounds.left, top: bounds.top, height: bounds.height,
              width: Math.max(1, (panel?.left ?? bounds.right) - bounds.left) } : undefined;
          }}
          onMaterialFocusChange={setFocusedMaterialUsage}
          onMaterialUsageChange={setCanvasMaterialUsage}
          onPortReady={setCanvasPort}
          onLiveApiReady={setLiveApi}
          onTimerRuntimeReady={onTimerRuntimeReady}
          onLiveInkPreviewChange={liveCanvas.room.setInkPreview}
          clipControls={liveCanvas.clipControls}
          materialControls={liveCanvas.materialControls}
          laserControls={laser}
          onShapeColorChange={(color) => {
            const option = shapeColorOptions.find((candidate) => candidate.value.toLowerCase() === color.toLowerCase());
            if (option) setShapeColorId(option.id);
          }}
          onTemporaryPanChange={setTemporaryHandActive}
          onToolChange={syncToolFromCanvas}
          onZoomChange={setZoomPercent}
          penColor={penColor.value}
          penStrokeWidth={toolContext.penStrokeWidth}
          shapeColor={shapeColor.value}
          shapeFill={shapeFill}
          theme={theme}
          onShapeFillChange={setShapeFill}
        />
        {pendingCanvasLink && (
          <form
            className="canvas-link-label-editor"
            style={{ left: pendingCanvasLink.anchor.x, top: pendingCanvasLink.anchor.y }}
            onPointerDown={(event) => event.stopPropagation()}
            onSubmit={(event) => {
              event.preventDefault();
              const pending = pendingCanvasLink;
              const label = pending.label.trim();
              if (!label || isImportingMaterial) return;
              void addLessonMaterialLink(pending.url, pending.point, label)
                .then(() => setPendingCanvasLink(null))
                .catch(() => undefined);
            }}
          >
            <Link2 aria-hidden="true" strokeWidth={1.8}/>
            <input
              autoFocus
              aria-label={t("Linktext")}
              maxLength={160}
              placeholder={t("Was soll angezeigt werden?")}
              title={pendingCanvasLink.url}
              value={pendingCanvasLink.label}
              disabled={isImportingMaterial}
              onChange={(event) => setPendingCanvasLink((current) => current ? {
                ...current,
                label: event.target.value,
              } : null)}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  event.preventDefault();
                  setPendingCanvasLink(null);
                  return;
                }
                if (event.key === "Enter") {
                  event.preventDefault();
                  event.currentTarget.form?.requestSubmit();
                }
              }}
            />
            <button
              type="submit"
              aria-label={t("Link platzieren")}
              title={t("Link platzieren")}
              disabled={!pendingCanvasLink.label.trim() || isImportingMaterial}
            >
              <Check aria-hidden="true" strokeWidth={2}/>
            </button>
            <button
              type="button"
              aria-label={t("Link verwerfen")}
              title={t("Link verwerfen")}
              disabled={isImportingMaterial}
              onClick={() => setPendingCanvasLink(null)}
            >
              <X aria-hidden="true" strokeWidth={1.9}/>
            </button>
          </form>
        )}
        <dialog ref={duplicateDialog} className="interactive-reset-dialog lesson-material-remove-dialog"
          aria-labelledby="material-duplicate-title"
          onCancel={() => setPendingMaterialDuplicate(null)}
          onKeyDown={event => event.stopPropagation()}>
          <div className="interactive-reset-dialog__copy">
            <h2 id="material-duplicate-title">{t("Material")} {pendingMaterialDuplicate ? lessonMaterialDisplayName(pendingMaterialDuplicate.material) : ""} {t("ist bereits im Canvas. Nochmal hinzufügen?")}</h2>
          </div>
          <div className="interactive-reset-dialog__actions">
            <button type="button" autoFocus onClick={() => setPendingMaterialDuplicate(null)}>{t("Abbrechen")}</button>
            <button type="button" onClick={() => {
              const pending = pendingMaterialDuplicate;
              setPendingMaterialDuplicate(null);
              if (pending && pending.lessonId === activeLesson.id) void importLessonMaterial(
                pending.sourceLessonId, pending.material, pending.point, pending.archiveMaterialPath);
            }}>{t("Nochmal hinzufügen")}</button>
          </div>
        </dialog>
        {materialPanelPresent && (
          <LessonMaterialPanel
            lessonId={activeLesson.id}
            open={materialPanelOpen}
            importing={isImportingMaterial}
            countPlacements={canvasPort?.countArchiveMaterial}
            requestedRemoval={deletionRequest?.lessonId === activeLesson.id ? deletionRequest : undefined}
            onRemovalShown={() => setDeletionRequest(undefined)}
            onRemove={async (material, request) => {
              if (!canvasPort) throw new Error(t("Die Fläche ist noch nicht bereit."));
              await canvasPort.flushPersistence();
              if (request && (teachingStateRef.current.lessonId !== request.lessonId || teachingStateRef.current.port !== canvasPort
                || canvasPort.inspectAgentCanvas().revision !== request.revision || teachingStateRef.current.presenting)) {
                throw new Error(t("Lehreransicht wurde verändert oder wird gerade bedient. Kontext erneut lesen."));
              }
              const { removals, boardChange } = await removeLessonMaterial(activeLesson.id, material.path, request);
              await canvasPort.applyArchiveMaterialRemovals(removals, boardChange);
              setMaterialRefreshRevision(revision => revision + 1);
            }}
            onLocate={(path, legacyFileName) => { canvasPort?.focusArchiveMaterial(path, legacyFileName); }}
            requestedMaterial={requestedMaterial?.lessonId === activeLesson.id ? requestedMaterial : undefined}
            focusedMaterialUsage={focusedMaterialUsage}
            materialUsage={canvasMaterialUsage}
            refreshRevision={materialRefreshRevision}
            onAddLink={addLessonMaterialLink}
            onClose={() => setMaterialPanelOpen(false)}
            onInsert={(material, archiveMaterialPath) => void importLessonMaterial(
              activeLesson.id,
              material,
              undefined,
              archiveMaterialPath,
            )}
            onPickDevice={() => materialInputRef.current?.click()}
            onConnectPhone={mobileCapture.state.configured ? () => {
              setMobileCaptureOpen(true);
              if (!mobileCapture.state.session) void mobileCapture.change(activeLesson.id);
            } : undefined}
            panelRef={materialPanelRef}
            positionHandle={materialPositionHandle}
            manualPosition={Boolean(materialPosition)}
            style={workspaceChromeLayout ? {
              width: workspaceChromeLayout.materialWidth,
              top: workspaceChromeLayout.materialTop,
              right: workspaceChromeLayout.materialRight,
              bottom: "auto",
              height: workspaceChromeLayout.materialHeight,
            } : undefined}
          />
        )}
        <MobileCaptureControls capture={mobileCapture} open={mobileCaptureOpen} onClose={() => setMobileCaptureOpen(false)}
          lessonId={activeLesson.id} lessonTitle={lessonTitle}/>
        <AgentActivityDock dockRef={agentActivityDockRef}
          item={agentTarget && !repeatsChatNotice ? agentStatus : undefined}
          target={agentTarget && agentTarget.id !== activeLesson.id ? agentTarget.title : undefined}
          onOpenTarget={agentTarget ? () => void openLesson(agentTarget) : undefined}/>
        {showDevControls && (
          <div className="canvas-zoom-controls" role="group" aria-label={t("Canvas-Zoom")}>
            <button
              className="canvas-zoom-button"
              type="button"
              aria-label={t("Verkleinern")}
              title={t("Verkleinern")}
              disabled={!canvasPort || zoomPercent <= minToolbarZoomPercent}
              onClick={() => canvasPort?.zoomOut()}
            >
              <Minus aria-hidden="true" strokeWidth={2}/>
            </button>
            <button
              className="canvas-zoom-value"
              type="button"
              aria-label={t("Zoom auf 100 Prozent zurücksetzen, aktuell {0} Prozent", zoomPercent)}
              title={t("Auf 100 % zurücksetzen")}
              disabled={!canvasPort}
              onClick={() => canvasPort?.resetZoom()}
            >
              {zoomPercent} %
            </button>
            <button
              className="canvas-zoom-button"
              type="button"
              aria-label={t("Vergrößern")}
              title={t("Vergrößern")}
              disabled={!canvasPort || zoomPercent >= maxToolbarZoomPercent}
              onClick={() => canvasPort?.zoomIn()}
            >
              <Plus aria-hidden="true" strokeWidth={2}/>
            </button>
          </div>
        )}
        {materialImportError && (
          <div className="material-import-error" role="alert">
            {t(materialImportError)}
          </div>
        )}
        {pendingDock && <div className="dock-preview" data-side={pendingDock} aria-hidden="true"/>}
      </section>

      <nav
        ref={toolbarRef}
        className={`toolbar${dragPoint ? " is-dragging" : ""}${!toolbarVisible ? " is-concealed" : ""}${!dragPoint && (openColorTool || activeTool === "shape" || insertMenu) ? " has-context-options" : ""}`}
        aria-label={t("Werkzeuge")}
        aria-hidden={!toolbarVisible}
        inert={!toolbarVisible}
      >
        <button
          ref={toolbarDragHandleRef}
          className="drag-handle"
          type="button"
          aria-label={t("Werkzeugleiste verschieben")}
          onPointerDown={startToolbarDrag}
          onKeyDown={dockToolbarWithKeyboard}
        >
          <GripVertical aria-hidden="true" strokeWidth={2}/>
        </button>
        {hasOverflow && (
          <button
            className="toolbar-overflow-button"
            type="button"
            aria-label={t("Vorherige Werkzeuge")}
            disabled={!toolbarOverflow.backward}
            onClick={() => scrollToolbar(-1)}
          >
            <FluentToolbarIcon name={isVerticalToolbar ? "chevronUp" : "chevronLeft"}/>
          </button>
        )}
        <div className="toolbar-items" ref={toolbarItemsRef}>
          <div className="tool-group">
            {tools.map((tool) => (
              <ToolButton
                key={tool.id}
                {...tool}
                active={!laser.active && !liveCanvas.creatingClip && (temporaryHandActive ? "hand" : activeTool) === tool.id}
                color={tool.id === "pen" ? penColor.value : tool.id === "marker" ? markerColor.value : undefined}
                optionsOpen={openColorTool === tool.id}
                shapeAppearance={tool.id === "shape"
                  ? { color: shapeColor.value, fillMode: shapeFill, shape: activeShape }
                  : undefined}
                onSelect={(tool, trigger) => {laser.cancel(); liveCanvas.setCreatingClip(false); selectTool(tool, trigger);}}
              />
            ))}
          </div>
          <div className="toolbar-divider" aria-hidden="true"/>
          <div className="action-group">
            <ActionButton
              icon="material"
              fluentIcon="material"
              label={isImportingMaterial ? t("Wird importiert") : t("Material hinzufügen")}
              disabled={!canvasPort || isImportingMaterial}
              expanded={materialPanelOpen}
              onClick={() => { setNotesAnchor(null); setMaterialPanelOpen((current) => !current); }}
            />
            {embeddedApps.length > 0 && <div className="embedded-app-menu" ref={appsMenuRef}>
              <ActionButton
                icon="material"
                fluentIcon="apps"
                label="Apps"
                disabled={!canvasPort}
                expanded={insertMenu === "apps"}
                onClick={() => toggleInsertMenu("apps")}
              />
            </div>}
            <div className="embedded-app-menu" ref={widgetsMenuRef}>
              <ActionButton icon="material" fluentIcon="widgets" label="Widgets"
                disabled={!canvasPort} expanded={insertMenu === "widgets"} onClick={() => toggleInsertMenu("widgets")}/>
            </div>
          </div>
          <div className="toolbar-divider" aria-hidden="true"/>
          <div className="canvas-history-actions" role="group" aria-label={t("Canvasaktionen")}>
            <LaserToolButton laser={laser} disabled={!liveApi} dock={toolbar}/>
            <LiveClipTool live={liveCanvas} iconOnly/>
            <ActionButton icon="fit" label={t("Inhalt finden")} disabled={!canvasPort} onClick={() => canvasPort?.fitToContent()} />
            <button type="button" className="student-notes-trigger" aria-label={t("Stundennotizen")} aria-expanded={Boolean(notesAnchor)}
              onClick={event => {
                const {left, top, right, bottom} = event.currentTarget.getBoundingClientRect();
                setMaterialPanelOpen(false);
                setStudentsEditor(null);
                setNotesAnchor(current => current ? null : { left, top, right, bottom, dock: toolbar });
              }}><NotebookPen size={20} strokeWidth={1.8} aria-hidden="true"/></button>
            <ActionButton icon="undo" shortcut={{ aria: `${mac ? "Meta" : "Control"}+Z`, display: `${command} Z` }} label={t("Rückgängig")} disabled={!canvasPort} onClick={() => canvasPort?.undo()} />
            <ActionButton icon="redo" shortcut={{ aria: `${mac ? "Meta" : "Control"}+Shift+Z`, display: `${command} ⇧ Z` }} label={t("Wiederholen")} disabled={!canvasPort} onClick={() => canvasPort?.redo()} />
          </div>
          {compactDock && visibilityButton}
        </div>
        {hasOverflow && (
          <button
            className="toolbar-overflow-button"
            type="button"
            aria-label={t("Weitere Werkzeuge")}
            disabled={!toolbarOverflow.forward}
            onClick={() => scrollToolbar(1)}
          >
            <FluentToolbarIcon name={isVerticalToolbar ? "chevronDown" : "chevronRight"}/>
          </button>
        )}
        {!compactDock && visibilityButton}
        {toolbarVisible && <ToolbarTooltip dock={toolbar}/>}
        {insertMenu && (
          <div
            ref={insertPopoverRef}
            className={`embedded-app-popover${insertMenu === "widgets" ? " widgets-popover" : ""}`}
            role="menu"
            aria-label={insertMenu === "apps" ? t("Apps auswählen") : t("Widgets auswählen")}
            style={insertMenuStyle}
          >
            {insertMenu === "widgets" ? <button type="button" role="menuitem" aria-label={t("Timer einfügen")} onClick={() => {
              canvasPort?.placeTimer(); setInsertMenu(null);
            }}><Timer aria-hidden="true"/><span>Timer</span></button> : embeddedApps.map((app) => (
              <button
                type="button"
                role="menuitem"
                aria-label={t("{0} auf der Fläche öffnen", app.name)}
                key={app.id}
                onClick={() => {
                  canvasPort?.placeEmbeddedApp(app.id);
                  setInsertMenu(null);
                }}
              >
                <img src={app.iconUrl} alt=""/>
                <span>{app.name}</span>
              </button>
            ))}
          </div>
        )}
        {activeTool === "shape" && !dragPoint && (
          <ShapeOptions
            activeShape={activeShape}
            color={shapeColor.id}
            fillMode={shapeFill}
            onColorSelect={selectShapeColor}
            onFillSelect={selectShapeFill}
            onSelect={selectShape}
          />
        )} 
        {openColorTool && toolColorAnchor && !dragPoint && (
          <ToolInkOptions
            anchor={toolColorAnchor}
            tool={openColorTool}
            colors={openColorTool === "pen" ? currentPenColors : markerColors}
            selectedColor={openColorTool === "pen" ? penColor.id : markerColor.id}
            selectedStrokeSize={openColorTool === "pen" ? penStrokeSizeId : markerStrokeSizeId}
            onColorSelect={(color) => selectToolColor(openColorTool, color)}
            onStrokeSizeSelect={(sizeId) => selectToolStrokeSize(openColorTool, sizeId)}
          />
        )}
      </nav>

      {!toolbarVisible && <button
        ref={toolbarRecallRef}
        className="toolbar-recall"
        type="button"
        aria-label={t("Werkzeugleiste einblenden")}
        aria-keyshortcuts="^"
        title={t("Werkzeugleiste einblenden (^)")}
        onClick={toggleToolbarVisibility}
      ><FluentToolbarIcon name="toolbarToggle"/></button>}

      <input
        ref={materialInputRef}
        className="material-file-input"
        type="file"
        aria-label={t("Material auswählen")}
        accept=".pdf,application/pdf,image/png,image/jpeg,image/webp,.mp3,.m4a,.aac,.wav,.ogg,.oga,.opus,.webm,.flac,audio/*,.mp4,video/mp4"
        multiple
        onChange={(event) => {
          const files = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = "";
          startFilePlacement(files);
        }}
      />

      </div>

      {lessonChat.enabled && <LessonChatPanel chat={lessonChat} canvasUsage={canvasMaterialUsage} materialRevision={materialRefreshRevision} materialActions={{onDrag: setChatMaterialDrag, onPlace: offer => transferChatMaterial(offer, false), onArchive: offer => transferChatMaterial(offer, true)}} lessonId={chatViewLessonId} open={chatOpen} workspace={chatWorkspaceVisible} width={chatWidth}
        lessonName={id => {
          const lesson = findVisibleLesson(id, lessonClasses);
          if (!lesson) return;
          const group = lessonClasses.find(item => item.id === lesson.classId);
          const subject = group?.subjects.find(item => item.id === lesson.subjectId);
          const series = subject?.series.find(item => item.id === lesson.seriesId);
          return [lesson.title, group?.label, subject?.label, series?.label].filter(Boolean).join(' · ');
        }}
        onResize={width => setChatWidth(Math.max(lessonChatWidth.min, Math.min(lessonChatWidth.max, width)))}
        onOpenChange={setChatOpen} onWorkspaceChange={setChatWorkspace} onFollow={followChatReference} onAgentRights={setAgentRightsTrigger}/>}
      {chatMaterialDragging && <div className="chat-drop-targets" data-full={chatWorkspaceVisible || undefined} aria-hidden="true">
        <span data-chat-archive>{t('Materialarchiv')}</span>
        {chatWorkspaceVisible && <span data-chat-board>{t('Canvas')}</span>}
      </div>}
      {chatTransferNotice && <div role="status" className="chat-transfer-notice">{chatTransferNotice.message}</div>}
      {agentRightsTrigger && <AgentRightsDialog chat={lessonChat} trigger={agentRightsTrigger}
        onClose={() => setAgentRightsTrigger(undefined)}/>}

    </main>
  );
}
