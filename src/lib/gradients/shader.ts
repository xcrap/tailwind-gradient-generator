import type { FieldMode } from "./types";

export const FIELD_VERTEX = `attribute vec2 position;
void main(){gl_Position=vec4(position,0.,1.);}`;

// Every style shares this: uniforms, a perceptual colour ramp and film grain.
const BASE = `precision highp float;
uniform vec2 resolution;
uniform vec3 colors[6];
uniform vec3 labs[6];
uniform float look, variant, angle, softness, spread, curve, detail, grain, seed, phase;
uniform vec2 center;
float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
vec3 fromLab(vec3 c){
 vec3 l=mat3(1.,1.,1.,.3963377774,-.1055613458,-.0894841775,.2158037573,-.0638541728,-1.291485548)*c;
 l=l*l*l;
 return pow(max(mat3(4.0767416621,-1.2684380046,-.0041960863,-3.3077115913,2.6097574011,-.7034186147,.2309699292,-.3413193965,1.707614701)*l,vec3(0.)),vec3(1./2.2));
}
vec3 hash3(vec2 p){
 vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));
 q+=dot(q,q.yxz+33.33);
 return fract((q.xxy+q.yzz)*q.zyx);
}
// Film grain. The lattice is a fixed fraction of the artwork, so a preview and a
// 4K export carry the same texture. Dividing by the length of the interpolation
// weights keeps its strength constant between lattice points and at any size.
vec3 filmGrain(vec2 p){
 vec2 i=floor(p),f=p-i;
 f=f*f*(3.-2.*f);
 vec2 g=1.-f;
 vec4 w=vec4(g.x*g.y,f.x*g.y,g.x*f.y,f.x*f.y);
 vec3 n=hash3(i)*w.x+hash3(i+vec2(1.,0.))*w.y+hash3(i+vec2(0.,1.))*w.z+hash3(i+1.)*w.w;
 n=(n-.5)/length(w);
 float mono=(n.x+n.y+n.z)/3.;
 return vec3(mono*5.6)+(n-mono)*1.2;
}
// The original ramp eased to a standstill at every swatch, which drew a contour
// line around each colour. Look 2 rounds the corners of a straight ramp instead
// (a quadratic B-spline): the slope never dips below that of its neighbours.
// Only the two outer colours ease to a stop, where the ramp is clamped.
vec3 rampLab(float t){
 t=clamp(t,0.,1.)*5.;
 vec3 lab=vec3(0.);
 if(look<.5){
  for(int i=0;i<6;i++)lab+=labs[i]*(1.-smoothstep(0.,1.,abs(t-float(i))));
  return lab;
 }
 float u=min(t,5.-t)*2.;
 if(u<1.){
  u=u*u*(1.-.5*u);
  return t<2.5?mix(labs[0],labs[1],u):mix(labs[5],labs[4],u);
 }
 for(int i=0;i<6;i++){
  float x=abs(t-float(i));
  lab+=labs[i]*(x<.5?.75-x*x:.5*pow(max(1.5-x,0.),2.));
 }
 return lab;
}
vec3 ramp(float t){return fromLab(rampLab(t));}
`;

const INKS = `vec3 ink(float n){
 n=mod(n,6.);
 if(n<1.)return colors[0];
 if(n<2.)return colors[1];
 if(n<3.)return colors[2];
 if(n<4.)return colors[3];
 if(n<5.)return colors[4];
 return colors[5];
}
vec3 bands(float v,float feather){
 float n=floor(v),f=fract(v);
 return mix(ink(n),ink(n+1.),smoothstep(1.-feather,1.,f));
}
// The last swatch is the paper in checks and dots, so prints use the first five.
vec3 dye(float n){return ink(look<.5?n:floor(mod(n+.5,5.)));}
`;

const NOISE = `// Smooth wandering line between -1 and 1 that never repeats like a sine.
float drift(float x,float k){
 float i=floor(x),f=x-i;
 f=f*f*f*(f*(f*6.-15.)+10.);
 return mix(hash3(vec2(i,k)).x,hash3(vec2(i+1.,k)).x,f)*2.-1.;
}
float cloud(vec2 p){
 float v=0.,a=.55;
 for(int i=0;i<4;i++){
  vec2 c=floor(p),f=p-c;
  f=f*f*f*(f*(f*6.-15.)+10.);
  v+=a*mix(mix(hash3(c).x,hash3(c+vec2(1.,0.)).x,f.x),mix(hash3(c+vec2(0.,1.)).x,hash3(c+1.).x,f.x),f.y);
  p=mat2(.8,.6,-.6,.8)*p*2.07+17.3;a*=.48;
 }
 return v-.5;
}
`;

