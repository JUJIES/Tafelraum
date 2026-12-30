
// Thin sealed annulus. Both walls move with the wheel. Diffuse tangential
// momentum across the gap, with secondary motion approximated below.
const layers=12, dt=1/240, viscosity=.095;
const diffusion=viscosity*layers*layers*dt;
export interface FlowRenderer {
  step(speed:Float64Array,strength:number,swirl:number):void;
  surface:HTMLCanvasElement;
  dispose():void;
  paint(turn:number,light:boolean,flash:number,ambient:number,fraction:number,density:number):void;
}
export class Fluid {
  private speed=new Float64Array(layers+1);
  private next=new Float64Array(layers+1);
  private phase=new Float64Array(layers+1);
  private clock=0;
  private steps=0;
  private ink=new Dye();
  constructor(create?:(seed:Float32Array)=>FlowRenderer|null){
    this.ink.gpu=create?.(this.ink.current)??null;
  }
  get gpu(){return this.ink.gpu}
  private remainder=0;
  // Follow the display timestamp between fixed 240 Hz integration steps.
  get turn(){return this.centre+this.remainder*this.speed[layers/2]}
  get fraction(){return ((this.steps%4)+this.remainder/dt)/4}
  private film?:RingFilm;
  private wheel=0;

  begin(angle:number){
    this.clock=-this.remainder;
    this.wheel=angle;
  }
  advance(elapsed:number,position:(t:number)=>number){
    while(this.clock+dt<=elapsed){
      this.clock+=dt;
      const angle=position(this.clock);
      const u=this.speed, v=this.next;
      v[0]=v[layers]=u[0]=u[layers]=(angle-this.wheel)/dt;
      this.wheel=angle;
      for(let j=1;j<layers;j++){
        v[j]=u[j]+diffusion*(u[j-1]-2*u[j]+u[j+1]);
      }
      for(let j=0;j<=layers;j++)this.phase[j]+=v[j]*dt;
      this.speed=v;this.next=u;
      if(++this.steps%4===0)this.ink.transport(v,this.centre);
    }
    this.remainder=Math.max(0,elapsed-this.clock);
  }
  // Once angular drift falls below a fraction of a degree per second,
  // stop requesting frames. An immediate new draw keeps the remaining flow.
  get settled(){return this.speed.every(v=>Math.abs(v)<.005)}
  stop(){
    this.speed.fill(0);
    this.next.fill(0);
  }
  get centre(){return this.phase[layers/2]}
  get intensity(){return Math.min(1,Math.abs(this.speed[layers/2])*.34)}
  get field(){return this.ink.current}
  traces(ctx:CanvasRenderingContext2D,ambient:number){
    this.film??=new RingFilm();
    this.film.draw(ctx,this.ink.current,this.ink.offset+ambient*.006*cols);
  }
}

