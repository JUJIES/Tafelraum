#version 300 es
precision highp float;
uniform vec2 size;
uniform float drift,scale;

out vec4 frag;
void main(){
 vec2 uv=gl_FragCoord.xy/size;
 vec2 p=uv*size/scale;
 float h=size.y/scale;
 float k=min(1.,h/120.);
 float y=uv.y;
 // Two shared, smoothly warped fields. The SVG owns the stationary rim.
 vec2 q=1.65*p/max(145.,h)-vec2(.45,.34);
 float t=drift*(.23+.77*k);
 q+=t*vec2(.116*cos(q.y*3.),.083*sin(3.*q.x)+.017);
 float u=q.y+.13*sin(q.x*3.5+q.y*2.)+.07*sin(6.7*q.x-2.*q.y)+q.x*.26;
 float b=sin(6.*u+.8*cos(4.*q.x-3.*u));
 float a=sin(3.2*q.x+2.4*q.y+.7*b);
 float silk=pow(.5+.5*cos(11.*u+.6*a),3.);
 float broad=.47+.12*(y-uv.x)+.115*a+.066*b+.055*t*sin(5.*q.x-3.*q.y);
 
 vec3 col=mix(vec3(.055,.255,.239),vec3(.245,.585,.502),broad);
 col+=vec3(.058,.125,.110)*silk*.61*(.32+.68*k);
 float vein=u+.045*sin(8.*u+q.x*2.)+.028*cos(9.*q.x-4.*q.y);
 float crest=abs(sin(5.2*vein+1.6));
 float gleam=.5+.5*cos(q.x*4.+u*2.+t*1.7);
 col+=vec3(.11,.216,.188)*(.54*exp(-crest*4.5)+.46*exp(-crest*26.))*gleam*(.12+.88*k*k);
 col+=vec3(.08,.14,.133)*smoothstep(.0,.87,u)*(.22+.78*k)*(.6+.4*a);
 float mist=.5+.5*cos(4.3*u-1.6*q.x+.65*a);
 col+=vec3(.026,.052,.044)*(mist-.4);
 float grain=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.005837))));
 col+=(grain-.5)*.021;
 frag=vec4(col,1.);
}