const GLOW = `// One quiet shape of light, with an edge that is crisp in places and gone in others.
vec3 glow(vec2 q,float s,float motion){
 if(variant<.5){
  float r=.16+spread*.42;
  float len=length(q);
  float lean=.22*sin(motion*.12);
  float up=.5-.5*(q.y*cos(lean)+q.x*sin(lean))/max(r,.01);
  float edge=.002+softness*.55*pow(clamp(1.-up,0.,1.),1.6)+softness*softness*.05;
  float mask=smoothstep(edge,-edge,len-r);
  float halo=exp(-max(len-r,0.)/((.08+curve*.42)*(1.+.18*sin(motion*.17+s))));
  float ground=.10+.16*(q.y+.5)+halo*(.10+.22*up*curve);
  float inside=.38+.60*pow(clamp(up,0.,1.),1.1)+.05*detail*sin(q.y*5.+q.x*2.+s+motion*.15);
  return rampLab(mix(ground,inside,mask));
 }
 float ground=.5+q.y,px=.8/resolution.y;
 if(variant<2.5){
  // Both discs are lit from above, and that light wanders slowly to and fro.
  float sway=.20*sin(motion*.11+s);
  q=mat2(cos(sway),sin(sway),-sin(sway),cos(sway))*q;
  float len=length(q),up=clamp(-q.y/max(len,.001),-1.,1.);
  float under=.5-.5*up;
  if(variant<1.5){
   // A sphere, lit from the side: the limb is sharp and the far edge is lost.
   float r=.12+spread*.62,rim=len/r;
   float turn=(1.-curve*2.)*1.35+.07*sin(motion*.13+s);
   float facing=-q.y/r*cos(turn)-sqrt(max(1.-rim*rim,0.))*sin(turn);
   float day=smoothstep(-.02,.10+softness*.95,facing);
   float d=len-r;
   float w=max(px,.0018)+(.01+softness*.22)*under*under*under;
   float air=.62*exp(-max(d,0.)/(.012+softness*.05))+.38*exp(-max(d,0.)/(.10+detail*.40));
   float night=.09+.07*ground;
   float body=night*.45+day*(.52+.42*pow(max(facing,0.),.6));
   return rampLab(mix(night+.42*air*pow(1.-under,2.4),body,smoothstep(w,-w,d)));
  }
  // A dark disc in front of the light, which spills round one side of it.
  float d=len-(.08+spread*.93);
  float lit=.06+.94*pow(1.-under,1.+curve*3.);
  float w=max(px,.0015)+softness*.07*pow(under,1.5);
  float corona=.60*exp(-max(d,0.)/(.012+softness*.06))+.40*exp(-max(d,0.)/(.08+detail*.45));
  float body=.40*exp(min(d,0.)/(.008+softness*.03))+.10*exp(min(d,0.)/(.10+softness*.1));
  return rampLab(.045+.05*ground+.93*lit*mix(body,corona,smoothstep(-w,w,d)));
 }
 // The rim of something vast, lit from behind through a little air.
 float r=.75+spread*2.2;
 vec2 e=q-vec2(0.,r);
 float d=length(e)-r;
 float along=atan(e.x,-e.y)*r;
 float lit=exp(-pow((along-.16*sin(motion*.11))/(.34+curve*.95),2.))*(.94+.06*sin(motion*.14+s));
 float air=.62*exp(-max(d,0.)/(.022+softness*.10))+.38*exp(-max(d,0.)/(.10+softness*.46));
 float body=.52*exp(min(d,0.)/(.010+softness*.075))+.12*exp(min(d,0.)/(.12+softness*.3));
 float t=.03+.06*smoothstep(-.6,.3,q.y)+lit*mix(body,air,smoothstep(-.003-softness*.012,.003+softness*.012,d));
 return rampLab(t+detail*.05*cloud(vec2(along*1.3+s,d*7.))*lit*exp(-abs(d)*4.));
}
`;

