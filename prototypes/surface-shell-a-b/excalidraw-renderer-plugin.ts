import {createHash} from "node:crypto";
import type {Plugin} from "vite";

// Excalidraw 0.18.1 exposes the SVG outline but no renderer cache hook.
// Adapt only the reviewed production module, before bundling. Its native
// per-element WeakMap, SVG export and all drawing commands stay in place.
const renderer = "/@excalidraw/excalidraw/dist/prod/chunk-K2UTITRG.js";
const digest = "72b54e8e9b3c17c69f1dd5e40203bfaed62313bc611b86ecb8a1625a12562e51";
const original = "function V1(e){let t=wa(e),n=new Path2D(t);";

const imageLoad = "let d=u7(s.dataURL),c={image:d,mimeType:s.mimeType}";

// LaserTrails.start schedules a permanent frame loop just to check remote
// pointers. Teacher and Room use Tafelraum's own laser transport. Keep the
// local trail and all other animation targets on their normal schedule.
const editor = "/@excalidraw/excalidraw/dist/prod/index.js";
const editorDigest = "7f651063487849c79a8cdedc3aa6bd04c6b0c717ee63959116f1f12dbc0a51b8";
const startTrails = "this.container=o,this.animationFrameHandler.start(this),this.localTrail.start(o)";

export function excalidrawRendererPlugin(): Plugin {
  return {
    name: "tafelraum-excalidraw-renderer",
    enforce: "pre",
    apply: "build",
    transform(code, id) {
      if (id.endsWith(editor)) {
        if (createHash("sha256").update(code).digest("hex") !== editorDigest || !code.includes(startTrails)) {
          this.warn("Unknown Excalidraw editor. Using native laser scheduling.");
          return;
        }
        return code.replace(startTrails,
          "this.container=o,this.app.props.isCollaborating&&this.animationFrameHandler.start(this),this.localTrail.start(o)");
      }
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
