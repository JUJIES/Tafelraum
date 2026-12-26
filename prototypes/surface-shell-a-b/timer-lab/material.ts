import type { Profile } from './workshop';
import {timerRemainingMs, type TimerState} from '../src/widgets/timer';
import fragment from './dial.frag?raw';
import {timerDialAngleAtPoint} from '../src/widgets/timer-dial';

const vertex = `#version 300 es
void main(){
  vec2 p=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.);
  gl_Position=vec4(p,0.,1.);
}`;

// Read only the visual geometry so even uncommitted pointer and keyboard drafts
// follow TimerFace. The prototype never owns a second countdown.
export function attachMaterial(panel:HTMLElement, canvas:HTMLCanvasElement, style:number, light:boolean,
  ready:(ok:boolean)=>void, stats:HTMLElement,
  settings:{current:Profile}, readClock:()=>TimerState) {
  const gl=canvas.getContext('webgl2',{alpha:true,antialias:false,premultipliedAlpha:false});
  if(!gl){ready(false);return;}
  const program=gl.createProgram()!;
  function compile(kind:number, source:string){
    const shader=gl!.createShader(kind)!;
    gl!.shaderSource(shader,source.trim());
    gl!.compileShader(shader);
    gl!.attachShader(program,shader);
    gl!.deleteShader(shader);
  }
  compile(gl.VERTEX_SHADER,vertex);
  compile(gl.FRAGMENT_SHADER,fragment);
  gl.linkProgram(program);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS)){
    console.warn(gl.getProgramInfoLog(program));
    gl.deleteProgram(program);ready(false);return;
  }
  gl.useProgram(program);
  const loc=(name:string)=>gl.getUniformLocation(program,name);
  gl.uniform1i(loc('style'),style);
  gl.uniform1i(loc('light'),+light);
  const uniforms=['time','selection','remaining','motion','flash','intro'].map(loc);
  const reduce=matchMedia('(prefers-reduced-motion: reduce)');
  const dial=panel.querySelector('.timer-widget__dial')!;
  const widget=canvas.parentElement!;
  let frame=0, last=0, frames=0, sample=0, idleUntil=0, end=-Infinity;
  let selection=-1, remaining=1, phase=-1, finished=false, visible=true;
  let previousRunning=false, materialTime=0;
  const hybrid=style===3;
  const material=loc('material'), response=loc('response'), touch=loc('touch'), cue=loc('cue');
  let drift=0, velocity=0, angle:number|undefined, pointerX=0, pointerY=0, highlight=0, aim=0;
  let locked=-Infinity;
  let previousPhase=-1;
  let caption='';
  const born=performance.now();
  function wake(){
    if(!frame && visible && !document.hidden && !gl!.isContextLost()) frame=requestAnimationFrame(draw);
  }
  function draw(now:number){
    frame=0;
    const running=dial.classList.contains('is-running');
    const done=widget.classList.contains('finished');
    const design=settings.current;
    const duration=hybrid?design.duration:660;
    if(done&&!finished && phase>=0) end=now;
    if(!done) end=-Infinity;
    finished=done;
    const knob=dial.querySelector('.timer-widget__knob');
    const target=knob ? (225+timerDialAngleAtPoint({x:Number(knob.getAttribute('cx')),y:Number(knob.getAttribute('cy'))}))/270
      : 1-Number(dial.querySelector('.timer-widget__progress')?.getAttribute('stroke-dashoffset'))/(192*Math.PI);
    // A sleeping canvas can be minutes behind. Never charge idle time
    // to the first animation frame. Keep phase reversible on rapid taps.
    const delta=previousRunning===running ? Math.min(now-last,34) : 0;
    // Freeze the reflections while asleep instead of skipping ahead on wake.
    const dt=last?Math.min(now-last,34)/1000:0;
    if(!hybrid) materialTime+=dt;
    previousRunning=running;
    last=now;
    if(reduce.matches || phase<0) phase=+running;
    else phase=Math.max(0,Math.min(1,phase+(running?1:-1)*delta/duration));
    const motion=phase*phase*(3-2*phase);
    if(phase===1 && previousPhase>=0 && previousPhase<1) locked=now;
    if(!running) locked=-Infinity;
    if(hybrid){
      // A single reversible timeline drives text and glass, including a
      // second tap before the first movement has settled.
      const small=dial.querySelector('small');
      if(!running && small) caption=small.textContent??'';
      if(running && small && caption && small.dataset.departing!==caption) small.dataset.departing=caption;
      if(previousPhase!==phase){
        const fade=Math.min(1,phase/.57);
        widget.style.setProperty('--scale-ink',String(1-fade*fade*(3-2*fade)));
        widget.style.setProperty('--centre',String(motion));
        previousPhase=phase;
      }
    }
    if(running) remaining=target;
    else if(reduce.matches || selection<0 || Math.abs(target-selection)<.0005) selection=target;
    else selection+=(target-selection)*(1-Math.exp(-delta/70));
    // A damped offset follows angular acceleration. Integrate in short
    // steps so a slow frame can't destabilise the fluid after a quick drag.
    const inertia=design.inertia/100;
    const nextAngle=motion*2.356+Math.max(0,selection)*1.8;
    if(hybrid && !reduce.matches){
      drift-=((nextAngle-(angle??nextAngle))*inertia*.42);
      for(let left=dt;left>0;left-=.008){
        const step=Math.min(left,.008);
        velocity+=(-108*drift-(22-13*inertia)*velocity)*step;
        drift+=velocity*step;
      }
      highlight+=(aim-highlight)*(1-Math.exp(-dt*13));
      materialTime+=dt*(.29*motion+Math.sin(phase*Math.PI)*2.8+Math.abs(velocity)*.47+highlight*.48);
    }else{drift=velocity=highlight=0;}
    angle=nextAngle;
    const flash=reduce.matches || (hybrid&&!design.finish)?0:Math.max(0,1-(now-end)/1050);
    gl!.useProgram(program);
    if(hybrid){
      const seconds=timerRemainingMs(readClock())/1000;
      const warmth=design.warning && running ? Math.min(1,Math.max(0,(30-seconds)/20))*motion : 0;
      const beat=seconds<=5 && !reduce.matches ? warmth*Math.pow(.5+.5*Math.cos(seconds*Math.PI*2),4):0;
      const glint=reduce.matches?0:Math.max(0,1-(now-locked)/480);
      gl!.uniform4f(material,design.width/2,design.gloss/100,design.shadow/100,design.glow/100);
      gl!.uniform4f(response,phase,design.spring/100,drift,design.fluid/100);
      gl!.uniform3f(touch,pointerX,pointerY,highlight);
      gl!.uniform3f(cue,warmth,beat,glint);
    }
    const intro=reduce.matches?0:Math.max(0,1-(now-born)/700);
    const values=[reduce.matches?0:materialTime,Math.max(0,selection),remaining,motion,flash,intro];
    uniforms.forEach((u,i)=>gl!.uniform1f(u,values[i]));
    gl!.drawArrays(gl!.TRIANGLES,0,3);
    const moving=hybrid && (Math.abs(drift)+Math.abs(velocity)>.002 || Math.abs(aim-highlight)>.005);
    const animate=!reduce.matches && (moving || running || now<idleUntil || flash>0 || intro>0 || selection!==target || phase!==+running);
    if(animate){
      if(!sample){sample=now;frames=0;stats.textContent='Aktiv';}
      else frames++;
      if(now-sample>=750){
        stats.textContent=Math.round(1000*frames/(now-sample))+' FPS';frames=0;sample=now;
      }
      wake();
    }else{
      stats.textContent=running?'Reduziert':'Ruhe';sample=0;
    }
  }
  function shine(event:PointerEvent){
    const bounds=canvas.getBoundingClientRect();
    pointerX=(event.clientX-bounds.left)*300/bounds.width-150;
    pointerY=(event.clientY-bounds.top)*292/bounds.height-146;
    aim=Math.max(0,1-Math.abs(Math.hypot(pointerX,pointerY)-96)/58);
    idleUntil=performance.now()+360;wake();
  }
  function release(){aim=0;wake();}
  function enter(){if(!hybrid && style!==0){idleUntil=performance.now()+2400;wake();}}
  function change(){if(!dial.classList.contains('is-running')) idleUntil=Math.max(idleUntil,performance.now()+420);wake();}
  const observer=new MutationObserver(change);
  observer.observe(dial,{attributes:true,subtree:true,childList:true,attributeFilter:['cx','cy','class','stroke-dashoffset']});
  // The canvas starts hidden until WebGL is ready. Observe the stable
  // widget instead, using the latest sample even when events are batched.
  const visibility=new IntersectionObserver(entries=>{
    visible=entries[entries.length-1].isIntersecting;
    if(visible) wake();
  });
  visibility.observe(widget);
  function lost(){cancelAnimationFrame(frame);frame=0;visible=false;ready(false);}
  canvas.addEventListener('webglcontextlost',lost);
  canvas.addEventListener('designchange',change);
  const events=new AbortController();
  if(hybrid){
    for(const type of ['pointermove','pointerdown'] as const) widget.addEventListener(type,shine,{signal:events.signal});
    for(const type of ['pointerleave','pointerup','pointercancel']) widget.addEventListener(type,release,{signal:events.signal});
  }
  panel.addEventListener('pointerenter',enter);
  document.addEventListener('visibilitychange',wake);
  reduce.addEventListener('change',wake);
  ready(true);wake();
  return ()=>{
    events.abort();
    canvas.removeEventListener('designchange',change);
    cancelAnimationFrame(frame);observer.disconnect();visibility.disconnect();
    panel.removeEventListener('pointerenter',enter);
    canvas.removeEventListener('webglcontextlost',lost);
    document.removeEventListener('visibilitychange',wake);
    reduce.removeEventListener('change',wake);
    widget.style.removeProperty('--scale-ink');
    widget.style.removeProperty('--centre');
    gl.deleteProgram(program);
  };
}