const PLANE = `// Two flat surfaces meeting. Light gathers where they touch, and the edge
// between them is sharp at one point and melts away to either side of it.
vec3 plane(vec2 q,float s,float motion){
 float slide=.12*sin(motion*.12+s),breath=sin(motion*.15+s*1.7),px=.8/resolution.y;
 if(variant<.5){
  // A crease: each side is graded the opposite way.
  float x=q.x+curve*.22*q.y*q.y*(1.+.35*breath);
  float v=(q.y-slide)/(.55+detail*.9);
  float w=max(px,.0014)+softness*.34*(1.-exp(-1.6*v*v));
  float reach=(.12+spread*.75)*(1.+.10*breath);
  float shade=.52-.50*exp(min(x,0.)/reach),light=.52+.44*exp(-max(x,0.)/reach);
  return rampLab(mix(shade,light,smoothstep(-w,w,x))-.05*q.y);
 }
 if(variant<1.5){
  // One edge, with light falling away from it across the wall behind.
  float v=(q.y-slide)/(.30+curve*.9);
  float env=exp(-v*v);
  float w=max(px,.0015)+softness*.30*(1.-exp(-1.6*v*v));
  float reach=(.25+spread*1.1)*(1.+.08*breath);
  float wall=.50*exp(-max(q.x,0.)/(reach*.35))+.50*exp(-max(q.x,0.)/reach);
  float dark=.22*exp(min(q.x,0.)/.02)+.12*exp(min(q.x,0.)/(.04+detail*.4));
  return rampLab(.06+.05*(q.y+.5)+.92*env*mix(dark,wall,smoothstep(-w,w,q.x)));
 }
 // A narrow opening: one side cuts the light cleanly, the other lets it go.
 float gap=(.05+spread*.30)*(1.+.14*breath);
 float v=(q.y-slide)/(.45+curve*.9);
 float env=exp(-.8*v*v),lost=1.-exp(-1.4*v*v);
 float near=max(px,.0015)+softness*.10*lost,far=.02+softness*(.24+.16*lost);
 float inside=smoothstep(-near,near,q.x+gap);
 float light=inside*smoothstep(far,-far,q.x-gap)*(.95-.30*clamp((q.x+gap)/(2.*gap),0.,1.4));
 float spill=(1.-inside)*.20*exp(min(q.x+gap,0.)/(.02+detail*.10))+inside*.12*exp(-max(q.x-gap,0.)/(.10+detail*.5));
 return rampLab(.07+.05*(q.y+.5)+env*max(light,spill));
}
`;

// Continuous scalar fields mapped through the ramp. A light sheet occupies an
// area of the frame; there is deliberately no laser core.
const SCENE = `vec3 scene(vec2 frag){
 vec2 uv=vec2(frag.x/resolution.x,1.-frag.y/resolution.y);
 float aspect=resolution.x/resolution.y;
 vec2 p=(uv-center)*vec2(aspect,1.);
 float ca=cos(angle),sa=sin(angle);
 vec2 q=vec2(ca*p.x+sa*p.y,-sa*p.x+ca*p.y);
 float s=seed*.173;
 float motion=phase;
 float bend=curve*(.18*sin(q.x*1.8+motion*.23+s)+.16*q.x*q.x);
 float d=q.y-bend;
 float blur=.065+softness*.42;
 float t=0.;
 vec3 color;`;

/** Helpers and drawing code for one style. Each compiles into its own small
 * program, so an exported page carries only the style it uses. */
const STYLES: Record<
	FieldMode,
	{ helpers?: string; draw: string; smooth?: string }
