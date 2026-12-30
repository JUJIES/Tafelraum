#version 300 es
precision highp float;
uniform float time, selection, remaining, motion, flash, intro;
uniform vec4 material; // half width, reflection, shadow, glow
uniform vec4 response; // transition phase, spring, fluid displacement, strength
uniform vec3 touch, cue;
uniform int style;
uniform bool light;
out vec4 outColor;
const float PI=3.14159265;
const float TAU=2.*PI;
float bell(float x){return exp(-x*x);}
float cover(float d){return 1.-smoothstep(-.45,.45,d);}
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
  float tick=cover((mark-.053)*8.)*cover(abs(radius-82.+major*1.5)-2.-major*1.5);
  return tick*step(units,count+.1)*(.38+.48*major);
}
void main(){
  vec2 p=gl_FragCoord.xy*.5-vec2(150.,146.);
  p.y=-p.y;
  float r=length(p);
  float a=atan(p.y,p.x);
  float t=time;
  // The setting arc turns clockwise as one piece before its gap closes.
  // Its origin lands at noon, where the countdown starts.
  bool hybrid=style==3;
  float turn=.75*PI*motion;
  if(hybrid){
    float anticipation=bell((response.x-.105)/.07)*smoothstep(0.,.09,response.x);
    float settle=bell((response.x-.89)/.065)*(1.-smoothstep(.9,1.,response.x));
    turn+=response.y*(-.22*anticipation+.15*settle);
  }
  float closeGap=hybrid?smoothstep(.12,1.,motion):motion;
  float start=hybrid?-1.25*PI+turn:mix(-1.25*PI,-2.5*PI,motion);
  float sweep=mix(1.5*PI,TAU,closeGap);
  float f=mod(a-start,TAU);
  float span=mix(1.5*PI*selection,TAU*remaining,closeGap);
  vec2 head=96.*polar(start+span);
  float dHead=length(p-head);
  float dStart=length(p-96.*polar(start));
  float d=abs(r-96.);
  float railStart=hybrid?start:PI*(-1.25-.25*motion);
  float track=mod(a-railStart,TAU)<sweep?d:min(length(p-96.*polar(railStart)),length(p-96.*polar(railStart+sweep)));
  float band=f<span?d:min(dStart,dHead);
  float nl=dot(p/96.,vec2(-.52,-.85));
  vec3 jade=light?vec3(.035,.46,.34):vec3(.35,.91,.72);
  vec3 base=light?vec3(.975,.989,.984):vec3(.115,.145,.154);
  vec3 groove=light?vec3(.79,.84,.83):vec3(.185,.222,.229);
  vec3 face=base;
  float alpha=cover(r-93.);
  float width=3.;
  vec3 ink=jade;
  vec3 glow=jade;
  float haze=0.;
  float shine=bell((r-96.)/2.);
  if(style==0 || hybrid){
    float rim=hybrid?96.-material.x:92.;
    face+=.048*nl-.075*bell((r-rim)/3.7);
    face+=.07*bell((r-rim+2.)/.55)*(.48+.52*nl);
    float settingAngle=hybrid?a-start:a+1.25*PI;
    float clockAngle=hybrid?a-start:a+.5*PI;
    float tick=mix(ticks(settingAngle,r,1.5*PI,50.),ticks(clockAngle,r,TAU,60.),closeGap);
    face=mix(face,light?vec3(.23,.36,.33):vec3(.73,.82,.8),tick);
  }
  if(style==0){
    ink*=.9+.11*nl;
    ink+=.14*bell((r-94.4)/.55);
    groove-=.055*shine;
    width=3.6;
  } else if(style==1 || hybrid){
    width=hybrid?material.x:8.2;
    float gloss=hybrid?material.y*1.4:1.;
    float flow=hybrid?response.w:1.;
    // Move refraction with the glass while the light source stays fixed.
    vec2 q=hybrid?polar(a-turn-response.z*flow)*r/96.:p/96.;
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
    if(!hybrid){
      face=mix(base,light?vec3(.65,.94,.86):vec3(.005,.32,.26),pow(min(1.,r/94.),3.)*(.46+.18*wave));
      face+=.034*nl;
    }
    groove+=.048*glass+.1*bell((glass+.76)/.1);
    haze=(hybrid?material.w*.36:.22)*bell(band/16.);
    if(hybrid){
      float reflection=touch.z*bell(length(p-touch.xy)/24.);
      float spark=cue.z*bell(length(p-vec2(0.,-96.))/26.);
      float luminance=dot(ink,vec3(.21,.72,.07));
      ink=mix(ink,vec3(1.,.51,.09)*(.5+luminance),cue.x);
      jade=mix(jade,vec3(1.,.65,.18),cue.x);
      glow=jade;
      ink+=gloss*(.47*reflection+.7*spark)+.19*cue.y;
      groove+=gloss*.25*reflection;
      haze+=material.w*((.3*reflection+.45*spark)*bell(d/20.)+.23*cue.y*bell(d/14.));
    }
  } else {
    // Aurora filaments feather into the board outside the dial.
    float fold=sin(3.*a+t*.58)+.52*cos(5.*a-t*.36)+.3*cos(8.*a+t*.51);
    float veil=bell((r-83.+fold*6.)/13.);
    glow=mix(vec3(.15,.83,.62),vec3(.29,.64,1.),.5+.5*cos(a*2.+t*.32));
    if(light) glow*=.62;
    ink=mix(jade,glow,.65)+.18*shine;
    face=mix(base,glow,.32*veil+.16*bell((r-92.)/32.));
    alpha=.66*(1.-smoothstep(70.,99.,r))+.15*veil;
    haze=.3*bell(band/18.)+.11*bell((r-91.+fold*4.)/19.)+.26*bell(dHead/16.);
    width=1.65;
  }
  float pulse=flash*bell((r-96.-(1.-flash)*26.)/5.);
  if(hybrid){
    float wave=flash*bell((r-125.*(1.-flash))/10.);
    face+=jade*(wave*.43+flash*.085);
    pulse=wave;
  }
  float halo=clamp(haze+.52*pulse,0.,1.);
  vec3 color=mix(face,glow,halo*(1.-alpha)/max(.001,alpha+halo*(1.-alpha)));
  alpha+=halo*(1.-alpha);
  float rail=cover(track-width);
  color=mix(color,groove,rail);
  alpha=max(alpha,rail);
  float coverage=cover(band-width)*smoothstep(0.,.002,span);
  color=mix(color,ink,coverage);
  alpha=max(alpha,coverage);
  float bead=cover(dHead-mix(style==1?9.:7.,style==2?3.5:2.,motion));
  vec3 cap=mix(jade,vec3(.94,1.,.985),.21+.76*bell(length(p-head+vec2(2.,2.))/3.));
  if(style==0 || hybrid)cap=mix(jade,base,cover(dHead-3.)*(1.-motion));
  color=mix(color,cap,bead);
  alpha=max(alpha,bead);
  color+=.18*flash*bell((r-87.)/15.)+.33*intro*bell((r-96.)/7.);
  if(hybrid){
    float shadow=material.z*.78*bell(max(0.,length(p-vec2(0.,4.))-95.)/8.);
    float combined=alpha+shadow*(1.-alpha);
    color*=alpha/max(combined,.001);
    alpha=combined;
  }
  outColor=vec4(color,alpha);
}
