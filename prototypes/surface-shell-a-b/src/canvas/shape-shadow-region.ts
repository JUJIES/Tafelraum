/** Shadow lengths are screen pixels. Cover the visible viewport plus blur
 * support, instead of allocating a bitmap proportional to the zoomed shape. */
export function shapeShadowRegion(
  frame:{centerX:number;centerY:number;width:number;height:number;angle:number},
  viewport:{width:number;height:number},
) {
  // Wide shadow: sigma 11, offset 8; 48px includes more than 3 sigma.
  const pad=48,c=Math.cos(frame.angle),s=Math.sin(frame.angle);
  const corners=[[0,0],[viewport.width,0],[0,viewport.height],[viewport.width,viewport.height]].map(([x,y])=>{
    const dx=x-frame.centerX,dy=y-frame.centerY;
    return {x:dx*c+dy*s+frame.width/2,y:-dx*s+dy*c+frame.height/2};
  });
  const x=Math.max(-pad,Math.min(...corners.map(p=>p.x))-pad);
  const y=Math.max(-pad,Math.min(...corners.map(p=>p.y))-pad);
  const right=Math.min(frame.width+pad,Math.max(...corners.map(p=>p.x))+pad);
  const bottom=Math.min(frame.height+pad,Math.max(...corners.map(p=>p.y))+pad);
  return {x,y,width:Math.max(0,right-x),height:Math.max(0,bottom-y)};
}

/** Only the decorative layer is clipped. Include the rotated box and leave
 * room for the dark theme's 30px blur, 12px offset and viewport rounding. */
export function intersectsShadowViewport(frame: {
  centerX: number; centerY: number; width: number; height: number; angle: number;
  viewportWidth: number; viewportHeight: number;
}, outerMargin = false) {
  if (frame.viewportWidth <= 0 || frame.viewportHeight <= 0) return true;
  const c = Math.abs(Math.cos(frame.angle)), s = Math.abs(Math.sin(frame.angle));
  // Hysteresis for dense rectangle groups only. A second blur margin
  // lets a short reverse gesture reuse boxes that just left the viewport.
  const pad = outerMargin ? 192 : 96;
  const halfWidth = (frame.width * c + frame.height * s) / 2 + pad;
  const halfHeight = (frame.height * c + frame.width * s) / 2 + pad;
  return frame.centerX >= -halfWidth && frame.centerX <= frame.viewportWidth + halfWidth
    && frame.centerY >= -halfHeight && frame.centerY <= frame.viewportHeight + halfHeight;
}

// A fully visible shape uses its complete region including blur padding.
// The half diagonal bounds every rotation. Be conservative near the edges.
export function usesFullShadowRegion(frame: {
  centerX: number; centerY: number; width: number; height: number;
  viewportWidth: number; viewportHeight: number;
}) {
  const radius = Math.hypot(frame.width, frame.height) / 2;
  return frame.centerX >= radius && frame.centerY >= radius
    && frame.centerX + radius <= frame.viewportWidth
    && frame.centerY + radius <= frame.viewportHeight;
}

// Blur only needs one sample per CSS pixel. Bound each backing store to
// 16 MiB of RGBA even on rotated 4K boards. The element stays at CSS size.
export function shadowRaster(width: number, height: number) {
  const scale = Math.min(1, 2048 / Math.max(width, height));
  return { width: Math.min(2048, Math.ceil(width * scale)), height: Math.min(2048, Math.ceil(height * scale)), scale };
}