> = {
	beam: {
		draw: ` float sheet=smoothstep(-blur,blur+.25+spread*.20,d+.08);
 float folds=sin(d*(8.+detail*12.)+sin(q.x*1.35+motion*.17+s)*.75);
 float envelope=exp(-pow((d-.19)/(.36+spread*.20),2.));
 float hot=exp(-dot((p-vec2(-.28,.50))*vec2(1.35,1.55),(p-vec2(-.28,.50))*vec2(1.35,1.55))*3.8);
 t=.035+sheet*.77+hot*.24-folds*detail*.105*envelope;
 color=ramp(t);`,
	},
	mesh: {
		draw: ` vec2 w=q;
 w+=curve*.24*vec2(sin(q.y*3.+motion*.24+s),cos(q.x*2.4-motion*.18));
 float distances[6];float nearest=1.e10;
 for(int i=0;i<6;i++){
   float fi=float(i); float a=fi*2.39996+s;
   vec2 point=vec2(cos(a+motion*.055),sin(a-motion*.045))*(.32+spread*.42);
   point+=vec2(sin(fi*2.+motion*.16),cos(fi*3.-motion*.13))*.12;
   vec2 diff=w-point;
   distances[i]=dot(diff,diff);
   nearest=min(nearest,distances[i]);
 }
 // A common offset cancels when normalising and keeps the largest weight
 // at one, even when every centre is far outside the viewport.
 vec3 sum=vec3(0.);float total=0.;
 for(int i=0;i<6;i++){
   float weight=exp(-(distances[i]-nearest)*(3.+(1.-softness)*10.+detail*2.));
   sum+=labs[i]*weight;total+=weight;
 }
 color=fromLab(sum/total);`,
	},
	aurora: {
		draw: ` float wave=d+.18*sin(q.x*2.4+motion*.27+s)+.075*sin(q.x*5.5-motion*.19);
 float curtain=exp(-pow(wave/(.09+spread*.22+softness*.14),2.));
 float folds=.94+.06*sin(q.x*(3.+detail*7.)+sin(q.y*2.)+motion*.3);
 t=.035+curtain*folds*.72+.06*exp(-dot(p,p)*1.8);
 color=ramp(t);`,
	},
	halo: {
		draw: ` vec2 orb=q*vec2(1.,1.25+curve*.8);
 // Angular detail has no meaning at the centre; fade it to avoid a pinch.
 float turn=look<.5?1.:smoothstep(0.,.16,length(orb));
 float radius=.22+spread*.34+sin(atan(orb.y,orb.x)*3.+s)*detail*.009*turn;
 float dist=length(orb)-radius;
 float ring=exp(-pow(dist/(.025+softness*.16),2.));
 float illumination=.60+.35*sin(atan(orb.y,orb.x)+motion*.09+s)*turn;
 float outer=exp(-abs(dist)*3.)*.12;
 t=.035+ring*illumination+outer;
 color=ramp(t);`,
	},
	edge: {
		draw: ` float horizon=q.y+.44+sin(q.x*(1.5+detail*2.)+motion*.18+s)*curve*.16;
 float light=exp(-pow((horizon-.90)/(.17+softness*.5+spread*.3),2.));
 t=.025+light*.97;
 color=ramp(t);`,
	},
	silk: {
		draw: ` float ribbon=q.y+sin(q.x*(1.4+detail*2.)+motion*.12+s)*(.12+curve*.4);
 float fold=sin(ribbon*(4.+spread*8.)+sin(q.x*1.6-motion*.15)*curve*1.4);
 t=.5+fold*(.16+(1.-softness)*.23)+.09*sin(q.x*.8+q.y*1.5);
 color=ramp(t);`,
	},
	flow: {
		draw: ` // Domain-warped flow: broad pools pulled into winding, liquid currents.
 vec2 w=q/(.45+spread*1.4);
 for(int i=0;i<3;i++){
   float fi=float(i);
   w+=vec2(sin(w.y*(2.1+detail*2.)+s+fi+motion*.24),
           cos(w.x*(2.3+detail*1.6)-s-fi-motion*.19))*(.12+curve*.35);
 }
 t=.5+.28*sin(w.x*2.+w.y*1.4+s+motion*.12)
     +.22*cos(w.y*2.6-w.x+s*.7-motion*.15);
 t=mix(smoothstep(.12,.88,t),t,softness);
 color=ramp(t);`,
	},
	still: {
		draw: ` float span=.2+spread*1.5;
 if(variant<.5)t=.5+q.y/span;
 else if(variant<1.5)t=length(q)/span;
 else t=fract(atan(q.y,q.x)/6.2831853+.5);
 // Conic uses a triangular ramp so its seam meets the same colour.
 if(variant>1.5)t=1.-abs(t*2.-1.);
 t=mix(smoothstep(.2,.8,t),t,softness);
 color=ramp(t);`,
	},
	retro: {
		helpers: INKS,
		smooth: "look>.5",
		draw: ` float v=0.;
 float count=6.+floor(detail*12.);
 if(variant<.5){
   float wave=q.y+sin(q.x*(1.8+spread*3.)+s)*(.04+curve*.32);
   v=(wave/(.55+spread)+.5)*count;
 }else if(variant<1.5){
   vec2 arch=vec2(q.x*(1.+curve), min(q.y+.18,0.));
   v=length(arch)*count/(.45+spread);
 }else{
   float a=atan(q.y,q.x)/6.2831853+.5;
   float rays=count+floor((1.-spread)*12.);
   // A full turn must hold whole sets of six inks or one ray repeats.
   if(look>.5)rays=max(6.,floor(rays/6.+.5)*6.);
   v=a*rays+length(q)*curve*2.+s;
 }
 float feather=min(.45,.012+softness*.35+count/resolution.y);
 color=bands(v,feather);`,
	},
	pattern: {
		helpers: INKS,
		smooth: "look>.5",
		draw: ` float scale=3.+(1.-spread)*15.;
 vec2 tile=q*scale+vec2(s);
 if(variant>1.5)tile.y+=sin(tile.x*.5+s)*curve*.7;
 else tile.x+=sin(tile.y*.5+s)*curve*.7;
 vec2 cell=floor(tile),f=fract(tile);
 float feather=.004+softness*.16+scale/resolution.y;
 if(variant<.5){
   float a=smoothstep(0.,feather,f.x)-smoothstep(1.-feather,1.,f.x);
   float b=smoothstep(0.,feather,f.y)-smoothstep(1.-feather,1.,f.y);
   float check=mod(cell.x+cell.y,2.);
   color=mix(colors[5],dye(floor(cell.x*.5)+floor(cell.y*.5)),(1.-check)*a*b);
 }else if(variant<1.5){
   float radius=.08+detail*.36;
   float dotMask=1.-smoothstep(radius-feather,radius+feather,length(f-.5));
   color=mix(colors[5],dye(cell.x+cell.y*2.),dotMask);
 }else{
   color=bands(tile.y,feather);
 }`,
	},
	glow: {
		helpers: NOISE + GLOW,
		draw: ` color=fromLab(glow(q,s,motion*3.));`,
	},
	plane: {
		helpers: PLANE,
		draw: ` color=fromLab(plane(q,s,motion*3.));`,
	},
};

