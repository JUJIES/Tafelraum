import { archiveId, archiveKey } from "./archive-session.ts";
import { HeaderWordmark } from "./HeaderWordmark";
import { ShapeStyleControls } from "./canvas/ShapeStyleControls";
import { restoreToolCursor } from "./tool-cursor";
import { waitForPanelMotion } from "./panel-motion";
import { clearNeighborImages, neighborIds, prepareNeighbors } from "./canvas/neighbor-images";
import {PerformanceSettings} from './PerformanceSettings';
import {supportsPerformance, archiveSize, measurePhase, performanceContext} from './desktop-performance';
import {useExternalMaterialDrop} from './useExternalMaterialDrop';
import {canvasDrop, externalLanding, flyMaterial} from './material-motion';
import { Suspense, useSyncExternalStore } from "react";
import {resolveChatMaterial, type ChatMaterialOffer} from './chat-material-transfer';
import {useChatReference} from './useChatReference';
import {useChatMaterialDrop} from './useChatMaterialDrop';
import {LessonChatPanel, lessonChatWidth} from './LessonChatPanel';
import {AgentRightsDialog} from './AgentRightsDialog';
import {LessonChatSettings} from './LessonChatSettings';
import {lessonChatMode, lessonChatSettingsReturn, useLessonChat, type LessonChat} from './lesson-chat-client';
import { useToolbarMotion } from "./useToolbarMotion";
import { MaterialGlyph, CenterGlyph, PuzzleGlyph } from "./ToolbarIcons";
import { PrimaryArt } from "./PrimaryGestures";
import {CoverButton,useCoverControls} from "./canvas/CoverButton";
import { prepareCatalogDraft, useLessonCatalog } from "./useLessonCatalog";
import { readBrowserCache, writeBrowserCache } from "./browser-cache.ts";
import { NativeUiLanguage } from "./NativeUiLanguage";
import {UnsavedInteractiveInput,useArchiveBackupFlush} from "./useArchiveBackupFlush";
import {ArchiveManager,confirmArchive,type ArchiveControl} from "./ArchiveManager";
import {backupAvailable} from "./ArchiveBackup";
import { useInterfaceZoom } from "./useInterfaceZoom";
import { LanguageSettings } from "./LanguageSettings";
import { t, useUiLocale } from "./i18n";
import { DistributionSettings } from "./DistributionSettings";
import { LessonPackageReview, type LessonTransfer } from "./LessonPackageDialog";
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
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent as ReactDragEvent } from "react";
import {
  AlertTriangle,
  CalendarDays,
  Check,
  ChevronDown,
  Circle,
  CircleCheck,
  CloudOff,
  Diamond,
  Download,
  FilePlus2,
  Focus,
  GripVertical,
  PanelRightClose,
  PencilRuler,
  Link2,
  LoaderCircle,
  Maximize,
  Minus,
  Moon,
  NotebookPen,
  Plus,
  Redo2,
  RectangleHorizontal,
  FolderOpen as ArchiveFolder,
  Settings,
  Dices, Calculator,
  Timer,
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
import { persistArchiveCopy } from "./archive-copy";
import type { BasicShape, CanvasPort, CanvasViewportPoint, CanvasTool, CanvasToolContext, ShapeBorder, ShapeFillMode } from "./canvas/canvas-port";
import { flushAndCheckForPendingDraft } from "./canvas/canvas-persistence";
import {
  defaultToolStrokeSizeId,
  toolStrokeWidth,
  type InkTool,
  type ToolStrokeSizeId,
} from "./canvas/tool-stroke-widths";
import { emptyCanvasMaterialUsage, type CanvasMaterialUsage } from "./canvas/material-usage";
import { shapeColorOptions, shapeStrokeColor, type ShapeStyleChange } from "./canvas/shape-colors";
import { hasCanvasClipboardData, materialFileKind, materialFilesFromClipboard, webLinkFromClipboard, youtubeLinkFromClipboard } from "./clipboard-import";
import { readImageClipboardScene, type ImageClipboardScene } from "./canvas/archive-image-paste";
import { LessonMaterialPanel } from "./LessonMaterialPanel";
import { useMaterialPosition } from "./useMaterialPosition";
import { MobileCaptureControls, useMobileCapture } from "./MobileCaptureControls";
import { LessonNotes, type NotesAnchor } from "./LessonNotes";
import { flushNotes, notesStatus, subscribeNotes } from "./lesson-notes";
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
import { beginSceneRead, type OpeningScene } from "./canvas/canvas-initial-data";
import {
  loadFileArchiveProfile,
  saveFileArchiveClass,
  subscribeArchiveFileState,
  flushArchiveWrites,
  waitForCatalogWrites,
  hasCanvasRevisionConflict,
  type ArchiveFileState,
} from "./archive-file-persistence";
import {
  loadLessonMaterials,
  removeLessonMaterial,
  lessonMaterialDisplayName,
  lessonMaterialDragMime,
  parseLessonMaterialDragPayload,
  lessonMaterialIdentities,
  type MaterialDeletionRequest,
  type LessonMaterial,
} from "./lesson-materials";
import { placeArchivedMaterial, placeLessonMaterial, type PlacementInput } from "./material-placement";
import { MaterialLoadStatus, type ReportMaterialLoad } from "./MaterialLoadStatus";
import { isDocxFileName, wordDocumentImportHint } from "../material-upload.mjs";
import { useToolbarDock } from "./useToolbarDock";
import { type ToolbarPosition } from "./toolbar-docking";
import { toolbarWindow, toolbarOverflowState, toolbarScrollDistance, type ToolbarOverflowState } from "./toolbar-overflow";
import { desktopClipShortcutDecision, desktopFullscreenShortcutDecision, desktopSelectionRotationShortcutDecision, desktopToolShortcutDecision, desktopToolShortcuts } from "./tool-shortcuts";
import { planWorkspaceChromeLayout, type WorkspaceChromeLayout } from "./workspace-chrome-layout";
import { ColoredPencilIcon } from "./icons/ColoredPencilIcon";
import {
  FluentHighlighterIcon,
  FluentShapeIcon,
  FluentToolbarIcon,
  type FluentToolbarIconName,
} from "./icons/FluentToolbarIcon";
import type { WheelRuntime } from "./widgets/wheel/runtime";
import type { CalculatorRuntime } from "./widgets/calculator/runtime";
import type { TimerRuntime } from "./widgets/timer";
import { embeddedApps } from "./embedded-apps";
import {
  canvasBackgrounds,
  isTheme,
  type Theme,
} from "./theme-preferences";

type ToolId = CanvasTool;

type InsertMenuAnchor = { x: number; y: number };
type ShapeToolAppearance = { color: string; strokeColor: string; fillMode: ShapeFillMode; shape: BasicShape };
type PendingCanvasLink = {
  lessonId: string;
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
  return Boolean(target.closest("input, textarea, select, [contenteditable='true'], dialog[open], .lesson-notes-popup"));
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

const activeClassStorageKey = archiveKey("tafelraum-active-class");
const activeLessonStorageKey = archiveKey("surface-lab-active-lesson");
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

// Routine autosaves can emit several states while the visible status stays
// unchanged. Subscribe here so those events never invalidate the teacher shell.
function ArchiveSaveStatus({ lessonId, catalogSaveFailed, waitingForSourceScene, onResolveConflict }: {
  lessonId: string;
  catalogSaveFailed: boolean;
  waitingForSourceScene: boolean;
  onResolveConflict(): void;
}) {
  useUiLocale();
  const [privateNotesStatus, setPrivateNotesStatus] = useState(notesStatus);
  useEffect(() => subscribeNotes(() => setPrivateNotesStatus(notesStatus())), []);
  const [archiveFileState, setArchiveFileState] = useState<ArchiveFileState>("checking");
  const [archiveSaveFeedback, setArchiveSaveFeedback] = useState<ArchiveSaveFeedback | null>(null);
  const archiveSaveFailurePendingRef = useRef(false);
  const [canvasRevisionConflict, setCanvasRevisionConflict] = useState(false);
  useEffect(() => subscribeArchiveFileState(state => {
    setArchiveFileState(state);
    setCanvasRevisionConflict(hasCanvasRevisionConflict(lessonId));
  }), [lessonId]);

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

  const combinedSaveFeedback = (catalogSaveFailed || privateNotesStatus === 'error') ? 'error'
    : privateNotesStatus === 'saving' && !['error', 'browser-only'].includes(archiveSaveFeedback ?? '') ? 'saving' : archiveSaveFeedback;
  const showSceneLoading = waitingForSourceScene && (!combinedSaveFeedback || combinedSaveFeedback === "checking");
  const ArchiveFeedbackIcon = showSceneLoading ? LoaderCircle : combinedSaveFeedback ? archiveSaveFeedbackIcon[combinedSaveFeedback] : null;
  if (!ArchiveFeedbackIcon) return null;
  return (
    <div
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
        onClick={onResolveConflict}>{t("Konflikt lösen")}</button>}
    </div>
  );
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

function ShapeToolIcon(appearance: ShapeToolAppearance) {
  return <FluentShapeIcon {...appearance}/>;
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
      data-tool={id}
      data-color-tool={color ? id : undefined}
      data-tool-color={color === "#111111" ? "black" : undefined}
      style={style}
      data-shortcut={shortcut?.mode === "temporary" ? t("Leertaste halten") : shortcut?.display}
      onClick={(event) => onSelect(id, event.currentTarget)}
    >
      {id === "hand" ? null : color && (id === "pen" || id === "marker")
        ? <ToolInkIcon name={id}/>
        : shapeAppearance
          ? <ShapeToolIcon {...shapeAppearance}/>
          : <ToolbarToolIcon id={id as Exclude<ToolId, InkTool | "shape">}/>
      }
      <PrimaryArt tool={id} shape={shapeAppearance?.shape} color={shapeAppearance?.color}/>
    </button>
  );
}

function ActionButton({ icon, fluentIcon, label, shortcut, disabled = false, expanded, onClick }: { icon: IconName; fluentIcon?: FluentToolbarIconName; label: string; shortcut?: { aria: string; display: string }; disabled?: boolean; expanded?: boolean; onClick?: () => void }) {
  useUiLocale();
  return (
    <button data-action={icon} data-chat-archive={fluentIcon === 'material' || undefined} className="action-button icon-only" type="button" aria-expanded={expanded} aria-keyshortcuts={shortcut?.aria} aria-label={t(label)} data-shortcut={shortcut?.display} title={icon === "fullscreen" ? `${t(label)} (${shortcut?.display})` : undefined} disabled={disabled} onClick={onClick}>
      {fluentIcon === "material" ? <MaterialGlyph/> : fluentIcon === "widgets" ? <PuzzleGlyph/>
        : icon === "fit" ? <CenterGlyph/> : fluentIcon ? <FluentToolbarIcon name={fluentIcon}/> : <Icon name={icon}/>}
    </button>
  );
}

function SettingsMenu({ archivesDialog, onActiveName, flushBackup, onTheme, theme, presenting, lessonChat, onAgentRights }: {
  lessonChat: LessonChat;
  onAgentRights(trigger: HTMLButtonElement): void;
  archivesDialog: React.RefObject<ArchiveControl | null>;
  onActiveName(name:string):void;
  flushBackup(intent:'backup'|'switch'):Promise<void>;
  presenting: boolean;
  onTheme(theme: Theme): void;
  theme: Theme;
}) {
  useUiLocale();
  const zoom = useInterfaceZoom();
  const [open, setOpen] = useState(lessonChatSettingsReturn);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const flushAllWindows=useArchiveBackupFlush(flushBackup);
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
      const root = rootRef.current;
      if (event.key !== "Escape" || root?.querySelector("dialog[open]")
        || document.querySelector(".agent-rights-dialog[open]")) return;
      if (root?.contains(document.activeElement)) {
        event.stopPropagation();
        triggerRef.current?.focus({ preventScroll: true });
      }
      setOpen(false);
    };
    window.addEventListener("pointerdown", closeOutside, true);
    window.addEventListener("keydown", closeWithEscape, true);
    return () => {
      window.removeEventListener("pointerdown", closeOutside, true);
      window.removeEventListener("keydown", closeWithEscape, true);
    };
  }, [open]);

  return (
    <div className="settings-menu" ref={rootRef} data-owns-escape={open || update.open || undefined}>
      <button
        ref={triggerRef}
        data-ui="settings-toggle"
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
        <div data-ui="settings" className="settings-popover" role="group" aria-label={t("Einstellungen")}>
          <section className="settings-section" aria-labelledby="settings-appearance-title">
            <h2 id="settings-appearance-title">{t("Darstellung")}</h2>
            <ThemeSwitch theme={theme} onTheme={onTheme}/>
            {zoom && <label className="settings-select-row">
              <span>{t("App-Zoom")}</span>
              <span className="settings-select-control">
                <select value={zoom.percent} onChange={event => zoom.select(Number(event.target.value))}>
                  {zoom.options.map(percent => <option key={percent} value={percent}>{percent} %</option>)}
                </select>
                <ChevronDown aria-hidden="true"/>
              </span>
            </label>}
            <LanguageSettings/>
          </section>
          <section className="settings-section" aria-labelledby="settings-assistant-title">
            <h2 id="settings-assistant-title">{t("Unterrichtsassistent")}</h2>
            <LessonChatSettings chat={lessonChat} onAgentRights={onAgentRights}/>
            <DistributionSettings showUnavailable={Boolean(lessonChatMode && lessonChatMode !== 'personal')}/>
          </section>
          <div className="settings-section">
            {backupAvailable()&&<button type="button" className="settings-option" aria-haspopup="dialog"
              onClick={()=>{setOpen(false);triggerRef.current?.focus();archivesDialog.current?.open()}}>
              <span>{t("Unterrichtsarchive")}</span><ArchiveFolder size={20} aria-hidden="true"/>
            </button>}
            <ShortcutHelp/>
            {supportsPerformance && <PerformanceSettings/>}
            <button className="settings-option settings-version" type="button" aria-haspopup="dialog"
              onClick={() => { setOpen(false); update.show(); }}>
              <span>{t("Über Tafelraum")}</span>
              {availableUpdate && <Download size={18} aria-hidden="true"/>}
            </button>
          </div>
        </div>
      )}
      {backupAvailable()&&<ArchiveManager onActiveName={onActiveName} control={archivesDialog} flush={flushAllWindows}/>}
      <DesktopUpdateMenu update={update} returnFocusRef={triggerRef}/>
    </div>
  );
}

