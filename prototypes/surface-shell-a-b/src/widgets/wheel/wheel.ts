export const tau = 2 * Math.PI;
export const mod = (value:number) => (value % tau + tau) % tau;

export function choose(pool:number[]) {
  // Reject the incomplete final interval so all remaining slots are equiprobable.
  const limit = 2 ** 32 - (2 ** 32 % pool.length);
  const sample = new Uint32Array(1);
  do { crypto.getRandomValues(sample); } while (sample[0] >= limit);
  return pool[sample[0] % pool.length];
}

// SVG units, radians and seconds. Positive rotation carries the top peg right.
export const rail=183, pivot=214, arm=26, peg=3.55, tip=3.25;
// Odd subdivision puts a stud on each boundary and a gap at each centre.
export const studCount=(count:number)=>count*(2*Math.floor(20/count)+1);
const clearance=peg+tip;
function bend(offset:number){
  const x=rail*Math.sin(offset), y=pivot-rail*Math.cos(offset);
  const d=Math.hypot(x,y);
  const cosine=(d*d+arm*arm-clearance*clearance)/(2*d*arm);
  return Math.atan2(x,y)+Math.acos(Math.min(1,cosine));
}
const touch=Math.acos(((pivot-arm)**2+rail**2-clearance**2)/(2*(pivot-arm)*rail));
// At the crest the tip is just outside the peg's circular track.
const crest=Math.acos((pivot*pivot+(rail+clearance)**2-arm*arm)/(2*pivot*(rail+clearance)));
const width=touch+crest;
// Even after the maximum lift the round tip must ride the back of the peg.
const clear=Math.acos((pivot**2+rail**2-(arm+clearance)**2)/(2*pivot*rail));
const slide=clear-crest;
const release=bend(clear);
const drag=1.05, stiffness=54;
const work=stiffness*width*width/2;

