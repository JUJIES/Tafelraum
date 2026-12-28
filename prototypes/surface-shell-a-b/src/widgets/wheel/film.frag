#version 300 es
precision highp float;
uniform highp sampler2D dye,glassBase;
uniform float turn,ambient,fraction;
out vec4 color;
float filtered(vec2 p,float stepY){
  // Three linear fetches implement the 1:2:1 filter between texel centres.
  vec2 dy=vec2(0.,stepY);
  vec2 pair=.25*(texture(dye,p-dy).rg+texture(dye,p+dy).rg)+.5*texture(dye,p).rg;
  return mix(pair.g,pair.r,fraction);
}
// The cached glass uses straight alpha. WebKit composites this canvas
// directly, so premultiply exactly once after applying the dye.
vec4 composite(vec4 pixel){return vec4(pixel.rgb*pixel.a,pixel.a);}
void main(){
  vec2 p=gl_FragCoord.xy*(600./float(textureSize(glassBase,0).x))-vec2(300.,292.);
  float h=(length(p)-192.)/13.;
  vec4 base=texelFetch(glassBase,ivec2(gl_FragCoord.xy),0);
  if(abs(h)>=1.){color=composite(base);return;}
  vec2 size=vec2(textureSize(dye,0));
  float a=atan(-p.y,p.x);
  vec2 uv=vec2((a-turn)/6.28318530718+.5/size.x,.5+h*.5*(size.y-1.)/size.y);
  // Slow recirculation within the tube, fading to zero at either wall.
  float core=1.-h*h;
  uv.x-=ambient*.006;
  uv.x+=.004*core*(sin(4.*a+ambient*.68)-sin(4.*a));
  uv.y+=.072*core*(sin(6.*a-ambient*.72)-sin(6.*a));
  vec2 dy=vec2(0.,.5/size.y);
  float v=filtered(uv,2.*dy.y);
  float slope=filtered(uv+dy,2.*dy.y)-filtered(uv-dy,2.*dy.y);
  float blur=1.+19.*slope*slope;
  float vein=exp(-(v-.14)*(v-.14)*110./blur)*inversesqrt(blur);
  float shade=tanh(v*2.7);
  float shine=.87*vein+.2*exp(-(v+.35)*(v+.35)*72.);
  vec4 ink=vec4(8.+153.*shine+13.*shade,172.+62.*shade+109.*shine+12.*h,
             148.+39.*shade+114.*shine,207.*(1.-h*h*h*h))/255.;
  // Match source-over blending into the original normalized framebuffer.
  color=composite(mix(base,vec4(clamp(ink.rgb,0.,1.),1.),ink.a));
}
