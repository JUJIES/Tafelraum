import {createHash} from "node:crypto";
import type {Plugin} from "vite";

// Excalidraw 0.18.1 exposes the SVG outline but no renderer cache hook.
// Adapt only the reviewed production module, before bundling. Its native
// per-element WeakMap, SVG export and all drawing commands stay in place.
const renderer = "/@excalidraw/excalidraw/dist/prod/chunk-K2UTITRG.js";
const digest = "72b54e8e9b3c17c69f1dd5e40203bfaed62313bc611b86ecb8a1625a12562e51";
const original = "function V1(e){let t=wa(e),n=new Path2D(t);";

const imageLoad = "let d=u7(s.dataURL),c={image:d,mimeType:s.mimeType}";

export function openingInkPlugin(): Plugin {
  return {
    name: "tafelraum-opening-ink",
    enforce: "pre",
    apply: "build",
    transform(code, id) {
      if (!id.endsWith(renderer)) return;
      if (createHash("sha256").update(code).digest("hex") !== digest || !code.includes(original) || !code.includes(imageLoad)) {
        this.warn("Unknown Excalidraw renderer. Using native ink and image loading.");
        return;
      }
      return 'import {openingInkPath} from "/src/canvas/opening-ink.ts";\n'
        + 'import {loadOpeningImage} from "/src/canvas/opening-images.ts";\n'
        + code.replace(imageLoad, "let d=loadOpeningImage(s,u7),c={image:d,mimeType:s.mimeType}")
          .replace(original, "function V1(e){let n=openingInkPath(e,wa);");
    },
  };
}
