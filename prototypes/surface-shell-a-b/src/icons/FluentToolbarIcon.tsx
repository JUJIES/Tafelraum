import { eraser, textFont, shapeIcons, highlighterPaths, svgUrl } from "./tool-art";
import type { CSSProperties, SVGProps } from "react";
import laserUrl from "@fluentui/svg-icons/icons/wand_24_regular.svg";
import coverUrl from "@fluentui/svg-icons/icons/eye_tracking_off_24_regular.svg";
import revealUrl from "@fluentui/svg-icons/icons/eye_tracking_24_regular.svg";
import clipUrl from "@fluentui/svg-icons/icons/scan_dash_24_regular.svg";
import cursorUrl from "@fluentui/svg-icons/icons/cursor_24_regular.svg";
import documentAddUrl from "@fluentui/svg-icons/icons/document_add_24_regular.svg";
import toolboxUrl from "@fluentui/svg-icons/icons/toolbox_24_regular.svg";
import undoUrl from "@fluentui/svg-icons/icons/arrow_undo_24_regular.svg";
import redoUrl from "@fluentui/svg-icons/icons/arrow_redo_24_regular.svg";
import handRightUrl from "@fluentui/svg-icons/icons/hand_right_24_regular.svg";
import scanObjectUrl from "@fluentui/svg-icons/icons/scan_object_24_regular.svg";
import widgetsUrl from "@fluentui/svg-icons/icons/puzzle_piece_24_regular.svg";
import appsUrl from "@fluentui/svg-icons/icons/apps_24_regular.svg";
import chevronDownUrl from "@fluentui/svg-icons/icons/chevron_down_24_regular.svg";
import chevronLeftUrl from "@fluentui/svg-icons/icons/chevron_left_24_regular.svg";
import chevronRightUrl from "@fluentui/svg-icons/icons/chevron_right_24_regular.svg";
import chevronUpUrl from "@fluentui/svg-icons/icons/chevron_up_24_regular.svg";

export type FluentToolbarIconName =
  | "laser"
  | "clip"
  | "cover"
  | "reveal"
  | "hand"
  | "selection"
  | "eraser"
  | "text"
  | "material"
  | "apps"
  | "widgets"
  | "chevronDown"
  | "chevronLeft"
  | "chevronRight"
  | "chevronUp"
  | "fit"
  | "toolbarToggle"
  | "undo"
  | "redo";

type FluentShapeIconName = "rectangle" | "ellipse" | "diamond";

const toolbarIconUrls: Record<FluentToolbarIconName, string> = {
  laser: laserUrl,
  clip: clipUrl,
  cover: coverUrl,
  reveal: revealUrl,
  hand: handRightUrl,
  selection: cursorUrl,
  eraser: svgUrl(eraser),
  text: svgUrl(textFont),
  material: documentAddUrl,
  apps: appsUrl,
  widgets: widgetsUrl,
  chevronDown: chevronDownUrl,
  chevronLeft: chevronLeftUrl,
  chevronRight: chevronRightUrl,
  chevronUp: chevronUpUrl,
  fit: scanObjectUrl,
  toolbarToggle: toolboxUrl,
  undo: undoUrl,
  redo: redoUrl,
};

function maskStyle(url: string): CSSProperties {
  return {
    WebkitMaskImage: `url("${url}")`,
    maskImage: `url("${url}")`,
  };
}

export function FluentToolbarIcon({ name, className }: { name: FluentToolbarIconName; className?: string }) {
  return (
    <span
      className={`fluent-toolbar-icon${className ? ` ${className}` : ""}`}
      style={maskStyle(toolbarIconUrls[name])}
      aria-hidden="true"
    />
  );
}

export function FluentShapeIcon({ color, fillMode, shape, strokeColor = color }: {
  color: string;
  strokeColor?: string;
  fillMode: "empty" | "translucent" | "solid";
  shape: FluentShapeIconName;
}) {
  const icon = shapeIcons[shape];
  return (
    <span
      className={`fluent-shape-icon is-${fillMode}`}
      style={{ "--shape-tool-color": color, "--shape-outline-color": strokeColor } as CSSProperties}
      aria-hidden="true"
    >
      {fillMode !== "empty" && <span className="fluent-shape-icon-fill" style={maskStyle(svgUrl(icon.filled))}/>}
      <span className="fluent-shape-icon-outline" style={maskStyle(svgUrl(icon.regular))}/>
    </span>
  );
}

// Original geometry: Microsoft Fluent UI System Icons, Highlight 24 Regular (MIT).
// The three existing subpaths remain unchanged. Only the authored nib subpath receives the tool color.
export function FluentHighlighterIcon({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg
      {...props}
      className={`tool-highlighter-icon${className ? ` ${className}` : ""}`}
      viewBox="0 0 24 24"
      xmlns="http://www.w3.org/2000/svg"
    >
      <path
        className="tool-highlighter-icon-body"
        d={highlighterPaths.body}
      />
      <path
        className="tool-highlighter-icon-tip"
        d={highlighterPaths.tip}
      />
      <path
        className="tool-highlighter-icon-band"
        d={highlighterPaths.band}
      />
    </svg>
  );
}
