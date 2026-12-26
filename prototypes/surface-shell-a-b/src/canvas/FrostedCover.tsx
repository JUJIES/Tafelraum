import { PigmentCover } from "./PigmentCover";
import type { PigmentSource } from "./pigment-renderer";
import type { CSSProperties } from "react";
import type { CoverSweepGeometry } from "./cover-sweep-geometry";
import "./frosted-cover.css";

// One fixed noise tile shared by every surface. No per-cover canvas or idle loop.
let grain: string | undefined;
function grainTile() {
  if (grain) return grain;
  const tile = document.createElement("canvas");
  tile.width = tile.height = 128;
  const ctx = tile.getContext("2d");
  if (!ctx) return "none";
  const pixels = ctx.createImageData(128, 128);
  let seed = 41;
  for (let i = 0; i < pixels.data.length; i += 4) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    pixels.data[i] = pixels.data[i+1] = pixels.data[i+2] = seed >>> 24;
    pixels.data[i+3] = 24;
  }
  ctx.putImageData(pixels, 0, 0);
  grain = "url(" + tile.toDataURL() + ")";
  return grain;
}

function contour(g?: CoverSweepGeometry) {
  if (!g) return undefined;
  if (g.type === "polygon") return "polygon(" + g.points.map(([x,y]) =>
    (100*x/g.width) + "% " + (100*y/g.height) + "%").join(",") + ")";
  if (g.type === "ellipse") return "ellipse(50% 50%)";
  if (g.type === "diamond") return "polygon(50% 0,100% 50%,50% 100%,0 50%)";
  if (!g.roundness) return undefined;
  const radius = Math.min(Math.min(g.width,g.height)/4, g.roundness.type === 3 ? g.roundness.value ?? 32 : Infinity);
  return "inset(0 round " + 100*radius/g.width + "% / " + 100*radius/g.height + "%)";
}

export function FrostedCover({width,height,geometry,style,transition,pigment}: {
  pigment?: PigmentSource;
  width:number; height:number; geometry?: CoverSweepGeometry; style?:CSSProperties; transition?:"cover"|"reveal";
}) {
  if (width <= 0 || height <= 0) return null;
  const blur = Math.max(4, Math.min(18, Math.min(width,height)*.15));
  return <div aria-hidden="true" className={"frosted-cover" + (transition ? " is-"+transition : "")}
    style={{width,height,...style,clipPath:contour(geometry),"--glass-blur":blur+"px",
      "--glass-grain":grainTile()} as CSSProperties}>
    {pigment && <PigmentCover source={pigment} width={width} height={height} transition={transition}/>}
  </div>;
}