type Phase={start:number;end:number;position:(t:number)=>number};
export function roll(start:number,id:number,count:number,rebound:boolean,variation:number){
  const sector=tau/count, step=tau/studCount(count);
  const centre=start+2*tau+mod(-id*sector-start);
  const last=centre+(rebound?.5:-.5)*sector;
  const hits=Math.round((last-step/2)/step)-Math.floor((start+touch-step/2)/step);
  // Pick launch energy for the already drawn slot. Each cleared peg takes
  // spring work out of the wheel. Bearing friction acts across the full path.
  const coast=Math.min(.37,step-clear-touch-.006)*(.34+.6*variation);
  // A near miss clears the crest slowly. The spring returns part of its
  // stored energy on the far side instead of pulling through the stud.
  const exit=.033+.19*variation**2;
  const compression=width*(.72+.26*variation);
  const reserve=rebound?drag*compression+stiffness*compression**2/2:work+drag*width+exit**2/2;
  let speed=Math.sqrt(2*(drag*(last-touch-start)+(hits-1)*work+reserve));
  const phases:Phase[]=[];
  const clicks:number[]=[];
  let time=0, angle=start, decision=0;
  function add(length:number,position:Phase['position']){
    phases.push({start:time,end:time+length,position});
    angle=position(length);time+=length;
  }
  const ramp=.22;
  function free(distance:number){
    const from=angle,v=speed;
    speed=Math.sqrt(Math.max(0,v*v-2*drag*distance));
    add(2*distance/(v+speed),t=>from+v*t-drag*t*t/2);
  }
  for(let n=hits-1;n>=0;n--){
    const contact=last-n*step-touch;
    free(contact-angle);
    const v=speed, w=Math.sqrt(stiffness);
    // Closed form for x'' = -drag - stiffness*x while the tongue loads.
    const phase=Math.atan2(drag,v*w);
    const amplitude=Math.hypot(v/w,drag/stiffness);
    const x=(t:number)=>amplitude*Math.sin(w*t+phase)-drag/stiffness;
    if(!n&&rebound){
      add((Math.PI/2-phase)/w,t=>contact+x(t));
      decision=time;
      const back=Math.min(step-width-.009,.19)*(.56+.36*variation);
      const returnSpeed=Math.sqrt(2*drag*back);
      const rate=returnSpeed/compression;
      add(Math.PI/(2*rate),t=>contact+compression*Math.cos(rate*t));
      add(returnSpeed/drag,t=>contact-returnSpeed*t+drag*t*t/2);
      break;
    }
    const length=(Math.asin((width+drag/stiffness)/amplitude)-phase)/w;
    add(length,t=>contact+x(t));
    speed=Math.sqrt(v*v-2*(work+drag*width));
    if(n){
      free(slide);
    }else{
      decision=time;
      const outgoing=Math.sqrt(2*drag*coast);
      const glide=slide*.7, from=angle;
      add(glide/exit,t=>from+exit*t);
      const kick=2*(slide-glide)/(exit+outgoing);
      add(kick,t=>from+glide+exit*t+(outgoing-exit)*t*t/(2*kick));
      speed=outgoing;
    }
    clicks.push(time);
    if(!n)free(coast);
  }
  // Ease the motor into the first 110 ms of simulated motion.
  const delay=ramp/2;
  // Stretch the approach to the last crest. Ease out of the slowdown
  // as the spring gives way. The same clock drives the wheel and audio.
  const approach=1.15, recover=.18;
  const slow=2.85, coastRate=1.2;
  const begin=decision-approach;
  const peakTime=begin+approach*(1+slow)/2;
  const clearTime=peakTime+recover*(slow+coastRate)/2;
  const loading=(slow-1)/approach, unloading=(coastRate-slow)/recover;
  function playback(t:number){
    if(t<delay)return Math.sqrt(2*ramp*t);
    if(t<begin)return t+delay;
    if(t<decision)return t+delay+loading*(t-begin)**2/2;
    const d=t-decision;
    if(d<recover)return delay+peakTime+slow*d+unloading*d*d/2;
    return delay+clearTime+coastRate*(d-recover);
  }
  function simulation(elapsed:number){
    if(elapsed<ramp)return elapsed*elapsed/(2*ramp);
    const t=elapsed-delay;
    if(t<begin)return t;
    if(t<peakTime)return begin+2*(t-begin)/(1+Math.sqrt(1+2*loading*(t-begin)));
    if(t<clearTime)return decision+2*(t-peakTime)/(slow+Math.sqrt(slow*slow+2*unloading*(t-peakTime)));
    return decision+recover+(t-clearTime)/coastRate;
  }
  const duration=playback(time);
  const impacts=clicks.map(playback);
  function position(elapsed:number){
    if(elapsed>=duration)return angle;
    const t=simulation(elapsed);
    let lo=0,hi=phases.length-1;
    while(lo<hi){
      const mid=(lo+hi)>>>1;
      if(phases[mid].end<t)lo=mid+1;
      else hi=mid;
    }
    const part=phases[lo];
    return part.position(Math.min(part.end,t)-part.start);
  }
  function sample(elapsed:number){
    let click=clicks.length-1;
    while(click>=0&&impacts[click]>elapsed)click--;
    const age=click<0?Infinity:elapsed-impacts[click];
    const spring=age<.26?release*Math.exp(-48*age)*(Math.cos(100*age)+.48*Math.sin(100*age)):0;
    const angle=position(elapsed);
    const offset=angle-Math.ceil((angle-clear-step/2)/step)*step-step/2;
    const minimum=offset>=-clear&&offset<clear?bend(offset):-1;
    return {angle,bend:Math.max(minimum,spring),click};
  }
  return {sample,position,duration,end:angle,impacts};
}

// Estimate the display cadence. Spread a missed frame over subsequent
// frames instead of giving the disk a single large discontinuity. Bound
// catch-up work after very long stalls or a suspended tab.
export class SpinClock {
  cadence=1/60;
  elapsed=0;
  private debt=0;
  private intervals:number[]=[];
  private cursor=0;
  advance(delta:number){
    if(delta<=0)return 0;
    // A trimmed mean ignores a single missed refresh. Let a sustained new
    // display rate take over, without following alternating long/short frames.
    if(delta<.04){
      this.intervals[this.cursor]=delta;
      this.cursor=(this.cursor+1)%8;
      const n=this.intervals.length;
      let sum=0,min=Infinity,max=0;
      for(const sample of this.intervals){
        sum+=sample;min=Math.min(min,sample);max=Math.max(max,sample);
      }
      this.cadence=n>2?(sum-min-max)/(n-2):sum/n;
    }
    const available=Math.min(delta,.04)+this.debt;
    const correction=Math.max(-.12,Math.min(.12,.18*(available/this.cadence-1)));
    const paced=this.intervals.length<4?available:this.cadence*(1+correction);
    const step=Math.max(0,Math.min(paced,1/30,available+.005));
    this.debt=Math.min(.025,available-step);
    this.elapsed+=step;
    return step;
  }
}
