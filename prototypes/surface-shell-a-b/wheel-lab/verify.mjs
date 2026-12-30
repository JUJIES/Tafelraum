import assert from 'node:assert/strict';
import {mod,roll,SpinClock,studCount,tau,rail,tip,peg,pivot,arm} from '../src/widgets/wheel/wheel.ts';

let trajectories=0;
for(let count=1;count<=32;count++){
  let start=0;
  for(let id=0;id<count;id++)for(const back of [false,true])for(const amount of [0,.5,1]){
    const motion=roll(start,id,count,back,amount);
    trajectories++;
    const step=tau/count;
    assert.equal(Math.round(mod(-motion.end)/step)%count,id);
    assert.ok(motion.duration>2&&motion.duration<8);
    assert.ok(Math.abs(motion.sample(motion.duration).angle-motion.end)<1e-6);
    const clicks=motion.impacts;
    // No stretched pause while clearing the final stud or rolling back.
    assert.ok(motion.duration-clicks.at(-1)<(back?1.4:.7));
    const gaps=clicks.slice(-5).map((t,i,a)=>i?t-a[i-1]:0);
    assert.ok(gaps.every((gap,i)=>!i||gap>gaps[i-1]));
    for(const t of clicks){
      const pitch=tau/studCount(count);
      const offset=(motion.sample(t).angle+pitch/2)%pitch;
      const distance=Math.hypot(rail*Math.sin(offset),pivot-rail*Math.cos(offset));
      assert.ok(Math.abs(distance-(arm+peg+tip))<.001);
    }
    let farthest=start;
    for(let i=0;i<500;i++){
      const {angle,bend}=motion.sample(i*motion.duration/500);
      farthest=Math.max(farthest,angle);
      const pitch=tau/studCount(count);
      const offset=angle%pitch-pitch/2;
      for(const pin of [offset-pitch,offset,offset+pitch]){
      const x=arm*Math.sin(bend)-rail*Math.sin(pin);
      const y=pivot-arm*Math.cos(bend)-rail*Math.cos(pin);
      if(Math.hypot(x,y)<peg+tip-.001)assert.fail(JSON.stringify({count,id,bend,offset,x,y,i}));
      }
    }
    assert.equal(farthest>motion.end+.001,back);
    start=mod(motion.end);
  }
}
console.log('All '+trajectories+' trajectories passed');

import {Fluid} from '../src/widgets/wheel/fluid.ts';
for(const back of [false,true]){
  const motion=roll(0,4,8,back,.45);
  const position=t=>t<motion.duration?motion.sample(t).angle:motion.end;
  const fluid=new Fluid();
  fluid.begin(0);
  fluid.advance(.2,position);
  assert.ok(fluid.centre>0&&fluid.centre<position(.2));
  fluid.advance(.5,position);
  assert.ok(fluid.centre<position(.5)*.1);
  fluid.advance(1,position);
  assert.ok(fluid.centre<position(1)*.3&&fluid.intensity>.8);
  const once=new Fluid();
  once.begin(0);
  once.advance(1,position);
  assert.equal(once.centre,fluid.centre);
  fluid.advance(motion.duration,position);
  const atRest=fluid.centre;
  fluid.advance(motion.duration+.71,position);
  assert.ok(!fluid.settled&&fluid.centre>atRest+.05);
  fluid.advance(motion.duration+8,position);
  assert.ok(fluid.settled);
  assert.ok(fluid.intensity<.003);
  assert.ok(Math.abs(fluid.centre-motion.end)<.003);
}
console.log('Fluid start, timing and settling passed');

const consecutive=new Fluid();
const first=roll(0,4,8,false,.45);
consecutive.begin(0);
consecutive.advance(first.duration,t=>first.sample(t).angle);
const phase=consecutive.centre;
const power=consecutive.intensity;
consecutive.begin(mod(first.end));
assert.equal(consecutive.centre,phase);
assert.equal(consecutive.intensity,power);
consecutive.advance(.1,()=>mod(first.end));
assert.ok(consecutive.centre>phase);
console.log('Residual flow survives a new draw');

// A rigid rotation would leave the field in the core frame unchanged.
const dye=new Fluid();
for(let i=0;i<5;i++){
  const path=roll(0,i,8,i%2===1,.42);
  dye.begin(0);
  const initial=dye.field.slice();
  dye.advance(1.2,t=>path.sample(t).angle);
  const change=dye.field.reduce((sum,c,j)=>sum+(c-initial[j])**2,0)/initial.length;
  assert.ok(change>.01);
  dye.advance(path.duration+4,t=>t>path.duration?path.end:path.sample(t).angle);
  const contrast=dye.field.reduce((sum,c)=>sum+c*c,0)/initial.length;
  assert.ok(contrast>.01&&contrast<1);
}
console.log('Internal deformation and contrast passed');

for(const hz of [30,60,90,120]){
  for(const back of [false,true]){
    const clock=new SpinClock();
    const motion=roll(0,4,8,back,.45);
    let frame=0, next=0;
    while(clock.elapsed<motion.duration){
      frame++;
      const delta=frame===50?2/hz:frame===125?.15:1/hz;
      const step=clock.advance(delta);
      assert.ok(step<=1/30);
      if(hz===60&&frame===50)assert.ok(step<.023);
      while(next<motion.impacts.length&&motion.impacts[next]<clock.elapsed+.075){
        assert.ok(motion.impacts[next]>=clock.elapsed-.008);
        next++;
      }
      assert.ok(frame<hz*9);
    }
    assert.equal(next,motion.impacts.length);
    assert.equal(Math.round(mod(-motion.sample(clock.elapsed).angle)*8/tau)%8,4);
  }
}
console.log('Frame pacing under dropped frames and 150 ms stalls passed');

for(const hz of [60,90,120]){
  const clock=new SpinClock();
  let largest=0;
  for(let i=0;i<2*hz;i++){
    const step=clock.advance((i%2?1.15:.85)/hz);
    if(i>10)largest=Math.max(largest,Math.abs(step*hz-1));
  }
  assert.ok(largest<.04);
  assert.ok(Math.abs(clock.elapsed-2)<.005);
}
const interpolated=new Fluid();
for(let i=1;i<=240;i++){
  interpolated.advance(i/120,t=>t*3);
  assert.ok(interpolated.fraction>=0&&interpolated.fraction<=1.000001);
  assert.ok(Math.abs(interpolated.fraction-.5)<1e-6||Math.abs(interpolated.fraction-Math.round(interpolated.fraction))<1e-6);
}
console.log('Uneven refresh cadence and subframe sampling passed');
