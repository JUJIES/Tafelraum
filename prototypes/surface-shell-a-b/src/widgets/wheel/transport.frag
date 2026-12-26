#version 300 es
precision highp float;
uniform highp sampler2D dye;
uniform float velocity[13], strength, swirl;
out vec2 result;
const float tau=6.28318530718;
void main(){
  vec2 size=vec2(textureSize(dye,0));
  vec2 cell=gl_FragCoord.xy-.5;
  float a=cell.x*tau/size.x, y=cell.y/(size.y-1.);
  int k=int(cell.y)/2;
  float u=mix(velocity[k],velocity[min(k+1,12)],fract(cell.y*.5))-velocity[6];
  float p=9.*a+swirl, q=16.*a-swirl*.64;
  float w=sin(p)+.52*sin(q);
  float gradient=9.*cos(p)+8.32*cos(q);
  float envelope=sin(.5*tau*y);
  float dx=u+.49*strength*sin(tau*y)*w;
  float dy=-.49*strength*envelope*envelope*gradient/(tau*.5);
  vec2 back=gl_FragCoord.xy/size-vec2(dx/tau,dy*(size.y-1.)/size.y)/60.;
  float value=texture(dye,back).r;
  float streak=sin(7.*a+4.*y+swirl)+.55*cos(q-8.*y);
  result=vec2(mix(value,streak,.022*abs(strength)),texelFetch(dye,ivec2(cell),0).r);
}