function ShapeOptions({ activeShape, color, fillMode, border, onChange, onSelect }: {
  activeShape: BasicShape;
  color: string;
  fillMode: ShapeFillMode;
  border: ShapeBorder;
  onChange(change: ShapeStyleChange): void;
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
      <ShapeStyleControls shape={activeShape} color={color} fillMode={fillMode} border={border} onChange={onChange}/>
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
      <span>{t("Tag / Nacht")}</span>
      <span className="theme-switch-control" aria-hidden="true">
        <span className="theme-switch-icon theme-switch-sun"><Icon name="sun"/></span>
        <span className="theme-switch-icon theme-switch-moon"><Icon name="moon"/></span>
        <span className="theme-switch-thumb"/>
      </span>
    </button>
  );
}

type LessonSwitchOptions = { agentGuard?: () => void; pendingTrash?: ArchiveTrashItem[] };

type MaterialPlacement = { controller: AbortController; finished: Promise<boolean> };
type LessonSwitchState = { placement: MaterialPlacement | null };

async function waitForMaterialPlacement(placement: MaterialPlacement) {
  const timeout = window.setTimeout(() => placement.controller.abort(new Error(
    t("Der Dateiimport dauert zu lange. Bitte den Materialbestand prüfen und den Stundenwechsel erneut versuchen."),
  )), 120_000);
  try { return await placement.finished; }
  finally { window.clearTimeout(timeout); }
}

function confirmDiscardHtmlChanges(count: number) {
  if (!count) return true;
  const materialLabel = count === 1
    ? t("einem interaktiven Material")
    : t("{0} interaktiven Materialien", count);
  return window.confirm(
    t("Ungespeicherte Inhalte in {0}\n\nBeim Stundenwechsel gehen dort Eingaben oder Spielstände verloren, weil das Speichern ausgeschaltet ist. Trotzdem wechseln?", materialLabel),
  );
}

// Keep the catalog lookup independent of the current editor and its event handlers.
function chatLessonNames(lessonClasses: LessonClass[]) {
  return (id: string) => {
    const lesson = findVisibleLesson(id, lessonClasses);
    if (!lesson) return;
    const group = lessonClasses.find(item => item.id === lesson.classId);
    const subject = group?.subjects.find(item => item.id === lesson.subjectId);
    const series = subject?.series.find(item => item.id === lesson.seriesId);
    return [lesson.title, group?.label, subject?.label, series?.label].filter(Boolean).join(' · ');
  };
}

const noSceneSubscription = () => () => {};