// Unwrap the ring into a periodic strip. Transport a visible concentration
// in the frame of the core so interpolation preserves thin filaments.
export const cols=768, rows=25, tau=Math.PI*2;
const wrap=(x:number)=>(x+cols)%cols;
function read(grid:Float32Array,x:number,y:number){
  const i=Math.floor(x), j=Math.min(rows-2,Math.floor(y));
  const a=i+j*cols, b=(i+1)%cols+j*cols;
  const u=x-i,v=y-j;
  return (grid[a]*(1-u)+grid[b]*u)*(1-v)+(grid[a+cols]*(1-u)+grid[b+cols]*u)*v;
}
class Dye {
  current=new Float32Array(cols*rows);
  private buffer=new Float32Array(cols*rows);
  gpu:FlowRenderer|null=null;
  turn=0;
  private swirl=0;
  constructor(){
    for(let i=0;i<cols;i++)for(let j=0;j<rows;j++){
      const a=i*tau/cols, y=j/(rows-1);
      this.current[i+j*cols]=.52*Math.sin(6*a+3*y+Math.cos(11*a-4*y))
        +.34*Math.sin(13*a-6*y+1.6*Math.sin(5*a+2*y))+.16*Math.cos(23*a+9*y);
    }
  }
  transport(speed:Float64Array,phase:number){
    const slip=speed[0]-speed[layers/2];
    const strength=Math.tanh(slip*.6);
    this.swirl+=(strength+.38*Math.abs(strength))*.033;
    this.turn=phase;
    if(this.gpu)return this.gpu.step(speed,strength,this.swirl);
    // A stream function with a sin² envelope confines counter-rotating
    // eddies to the interior. Amplitude and direction follow wall slip.
    for(let i=0;i<cols;i++){
      const a=i*tau/cols;
      const p=9*a+this.swirl, q=16*a-this.swirl*.64;
      const w=Math.sin(p)+.52*Math.sin(q);
      const gradient=9*Math.cos(p)+8.32*Math.cos(q);
      for(let j=0;j<rows;j++){
        const y=j/(rows-1),k=j>>1;
        const u=(j%2?(speed[k]+speed[k+1])*.5:speed[k])-speed[layers/2];
        const envelope=Math.sin(Math.PI*y)**2;
        const dx=u+.49*strength*Math.sin(tau*y)*w;
        const dy=-.49*strength*envelope*gradient/Math.PI;
        const x0=wrap(i-dx*cols/(tau*60));
        const y0=Math.min(rows-1,Math.max(0,j-dy*(rows-1)/60));
        const value=read(this.current,x0,y0);
        // Renew fine contrast as the colour mixes, fading with the shear.
        const streak=Math.sin(7*a+4*y+this.swirl)+.55*Math.cos(q-8*y);
        const blend=.022*Math.abs(strength);
        this.buffer[i+j*cols]=value*(1-blend)+blend*streak;
      }
    }
    const previous=this.current;
    this.current=this.buffer;this.buffer=previous;
  }
  get offset(){return this.turn*cols/tau}
}

// Precompute the narrow strip's polar map. The original shader supplies
// stationary edge reflections, shadow and the winner highlight.
class RingFilm{
  private canvas=document.createElement('canvas');
  private context:CanvasRenderingContext2D;
  private frame:ImageData;
  private pixels:number[]=[];
  private filtered=new Float32Array(cols*rows);
  constructor(){
    this.canvas.width=this.canvas.height=416;
    this.context=this.canvas.getContext('2d')!;
    this.frame=this.context.createImageData(416,416);
    for(let y=0;y<416;y++)for(let x=0;x<416;x++){
      const dx=x-207.5,dy=y-207.5,r=(Math.hypot(dx,dy)-192)/13;
      if(Math.abs(r)>=1)continue;
      this.pixels.push(4*(y*416+x),Math.atan2(dy,dx)*cols/tau,(r+1)*12,r);
    }
  }
  draw(ctx:CanvasRenderingContext2D,grid:Float32Array,offset:number){
    const data=this.frame.data, map=this.pixels;
    // Average across the pixel footprint before applying the bright
    // caustic. Thin folds would otherwise sparkle as they cross pixels.
    for(let i=0;i<grid.length;i++){
      const lo=i<cols?i:i-cols, hi=i+cols<grid.length?i+cols:i;
      this.filtered[i]=.25*(grid[lo]+2*grid[i]+grid[hi]);
    }
    for(let k=0;k<map.length;k+=4){
      const index=map[k],x=wrap(map[k+1]-offset%cols),y=map[k+2],h=map[k+3];
      const v=read(this.filtered,x,y);
      const slope=read(this.filtered,x,Math.min(rows-1,y+.5))-read(this.filtered,x,Math.max(0,y-.5));
      const blur=1+19*slope*slope;
      const vein=Math.exp(-((v-.14)**2)*110/blur)/Math.sqrt(blur);
      const shade=Math.tanh(v*2.7);
      const shine=.87*vein+.2*Math.exp(-((v+.35)**2)*72);
      data[index]=8+153*shine+13*shade;
      data[index+1]=172+62*shade+109*shine+12*h;
      data[index+2]=148+39*shade+114*shine;
      data[index+3]=207*(1-h**4);
    }
    this.context.putImageData(this.frame,0,0);
    ctx.save();
    ctx.globalCompositeOperation='source-over';
    ctx.drawImage(this.canvas,92,84);
    ctx.restore();
  }
}
