import distribution from "../distribution.json" with {type:"json"};

export type EmbeddedAppId = string;

export type EmbeddedAppDefinition = Readonly<{
  id: EmbeddedAppId;
  name: string;
  iconUrl: string;
  sourceUrl: string;
  directUrl: string;
  roomView?: Readonly<{protocol:"rrweb-2.2-v1"}>;
  defaultViewport: Readonly<{ width: number; height: number }>;
}>;

/** Product allowlist: entries are code-reviewed configuration, never user URLs. */
export let embeddedApps: readonly EmbeddedAppDefinition[] = Object.freeze(
  distribution.embeddedApps.map((app) => Object.freeze(app as EmbeddedAppDefinition)),
);

// Only the teacher entry calls this before React mounts. The native host checks
// the exact reviewed bytes. An archive can only refer to an existing ID.
export async function loadApprovedDesktopApp() {
  if (embeddedApps.length || typeof window === "undefined" || window.top !== window
      || location.origin !== "http://127.0.0.1:49318"
      || !["/", "/index.html"].includes(location.pathname)) return;
  try {
    // Room uses the registry for projection but never loads native window APIs.
    const {invoke, isTauri} = await import("@tauri-apps/api/core");
    if (!isTauri()) return;
    const {getCurrentWindow} = await import("@tauri-apps/api/window");
    if (getCurrentWindow().label !== "main") return;
    const app = await invoke<EmbeddedAppDefinition | null>("read_approved_app");
    if (app) embeddedApps = Object.freeze([Object.freeze(app)]);
  } catch {
    // Older hosts have no optional registry. The normal lesson must still open.
  }
}

export function embeddedAppById(value: unknown): EmbeddedAppDefinition | null {
  return typeof value === "string"
    ? embeddedApps.find((app) => app.id === value) ?? null
    : null;
}

export function isEmbeddedAppElement(element: {
  customData?: Record<string, unknown>;
  isDeleted?: boolean;
} | null | undefined) {
  return Boolean(
    element
    && !element.isDeleted
    && element.customData?.surfaceKind === "embedded-app"
    && embeddedAppById(element.customData?.embeddedAppId),
  );
}

/** The German physical plus key shares BracketRight with Excalidraw's layer shortcut. */
export function shouldPreserveBrowserPlusShortcut(event: {
  altKey:boolean;code?:string;ctrlKey:boolean;isComposing:boolean;key:string;metaKey:boolean;shiftKey:boolean;
}) {
  return !event.shiftKey && !event.altKey && !event.isComposing
    && (event.metaKey || event.ctrlKey) && event.code === "BracketRight";
}

/** Explicit local presentation capability, independently of registry membership. */
export function canMirrorEmbeddedApp(element:Parameters<typeof isEmbeddedAppElement>[0]) {
  return Boolean(isEmbeddedAppElement(element)&&embeddedAppById(element?.customData?.embeddedAppId)?.roomView?.protocol==='rrweb-2.2-v1');
}