export function App({ lessonButton: LessonButton, materialDropGuide, onPracticeCanvas, simulateRoom }: {
  simulateRoom?: boolean;
  onPracticeCanvas?: (lessonId: string, port: CanvasPort, camera: Pick<ExcalidrawImperativeAPI, "getSceneElements" | "getAppState" | "updateScene">) => () => void;
  lessonButton?: React.ComponentType<{ prepare: () => Promise<boolean>; disabled: boolean }>;
  materialDropGuide?: {
    connect(anchor: CanvasPort["anchorMaterialDrop"]): () => void;
    snap(path: string, point: CanvasViewportPoint): CanvasViewportPoint | undefined;
  };
}) {
  useUiLocale();
  // Remember the requested lesson until file-defined classes have loaded.
  const [initialStoredLessonId] = useState(() => readBrowserCache(activeLessonStorageKey));
  const {
    localLessonCatalog, getCurrentCatalog, archiveClassDefinitions, browserStartClasses, setArchiveClassDefinitions,
    catalogSaveFailed, persistLessonCatalog, adoptArchiveProfile, restoreInitialProfile, hasPendingCatalogWrite,
  } = useLessonCatalog();
  useEffect(() => { archiveSize(localLessonCatalog.lessons.length); }, [localLessonCatalog]);
  const lessonClasses = useMemo(
    () => buildLessonClasses(localLessonCatalog, archiveClassDefinitions ?? browserStartClasses),
    [archiveClassDefinitions, browserStartClasses, localLessonCatalog],
  );
  const reviewLesson = useRef<((request:LessonTransfer)=>void) | null>(null);
  const openReview = (request:LessonTransfer)=>reviewLesson.current?.(request);
  const chatLessonName = useMemo(() => chatLessonNames(lessonClasses), [lessonClasses]);
  const [openingBoard, setOpeningBoard] = useState<OpeningScene>();
  const [activeLesson, setActiveLesson] = useState(() => initialStoredLessonId ? findLesson(initialStoredLessonId, lessonClasses) : defaultLesson);
  const [failedOpening, setFailedOpening] = useState<{ lessonId: string; message: string }>();
  const openingError = failedOpening?.lessonId === activeLesson.id ? failedOpening : null;
  const visibleLesson = useMemo(
    () => findVisibleLesson(activeLesson.id, lessonClasses),
    [activeLesson.id, lessonClasses],
  );
  const lessonTitle = visibleLesson?.title ?? activeLesson.title;
  const [activeClassId, setActiveClassId] = useState(activeLesson.classId);
  const archivesDialog = useRef<ArchiveControl>(null);
  const [activeArchiveName, setActiveArchiveName] = useState<string>();
  const [theme, setTheme] = useState<Theme>(initialTheme);
  const [toolbarVisible, setToolbarVisible] = useState(true);

  const [activeTool, setActiveTool] = useState<ToolId>("hand");
  const [temporaryHandActive, setTemporaryHandActive] = useState(false);
  const [activeShape, setActiveShape] = useState<BasicShape>("rectangle");
  const [shapeBorder, setShapeBorder] = useState<ShapeBorder>({});
  const [shapeFill, setShapeFill] = useState<ShapeFillMode>("empty");
  const [shapeColor, setShapeColor] = useState(shapeColorOptions[0].value);
  const [penColorId, setPenColorId] = useState<ToolColorId>("neutral");
  const [markerColorId, setMarkerColorId] = useState<ToolColorId>("yellow");
  const [penStrokeSizeId, setPenStrokeSizeId] = useState<ToolStrokeSizeId>(defaultToolStrokeSizeId);
  const [markerStrokeSizeId, setMarkerStrokeSizeId] = useState<ToolStrokeSizeId>(defaultToolStrokeSizeId);
  const [openColorTool, setOpenColorTool] = useState<InkTool | null>(null);
  const paletteScroll = useRef<{ left: number; top: number } | null>(null);
  const [toolColorAnchor, setToolColorAnchor] = useState<ToolColorAnchor | null>(null);
  const [canvasPort, setCanvasPort] = useState<CanvasPort | null>(null);
  useEffect(() => {
    if (canvasPort && materialDropGuide) return materialDropGuide.connect(canvasPort.anchorMaterialDrop);
  }, [canvasPort, materialDropGuide]);
  const activity=useAgentActivity();
  const agentStatus = activity.featured;
  const agentTarget = agentStatus && findVisibleLesson(agentStatus.lessonId, lessonClasses);
  const hostServicesEnabled = lessonChatMode !== "practice" && import.meta.env.MODE !== "static-preview";
  const currentCanvasSession = useCanvasAgent(hostServicesEnabled ? canvasPort : null, activeLesson.id, lessonTitle,activity.show);
  const [liveApi, setLiveApi] = useState<ExcalidrawImperativeAPI | null>(null);
  useEffect(() => {
    if (canvasPort && liveApi && onPracticeCanvas) return onPracticeCanvas(activeLesson.id, canvasPort, liveApi);
  }, [activeLesson.id, canvasPort, liveApi, onPracticeCanvas]);
  const liveCanvas = useLiveCanvas(liveApi, activeLesson.id, simulateRoom);
  const onWheelRuntimeReady = useCallback((runtime: WheelRuntime | null) => liveCanvas.room.attachWheels(runtime), [liveCanvas.room]);
  const onCalculatorRuntimeReady = useCallback((runtime: CalculatorRuntime | null) => liveCanvas.room.attachCalculators(runtime), [liveCanvas.room]);
  const onTimerRuntimeReady = useCallback((runtime: TimerRuntime | null) => liveCanvas.room.attachTimers(runtime), [liveCanvas.room]);
  const [zoomPercent, setZoomPercent] = useState(100);
  const reportLoad = useRef<ReportMaterialLoad>(null);
  const [isImportingMaterial, setIsImportingMaterial] = useState(false);
  const [isMaterialDragActive, setIsMaterialDragActive] = useState(false);
  const [deletionRequest, setDeletionRequest] = useState<MaterialDeletionRequest>();
  useEffect(() => { setDeletionRequest(undefined); }, [activeLesson.id]);
  // Mount on the opening click. Only the exit animation needs an intermediate state.
  const [materialPanel, setMaterialPanel] = useState<"closed" | "open" | "closing">("closed");
  const materialPanelOpen = materialPanel === "open";
  const materialPanelPresent = materialPanel !== "closed";
  const closeMaterialPanel = () => setMaterialPanel(current => current === "open" ? "closing" : current);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatWorkspace, setChatWorkspace] = useState(false);
  const [preferredChatWidth, setChatWidth] = useState<number>();
  const [windowWidth, setWindowWidth] = useState(() => window.innerWidth);
  useEffect(() => {
    const resize = () => setWindowWidth(window.innerWidth);
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);
  // Keep the guided scroll targets and lazy previews in view in the practice player.
  const chatWidth = preferredChatWidth ?? (lessonChatMode === "practice" ? lessonChatWidth.default : Math.max(lessonChatWidth.min,
    Math.min(lessonChatWidth.default, Math.round(windowWidth / 4) + 4)));
  const [requestedMaterial, setRequestedMaterial] = useState<{lessonId: string; path: string}>();
  const [agentRightsTrigger, setAgentRightsTrigger] = useState<HTMLButtonElement>();
  // Loading can finish without another App render. Bind the chat to the
  // mounted editor as soon as its scene is ready, independent of chat polls.
  const scene = canvasPort?.initialScene;
  const sceneReady = useSyncExternalStore(
    scene ? scene.subscribeReady : noSceneSubscription,
    () => scene?.ready ?? false,
  );
  const chatViewLessonId = sceneReady && visibleLesson
    ? activeLesson.id : undefined;
  const lessonChat = useLessonChat(activeLesson.id, chatViewLessonId, chatOpen || chatWorkspace);
  const chatWorkspaceVisible = lessonChat.enabled && chatWorkspace;
  useEffect(() => {
    if (!lessonChat.enabled) setChatWorkspace(false);
  }, [lessonChat.enabled]);
  const [notesAnchor, setNotesAnchor] = useState<NotesAnchor | null>(null);
  useEffect(() => { setNotesAnchor(null); }, [activeLesson.id]);
  const [insertMenu, setInsertMenu] = useState<"apps" | "widgets" | null>(null);
  const [insertMenuAnchor, setInsertMenuAnchor] = useState<InsertMenuAnchor | null>(null);
  const [compactDock, setCompactDock] = useState(false);
  const [toolbarOverflow, setToolbarOverflow] = useState<ToolbarOverflowState>({ backward: false, forward: false });
  const [materialRefreshRevision, setMaterialRefreshRevision] = useState(0);
  const mobileCapture = useMobileCapture(hostServicesEnabled);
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
  const [linkDraft, setPendingCanvasLink] = useState<PendingCanvasLink | null>(null);
  const pendingCanvasLink = linkDraft?.lessonId === activeLesson.id ? linkDraft : null;
  const [isFullscreen, setIsFullscreen] = useState(Boolean(document.fullscreenElement));
  const activePlacement = useRef<MaterialPlacement | null>(null);
  const [waitingForSourceScene, setWaitingForSourceScene] = useState(false);
  const lessonSwitch = useRef<LessonSwitchState | null>(null);
  const cancelPreparation = useRef<(() => void) | undefined>(undefined);
  useEffect(() => clearNeighborImages, []);
  useEffect(() => {
    if (!archiveClassDefinitions || !visibleLesson || onPracticeCanvas || liveCanvas.room.state.active) {
      clearNeighborImages();
      return;
    }
    if (!sceneReady || !canvasPort) return;
    const refresh = () => {
      cancelPreparation.current?.();
      if (document.hidden) {
        clearNeighborImages();
        return;
      }
      cancelPreparation.current = prepareNeighbors(activeLesson.id, neighborIds(lessonClasses, visibleLesson),
        () => Boolean(lessonSwitch.current) || canvasPort.getInkInputState().active,
        signal => waitForPanelMotion(workspaceRef.current, signal));
    };
    refresh();
    document.addEventListener("visibilitychange", refresh);
    return () => {
      document.removeEventListener("visibilitychange", refresh);
      cancelPreparation.current?.();
      cancelPreparation.current = undefined;
    };
  }, [archiveClassDefinitions, visibleLesson, onPracticeCanvas, liveCanvas.room.state.active,
    sceneReady, canvasPort, activeLesson.id, lessonClasses]);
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
  const placingChatMaterial = useRef(false);
  const forwardedCanvasPastes = useRef(new WeakSet<ClipboardEvent>());
  const showDevControls = useMemo(() => new URLSearchParams(window.location.search).get("dev") === "1", []);
  const currentPenColors = penColors[theme];
  const canvasBackgroundColor = canvasBackgrounds[theme];
  const penColor = currentPenColors.find((color) => color.id === penColorId) ?? currentPenColors[0];
  const markerColor = markerColors.find((color) => color.id === markerColorId) ?? markerColors[0];
  const laser = useLaserTool(liveApi, liveCanvas.creatingClip, temporaryHandActive);
  useEffect(()=>liveCanvas.room.attachPointer(laser.channel),[liveCanvas.room,laser.channel]);
  useHostPointer(laser.channel, liveApi, laser.active, "laser", "#08a9da", laser.style);
  const toolContext = useMemo<CanvasToolContext>(() => ({
    markerColor: markerColor.value,
    markerStrokeWidth: toolStrokeWidth("marker", markerStrokeSizeId),
    penColor: penColor.value,
    penStrokeWidth: toolStrokeWidth("pen", penStrokeSizeId),
    shape: activeShape,
    shapeColor,
    shapeFill,
    shapeBorder,
    theme,
  }), [activeShape, markerColor.value, markerStrokeSizeId, penColor.value, penStrokeSizeId, shapeColor, shapeFill, shapeBorder, theme]);

  const { toolbar, dragPoint, gripHandlers, chooser, menu: dockMenu, closeMenu: closeDockMenu, previewLabel, restore } =
    useToolbarDock(initialToolbar, toolbarVisible, () => {
      setInsertMenu(null);
      setOpenColorTool(null);
      laser.setOptions(false);
    }, workspaceRef, toolbarRef, toolbarDragHandleRef, toolbarItemsRef);
  useToolbarMotion(toolbarRef);
  const isToolbarDragging = dragPoint !== null;
  const covers = useCoverControls({
    api: liveApi, lessonId: activeLesson.id, tool: activeTool, pan: temporaryHandActive,
    disabled: !canvasPort || isToolbarDragging || liveCanvas.creatingClip || laser.active,
    select: tool => {
      setOpenColorTool(null);
      setInsertMenu(null);
      setActiveTool(tool);
      canvasPort?.selectTool(tool, toolContext);
    },
  });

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

  useLayoutEffect(() => {
    const node = toolbarItemsRef.current;
    const dock = toolbarRef.current;
    if (!node || !dock) return;
    const vertical = toolbar === "left" || toolbar === "right";
    // A reversal can arrive before React commits the previous page request.
    let lastPage: number | undefined;
    let lastCompact = compactDock;
    const updateToolbarOverflow = (scrolled = false) => {
      const bounds = dock.getBoundingClientRect();
      const extent = vertical ? bounds.height : bounds.width;
      // Keep room for the grip, both paging buttons and one full touch target.
      const compact = !vertical && extent < 5 * 48 + 10;
      const pageSize = toolbarWindow(extent, node.querySelectorAll("button").length, compactDock);
      if (!scrolled && pageSize === lastPage && compact === lastCompact) return;
      lastPage = pageSize;
      lastCompact = compact;
      setCompactDock(compact);
      // Resize whole slots before paint. Keep the last complete page until
      // React releases both controls and data-pages together. A synchronous
      // React commit here can resize the workspace during observer delivery.
      if (pageSize) dock.style.setProperty("--tool-page", pageSize + "px");
      const next = pageSize ? toolbarOverflowState({
        clientSize: pageSize,
        scrollOffset: vertical ? node.scrollTop : node.scrollLeft,
        scrollSize: vertical ? node.scrollHeight : node.scrollWidth,
      }) : { backward: false, forward: false };
      setToolbarOverflow((current) => (
        current.backward === next.backward && current.forward === next.forward ? current : next
      ));
    };
    updateToolbarOverflow();
    const [left, top] = restore.current ?? [0, 0];
    restore.current = null;
    node.scrollTo({ left, top, behavior: "instant" });
    const observer = new ResizeObserver(() => updateToolbarOverflow());
    observer.observe(dock);
    const handleScroll = () => {
      laser.setOptions(false);
      // WebKit can deliver a focus scroll after the click that opened the palette.
      const offset = paletteScroll.current;
      if (!offset || offset.left !== node.scrollLeft || offset.top !== node.scrollTop) {
        setOpenColorTool(null);
      }
      setInsertMenu(null);
      updateToolbarOverflow(true);
    };
    node.addEventListener("scroll", handleScroll, { passive: true });
    return () => {
      observer.disconnect();
      node.removeEventListener("scroll", handleScroll);
    };
  }, [toolbar, compactDock]);

  useEffect(() => {
    if (requestedMaterial && (!materialPanelOpen || requestedMaterial.lessonId !== activeLesson.id)) {
      setRequestedMaterial(undefined);
    }
  }, [activeLesson.id, materialPanelOpen, requestedMaterial]);

  useEffect(() => {
    if (materialPanel !== "closing") return;
    const exitDelay = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 180;
    const timer = window.setTimeout(() => {
      setMaterialPanel(current => current === "closing" ? "closed" : current);
    }, exitDelay);
    return () => window.clearTimeout(timer);
  }, [materialPanel]);

  useLayoutEffect(() => {
    const workspace = workspaceRef.current;
    if (!workspace || !materialPanelPresent) return;
    const updateChromeLayout = () => {
      const bounds = workspace.getBoundingClientRect();
      const obstacles = [agentActivityDockRef.current].flatMap(node => {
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
    closeDockMenu();
    const focusIsInToolbar = toolbarRef.current?.contains(document.activeElement);
    const focusIsOnRecall = document.activeElement === toolbarRecallRef.current;
    setToolbarVisible((current) => !current);
    closeDockMenu();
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

  const handleDesktopShortcut = useEffectEvent((event: globalThis.KeyboardEvent) => {
    if (chatWorkspaceVisible || event.metaKey || event.altKey
      || (event.target instanceof Element && event.target.closest('.lesson-chat-panel'))
      || isToolShortcutTextTarget(event.target) || isToolShortcutTextTarget(document.activeElement)) return;

    const consume = () => {
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    const dialogOpen = Boolean(document.querySelector("dialog[open]"));
    if (!dialogOpen && !event.shiftKey && !event.repeat && /^[1-9]$/.test(event.key)) {
      const clips = liveCanvas.clipControls;
      const action = event.ctrlKey ? clips.addSelected : clips.shortcut;
      if (action.current?.(Number(event.key))) return consume();
    }
    if (event.ctrlKey) return;

    const clip = desktopClipShortcutDecision(event);
    if (clip.suppress && !dialogOpen) {
      consume();
      restoreToolCursor();
      if (clip.select && liveCanvas.ready) {
        laser.cancel();
        setOpenColorTool(null);
        liveCanvas.setCreatingClip(true);
      }
      return;
    }
    const fullscreen = desktopFullscreenShortcutDecision(event);
    if (fullscreen.suppress) {
      consume();
      if (fullscreen.toggle) toggleFullscreen();
      return;
    }
    const rotation = desktopSelectionRotationShortcutDecision(event);
    if (rotation.direction) {
      consume();
      canvasPort?.rotateSelection(rotation.direction);
      return;
    }
    const shortcut = desktopToolShortcutDecision(event);
    if (!shortcut.suppress) return;
    // The reset layer owns tool keys even while focus is moving to its Cancel button.
    if (shortcut.tool && document.querySelector('.interactive-reset-dialog-layer [role="dialog"][aria-modal="true"]')) return;
    consume();
    restoreToolCursor();
    if (!shortcut.tool) return;
    laser.cancel();
    liveCanvas.setCreatingClip(false);
    setActiveTool(shortcut.tool);
    setOpenColorTool(null);
    canvasPort?.selectTool(shortcut.tool, toolContext);
  });

  useEffect(() => {
    window.addEventListener("keydown", handleDesktopShortcut, true);
    return () => window.removeEventListener("keydown", handleDesktopShortcut, true);
  }, []);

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

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const loaded = measurePhase('catalog');
      await prepareCatalogDraft();
      if (cancelled) return;
      const fileProfile = await loadFileArchiveProfile();
      if (cancelled) return;
      loaded?.();
      const merged = measurePhase('merge');
      const mergedCatalog = restoreInitialProfile(fileProfile);
      if (!fileProfile) {
        if(archiveId)throw Error('Missing archive profile');
        return;
      }
      const activeClasses = buildLessonClasses(mergedCatalog, fileProfile.classes);
      merged?.();
      const activeMatch = findVisibleLesson(initialStoredLessonId ?? activeLesson.id, activeClasses)
        ?? activeClasses.flatMap((lessonClass) => lessonClass.subjects.flatMap((subject) => subject.series.flatMap((series) => series.lessons)))[0];
      if (activeMatch) {
        setActiveLesson(activeMatch);
        setActiveClassId(activeMatch.classId);
      }
      const storedClassId = readBrowserCache(activeClassStorageKey);
      if (storedClassId && activeClasses.some((entry) => entry.id === storedClassId)) setActiveClassId(storedClassId);
      if(archiveId && isTauri() && !cancelled){
        const name = await confirmArchive(archiveId);
        if (!cancelled) setActiveArchiveName(name);
      }
    })().catch((error: unknown) => {
      if(archiveId && isTauri() && !cancelled)window.alert(t("Das Archiv konnte nicht vollständig geladen werden. Bitte starte Tafelraum neu."));
      console.error(t("Browserbestand konnte nicht mit dem Unterrichtsarchiv zusammengeführt werden."), error);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", canvasBackgroundColor);
    writeBrowserCache("surface-lab-theme", theme);
  }, [canvasBackgroundColor, theme]);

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
      // ToolButton handles the palette and tool together on click. Closing it
      // on pointerdown would commit an intermediate state with the old tool.
      if (event.target instanceof Element && event.target.closest(".tool-button[data-tool]")) return;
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

  const hasOverflow = toolbarOverflow.forward || toolbarOverflow.backward;
  const isVerticalToolbar = toolbar === "left" || toolbar === "right";
  const pendingDock = dragPoint;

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
      const strip = toolbarItemsRef.current;
      paletteScroll.current = strip && { left: strip.scrollLeft, top: strip.scrollTop };
      setOpenColorTool(tool);
    } else {
      setOpenColorTool(null);
    }
    canvasPort?.selectTool(tool, toolContext);
  };

  // The editor and its gesture listeners also receive this callback on
  // archive and chat updates. It only uses stable state setters.
  const syncToolFromCanvas = useCallback((tool: ToolId) => {
    setActiveTool(tool);
    setOpenColorTool(null);
  }, []);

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

  const selectShapeStyle = (change: ShapeStyleChange) => {
    const color = "color" in change ? change.color : shapeColor;
    const fill = "fillMode" in change ? change.fillMode : shapeFill;
    const border = "border" in change ? change.border
      : "color" in change && fill === "empty" ? {width: shapeBorder.width} : shapeBorder;
    setShapeFill(fill);
    setShapeColor(color);
    setShapeBorder(border);
    setActiveTool("shape");
    setOpenColorTool(null);
    canvasPort?.selectTool("shape", {
      ...toolContext, shapeColor: color, shapeFill: fill, shapeBorder: border,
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

  const unconfirmedCopy = useRef<{key:string; ids:string[]} | null>(null);
  const copyArchiveItemWithState = async (item: ArchiveClipboardItem, destination: ArchivePasteTarget | ArchiveDuplicatePlacement) => {
    await waitForCatalogWrites();
    const source = item.kind === "lesson" ? (item.selected ?? [item.lesson]).map(lesson => lesson.id)
      : item.kind === "series" ? item.series.id : item.subject.id;
    const key = JSON.stringify([item.kind, source, destination]);
    const retry = unconfirmedCopy.current;
    const sourceCatalog = getCurrentCatalog();
    if (retry && retry.key === key && retry.ids.every(id => sourceCatalog.lessons.some(lesson => lesson.id === id))) {
      if (!await persistLessonCatalog(sourceCatalog,true)) return false;
      unconfirmedCopy.current=null;
      return true;
    }
    if (hasPendingCatalogWrite()) throw new Error(t("Die Unterrichtsorganisation ist noch nicht gespeichert."));
    const sourceLessons = item.kind === "subject"
      ? item.subject.series.flatMap((series) => series.lessons)
      : item.kind === "series"
        ? item.series.lessons
        : item.selected ?? [item.lesson];
    if (sourceLessons.some((lesson) => lesson.id === activeLesson.id)) await canvasPort?.flushPersistence();

    const result = copyArchiveItem(
      sourceCatalog,
      lessonClasses,
      item,
      "target" in destination ? destination.target : destination,
      (prefix) => `${prefix}-${crypto.randomUUID()}`,
    );

    if ("target" in destination) {
      const { siblingIds, sourceId, level, parentId } = destination;
      const orderedIds = reorderSiblingIds([...siblingIds, result.rootCopyId], result.rootCopyId, sourceId, "after");
      result.catalog = withCatalogOrder(result.catalog, level, parentId, orderedIds);
    }
    // Both actions originate in the selected class. A late save must not
    // navigate back after the teacher has moved on.
    return persistArchiveCopy(result, {
      fileArchive: archiveClassDefinitions !== null,
      isCurrent: () => getCurrentCatalog() === sourceCatalog,
      persistLessonCatalog: async catalog=>{
        const ids=result.lessonCopies.map(copy=>copy.targetLessonId);
        unconfirmedCopy.current=ids.length?{key,ids}:null;
        const saved=await persistLessonCatalog(catalog,true);
        if(saved) unconfirmedCopy.current=null;
        return saved;
      },
    });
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
  const currentClasses = (pendingTrash?: ArchiveTrashItem[]) => {
    const catalog = getCurrentCatalog();
    // Reuse the projection only while both inputs still match after the save.
    if (!pendingTrash && catalog === localLessonCatalog && currentClassDefinitions.current === archiveClassDefinitions) {
      return lessonClasses;
    }
    return buildLessonClasses(pendingTrash ? pendingTrash.reduce(moveArchiveItemToTrash, catalog) : catalog,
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
    const items: ArchiveTrashItem[] = target.kind === "lesson" && target.selected
      ? target.selected.map(lesson => ({
          kind: "lesson", id: lesson.id, label: lesson.title, classId: lesson.classId,
          subjectId: lesson.subjectId, seriesId: lesson.seriesId, deletedAt,
        }))
      : [trashItem];
    const message = items.length > 1
      ? t("{0} Stunden in den Papierkorb verschieben?", items.length) + "\n\n" + items.slice(0, 8).map(item => item.label).join("\n") + (items.length > 8 ? "\n…" : "")
      : t("{0} „{1}“ in den Papierkorb verschieben?{2}", typeLabel, trashItem.label, consequence);
    if (!window.confirm(message)) return;

    const fallback = decision.fallback;
    if (fallback && !await openLesson(fallback, { pendingTrash: items })) return;
    persistLessonCatalog(items.reduce(moveArchiveItemToTrash, getCurrentCatalog()));
    if (target.kind === "class" && activeClassId === trashItem.classId) {
      // A fallback switch already selected its class unless the teacher browsed elsewhere.
      const nextClassId = fallback?.classId ?? decision.remainingLessons[0]?.classId ?? currentClasses()[0].id;
      if (!fallback) setActiveClassId(nextClassId);
      if (readBrowserCache(activeClassStorageKey) === trashItem.classId) {
        writeBrowserCache(activeClassStorageKey, nextClassId);
      }
    }
  };

  const restoreTrashItem = (item: ArchiveTrashItem) => {
    const nextCatalog = restoreArchiveItem(localLessonCatalog, item.kind, item.id);
    persistLessonCatalog(nextCatalog);
    setActiveClassId(item.classId);
    writeBrowserCache(activeClassStorageKey, item.classId);
  };

  const switchLesson = async (
    lesson: TestLesson, { agentGuard: guard, pendingTrash }: LessonSwitchOptions, pendingSwitch?: LessonSwitchState,
    classIdAtStart = activeClassId,
  ) => {
    guard?.();
    if (lesson.id === activeLesson.id) return true;
    const blockForActiveInk = () => {
      setMaterialImportError("Eine Canvasaktion läuft noch. Bitte danach erneut versuchen.");
      return false;
    };
    if (canvasPort?.getInkInputState().active) return blockForActiveInk();
    cancelPreparation.current?.();
    const presentingAtStart = liveCanvas.room.state.active;
    if (!await liveCanvas.confirmSourceChange(lesson.title)) return false;
    const approved = canvasPort?.getUnsavedInteractiveHtmlChanges();
    if (!confirmDiscardHtmlChanges(approved?.size ?? 0)) return false;
    // A teacher switch is accepted after the presentation and HTML prompts, before saving.
    if (guard) guard();
    else teacherSwitchRevision.current += 1;
    const switched = measurePhase('switch');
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
      if (pendingSwitch?.placement) {
        if (!await waitForMaterialPlacement(pendingSwitch.placement)) return false;
        if (!await flushBoard()) return false;
      }
    } catch { setMaterialImportError("Die aktuelle Stunde konnte nicht gespeichert werden. Bitte erneut versuchen."); return false; }
    // Room can start while the source lesson is still saving. An agent's
    // guard rejects this case without opening a teacher decision dialog.
    if (!guard && !presentingAtStart && liveCanvas.room.state.active
      && !await liveCanvas.confirmSourceChange(lesson.title)) return false;
    if (!guard && !confirmDiscardHtmlChanges(canvasPort?.getUnsavedInteractiveHtmlChanges(approved).size ?? 0)) return false;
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
    // The teacher can keep browsing other classes while the source lesson saves.
    setActiveClassId(current => current === classIdAtStart ? lesson.classId : current);
    setMaterialImportError(null);
    switched?.();
    setFailedOpening(undefined);
    setOpeningBoard(beginSceneRead(lesson.id));
    setActiveLesson(lesson);
    return true;
  };

  // Check presentation, HTML drafts and the Canvas port as they are when the import settles.
  const currentSwitchLesson = useRef(switchLesson);
  currentSwitchLesson.current = switchLesson;
  const openLesson = async (lesson: TestLesson, options: LessonSwitchOptions = {}) => {
    if (lessonSwitch.current) return false;
    const pending = activePlacement.current;
    // An agent waiting for an archive ACK must still yield to an accepted teacher switch.
    if (options.agentGuard && !pending) return switchLesson(lesson, options);
    options.agentGuard?.();
    if (lesson.id === activeLesson.id) return true;
    const switching: LessonSwitchState = { placement: pending };
    lessonSwitch.current = switching;
    try {
      if (pending && !await waitForMaterialPlacement(pending)) return false;
      const source = teachingStateRef.current;
      const scene = source.port?.initialScene;
      // Only a failed, unmounted editor has no source scene to wait for or save.
      if (!options.agentGuard && !scene?.ready && !(openingError && !scene)) {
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
      return await currentSwitchLesson.current(lesson, options, pending ? undefined : switching, activeClassId);
    } finally {
      lessonSwitch.current = null;
    }
  };

  const followChatReference = useChatReference({
    lessonId: activeLesson.id, canvasPort, focusArea: liveCanvas.focusArea,
    async open(id) {
      const lesson = findVisibleLesson(id, currentClasses());
      return !!lesson && openLesson(lesson);
    },
    showMaterial(lessonId, path) {
      setNotesAnchor(null);
      setRequestedMaterial({lessonId, path});
      setMaterialPanel("open");
    },
  });

  // Read current app state after every asynchronous step; another user action wins.
  const teachingStateRef = useRef({lessonId:activeLesson.id,port:canvasPort,presenting:liveCanvas.presenting,importing:isImportingMaterial});
  teachingStateRef.current = {lessonId:activeLesson.id,port:canvasPort,presenting:liveCanvas.presenting,importing:isImportingMaterial};
  useTeachingAgent(hostServicesEnabled && archiveClassDefinitions !== null, async (command, expiresAt) => {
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
    if (command.type === 'context') return {ok:true,context:{...context(),canvasSessionId:currentCanvasSession()}};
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
          port.inspectAgentCanvas().busy||port.inspectAgentCanvas().revision!==revision||port.getUnsavedInteractiveHtmlChanges().size)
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
      setMaterialPanel("open");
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
        if (state.lessonId !== target.id && (liveCanvas.room.state.active || state.port?.getUnsavedInteractiveHtmlChanges().size))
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

  const importContext = {classes:lessonClasses,activeClassId,activeLessonId:activeLesson.id};
  const canReview = archiveClassDefinitions !== null && !isImportingMaterial && !chatWorkspaceVisible;
  const startMaterialPlacement = async (input: PlacementInput, point?: CanvasViewportPoint) => {
    const switching = lessonSwitch.current;
    if (!canvasPort || isImportingMaterial || placingChatMaterial.current || activePlacement.current || switching?.placement) {
      throw new Error(t("Die Fläche ist noch nicht bereit."));
    }
    const controller = new AbortController();
    const {signal} = controller;
    setIsImportingMaterial(true);
    setMaterialImportError(null);
    const loadingName = "files" in input ? input.files[0]?.name : "material" in input ? input.material.name : undefined;
    if (loadingName) reportLoad.current?.({name:loadingName,detail: "files" in input ? t("Wird in der Ablage gespeichert …") : t("Material wird vorbereitet …")});
    // Decoding and browser storage can outlive a network abort.
    let rejectOnAbort: (() => void) | undefined;
    const aborted = new Promise<never>((_, reject) => {
      rejectOnAbort = () => reject(signal.reason);
      signal.addEventListener("abort", rejectOnAbort, { once: true });
    });
    let landing: ReturnType<typeof externalLanding>;
    const external = point && (('files' in input && input.files.length === 1 && !input.archiveOnly) || 'image' in input)
      ? point : undefined;
    if (external) point = {...external, onPlaced: info => landing?.placed(info)};
    if ('files' in input && input.files.length) {
      const file = input.files[0];
      const kind = materialFileKind(file.name, file.type);
      if (input.files.length > 1 || input.archiveOnly || (kind !== 'image' && kind !== 'pdf')) {
        if (external) landing = externalLanding(external, file.name, kind ?? 'file');
        else if (input.files.length > 1) flyMaterial(null, t('{0} Dateien', input.files.length), 'files', input.archiveOnly, point);
        else flyMaterial(null, file.name, kind ?? 'file', input.archiveOnly, point);
      }
    } else if ('url' in input) {
      flyMaterial(null, input.label?.trim() || (URL.canParse(input.url) ? new URL(input.url).hostname : 'Link'), 'link', false, point);
    }
    // Placing an existing archive entry only changes canvas usage. A full
    // inventory refresh would rebuild every PDF and HTML preview on landing.
    let refreshMaterials = !("material" in input);
    // Reuse the importer's first decoded frame without opening a second PDF or image.
    const result = Promise.race([placeLessonMaterial(canvasPort, activeLesson.id, input, point, signal, pixels => {
      if (signal.aborted) return;
      if (external) landing = externalLanding(external, '', 'image', pixels);
      else flyMaterial(null, '', 'image', false, point, pixels);
    }, (page,total)=>{
      if (!signal.aborted && loadingName) reportLoad.current?.({name:loadingName,detail:t("Seite {0} von {1}",page,total),page,total});
    }), aborted]);
    const placement = { controller, finished: result.then(() => true, () => false) };
    activePlacement.current = placement;
    // Keep an accepted operation on the switch even if it finishes before the first board ACK.
    if (switching) switching.placement = placement;
    try {
      await result;
      if ('files' in input && input.archiveOnly) {
        setMaterialPanel("open");
        setChatTransferNotice({message:t('Im Materialarchiv gespeichert')});
      }
    } catch (error) {
      // A stale archive entry or a partial import may need reconciliation.
      refreshMaterials = true;
      const fallback = "url" in input ? t("Link konnte nicht hinzugefügt werden.")
        : "material" in input ? t("Archivmaterial konnte nicht geöffnet werden.") : t("Material konnte nicht importiert werden.");
      console.error(fallback, error);
      const failure = error instanceof Error ? error : new Error(fallback);
      setMaterialImportError(failure.message);
      throw failure;
    } finally {
      reportLoad.current?.(null);
      landing?.finish();
      if (rejectOnAbort) signal.removeEventListener("abort", rejectOnAbort);
      activePlacement.current = null;
      if (refreshMaterials) setMaterialRefreshRevision(revision => revision + 1);
      setIsImportingMaterial(false);
    }
  };

  const startFilePlacement = (files: readonly File[], point?: CanvasViewportPoint, archiveOnly = false) => {
    if (!files.length) return;
    if (files.some(file => isDocxFileName(file.name))) {
      setMaterialImportError(wordDocumentImportHint);
      return;
    }
    void startMaterialPlacement({files, archiveOnly}, point).catch(error => {
      if (error instanceof Error) setMaterialImportError(error.message);
    });
  };

  const addLessonMaterialLink = (url: string, point?: CanvasViewportPoint, label?: string) =>
    startMaterialPlacement({url, label}, point);

  const importLessonMaterial = (
    sourceLessonId: string,
    material: LessonMaterial,
    point?: CanvasViewportPoint,
    archiveMaterialPath?: string,
  ) => startMaterialPlacement({sourceLessonId, material, archiveMaterialPath}, point).catch(() => undefined);

  function canPlaceChatMaterial(offer: ChatMaterialOffer) {
    const current = teachingStateRef.current;
    return !placingChatMaterial.current && current.lessonId === offer.lessonId && !!current.port?.initialScene.ready
      && !current.presenting && !current.importing && !lessonSwitch.current
      && lessonChat.isCurrent(offer.conversationId, offer.connectionId, offer.lessonId);
  }

  async function placeChatMaterial(offer: ChatMaterialOffer, point?: CanvasViewportPoint, archiveOnly = false) {
    const port = canvasPort;
    const switchRevision = teacherSwitchRevision.current;
    if (!port || !canPlaceChatMaterial(offer)) {
      throw Error(t('Übernahme nicht bestätigt. Prüfe zuerst die Zielstunde.'));
    }
    function checkTarget() {
      if (teacherSwitchRevision.current !== switchRevision || teachingStateRef.current.port?.initialScene !== port?.initialScene
        || lessonSwitch.current || teachingStateRef.current.presenting
        || !lessonChat.isCurrent(offer.conversationId, offer.connectionId, offer.lessonId)) {
        throw Error(t('Die Stunde wurde gewechselt.'));
      }
    }
    const anchor = point && port.anchorMaterialDrop(point);
    placingChatMaterial.current = true;
    setMaterialImportError(null);
    try {
      const {collection, material, existing, adoptedPaths} = await resolveChatMaterial(offer, checkTarget);
      checkTarget();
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
      // Chat transfers cancel on navigation instead of holding the source lesson open.
      setIsImportingMaterial(true);
      try {
        await placeArchivedMaterial(port, {sourceLessonId: offer.lessonId, material, archiveMaterialPath: path}, () => {
          checkTarget();
          return anchor?.();
        });
      } finally { setIsImportingMaterial(false); }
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
      setChatTransferNotice({message: t(error instanceof Error ? error.message : 'Ergebnis nicht verfügbar')});
      throw error;
    }
  }

  const chatDrop = useChatMaterialDrop(() => liveApi?.getAppState().zoom.value ?? zoomPercent / 100, canPlaceChatMaterial, transferChatMaterial);

  const externalDrop = useExternalMaterialDrop(startFilePlacement);
  const isTrayMaterialTransfer = (event: ReactDragEvent<HTMLElement>) => (
    event.dataTransfer.types.includes(lessonMaterialDragMime)
  );

  const endMaterialDrag = () => {
    chatDrop.endTray();
    materialDragDepth.current = 0;
    setIsMaterialDragActive(false);
  };

  const handleMaterialDrag = (event: ReactDragEvent<HTMLElement>) => {
    if (chatDrop.onCanvas(event)) return;
    if (!isTrayMaterialTransfer(event)) return;
    chatDrop.showTray(event);
    if (event.target instanceof Element && event.target.closest(".lesson-material-panel")) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = "copy";
    if (event.type !== "dragenter") return;
    materialDragDepth.current += 1;
    setIsMaterialDragActive(true);
  };

  const handleMaterialDragLeave = (event: ReactDragEvent<HTMLElement>) => {
    if (!isTrayMaterialTransfer(event)) return;
    if (!(event.relatedTarget instanceof Element) || !event.relatedTarget.closest(".canvas-engine")) chatDrop.showTray();
    // Tray entries are excluded on dragenter. Their matching leave must
    // not release the iframe guard just acquired by the canvas underneath.
    if (event.target instanceof Element && event.target.closest(".lesson-material-panel")) return;
    event.preventDefault();
    event.stopPropagation();
    materialDragDepth.current = Math.max(0, materialDragDepth.current - 1);
    if (materialDragDepth.current === 0) setIsMaterialDragActive(false);
  };

  const handleMaterialDrop = (event: ReactDragEvent<HTMLElement>) => {
    if (chatDrop.onCanvas(event)) return;
    if (!isTrayMaterialTransfer(event)) return;
    if (event.target instanceof Element && event.target.closest(".lesson-material-panel")) return;
    event.preventDefault();
    event.stopPropagation();
    endMaterialDrag();
    const point = { clientX: event.clientX, clientY: event.clientY };
    const materialPayload = parseLessonMaterialDragPayload(event.dataTransfer.getData(lessonMaterialDragMime));
    if (materialPayload) {
      if (materialPayload.archiveMaterialPath && canvasPort?.hasArchiveMaterial(materialPayload.archiveMaterialPath, materialPayload.legacyFileName)) {
        setPendingMaterialDuplicate({ lessonId: activeLesson.id, sourceLessonId: materialPayload.lessonId,
          material: materialPayload.material, archiveMaterialPath: materialPayload.archiveMaterialPath, point });
        return;
      }
      const target = materialDropGuide?.snap(materialPayload.material.path, point) ?? point;
      void canvasDrop(event.nativeEvent, target, at => startMaterialPlacement({
        sourceLessonId: materialPayload.lessonId,
        material: materialPayload.material,
        archiveMaterialPath: materialPayload.archiveMaterialPath,
      }, at)).catch(() => undefined);
    }
  };

  const forwardCanvasPaste = (target: Element, sceneText: string) => {
    const data = new DataTransfer();
    data.setData("text/plain", sceneText);
    const event = new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: data });
    forwardedCanvasPastes.current.add(event);
    target.dispatchEvent(event);
  };

  const pasteImage = (target: Element, image: File | ImageClipboardScene) =>
    void startMaterialPlacement({target, image}, lastCanvasPointerRef.current ?? undefined).catch(() => undefined);

  const handleMaterialPaste = useEffectEvent((event: ClipboardEvent) => {
    if (!event.clipboardData || event.defaultPrevented || forwardedCanvasPastes.current.has(event) || chatWorkspaceVisible) return;
    const target = event.target instanceof Element ? event.target : null;
    if (!target || target.closest("input, textarea, select, [contenteditable]:not([contenteditable=false]), [role=textbox], [role=dialog], [inert]")) return;
    const workspace = workspaceRef.current;
    if (!workspace || workspace.closest('[inert]') || document.querySelector('dialog[open], [aria-modal=true]')) return;
    const neutral = target === document.body || target === document.documentElement;
    if (!neutral && !target.closest('.lesson-chat-teacher-shell')) return;
    const canvasTarget = target.closest(".canvas-engine") ? target : null;
    const sceneText = event.clipboardData.getData("text/plain");
    // Legacy clipboards may contain editable scene data and an exported PNG.
    if (hasCanvasClipboardData(sceneText)) {
      if (!canvasTarget) return;
      const scene = readImageClipboardScene(sceneText);
      if (!scene && event.clipboardData.files.length === 0) return;
      event.preventDefault();
      event.stopPropagation();
      if (scene) pasteImage(canvasTarget, scene);
      else forwardCanvasPaste(canvasTarget, sceneText);
      return;
    }
    const files = materialFilesFromClipboard(event.clipboardData);
    if (files.length > 0) {
      // File pastes into the tray only archive. Neutral focus uses the visible board centre.
      event.preventDefault();
      event.stopPropagation();
      const archiveOnly = !!target.closest('.lesson-material-panel[data-state="open"]')
        || ((neutral || target.closest('button[data-chat-archive]') !== null)
          && !!workspace.querySelector('.lesson-material-panel[data-state="open"]:hover'));
      const point = canvasTarget ? lastCanvasPointerRef.current ?? undefined : undefined;
      if (files.length === 1 && canvasTarget && materialFileKind(files[0].name) === 'image') pasteImage(canvasTarget, files[0]);
      else startFilePlacement(files, point, archiveOnly);
      return;
    }

    if (!canvasTarget) return;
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
      lessonId: activeLesson.id,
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
  });
  useEffect(() => {
    document.addEventListener('paste', handleMaterialPaste, true);
    return () => document.removeEventListener('paste', handleMaterialPaste, true);
  }, []);

  // Fast Refresh can retain the pre-metadata lesson object while replacing the catalog module.
  const activeLessonDate = activeLesson.metadata
    ? activeLesson.metadata.scheduledFor
    : findLesson(activeLesson.id, lessonClasses).metadata.scheduledFor;

  const mac = /Mac|iPhone|iPad/.test(navigator.platform);
  const command = mac ? "⌘" : t("Strg");
  // Keep the first horizontal tool beside the grip even when paging starts.
  const previousTools = hasOverflow && (
    <button
      className="toolbar-overflow-button"
      type="button"
      aria-label={t("Vorherige Werkzeuge")}
      disabled={!toolbarOverflow.backward}
      onClick={() => scrollToolbar(-1)}
    >
      <FluentToolbarIcon name={isVerticalToolbar ? "chevronUp" : "chevronLeft"}/>
    </button>
  );
  const visibilityButton = (
    <button
      className="toolbar-visibility-button"
      type="button"
      aria-label={t("Werkzeugleiste ausblenden")}
      aria-controls="teacher-tools"
      aria-expanded={toolbarVisible}
      onClick={toggleToolbarVisibility}
    >
      <PanelRightClose size={20} aria-hidden="true"/>
    </button>
  );

  // Keep the teacher mounted. Only enter from a stable, acknowledged board.
  const practiceBlocked = useRef(false);
  useEffect(() => {
    performanceContext(liveCanvas.room.state.active, lessonChat.busy);
  }, [liveCanvas.room.state.active, lessonChat.busy]);

  practiceBlocked.current = Boolean(liveCanvas.presenting || liveCanvas.room.state.active || isImportingMaterial
    || agentStatus?.phase === 'working' || lessonChat.busy || lessonChat.running || lessonChat.pending
    || lessonChat.changing || ['authorizing', 'verifying', 'disconnecting'].includes(lessonChat.status?.phase ?? ''));
  async function preparePractice() {
    const ready = () => canvasPort && canvasPort === teachingStateRef.current.port && canvasPort.initialScene.ready
      && !lessonSwitch.current && !practiceBlocked.current && !canvasPort.inspectAgentCanvas().busy;
    // A teacher can open the picker before the initial archive read completes.
    // Wait only for that board, then recheck the full switch and write guards.
    if (!canvasPort || practiceBlocked.current || lessonSwitch.current) return false;
    if (!canvasPort.initialScene.ready && !(await canvasPort.initialScene.waitUntilReady(8_000))) return false;
    if (!ready() || !(await lessonChat.draftsSaved())) return false;
    await flushNotes();
    await canvasPort.flushPersistence();
    await flushArchiveWrites();
    return Boolean(ready() && !hasPendingCatalogWrite());
  }

  return (
    <main className="app-shell" onDragEnterCapture={chatDrop.onTarget} onDragOverCapture={chatDrop.onTarget} onDropCapture={chatDrop.onTarget} data-lesson-chat={lessonChat.enabled ? (chatOpen ? "open" : "closed") : undefined}
      style={lessonChat.enabled ? {"--lesson-chat-expanded-width":
        `min(${chatWidth}px, 43vw, max(250px, calc(100vw - var(--archive-offset) - ${toolbar === "left" || toolbar === "right" ? 344 : 260}px)))`} as CSSProperties : undefined}>
      <div className="lesson-chat-teacher-shell" {...externalDrop.handlers} data-external-drag={externalDrop.destination} data-dock={toolbarVisible ? toolbar : undefined} data-folded-dock={!toolbarVisible ? toolbar : undefined} inert={chatWorkspaceVisible} data-chat-drag={chatDrop.dragging || undefined}>
      <DesktopPersistenceGuard draftsSaved={lessonChat.draftsSaved} flush={async () => {
        if ((!canvasPort && !openingError) || isImportingMaterial || canvasPort?.inspectAgentCanvas().busy) {
          throw new Error(t("Eine Canvasaktion läuft noch. Bitte danach erneut beenden."));
        }
        if (canvasPort?.getUnsavedInteractiveHtmlChanges().size && !window.confirm(t("Nicht gespeicherte Eingaben in interaktiven Materialien verwerfen und fortfahren?"))) {
          throw new Error(t("Beenden abgebrochen."));
        }
        liveCanvas.room.stop();
        await flushNotes();
        if (canvasPort?.getInkInputState().active) throw new Error(t("Eine Canvasaktion läuft noch. Bitte danach erneut beenden."));
        if (canvasPort?.inspectAgentCanvas().persistence.pending) await canvasPort.flushPersistence();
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
        <HeaderWordmark/>
        <div className="topbar-actions">
          <div className="presentation-actions" role="group" aria-label={t("Präsentationswerkzeuge")}>
            <LiveCanvasControls live={liveCanvas}/>
          </div>
          <ArchiveSaveStatus
            lessonId={activeLesson.id}
            catalogSaveFailed={catalogSaveFailed}
            waitingForSourceScene={waitingForSourceScene}
            onResolveConflict={async () => {
              try {
                if (!canvasPort || isImportingMaterial) throw new Error(t("Eine Canvasaktion läuft noch. Bitte danach erneut versuchen."));
                if (canvasPort.getUnsavedInteractiveHtmlChanges().size > 0 && !window.confirm(t("Nicht gespeicherte Eingaben in interaktiven Materialien verwerfen und neu laden?"))) return;
                liveCanvas.room.stop();
                await flushNotes();
                if (hasPendingCatalogWrite()) throw new Error(t("Die Unterrichtsorganisation ist noch nicht gespeichert."));
                await canvasPort.cacheRecoveryDraft();
                window.location.reload();
              } catch (error) { window.alert(error instanceof Error ? error.message : t("Entwurf konnte nicht gesichert werden. Die Stunde bleibt geöffnet.")); }
            }}
          />
          <span className="topbar-utility-divider" aria-hidden="true"/>
          <div className="topbar-utility-group">
            <SettingsMenu
              lessonChat={lessonChat}
              onAgentRights={setAgentRightsTrigger}
              archivesDialog={archivesDialog}
              onActiveName={setActiveArchiveName}
              flushBackup={async(intent)=>{
                if(!canvasPort || isImportingMaterial || canvasPort.inspectAgentCanvas().busy ||
                    canvasPort.getInkInputState().active) throw Error();
                // Only the initiating window gets the final native restart confirmation.
                if(intent !== 'switch' && canvasPort.getUnsavedInteractiveHtmlChanges().size>0) throw new UnsavedInteractiveInput();
                await flushNotes();
                // A clean second window must not rewrite a newer board revision.
                if (canvasPort.inspectAgentCanvas().persistence.pending) await canvasPort.flushPersistence();
                await flushArchiveWrites();
                if(hasPendingCatalogWrite()) throw Error();
              }}
              presenting={liveCanvas.presenting}
              onTheme={setTheme}
              theme={theme}
            />
            {LessonButton && <Suspense fallback={null}><LessonButton prepare={preparePractice} disabled={!canvasPort}/></Suspense>}
            <ActionButton icon="fullscreen" label={isFullscreen ? t("Vollbild verlassen") : t("Vollbild")} shortcut={{ aria: "V", display: "V" }} onClick={toggleFullscreen}/>
          </div>
        </div>
      </header>

      {notesAnchor && <LessonNotes key={activeLesson.id} lessonId={activeLesson.id} anchor={notesAnchor}
        onClose={() => setNotesAnchor(null)}/>}
      <LessonPackageReview ref={reviewLesson} available={canReview} context={importContext}
        beforeTransfer={async transfer=>{
          if (transfer.kind==="import" && hasPendingCatalogWrite()) await waitForCatalogWrites();
          if (hasPendingCatalogWrite() || isImportingMaterial) throw new Error(t("Archivnavigation wird gerade geändert oder ist noch nicht gespeichert. Erneut prüfen."));
          if (transfer.kind !== "export") return;
          const ids = transfer.ids ?? [transfer.id];
          for (const [index,id] of ids.entries()) {
            try {
              if (id === activeLesson.id) {
                if (!canvasPort || canvasPort.getInkInputState().active)
                  throw new Error(t("Eine Canvasaktion läuft noch. Bitte danach erneut versuchen."));
                await canvasPort.flushPersistence();
              } else if (await flushAndCheckForPendingDraft(id)) {
                throw new Error(t("Bitte die Stunde vor dem Export öffnen und speichern."));
              }
            } catch (error) {
              if (!(error instanceof Error) || !transfer.titles?.[index]) throw error;
              throw new Error(t("Stunde {0} „{1}“ – {2}",index+1,transfer.titles[index],error.message));
            }
          }
        }}
        imported={async (id, collection)=>{
          const profile = await loadFileArchiveProfile();
          const lesson = profile?.catalog.lessons.find(item=>item.id===id);
          if (!profile || !lesson || hasPendingCatalogWrite()) throw new Error(t("Import gespeichert. Bitte Archiv neu laden."));
          currentClassDefinitions.current = profile.classes;
          adoptArchiveProfile(profile);
          const opened=await openLesson(lesson);
          if (opened && collection) setMaterialPanel("open");
          return opened;
        }}/>
      <ArchiveNavigation
        archivePicker={activeArchiveName && backupAvailable() ? {
          name: activeArchiveName, open: () => archivesDialog.current?.open()
        } : undefined}
        onTransfer={openReview}
        activities={activity.byLesson}
        classesEditable={archiveClassDefinitions !== null}
        onClassSave={async (id, label, previousLabel) => {
          const classes = await saveFileArchiveClass(id, label, previousLabel);
          setArchiveClassDefinitions(classes);
          setActiveClassId(id);
          writeBrowserCache(activeClassStorageKey, id);
        }}
        activeClassId={activeClassId}
        activeLessonId={activeLesson.id}
        fileDrop={{
          ...importContext, available:canReview, review:openReview, error:setMaterialImportError,
        }}
        lessonClasses={lessonClasses}
        onArchiveItemTrash={trashArchiveItem}
        onClassSelect={(id) => { setActiveClassId(id); writeBrowserCache(activeClassStorageKey, id); }}
        onDuplicateArchiveItem={copyArchiveItemWithState}
        onLessonCreate={createLesson}
        onLessonRename={renameLesson}
        onLessonSelect={openLesson}
        onOrderChange={changeArchiveOrder}
        onPasteArchiveItem={copyArchiveItemWithState}
        onSeriesCreate={createSeries}
        onSeriesRename={renameSeries}
        onSubjectCreate={createSubject}
        onSubjectRename={renameSubject}
        onTrashRestore={restoreTrashItem}
        trashItems={localLessonCatalog.trash}
      />

      <section
        data-ui="workspace"
        ref={workspaceRef}
        className={`workspace${isMaterialDragActive || externalDrop.destination === "canvas" ? " is-material-dragging" : ""}${materialPanelOpen ? " is-material-panel-open" : ""}`}
        data-chat-material-drag={chatDrop.dragging || undefined}
        aria-label={t("Arbeitsfläche")}
        onDragStart={event => {
          // A frame can sit directly under the tray edge. Keep it transparent
          // to native drops even before the first canvas dragenter.
          if (!event.defaultPrevented && event.dataTransfer.types.includes(lessonMaterialDragMime)) {
            materialDragDepth.current = 1;
            setIsMaterialDragActive(true);
          }
        }}
        onDragEndCapture={endMaterialDrag}
        onDragEnterCapture={handleMaterialDrag}
        onDragLeaveCapture={event => { if (!chatDrop.onCanvas(event)) handleMaterialDragLeave(event); }}
        onDragOverCapture={handleMaterialDrag}
        onDropCapture={handleMaterialDrop}
        onPointerMoveCapture={(event) => {
          if (!(event.target instanceof Element) || !event.target.closest(".canvas-engine")) return;
          lastCanvasPointerRef.current = { clientX: event.clientX, clientY: event.clientY };
        }}
      >
        <div className="chat-material-drop-outline" ref={chatDrop.outline} hidden style={{left: 0, top: 0}} aria-hidden="true"/>
        {openingError ? (
          <dialog open className="shortcut-help canvas-recovery-dialog canvas-opening-error" aria-labelledby="canvas-load-error">
            <h2 id="canvas-load-error">{t("Die Tafel konnte nicht geöffnet werden.")}</h2>
            <p role="alert">{t(openingError.message)}</p>
            <div className="canvas-recovery-actions">
              <button type="button" className="action-button" onClick={() => {
                if (lessonSwitch.current) return;
                setOpeningBoard(beginSceneRead(activeLesson.id));
                setFailedOpening(undefined);
                setMaterialImportError(null);
              }}>{t("Erneut versuchen")}</button>
            </div>
          </dialog>
        ) : <div className="canvas-viewport">
          <CanvasSurface
            key={activeLesson.id}
            activeShape={activeShape}
            activeTool={activeTool}
            canvasBackgroundColor={canvasBackgroundColor}
            lessonId={activeLesson.id}
            lessonSeed={activeLesson.seed}
            openingBoard={openingBoard}
            onInitialLoadError={setFailedOpening}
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
            onTimerRuntimeReady={onTimerRuntimeReady} onWheelRuntimeReady={onWheelRuntimeReady} onCalculatorRuntimeReady={onCalculatorRuntimeReady}
            onLiveInkPreviewChange={liveCanvas.room.setInkPreview}
            coverControls={covers}
            clipControls={liveCanvas.clipControls}
            materialControls={liveCanvas.materialControls}
            laserControls={laser}
            onShapeColorChange={(color) => {
              const option = shapeColorOptions.find((candidate) => candidate.value.toLowerCase() === color.toLowerCase());
              if (option) setShapeColor(option.value);
            }}
            onTemporaryPanChange={setTemporaryHandActive}
            onToolChange={syncToolFromCanvas}
            onZoomChange={showDevControls ? setZoomPercent : undefined}
            penColor={penColor.value}
            penStrokeWidth={toolContext.penStrokeWidth}
            shapeColor={shapeColor}
            shapeFill={shapeFill}
            theme={theme}
            onShapeFillChange={setShapeFill}
            shapeBorder={shapeBorder}
            onShapeBorderChange={setShapeBorder}
          />
        </div>}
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
                .then(() => setPendingCanvasLink(current => current === pending ? null : current))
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
              className="icon-hover-button"
              aria-label={t("Link platzieren")}
              title={t("Link platzieren")}
              disabled={!pendingCanvasLink.label.trim() || isImportingMaterial}
            >
              <Check aria-hidden="true" strokeWidth={2}/>
            </button>
            <button
              type="button"
              className="dialog-close"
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
            <button type="button" className="is-primary" onClick={() => {
              const pending = pendingMaterialDuplicate;
              setPendingMaterialDuplicate(null);
              if (pending && pending.lessonId === activeLesson.id) void importLessonMaterial(
                pending.sourceLessonId, pending.material, pending.point, pending.archiveMaterialPath);
            }}>{t("Nochmal hinzufügen")}</button>
          </div>
        </dialog>
        {materialPanelPresent && (
          <LessonMaterialPanel
            onPickup={materialDropGuide ? undefined : chatDrop.startTray}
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
            onClose={closeMaterialPanel}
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
        <MaterialLoadStatus ref={reportLoad} />
        {materialImportError && (
          <div className="material-import-error" role="alert">
            {t(materialImportError)}
          </div>
        )}
        {pendingDock && <div key={pendingDock} className="dock-preview" data-side={pendingDock}
          data-arrived={pendingDock === toolbar ? "" : undefined} aria-hidden="true"/>}
      </section>

      <nav
        data-ui="toolbar"
        data-pages={hasOverflow ? "" : undefined}
        id="teacher-tools"
        data-preview={pendingDock ?? undefined}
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
          aria-expanded={dockMenu}
          {...gripHandlers}
        >
          <GripVertical aria-hidden="true" strokeWidth={2}/>
        </button>
        {isVerticalToolbar && previousTools}
        <div data-ui="toolbar-items" className="toolbar-items" ref={toolbarItemsRef}>
          <div className="tool-group">
            {tools.map((tool) => (
              <ToolButton
                key={tool.id}
                {...tool}
                active={!covers.armed && !laser.active && !liveCanvas.creatingClip && (temporaryHandActive ? "hand" : activeTool) === tool.id}
                color={tool.id === "pen" ? penColor.value : tool.id === "marker" ? markerColor.value : undefined}
                optionsOpen={openColorTool === tool.id}
                shapeAppearance={tool.id === "shape"
                  ? { color: shapeColor, fillMode: shapeFill, shape: activeShape,
                      strokeColor: shapeBorder.color ?? shapeStrokeColor(shapeFill, shapeColor, shapeBorder.width) }
                  : undefined}
                onSelect={(tool, trigger) => {covers.cancel();laser.cancel(); liveCanvas.setCreatingClip(false); selectTool(tool, trigger);}}
              />
            ))}
            <LaserToolButton laser={laser} disabled={!liveApi} dock={toolbar}/>
            <CoverButton controls={covers}/>
            <LiveClipTool live={liveCanvas} iconOnly/>
          </div>
          <div className="toolbar-divider" aria-hidden="true"/>
          <div className="action-group">
            <ActionButton
              icon="material"
              fluentIcon="material"
              label={isImportingMaterial ? t("Wird importiert") : t("Material hinzufügen")}
              disabled={!canvasPort || isImportingMaterial}
              expanded={materialPanelOpen}
              onClick={() => {
                setNotesAnchor(null);
                setMaterialPanel(current => current === "open" ? "closing" : "open");
              }}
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
          <ActionButton icon="fit" label={t("Inhalt finden")} disabled={!canvasPort} onClick={() => canvasPort?.fitToContent()} />
          <button type="button" className="lesson-notes-trigger" aria-label={t("Stundennotizen")} aria-expanded={Boolean(notesAnchor)}
            onClick={event => {
              const trigger = event.currentTarget;
              closeMaterialPanel();
              setNotesAnchor(current => current ? null : { trigger, dock: toolbar });
            }}><NotebookPen size={20} strokeWidth={1.8} aria-hidden="true"/></button>
          <ActionButton icon="undo" shortcut={{aria:`${mac?"Meta":"Control"}+Z`,display:`${command} Z`}} label={t("Rückgängig")} disabled={!canvasPort} onClick={() => canvasPort?.undo()} />
          <ActionButton icon="redo" shortcut={{aria:`${mac?"Meta":"Control"}+Shift+Z`,display:`${command} ⇧ Z`}} label={t("Wiederholen")} disabled={!canvasPort} onClick={() => canvasPort?.redo()} />
          </div>
          {compactDock && visibilityButton}
        </div>
        {!isVerticalToolbar && previousTools}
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
        {toolbarVisible && !dockMenu && !dragPoint && <ToolbarTooltip dock={toolbar}/>}
        {toolbarVisible && chooser}
        {insertMenu && (
          <div
            ref={insertPopoverRef}
            className={`embedded-app-popover${insertMenu === "widgets" ? " widgets-popover" : ""}`}
            role="menu"
            aria-label={insertMenu === "apps" ? t("Apps auswählen") : t("Widgets auswählen")}
            style={insertMenuStyle}
          >
            {insertMenu === "widgets" ? <><button type="button" role="menuitem" aria-label={t("Timer einfügen")} onClick={() => {
              canvasPort?.placeTimer(); setInsertMenu(null);
            }}><Timer aria-hidden="true"/><span>Timer</span></button>
            <button type="button" role="menuitem" aria-label={t("Glücksrad einfügen")} onClick={() => {
              canvasPort?.placeWheel(); setInsertMenu(null);
            }}><Dices aria-hidden="true"/><span>{t("Glücksrad")}</span></button>
            <button type="button" role="menuitem" aria-label={t("Taschenrechner einfügen")} onClick={() => {
              canvasPort?.placeCalculator(); setInsertMenu(null);
            }}><Calculator aria-hidden="true"/><span>{t("Taschenrechner")}</span></button></> : embeddedApps.map((app) => (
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
            color={shapeColor}
            fillMode={shapeFill}
            border={shapeBorder}
            onChange={selectShapeStyle}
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

      {previewLabel}
      <button
        ref={toolbarRecallRef}
        inert={toolbarVisible}
        aria-controls="teacher-tools"
        aria-expanded={toolbarVisible}
        className="toolbar-recall"
        type="button"
        aria-label={t("Werkzeugleiste einblenden")}
        title={t("Werkzeugleiste einblenden")}
        onClick={toggleToolbarVisibility}
      ><PencilRuler aria-hidden="true" size={17}/>{t("Werkzeugleiste")}</button>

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

      {lessonChat.enabled && <LessonChatPanel chat={lessonChat} pickedMaterial={chatDrop.picked}
        selectionSource={chatViewLessonId && canvasPort && liveApi ? {port: canvasPort, api: liveApi} : undefined} canvasUsage={canvasMaterialUsage} materialRevision={materialRefreshRevision} materialActions={{onDrag: chatDrop.onDrag, onPlace: offer => transferChatMaterial(offer, false)}} lessonId={chatViewLessonId} open={chatOpen} workspace={chatWorkspaceVisible} width={chatWidth}
        lessonName={chatLessonName}
        onResize={width => setChatWidth(Math.max(lessonChatWidth.min, Math.min(lessonChatWidth.max, width)))}
        onOpenChange={setChatOpen} onWorkspaceChange={setChatWorkspace} onFollow={followChatReference} onAgentRights={setAgentRightsTrigger}/>}
      {externalDrop.preview}
      {chatDrop.dragging && <div className="chat-drop-targets" data-full={chatWorkspaceVisible || undefined} aria-hidden="true">
        <span data-chat-archive>{t('Materialarchiv')}</span>
        {chatWorkspaceVisible && <span data-chat-board>{t('Canvas')}</span>}
      </div>}
      {chatTransferNotice && <div role="status" className="chat-transfer-notice">{chatTransferNotice.message}</div>}
      {agentRightsTrigger && <AgentRightsDialog chat={lessonChat} trigger={agentRightsTrigger}
        onClose={() => setAgentRightsTrigger(undefined)}/>}

    </main>
  );
}