const FINISH = ` if(look<.5){
  float noise=hash(gl_FragCoord.xy+vec2(seed,seed*2.13))-.5;
  color+=noise*(.0025+grain*.055);
 }else{
  // Strongest in the midtones, like emulsion, so blacks and whites stay clean.
  color=clamp(color,0.,1.);
  // The lattice is turned so it cannot beat against the pixel grid.
  vec2 lattice=mat2(.7986,.6018,-.6018,.7986)*gl_FragCoord.xy*820./sqrt(resolution.x*resolution.y);
  color+=filmGrain(lattice+seed*7.31)*grain*.095*(.22+3.12*color*(1.-color));
  // Triangular dither one 8-bit step wide: dark ramps stay smooth without grain.
  color+=(hash3(gl_FragCoord.xy+seed)+hash3(gl_FragCoord.xy+seed+191.7)-1.)/255.;
 }
 gl_FragColor=vec4(clamp(color,0.,1.),1.);
}`;

const programs = new Map<FieldMode, string>();

/** The complete fragment shader for one style. */
export function fieldFragment(mode: FieldMode): string {
	const cached = programs.get(mode);
	if (cached) return cached;
	const { helpers = "", draw, smooth } = STYLES[mode];
	// Hard edges are averaged over a rotated grid of four samples.
	const sample = smooth
		? `if(${smooth})
  color=(scene(gl_FragCoord.xy+vec2(.125,.375))+scene(gl_FragCoord.xy+vec2(-.375,.125))
        +scene(gl_FragCoord.xy+vec2(.375,-.125))+scene(gl_FragCoord.xy+vec2(-.125,-.375)))*.25;
 else color=scene(gl_FragCoord.xy);`
		: "color=scene(gl_FragCoord.xy);";
	const source = `${BASE}${helpers}${SCENE}
${draw}
 return color;
}
void main(){
 vec3 color;
 ${sample}
${FINISH}`
		// Exports embed this source, so leave comments and indentation behind.
		.replace(/\s*\/\/.*$/gm, "")
		.replace(/^\s+/gm, "");
	programs.set(mode, source);
	return source;
}
