import { t, useUiLocale } from "./i18n";
import distribution from "../distribution.json" with {type:"json"};
import { getVersion } from "@tauri-apps/api/app";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { ArrowLeft, ArrowUpRight, Mail, RefreshCw, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { shouldOpenAutomaticUpdatePrompt, type DesktopUpdatePhase } from "./desktop-update-prompt";
import { AboutLicenses, type LicenseView } from "./AboutLicenses";
import { openExternalWebUrl } from "./canvas/external-link";
import notes from "../release-notes.json" with { type: "json" };
import { version as packageVersion } from "../package.json";
import { releaseHistory } from "./release-history";
import githubMark from "./icons/GitHub_Invertocat_Black.svg";
import folders from "./tafelraum-folders.svg";

const history = releaseHistory(notes, packageVersion);
const repository = "https://github.com/JUJIES/Tafelraum";

// The browser can only report a platform family, and may conceal it.
function browserOperatingSystem() {
  const agent = navigator.userAgent;
  if (/Android/.test(agent)) return "Android";
  if (/CrOS/.test(agent)) return "ChromeOS";
  if (/iPad/.test(agent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)) return "iPadOS";
  if (/iPhone|iPod/.test(agent)) return "iOS";
  if (/Windows/.test(agent)) return "Windows";
  if (/Macintosh/.test(agent)) return "macOS";
  if (/Linux/.test(agent)) return "Linux";
  return "";
}

type UpdateOverview = {
  currentVersion: string;
  operatingSystem?: string;
  availableVersion: string | null;
  phase: DesktopUpdatePhase;
  updatesEnabled: boolean;
};

const initialOverview: UpdateOverview = {
  currentVersion: __TAFELRAUM_VERSION__,
  availableVersion: null,
  phase: "idle",
  updatesEnabled: false,
};

export function useDesktopUpdate(presenting: boolean) {
  useUiLocale();
  const [open, setOpen] = useState(false);
  const [overview, setOverview] = useState(initialOverview);
  const [error, setError] = useState<string | null>(null);
  const promptedVersions = useRef(new Set<string>());
  const desktopApp = isTauri();
  const updatesEnabled = desktopApp ? overview.updatesEnabled === true : distribution.officialUpdates;

  useEffect(() => {
    if (!desktopApp) return;
    let active = true;
    let stopListening = () => {};
    let latestEvent: UpdateOverview | null = null;
    void listen<UpdateOverview>("tafelraum-update-overview", (event) => {
      latestEvent = event.payload;
      if (active) setOverview(event.payload);
    }).then(async (unlisten) => {
      if (!active) { unlisten(); return; }
      stopListening = unlisten;
      const [version, currentOverview] = await Promise.all([
        getVersion(),
        invoke<UpdateOverview>("desktop_update_overview"),
      ]);
      if (active) setOverview({ ...(latestEvent ?? currentOverview), currentVersion: version });
    }).catch(() => {
      // The packaged app remains usable even when the native bridge is unavailable.
    });
    return () => {
      active = false;
      stopListening();
    };
  }, [desktopApp]);

  useEffect(() => {
    if (presenting) {
      setOpen(false);
    }
  }, [presenting]);

  useEffect(() => {
    const version = overview.availableVersion;
    if (!desktopApp || !updatesEnabled || !version) return;
    if (overview.phase === "awaitingConfirmation") promptedVersions.current.add(version);
    if (!shouldOpenAutomaticUpdatePrompt(version, promptedVersions.current, overview.phase, presenting)) return;
    promptedVersions.current.add(version);
    void invoke("request_desktop_update_check", { availableVersion: version }).catch(() => {
      setError(t("Die Updateprüfung konnte nicht gestartet werden."));
      setOpen(true);
    });
  }, [desktopApp, updatesEnabled, overview.availableVersion, overview.phase, presenting]);

  async function checkForUpdates() {
    if (!desktopApp || !updatesEnabled || overview.phase !== "idle") return;
    setError(null);
    setOverview((current) => ({ ...current, phase: "checking" }));
    try {
      await invoke("request_desktop_update_check");
    } catch (reason) {
      setOverview((current) => ({ ...current, phase: "idle" }));
      const detail = reason instanceof Error ? reason.message : String(reason);
      setError(detail || t("Die Updateprüfung konnte nicht gestartet werden."));
    }
  }

  const close = useCallback(() => setOpen(false), []);
  const show = () => {
    if (overview.availableVersion) promptedVersions.current.add(overview.availableVersion);
    setOpen(true);
  };
  return { open, overview, error, updatesEnabled, desktopApp, show, close, checkForUpdates };
}

// The native subscription lives in SettingsMenu even when its popover is closed.
export function DesktopUpdateMenu({ update, returnFocusRef }: {
  update: ReturnType<typeof useDesktopUpdate>;
  returnFocusRef: RefObject<HTMLButtonElement | null>;
}) {
  useUiLocale();
  const { open, overview, error, updatesEnabled, desktopApp, close, checkForUpdates } = update;
  const [view, setView] = useState<LicenseView | "Was ist neu?" | null>(null);
  const [linkFailed, setLinkFailed] = useState(false);
  const rootRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!open) {
      setView(null);
      setLinkFailed(false);
      return;
    }
    rootRef.current?.querySelector<HTMLButtonElement>(".desktop-update-close")?.focus();
    const closeOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) close();
    };
    const closeWithEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        close();
        returnFocusRef.current?.focus();
      }
    };
    window.addEventListener("pointerdown", closeOutside, true);
    window.addEventListener("keydown", closeWithEscape, true);
    return () => {
      window.removeEventListener("pointerdown", closeOutside, true);
      window.removeEventListener("keydown", closeWithEscape, true);
    };
  }, [open, close, returnFocusRef]);
  if (!open) return null;
  const available = updatesEnabled ? overview.availableVersion : null;
  const busy = overview.phase !== "idle";
  const dismiss = () => { close(); returnFocusRef.current?.focus(); };
  const system = overview.operatingSystem ?? browserOperatingSystem();
  const subject = `Tafelraum Feedback ${overview.currentVersion}${system ? " (" + system + ")" : ""}`;
  const feedbackEmail = `mailto:mail@jujies.app?subject=${encodeURIComponent(subject)}`;
  const openProjectLink = (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (!desktopApp) return;
    event.preventDefault();
    setLinkFailed(false);
    const action = event.currentTarget.href === feedbackEmail
      ? invoke("open_feedback_email")
      : openExternalWebUrl(repository);
    void action.catch(() => setLinkFailed(true));
  };
  return <section ref={rootRef} className="desktop-update-popover" role="dialog" tabIndex={-1}
    aria-label={t(view ?? "Über Tafelraum")}>
  <button type="button" className="desktop-update-close dialog-close" aria-label={t("Schließen")} onClick={dismiss}><X aria-hidden="true"/></button>
  {view ? <div className="about-detail">
    <button type="button" autoFocus aria-label={t("Zurück")} onClick={() => {
      setView(null);
      requestAnimationFrame(() => rootRef.current?.querySelector<HTMLButtonElement>(`[data-about-view="${view}"]`)?.focus());
    }}><ArrowLeft size={18} aria-hidden="true"/>{t(view)}</button>
    {view === "Was ist neu?" ?
      <div className="about-history" role="region" aria-label={t(view)} tabIndex={0}>
        {history.map(([version, changes]) => <section key={version}>
          <h3>Version {version}</h3>
          <ul>{changes.map(change => <li key={change}>{t(change)}</li>)}</ul>
        </section>)}
      </div> : <AboutLicenses view={view}/>}
  </div> : <>
  <img className="desktop-update-illustration" alt="" src={folders}/>
  <div className="desktop-update-heading">
    <strong>Tafelraum</strong>
    <span>Version {overview.currentVersion}{system && ` · ${system}`}</span>
    <button type="button" className="about-history-link" data-about-view="Was ist neu?"
      onClick={() => setView("Was ist neu?")}>{t("Was ist neu?")}</button>
    <span>Open Source · GPLv3</span>
  </div>
  {updatesEnabled && (busy || available) && <p className="desktop-update-status" role="status">
    {overview.phase === "checking" && t("Updates werden gesucht …")}
    {overview.phase === "awaitingConfirmation" && t("Updateentscheidung ist geöffnet.")}
    {overview.phase === "installing" && t("Update wird installiert …")}
    {overview.phase === "idle" && available && t("Version {0} ist verfügbar.", available)}
  </p>}
  {updatesEnabled && error && <p className="desktop-update-error" role="alert">{t(error)}</p>}
  {updatesEnabled && <button
    className="desktop-update-check"
    type="button"
    disabled={!desktopApp || busy}
    onClick={() => void checkForUpdates()}
  >
    <RefreshCw aria-hidden="true"/>
    {overview.phase === "checking"
      ? t("Wird geprüft …")
      : available ? t("Jetzt aktualisieren …") : t("Nach Updates suchen")}
  </button>}
  {available && overview.phase === "idle" && (
    <button className="desktop-update-later" type="button" onClick={dismiss}>
      {t("Später")}
    </button>
  )}
  <footer className="about-footer">
    <div>
      <a href={repository} target="_blank" rel="noopener noreferrer" onClick={openProjectLink}>
        <img src={githubMark} width="16" height="16" alt=""/>GitHub<ArrowUpRight size={14} aria-hidden="true"/>
      </a> ·
      <a href={feedbackEmail} onClick={openProjectLink}>
        <Mail size={16} aria-hidden="true"/>Feedback
      </a>
    </div>
    {linkFailed && <p className="desktop-update-error" role="alert">{t("Dieser Link kann nicht geöffnet werden.")}</p>}
    <div>
      <button type="button" data-about-view="Lizenz" onClick={() => setView("Lizenz")}>{t("Lizenz")}</button> ·
      <button type="button" data-about-view="Drittanbieter-Lizenzen" onClick={() => setView("Drittanbieter-Lizenzen")}>{t("Drittanbieter-Lizenzen")}</button>
    </div>
    <small>{t("© 2026 JUJIES und Mitwirkende")}</small>
  </footer>
  </>}
  </section>;
}
