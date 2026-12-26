// The colour field and the particles share their flow and landing coordinates.
export const common = `#version 300 es
precision highp float;
uniform sampler2D art;
uniform float p,amp,phase;
uniform vec4 region;
uniform vec2 res;
uniform float rasterScale,count,pointScale;
uniform float scale;
vec2 hash(vec2 v){
 vec3 a=fract(vec3(v.xyx)*vec3(.1031,.1030,.0973));
 a+=dot(a,a.yzx+33.33);
 return fract((a.xx+a.yz)*a.zy);
}
vec2 noise(vec2 v){
 vec2 i=floor(v),f=fract(v); f=f*f*(3.-2.*f);
 return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y)*2.-1.;
}
vec2 flow(vec2 x,float a){
 vec2 tide=vec2(sin(phase*.75+x.y*.006),cos(phase*.61+x.x*.005));
 vec2 q=x/175.+vec2(.34,-.23)*a+.23*tide;
 vec2 m=noise(q);
 vec2 f=noise(q*2.25+m*.69+.14*vec2(cos(phase),sin(phase))+vec2(.21,.56)*a);
 vec2 g=noise(q*4.6+.77*f+m*.42+.42*a);
 return .68*m+.31*f+.13*g+.24*tide;
}
// A common moving front for the source pixels and their pigment trajectories.
float liquid(vec2 x){
 // The texture is already cropped. Only soften the inside of cut edges.
 vec2 feather=min(vec2(82.),res*.26);
 vec2 d=min(x+region.xy*res,res-x+region.zw*res)/feather;
 if(min(d.x,d.y)>1.55)return 1.;
 vec2 q=x/122.+vec2(.21,-.19)*phase;
 vec2 n=noise(q);
 vec2 w=.32*n+.12*noise(3.*q+n)+.09*sin(x.yx*.016+phase);
 vec2 fade=smoothstep(vec2(0.),vec2(1.),d*(1.+w*.75));
 return fade.x*fade.y;
}
vec2 eddy(vec2 x,float m){
 float band=4.*m*(1.-m);
 float theta=x.y*.022+phase*1.12+3.*m;
 return band*vec2(16.*sin(theta),23.*cos(theta*.73+phase*.28));
}
// Keep the same streamlines during assembly. Fine ripples settle first.
float settle(vec2 F){
 float u=p-.52*p*p*(1.-p);
 float local=u+(.055*F.x+.033*F.y)*sin(3.14159265*u);
 return 1.-smoothstep(0.,1.,local);
}
vec2 displace(vec2 x,vec2 F,out vec2 swirl,float mask,float t){
 vec2 D=F*vec2(120.,92.);
 vec2 fine=noise(x/32.+F*1.7);
 vec2 curl=noise((x-D*amp)/47.+fine*.45+F*1.6);
 vec2 detail=fine*4.+curl*11.;
 swirl=noise((x-(D+detail)*amp*.8)/90.+1.2*F+phase*.14);
 float body=t*t*(.79+.21*t);
 return scale*amp*(body*(D+F*44.)+body*t*(swirl*39.+t*detail)+eddy(x,mask)*pow(max(0.,1.-smoothstep(0.,1.,p)),2.));
}
vec3 readArt(vec2 uv,float lod){return textureLod(art,clamp(uv,vec2(.001),vec2(.999)),lod).rgb;}
`;
export const surfaceVertex = `void main(){gl_Position=vec4(vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.),0.,1.);}`;
export const surfaceFragment = `
out vec4 color;
void main(){
 vec2 x=gl_FragCoord.xy/rasterScale;
 x.y=res.y-x.y;
 vec2 uv=x/res;
 vec3 orig=readArt(uv,0.);
 float mask=liquid(x);
 if(p>=1.||mask<=0.){color=vec4(orig,1);return;}
 vec2 F=flow(x,1.);
 float t=settle(F)*mask;
 vec2 swirl;
 vec2 pos=(x-displace(x,F,swirl,mask,t))/res;
 // Keep a minimum diffusion radius independent of the instantaneous velocity.
 float depth=t;
 float lod=4.4+.88*amp+log2(scale*rasterScale);
 float blur=log2(1.+(exp2(lod)-1.)*depth*depth);
 vec2 axis=vec2(cos(F.y*3.+phase*.27),sin(F.y*3.+phase*.27));
 vec2 side=vec2(-axis.y,axis.x);
 float radius=scale*(31.+amp*61.)*depth*depth*depth;
 vec3 dye=.26*readArt(pos,blur);
 for(int i=0;i<3;i++){
   vec2 offset=axis*radius/res;
   dye+=.115*(readArt(pos+offset,blur)+readArt(pos-offset,blur));
   axis=mat2(.5,.8660254,-.8660254,.5)*axis;
 }
 dye+=.05*readArt(pos+side*radius*.55/res,blur);
 dye=mix(dye,readArt(uv+F*.22,7.+log2(rasterScale)),.14*depth*depth);
 dye+=depth*.045*(swirl.x*.6+F.y)*dye;
 color=vec4(dye,1);
}`;
export const particleVertex = `
out vec4 pigment;
out vec2 tangent;
out float stretch;
void main(){
 // R2 sequence in fixed point: every prefix covers the whole image.
 // Zooming adds finer flecks without moving the existing ones.
 uint id=uint(gl_VertexID);
 vec2 uv=vec2((id+1u)*uvec2(3242174889u,2447445414u))/4294967296.;
 vec2 i=vec2(id%1024u,id/1024u),rnd=hash(i+19.);
 vec2 home=uv*res;
 vec3 rgb=readArt(home/res,0.);
 float mask=liquid(home);
 float ink=1.-min(rgb.r,min(rgb.g,rgb.b));
 if(mask<=0.||ink<.024){gl_Position=vec4(3.,3.,0.,1.);gl_PointSize=1.;return;}
 vec2 F=flow(home,1.),swirl;
 vec2 drift=(hash(i+54.)-.5)*2.;
 float flyer=smoothstep(.934,.996,rnd.y);
 // Larger flecks finish just after the colour underneath has settled.
 float arrive=.79+.095*rnd.x+.11*flyer;
 float free=1.-smoothstep(.085+.24*flyer,arrive,p);
 float path=free*mask;
 float t=settle(F)*mask;
 vec2 offset=displace(home,F,swirl,mask,t);
 float angle=rnd.x*6.28318+phase*(.74+rnd.y*1.18);
 vec2 arc=vec2(sin(angle),cos(angle*.72+drift.x*3.));
 vec2 flight=drift*(51.+104.*rnd.x)+arc*(8.+flyer*50.);
 flight+=vec2(-F.y,F.x)*sin(phase*1.25+rnd.x*5.)*19.;
 float bend=.26*sin(3.14159265*free);
 offset+=scale*amp*path*(flight+bend*vec2(-flight.y,flight.x));
 vec2 y=home+offset;
 float dist=length(offset);
 float airborne=smoothstep(.1,6.,dist);
 float alpha=(.115+.068*rnd.x+.65*flyer)*smoothstep(.02,.29,ink);
 alpha*=1.-smoothstep(.65,1.,float(id)/count);
 alpha*=smoothstep(0.,.42,mask)*smoothstep(0.,.34,liquid(y));
 pigment=vec4(rgb,alpha);
 tangent=dist>.01?offset/dist:vec2(1.,0.);
 stretch=1.+.64*flyer*sin(3.14159265*free);
 gl_Position=vec4(y/res*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);
 gl_PointSize=mix(1.,1.65+1.3*rnd.x+2.35*flyer,airborne)*stretch*pointScale;
}`;
export const particleFragment = `
in vec4 pigment;
in vec2 tangent;
in float stretch;
out vec4 color;
void main(){
 vec2 v=gl_PointCoord-.5;
 float r=length(vec2(dot(v,tangent),dot(v,vec2(-tangent.y,tangent.x))*stretch));
 color=vec4(pigment.rgb,pigment.a*(1.-smoothstep(.245,.5,r)));
}`;
