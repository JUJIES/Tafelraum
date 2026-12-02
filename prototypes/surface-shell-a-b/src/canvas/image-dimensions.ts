import { t } from "../i18n/translate";

export function loadImageDimensions(dataUrl: string) {
  return new Promise<{ height: number; width: number }>((resolve, reject) => {
    const image = new Image();
    image.addEventListener("load", () => resolve({ height: image.naturalHeight, width: image.naturalWidth }), { once: true });
    image.addEventListener("error", () => reject(new Error(t("Bildabmessungen konnten nicht gelesen werden."))), { once: true });
    image.src = dataUrl;
  });
}
