import { Channel, invoke, isTauri } from "@tauri-apps/api/core";
import limits from "../lesson-transfer.json" with { type: "json" };
import { t } from "./i18n";

export const packageLimit = limits.maxPackageMiB * 1024 * 1024;
export const renewalInterval = limits.ticketLifetimeMs / 5;
export const packageTooLarge = () => t("Datei ist größer als {0} MiB.", limits.maxPackageMiB);

type Action = "selection" | "export" | "inspect" | "preview" | "renew" | "cancel" | "commit" | "download";

export type OpenedLesson = {nativeId:number; size:number};

export function releaseOpenedLesson(file: File | OpenedLesson) {
  if ("nativeId" in file) void invoke("release_opened_lesson",{id:file.nativeId}).catch(()=>{});
}

export async function inspectLesson(file: File | OpenedLesson, signal:AbortSignal, report:(bytes:number)=>void) {
  if (file.size>packageLimit) throw new Error(packageTooLarge());
  if (!("nativeId" in file)) return (await requestPackage("inspect","",file,signal)).json();

  const progress = new Channel<number>(bytes=>{if (!signal.aborted) report(bytes);});
  const result = await invoke<ArrayBuffer | number[]>("inspect_opened_lesson",{id:file.nativeId,progress})
    .catch(error=>{
      if (error==="service") throw new Error(t("Archivdienst nicht erkannt. Bitte Tafelraum neu starten."));
      if (error==="size") throw new Error(packageTooLarge());
      if (error==="invalid-document") throw new Error(t("Die Stundendatei konnte nicht geöffnet werden."));
      throw new Error(t("Übertragung fehlgeschlagen."));
    });
  // Only the archive's JSON review crosses the desktop bridge.
  const data = JSON.parse(new TextDecoder().decode(result instanceof ArrayBuffer ? result : new Uint8Array(result)));
  if (!data?.ticket) throw new Error(t(data?.error || "Übertragung fehlgeschlagen."));
  return data;
}

export class ExpiredTransfer extends Error {}

export async function requestPackage(action: Action, id: string, body?: BodyInit, signal?: AbortSignal, titles?:string[]) {
  const method = action === "cancel" ? "DELETE" : action === "download" ? "GET" : "POST";
  const response = await fetch("/api/archive/packages/" + action + "?id=" + encodeURIComponent(id), {
    method, body, signal, headers: { "X-Tafelraum-Package": "1",
      ...((action==="selection" || action==="export" || action==="inspect") ? {"X-Tafelraum-Review":"1"} : {}),
    }, cache: "no-store",
  }).catch(error => {
    if (signal?.aborted) throw error;
    throw new Error(t("Übertragung fehlgeschlagen."));
  });
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    if (response.status === 410) throw new ExpiredTransfer(t("Übertragung abgelaufen."));
    const reason = response.status === 413 ? packageTooLarge() : t(data?.error || "Übertragung fehlgeschlagen.");
    const index = data?.selectionIndex;
    if (Number.isInteger(index) && titles?.[index])
      throw new Error(t("Stunde {0} „{1}“ – {2}",index+1,titles[index],reason));
    throw new Error(reason);
  }
  return response;
}

export async function exportFile({ticket,title,lessons}: {ticket:string; title:string; lessons?:unknown[]}, shareButton?: HTMLButtonElement, signal?: AbortSignal) {
  const name = title.replace(/[\\/:*?"<>|\x00-\x1f\x7f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g,"-")+(lessons ? ".zip" : ".tafelraum");
  if (isTauri()) {
    try {
      if (shareButton) {
        const { left, top, width, height } = shareButton.getBoundingClientRect();
        const anchor = [left / innerWidth, top / innerHeight, width / innerWidth, height / innerHeight];
        return await invoke<boolean>("share_lesson_package", { ticket, name, anchor });
      }
      return await invoke<boolean>("save_lesson_package", { ticket, name });
    } catch (error) {
      if (error === "Export unavailable") throw new Error(t("Export abgelaufen. Bitte erneut vorbereiten."));
      throw new Error(shareButton
        ? t("Teilen ist gerade nicht möglich. Du kannst die Datei speichern und später teilen.")
        : t("Datei konnte nicht gespeichert werden. Bitte einen neuen Dateinamen wählen."));
    }
  }
  const blob = await (await requestPackage("download",ticket,undefined,signal)).blob();
  signal?.throwIfAborted();
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),60000);
  return true;
}
