import jade from '../timer-jade.frag?raw';
import {balance} from '../timer-jade';
import transport from './transport.frag?raw';
import film from './film.frag?raw';
import {cols, rows, type FlowRenderer} from './fluid';

const vertex=`#version 300 es
void main(){
  vec2 p=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.);
  gl_Position=vec4(p,0.,1.);
}`;

function program(gl:WebGL2RenderingContext,fragment:string){
  const handle=gl.createProgram()!;
  for(const [type,src] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]] as const){
    const shader=gl.createShader(type)!;
    gl.shaderSource(shader,src.trim());
    gl.compileShader(shader);
    gl.attachShader(handle,shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(handle);
  if(!gl.getProgramParameter(handle,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(handle)??'Shader link failed');
  const locations=new Map<string,WebGLUniformLocation>();
  return {
    use:()=>gl.useProgram(handle),
    uniform(name:string){
      if(!locations.has(name)){
        const location=gl.getUniformLocation(handle,name);
        if(!location)throw Error('Missing uniform '+name);
        locations.set(name,location);
      }
      return locations.get(name)!;
    }
  };
}

// Present the WebGL surface directly, without copying it through Canvas2D.
export function createGpu(seed:Float32Array):FlowRenderer|null{
  const surface=document.createElement('canvas');
  surface.width=600;surface.height=584;
  const gl=surface.getContext('webgl2',{antialias:false,premultipliedAlpha:true,depth:false});
  if(!gl||!gl.getExtension('EXT_color_buffer_float')||!gl.getExtension('OES_texture_float_linear'))return null;
  try{
    // R holds the current field and G the previous one. Blending these at
    // display time never feeds a softened image back into the simulation.
    const pair=new Float32Array(seed.length*2);
    seed.forEach((v,i)=>{pair[2*i]=v;pair[2*i+1]=v});
    function allocateGlass(context:WebGL2RenderingContext){
      context.texImage2D(context.TEXTURE_2D,0,context.RGBA8,surface.width,surface.height,0,context.RGBA,context.UNSIGNED_BYTE,null);
    }
    function target(context:WebGL2RenderingContext,glass=false){
      const texture=context.createTexture()!;
      context.bindTexture(context.TEXTURE_2D,texture);
      context.texParameteri(context.TEXTURE_2D,context.TEXTURE_MIN_FILTER,context.LINEAR);
      context.texParameteri(context.TEXTURE_2D,context.TEXTURE_MAG_FILTER,context.LINEAR);
      context.texParameteri(context.TEXTURE_2D,context.TEXTURE_WRAP_S,context.REPEAT);
      context.texParameteri(context.TEXTURE_2D,context.TEXTURE_WRAP_T,context.CLAMP_TO_EDGE);
      if(glass){
        allocateGlass(context);
      }else{
        context.texImage2D(context.TEXTURE_2D,0,context.RG32F,cols,rows,0,context.RG,context.FLOAT,pair);
      }
      const buffer=context.createFramebuffer()!;
      context.bindFramebuffer(context.FRAMEBUFFER,buffer);
      context.framebufferTexture2D(context.FRAMEBUFFER,context.COLOR_ATTACHMENT0,context.TEXTURE_2D,texture,0);
      if(context.checkFramebufferStatus(context.FRAMEBUFFER)!==context.FRAMEBUFFER_COMPLETE)throw Error('Render target unavailable');
      return {buffer,texture};
    }
    const move=program(gl,transport), shade=program(gl,film), ring=program(gl,jade);
    let src=target(gl),dst=target(gl);
    const velocity=new Float32Array(13);
    ring.use();
    const densityUniform=ring.uniform('density');
    gl.uniform1f(densityUniform,2);
    gl.uniform4f(ring.uniform('material'),balance.halfWidth,balance.gloss,balance.shadow,balance.glow);
    gl.uniform4f(ring.uniform('response'),1,balance.spring,0,balance.fluid);
    for(const name of ['selection','motion','remaining'])gl.uniform1f(ring.uniform(name),1);
    // Keep the glass bound to texture unit 1 across resizes and animation frames.
    gl.activeTexture(gl.TEXTURE1);
    const glass=target(gl,true);
    shade.use();
    gl.uniform1i(shade.uniform('glassBase'),1);
    gl.activeTexture(gl.TEXTURE0);
    let lastLight:boolean|undefined, lastFlash=-1;
    return {
      surface,
      dispose(){gl.getExtension('WEBGL_lose_context')?.loseContext();},
      step(speed,strength,swirl){
        move.use();
        gl.bindFramebuffer(gl.FRAMEBUFFER,dst.buffer);
        gl.viewport(0,0,cols,rows);
        gl.bindTexture(gl.TEXTURE_2D,src.texture);
        velocity.set(speed);
        gl.uniform1fv(move.uniform('velocity[0]'),velocity);
        gl.uniform1f(move.uniform('strength'),strength);
        gl.uniform1f(move.uniform('swirl'),swirl);
        gl.drawArrays(gl.TRIANGLES,0,3);
        const previous=src;src=dst;dst=previous;
      },
      paint(turn,light,flash,ambient,fraction,density){
        if(surface.width!==300*density){
          // Resize only the cached glass. Preserve the running fluid simulation.
          surface.width=300*density;
          surface.height=292*density;
          gl.activeTexture(gl.TEXTURE1);
          allocateGlass(gl);
          gl.activeTexture(gl.TEXTURE0);
          ring.use();
          gl.uniform1f(densityUniform,density);
          lastLight=undefined;
        }
        gl.viewport(0,0,surface.width,surface.height);
        if(light!==lastLight||flash!==lastFlash){
          gl.bindFramebuffer(gl.FRAMEBUFFER,glass.buffer);
          ring.use();
          gl.uniform1i(ring.uniform('light'),Number(light));
          gl.uniform3f(ring.uniform('touch'),0,-96,flash);
          gl.uniform3f(ring.uniform('cue'),0,0,flash);
          gl.drawArrays(gl.TRIANGLES,0,3);
          lastLight=light;
          lastFlash=flash;
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER,null);
        shade.use();
        gl.bindTexture(gl.TEXTURE_2D,src.texture);
        gl.uniform1f(shade.uniform('turn'),turn%(2*Math.PI));
        gl.uniform1f(shade.uniform('ambient'),ambient);
        gl.uniform1f(shade.uniform('fraction'),fraction);
        gl.drawArrays(gl.TRIANGLES,0,3);
      }
    };
  }catch(error){
    console.warn('Using CPU dye transport',error);
    return null;
  }
}
