import { useEffect, useRef } from 'react';
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import type { HostPointer, Viewport } from '../../../../shared/live-canvas/protocol';
import type { HostPointerChannel } from './host-pointer-channel';
import { laserStyles, maxTrailPoints, trailDrift, trailStrength, visibleTrail, type TrailPoint } from './laser-trail';
import './laser.css';

/** One bounded ephemeral renderer for Room and preview. Never engine elements. */
export function HostPointerOverlay({ api, channel, generation, enabled, bounds, local = false }: {
  api: ExcalidrawImperativeAPI; channel: HostPointerChannel; generation: number; enabled: boolean;
  bounds?: Viewport | null; local?: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const node = canvas.current!, ctx = node.getContext('2d')!;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let frame = 0, expiry: ReturnType<typeof setTimeout>, points: TrailPoint[] = [];
    let lastSample: TrailPoint | null = null, driftAnchor: TrailPoint | null = null;
    let target: HostPointer | null = null, current: {x:number;y:number} | null = null;
    let from = {x:0,y:0}, started = 0, stroke = 0, sequence = 0, pulse = -Infinity;
    const clear = () => {
      cancelAnimationFrame(frame); frame = 0; clearTimeout(expiry);
      points = []; lastSample = driftAnchor = null; target = null; current = null; node.hidden = true;
    };
    const sample = (position: {x: number; y: number}, pointer: HostPointer, at: number, zoom: number) => {
      if (lastSample?.stroke === stroke &&
          Math.hypot(position.x - lastSample.x, position.y - lastSample.y) * zoom <= 1.5) return;
      const point: TrailPoint = {x: position.x, y: position.y, at, sequence: sequence++, stroke,
        pressed: pointer.pressed, style: pointer.style ?? 'comet'};
      point.drift = trailDrift(point, driftAnchor, zoom);
      if (point.drift || driftAnchor?.stroke !== stroke) driftAnchor = point;
      lastSample = point;
      points.push(point);
      if (points.length > maxTrailPoints) points.shift();
    };
    const draw = (now: number) => {
      frame = 0;
      if (!enabled) return clear();
      if (target && !local && now - channel.receivedAt >= 3000) { target = null; current = null; stroke++; }
      const state = api.getAppState(), dpr = Math.min(2, devicePixelRatio || 1);
      const width = Math.round(state.width*dpr), height = Math.round(state.height*dpr);
      if (node.width !== width || node.height !== height) { node.width = width; node.height = height; }
      ctx.setTransform(dpr,0,0,dpr,0,0); ctx.clearRect(0,0,state.width,state.height);
      ctx.save();
      const screen = (p:{x:number;y:number}) => ({x:(p.x+state.scrollX)*state.zoom.value,y:(p.y+state.scrollY)*state.zoom.value});
      if (bounds) { const p=screen(bounds);ctx.beginPath();ctx.rect(p.x,p.y,bounds.width*state.zoom.value,bounds.height*state.zoom.value);ctx.clip(); }
      let moving = false;
      if (target) {
        const t = local || reduced.matches ? 1 : Math.min(1,Math.max(0,(now-started)/34));
        current = {x:from.x+(target.x-from.x)*t,y:from.y+(target.y-from.y)*t}; moving = t < 1;
        // Keep the sampling anchor after expiry so a resting head lets RAF sleep.
        if (!reduced.matches) sample(current, target, now, state.zoom.value);
      }
      points = reduced.matches ? [] : visibleTrail(points,now);
      const groups: TrailPoint[][]=[];
      for(const point of points){const previous=groups.at(-1);if(previous?.[0].stroke===point.stroke)previous.push(point);else groups.push([point]);}
      for(const group of groups){
        if(group.length<2)continue;
        const style=group[0].style, color=laserStyles.find(item=>item.id===style)!.color;
        // Smooth only the trail interior. The tip follows the actual pointer.
        const samples = group.map(screen);
        const centers = samples.map((p, i) => {
          const prev = samples[i - 1], next = samples[i + 1];
          if (!prev || !next) return p;
          // Limit rounding on sparse input so a fast reversal stays at the tip.
          const dx = (prev.x + next.x)/2 - p.x, dy = (prev.y + next.y)/2 - p.y;
          const weight = 3 / Math.max(6, Math.hypot(dx, dy));
          return {x: p.x + dx * weight, y: p.y + dy * weight};
        });
        const edges = centers.map((p, i) => {
          const before = centers[i - 1] ?? p, after = centers[i + 1] ?? p;
          const dx = after.x - before.x, dy = after.y - before.y;
          const strength = trailStrength(group[i], now);
          const scale = (style === 'ribbon' ? 2.65 : 1.8) * strength / (Math.hypot(dx, dy) || 1);
          return {x: -dy * scale, y: dx * scale, strength};
        });
        // Both sides use the same normals. One fill per layer avoids bright
        // seams, including when a pressed stroke doubles back over itself.
        const fill = (spread: number, ink: string, alpha: number, core = false) => {
          ctx.beginPath();
          ctx.moveTo(centers[0].x, centers[0].y);
          for (const side of [1, -1]) {
            const start = side === 1 ? 0 : centers.length - 1;
            const end = side === 1 ? centers.length - 1 : 0;
            // The highlight narrows faster than the body as it leaves the tip.
            const width = (i: number) => spread * side * (core ? edges[i].strength : 1);
            let factor = width(start);
            let x = centers[start].x + edges[start].x * factor;
            let y = centers[start].y + edges[start].y * factor;
            for (let i = start; i !== end;) {
              i += side;
              factor = width(i);
              const nextX = centers[i].x + edges[i].x * factor;
              const nextY = centers[i].y + edges[i].y * factor;
              ctx.quadraticCurveTo(x, y, (x + nextX)/2, (y + nextY)/2);
              x = nextX;
              y = nextY;
            }
            ctx.quadraticCurveTo(x, y, centers[end].x, centers[end].y);
          }
          ctx.closePath();
          ctx.globalAlpha = alpha;
          ctx.fillStyle = ink;
          ctx.fill();
        };
        fill(4.4, color, .055);
        fill(2.35, color, .14);
        if (style === 'ribbon') fill(1.35, '#40bbdc', .7);
        fill(1, color, .91);
        fill(.38, '#ffffff', .64, true);
        group.forEach((point, i) => {
          if (!point.drift) return;
          const p = samples[i], age = edges[i].strength;
          const travel = 1 - age;
          const light = 4 * age * travel;
          const x = p.x + point.drift.x * travel, y = p.y + point.drift.y * travel;
          const radius = (style === 'spark' ? 1.35 : 1.05) * Math.sqrt(light);
          ctx.globalAlpha = light * .16;
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.arc(x, y, radius * 2.5, 0, Math.PI*2);
          ctx.fill();
          ctx.globalAlpha = light * .82;
          ctx.fillStyle = style === 'spark' ? color : '#a9efff';
          ctx.beginPath();
          ctx.arc(x, y, radius, 0, Math.PI*2);
          ctx.fill();
        });
      }
      if(current && target) {
        const p=screen(current), color=laserStyles.find(style=>style.id===(target!.style??'comet'))!.color;
        const halo=ctx.createRadialGradient(p.x,p.y,1,p.x,p.y,18);halo.addColorStop(0,color+'a0');halo.addColorStop(1,color+'00');
        ctx.globalAlpha=1;ctx.fillStyle=halo;ctx.fillRect(p.x-18,p.y-18,36,36);
        ctx.shadowColor='#14253699';ctx.shadowBlur=3;ctx.fillStyle=color;ctx.beginPath();ctx.arc(p.x,p.y,target.pressed?5:4,0,Math.PI*2);ctx.fill();
        ctx.shadowBlur=0;ctx.fillStyle='#fff';ctx.beginPath();ctx.arc(p.x,p.y,1.8,0,Math.PI*2);ctx.fill();
        const ring=(now-pulse)/420;
        if(!reduced.matches && ring>=0 && ring<1) {ctx.globalAlpha=(1-ring)*.65;ctx.strokeStyle=color;ctx.lineWidth=1.4;ctx.beginPath();ctx.arc(p.x,p.y,7+ring*18,0,Math.PI*2);ctx.stroke();moving=true;}
      }
      ctx.restore();node.hidden=!target && points.length===0;
      if(moving || points.length) frame=requestAnimationFrame(draw);
    };
    const schedule=()=>{if(!frame&&(target||points.length||!node.hidden))frame=requestAnimationFrame(draw);};
    const receive=()=>{
      const message=channel.current;
      if(!enabled || (message && message.generation!==generation)) return clear();
      const next=message?.pointer;
      if(!next || next.tool!=='laser') {target=null;current=null;stroke++;schedule();return;}
      // A quick out-and-back can arrive entirely between two frames. Keep
      // the start and turns while still drawing just once per frame.
      if (local && target?.pressed && !reduced.matches) {
        const anchor = lastSample;
        const turn = anchor && (target.x - anchor.x) * (next.x - target.x)
          + (target.y - anchor.y) * (next.y - target.y) < 0;
        if (!anchor || anchor.stroke !== stroke || turn || !next.pressed) {
          sample(target, target, started, api.getAppState().zoom.value);
        }
      }
      if(!target || target.style!==next.style || target.pressed!==next.pressed) stroke++;
      if(next.pressed && !target?.pressed) pulse=performance.now();
      from=current??next;target=next;started=performance.now();
      clearTimeout(expiry);expiry=setTimeout(schedule,3005);schedule();
    };
    const unsub=channel.subscribe(receive), scroll=api.onScrollChange(()=>{current=null;points=[];lastSample=driftAnchor=null;schedule();}), resize=api.onChange(schedule);
    receive();return()=>{unsub();scroll();resize();clear();};
  },[api,channel,generation,enabled,bounds,local]);
  return <canvas ref={canvas} className="live-laser-overlay" hidden aria-hidden="true"/>;
}
