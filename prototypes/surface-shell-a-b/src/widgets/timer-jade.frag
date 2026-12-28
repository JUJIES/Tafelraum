#version 300 es
precision highp float;
uniform float density, time, selection, remaining, motion, flash, intro;
uniform vec4 material; // half width, reflection, shadow, glow
uniform vec4 response; // transition phase, spring, fluid displacement, strength
uniform vec3 touch, cue;

uniform bool light;
out vec4 outColor;
const float PI=3.14159265;
const float TAU=2.*PI;
float bell(float x){return exp(-x*x);}
float cover(float d){return 1.-smoothstep(-.45,.45,d);}
// Keep engraved ticks and glass contours at the original 2x softness in
// buffer pixels. The face and bead retain their design-space falloff.
float edgeCover(float d){
  float halfWidth=.9/density;
  return 1.-smoothstep(-halfWidth,halfWidth,d);
}
vec2 polar(float a){return vec2(cos(a),sin(a));}

// Layer two moving bands of refracted light across the glass.
float ripple(vec2 p,float t){
  p+=.26*sin(p.yx*2.7+t)+.17*cos(p.xy*3.3-t*.64);
  return sin(p.x*3.1+p.y*1.7+t)+.54*cos(4.6*p.y-2.1*p.x-t)+.3*sin(7.*p.x+p.y+t);
}
// Sample the two engraved scales in dial space.
float ticks(float angle,float radius,float sweep,float count){
  float spacing=sweep/count;
  float f=mod(angle+spacing*.5,TAU)-spacing*.5;
  float units=f/spacing;
  float mark=abs(fract(units+.5)-.5);
  float major=step(.8,cos(TAU*units/5.));
  float tick=edgeCover((mark-.053)*8.)*edgeCover(abs(radius-82.+major*1.5)-2.-major*1.5);
  return tick*step(units,count+.1)*(.38+.48*major);
}
void main(){
  vec2 p=gl_FragCoord.xy/density-vec2(150.,146.);
  p.y=-p.y;
  float r=length(p);
  float nl=dot(p/96.,vec2(-.52,-.85));
  vec3 jade=light?vec3(.035,.46,.34):vec3(.35,.91,.72);
  vec3 base=light?vec3(.975,.989,.984):vec3(.115,.145,.154);
  vec3 groove=light?vec3(.79,.84,.83):vec3(.185,.222,.229);
  vec3 face=base;
  float rim=96.-material.x;
  face+=.048*nl-.075*bell((r-rim)/3.7);
  face+=.07*bell((r-rim+2.)/.55)*(.48+.52*nl);
  // The opaque centre is inside every tick and arc. Keep the full
  // composition for the opening glow and the travelling alarm pulse.
  if(r<76. && intro==0. && flash==0.){
    outColor=vec4(face,1.);
    return;
  }
  float a=atan(p.y,p.x);
  float t=time;
  // The setting arc turns clockwise as one piece before its gap closes.
  // Its origin lands at noon, where the countdown starts.
  float turn=.75*PI*motion;
  {
    float anticipation=bell((response.x-.105)/.07)*smoothstep(0.,.09,response.x);
    float settle=bell((response.x-.89)/.065)*(1.-smoothstep(.9,1.,response.x));
    turn+=response.y*(-.22*anticipation+.15*settle);
  }
  float closeGap=smoothstep(.12,1.,motion);
  float start=-1.25*PI+turn;
  float sweep=mix(1.5*PI,TAU,closeGap);
  float f=mod(a-start,TAU);
  float span=mix(1.5*PI*selection,TAU*remaining,closeGap);
  vec2 head=96.*polar(start+span);
  float dHead=length(p-head);
  float dStart=length(p-96.*polar(start));
  float d=abs(r-96.);
  float track=f<sweep?d:min(dStart,length(p-96.*polar(start+sweep)));
  float band=f<span?d:min(dStart,dHead);
  float alpha=cover(r-93.);
  float width=material.x;
  vec3 ink=jade;

  if(r>76. && r<85.){
    float tick=mix(ticks(f,r,1.5*PI,50.),ticks(f,r,TAU,60.),closeGap);
    face=mix(face,light?vec3(.23,.36,.33):vec3(.73,.82,.8),tick);
  }
  // Refraction is only visible on the narrow glass band.
  float gloss=material.y*1.4;
  if(track<width+.45){
    float glass=(r-96.)/width;
    groove+=.048*glass+.1*bell((glass+.76)/.1);
  }
  if(band<width+.45){
    float flow=response.w;
    // Move refraction with the glass while the light source stays fixed.
    vec2 q=polar(a-turn-response.z*flow)*r/96.;
    float wave=ripple(q*1.6,t*.68)*flow;
    float strand=ripple(q*3.4+wave*.22,t*.44)*flow;
    float glass=(r-96.)/width;
    float caustic=bell((wave+glass*.94)*4.)+.58*bell((strand-glass)*6.);
    ink=mix(vec3(.005,.28,.26),vec3(.045,.94,.63),.45+.23*wave+.19*glass);
    ink=mix(ink,vec3(.56,1.,.94),clamp(.19+.22*strand+.38*caustic*flow,0.,1.));
    ink+=gloss*vec3(.45,.65,.59)*bell((glass+.68+.13*sin(5.*a+t*flow))/.105)*(.58+.42*cos(a*3.-t*flow));
    ink+=gloss*.48*bell((glass-.88)/.07);
    ink*=1.-.33*bell((glass+.97)/.12);
    if(light) ink*=vec3(.72,.86,.88);
  }
  float haze=material.w*.36*bell(band/16.);
  {
    float reflection=touch.z*bell(length(p-touch.xy)/24.);
    float spark=cue.z*bell(length(p-vec2(0.,-96.))/26.);
    float luminance=dot(ink,vec3(.21,.72,.07));
    ink=mix(ink,vec3(1.,.51,.09)*(.5+luminance),cue.x);
    jade=mix(jade,vec3(1.,.65,.18),cue.x);
    ink+=gloss*(.47*reflection+.7*spark)+.19*cue.y;
    groove+=gloss*.25*reflection;
    haze+=material.w*((.3*reflection+.45*spark)*bell(d/20.)+.23*cue.y*bell(d/14.));
  }
  float pulse;
  {
    float wave=flash*bell((r-125.*(1.-flash))/10.);
    face+=jade*(wave*.43+flash*.085);
    pulse=wave;
  }
  float halo=clamp(haze+.52*pulse,0.,1.);
  vec3 color=mix(face,jade,halo*(1.-alpha)/max(.001,alpha+halo*(1.-alpha)));
  alpha+=halo*(1.-alpha);
  float rail=edgeCover(track-width);
  color=mix(color,groove,rail);
  alpha=max(alpha,rail);
  float coverage=edgeCover(band-width)*smoothstep(0.,.002,span);
  color=mix(color,ink,coverage);
  alpha=max(alpha,coverage);
  float bead=cover(dHead-mix(7.,2.,motion));
  vec3 cap=mix(jade,base,cover(dHead-3.)*(1.-motion));
  color=mix(color,cap,bead);
  alpha=max(alpha,bead);
  color+=.18*flash*bell((r-87.)/15.)+.33*intro*bell((r-96.)/7.);
  {
    float shadow=material.z*.78*bell(max(0.,length(p-vec2(0.,4.))-95.)/8.);
    float combined=alpha+shadow*(1.-alpha);
    color*=alpha/max(combined,.001);
    alpha=combined;
  }
  outColor=vec4(color,alpha);
}
