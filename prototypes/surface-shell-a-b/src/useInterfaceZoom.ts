import { useEffect, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { readBrowserCache, writeBrowserCache } from "./browser-cache.ts";

const key = "tafelraum-interface-zoom";
const levels = [75, 80, 90, 100, 110, 125, 150, 175, 200];

function shortcut(event: KeyboardEvent, mac: boolean) {
  const command = mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
  if (!command || event.defaultPrevented || event.isComposing || event.altKey) return;
  if (event.key === "+" || event.key === "=") return 1;
  if (event.key === "-" || event.key === "−") return -1;
  if (event.key === "0") return 0;
}

type Zoom = { percent: number; options: number[]; select(percent: number): void };

export function useInterfaceZoom() {
  const [zoom, setZoom] = useState<Zoom | null>(null);
  useEffect(() => {
    if (!isTauri() || window !== window.top) return;
    const host = getCurrentWindow();
    if (host.label !== "main") return;
    const shell = getComputedStyle(document.querySelector(".app-shell")!);
    const mac = /Mac|iPhone|iPad/.test(navigator.platform);
    const saved = Number(readBrowserCache(key));
    let preferred = levels.includes(saved) ? saved : 100;
    let options: number[] = [];
    let applied: number | undefined;
    let stopped = false;
    let pending = false;
    let measurement = 0;

    // Serialize native calls. Repeated shortcuts can arrive before WebKit resizes.
    const target = () => Math.min(preferred, options[options.length - 1]);
    async function apply() {
      if (pending) return;
      pending = true;
      try {
        while (!stopped && applied !== target()) {
          const percent = target();
          await invoke("set_interface_zoom", { percent });
          applied = percent;
        }
        if (!stopped && applied !== undefined) {
          writeBrowserCache(key, String(preferred));
          setZoom({ percent: applied, options, select });
        }
      } catch (error) {
        preferred = applied ?? 100;
        console.error("Could not change interface zoom", error);
      } finally {
        pending = false;
      }
    }
    function select(percent: number) {
      preferred = percent;
      void apply();
    }
    function onKey(event: KeyboardEvent) {
      const step = shortcut(event, mac);
      if (step === undefined || !options.length) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (step === 0) select(100);
      else {
        const next = options[options.indexOf(target()) + step];
        if (next !== undefined) select(next);
      }
    }
    async function measure() {
      // Native dimensions are independent of page zoom. Keep the saved choice
      // when a smaller window temporarily limits the available levels.
      const id = ++measurement;
      try {
        const [physical, scale] = await Promise.all([host.innerSize(), host.scaleFactor()]);
        if (stopped || id !== measurement) return;
        const size = physical.toLogical(scale);
        const limit = Math.min(size.width / parseFloat(shell.minWidth), size.height / parseFloat(shell.minHeight));
        const available = levels.filter(percent => percent <= 100 || percent / 100 <= limit);
        if (available.length === options.length) return;
        options = available;
        void apply();
      } catch (error) {
        console.error("Could not measure the teacher window", error);
      }
    }
    void measure();
    window.addEventListener("resize", measure);
    window.addEventListener("keydown", onKey, true);
    return () => {
      stopped = true;
      window.removeEventListener("resize", measure);
      window.removeEventListener("keydown", onKey, true);
    };
  }, []);
  return zoom;
}
