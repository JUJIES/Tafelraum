import { pencilPaths } from "./tool-art";
import type { SVGProps } from "react";

// Original geometry: Microsoft Fluent UI System Icons, Edit 24 Color (MIT).
// https://github.com/microsoft/fluentui-system-icons/blob/main/assets/Edit/SVG/ic_fluent_edit_24_color.svg
// The four authored surfaces stay intact; only their semantic fills come from Tafelraum tokens.
export function ColoredPencilIcon({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg
      {...props}
      className={`tool-pencil-icon${className ? ` ${className}` : ""}`}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <path
        className="tool-pencil-icon-body"
        d={pencilPaths.body}
      />
      <path
        className="tool-pencil-icon-tip"
        d={pencilPaths.tip}
      />
      <path
        className="tool-pencil-icon-end"
        d={pencilPaths.end}
      />
      <path
        className="tool-pencil-icon-band"
        d={pencilPaths.band}
      />
    </svg>
  );
}
