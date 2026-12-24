/* 画笔。优先用 WebGL 画在同一张画布上，绒毛形变、穿戴遮挡和光影都在这里；没有 WebGL 时改用 Canvas 2D。 */
const Paint = (() => {
  const { bunny: FRAMES, world: ART, size: ATLAS } = NoelAtlas;
  const HAT = [122, 88], BAND = [112, 37.25], KNOT = [46.5, 44.5], HOOK = [.245, .225];
  const f = v => v.toFixed(4), shape = name => `vec4(${ART[name + 'Soft'].map(f)})`; // 糊柔的影子四周多留了 12 像素
  const head = 'precision highp float;\n';
  const ONFUR = 'vec3(.70,.54,.60)', UNDER = 'vec3(.66,.36,.46)'; // 影子的颜色：落在绒毛上的、落在粉色毛线上的

  /* 普通贴图：颜色、透明度、叠亮、泛白都放在顶点里，一次画完。 */
  const SPRITE_V = `attribute vec4 a;attribute vec4 c;attribute vec2 k;uniform vec2 view;varying vec2 uv;varying vec4 col;varying vec2 fx;
void main(){uv=a.zw;col=c;fx=k;gl_Position=vec4(a.xy/view*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);}`;
  const SPRITE_F = head + `varying vec2 uv;varying vec4 col;varying vec2 fx;uniform sampler2D kit;
void main(){vec4 t=texture2D(kit,uv);t.rgb=mix(t.rgb*col.rgb,vec3(t.a),fx.y);gl_FragColor=vec4(t.rgb,t.a*(1.-fx.x))*col.a;}`;

  /* 圣诞树：手指经过的地方，绒毛和挂件会被轻轻拨动。 */
  const TREE_F = head + `varying vec2 uv;varying vec4 col;varying vec2 fx;uniform sampler2D kit;uniform sampler2D fur;
uniform vec4 rect;uniform float aspect;uniform float time;uniform vec4 spot[6];uniform vec4 move[6];
void main(){
  vec2 p=uv;
  for(int i=0;i<6;i++){
    if(spot[i].z<=0.)continue;
    vec2 d=(uv-spot[i].xy)*vec2(aspect,1.);
    float w=1.-smoothstep(.42,1.,length(d)/spot[i].z);
    if(w<=0.)continue;
    float an=-spot[i].w*w,s=sin(an),c=cos(an);
    vec2 q=(p-move[i].xy)*vec2(aspect,1.);
    p=move[i].xy+vec2(c*q.x-s*q.y,s*q.x+c*q.y)/vec2(aspect,1.)-move[i].zw*w;
  }
  vec4 t=texture2D(kit,rect.xy+clamp(p,.001,.999)*rect.zw);
  float n=texture2D(fur,p*vec2(aspect,1.)*5.+vec2(0.,sin(time*.6+p.y*7.)*.012)).r-.5;
  float gust=smoothstep(.55,1.,sin(p.x*4.2+p.y*2.4-time*.75)*.5+.5);
  float blue=smoothstep(.02,.16,t.b-t.r);
  t.rgb+=n*(.05+.13*gust)*blue*t.a;
  t.rgb=mix(t.rgb*col.rgb,vec3(t.a),fx.y);
  gl_FragColor=t*col.a;
}`;

  /* 小兔：原版动作帧、围巾、前爪和下巴、帽子，按前后顺序在同一次绘制里合成。 */
  const RABBIT_V = `attribute vec4 a;uniform vec2 view;varying vec2 p;void main(){p=a.zw;gl_Position=vec4(a.xy/view*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);}`;
  const RABBIT_F = head + `varying vec2 p;uniform sampler2D kit;uniform sampler2D skin;uniform sampler2D fur;
uniform vec4 ra,rb,oa,ob;uniform vec3 turn;uniform vec3 ear;uniform vec4 hatA,hatB,hatC;uniform vec4 hatR,bandR,knotR;
uniform vec3 wear;uniform vec4 neck;uniform vec4 glow;uniform vec3 mood;uniform vec4 zone;uniform float lid;uniform vec4 faceA,faceB,boxA,boxB,shift,legs,nose;uniform vec2 hips;
vec4 cell(vec2 q,vec4 r,vec2 o){vec2 s=q-r.xy;vec2 k=clamp(s*2.,0.,1.)*clamp((r.zw-s)*2.,0.,1.);return texture2D(skin,(o+s*2.)/${f(ATLAS)})*(k.x*k.y);}
float front(vec2 q,vec4 r,vec2 o){vec2 s=q-vec2(r.x,92.);vec2 k=step(0.,s)*step(s,vec2(r.z,85.5));return texture2D(skin,(o+s)/${f(ATLAS)}).a*k.x*k.y;}
vec4 pick(vec4 r,vec2 u){vec2 k=step(0.,u)*step(u,vec2(1.));return texture2D(kit,r.xy+u*r.zw)*(k.x*k.y);}
vec2 spin(vec2 d,float a){float s=sin(a),c=cos(a);return vec2(c*d.x+s*d.y,-s*d.x+c*d.y);}
float haze(vec4 r,vec2 d){d+=12.;vec2 k=step(0.,d)*step(d,r.zw);return texture2D(kit,(r.xy+d)/${f(ATLAS)}).a*(k.x*k.y);}
vec4 band(vec2 q){return pick(bandR,(q-neck.xy)/vec2(${f(BAND[0])}*neck.z,${f(BAND[1])})+.5);}
float bandSoft(vec2 q){return haze(${shape('band')},(q-neck.xy)/vec2(neck.z,1.)+vec2(${f(BAND[0] / 2)},${f(BAND[1] / 2)}));}
/* 绳结和帽子：先算出这一点落在素材的哪里，画实物和画影子都用它。 */
const vec2 KNOT=vec2(${f(KNOT[0])},${f(KNOT[1])}),HAT=vec2(${f(HAT[0])},${f(HAT[1])});
vec2 knotAt(vec2 q){vec2 d=q-neck.xy-vec2(27.5*neck.z,1.);float w=smoothstep(7.,22.,length(d));return spin(d,.36+neck.w*w)/max(.02,mood.z)+vec2(${HOOK[0]},${HOOK[1]})*KNOT;}
vec4 knot(vec2 q){return pick(knotR,knotAt(q)/KNOT);}
float knotSoft(vec2 q){return haze(${shape('knot')},knotAt(q));}
vec2 capAt(vec2 q,vec4 m,vec2 c){vec2 d=q-c;vec2 u=vec2(dot(m.xy,d),dot(m.zw,d))+.5;const vec2 o=vec2(.66,.12);
  float w=smoothstep(.60,.84,u.x)*(1.-smoothstep(.66,.76,u.y)*(1.-smoothstep(.86,.90,u.x)));return spin((u-o)*HAT,wear.z*w)+o*HAT;}
vec4 cap(vec2 q,vec4 m,vec2 c){return pick(hatR,capAt(q,m,c)/HAT);}
float capSoft(vec2 q,vec4 m,vec2 c){return haze(${shape('hat')},capAt(q,m,c));}
/* 只有换姿势的一瞬间才需要两帧都算，平时算一帧就够。 */
vec4 caps(vec2 q){if(turn.z<=0.||hatA==hatB)return cap(q,hatA,hatC.xy);if(turn.z>=1.)return cap(q,hatB,hatC.zw);return mix(cap(q,hatA,hatC.xy),cap(q,hatB,hatC.zw),turn.z);}
float capsSoft(vec2 q){if(turn.z<=0.||hatA==hatB)return capSoft(q,hatA,hatC.xy);if(turn.z>=1.)return capSoft(q,hatB,hatC.zw);return mix(capSoft(q,hatA,hatC.xy),capSoft(q,hatB,hatC.zw),turn.z);}
/* 眨眼：睁眼和闭眼两张图只有眼睛不同。在闭眼那张上，把睁着的眼睛往下压扁，压到眼线那么细，中途不会出现半透明的叠影。lid 是 1 表示正在闭上，-1 表示正在睁开。 */
vec4 wink(vec2 q){
  float c=lid>0.?turn.z:1.-turn.z,x=(abs(q.x-96.7)-27.4)/7.9,y=91.+(q.y-91.)/(1.-.9*c);
  vec4 a=cell(q,ra,oa.xy),b=cell(q,rb,ob.xy),open=lid>0.?cell(vec2(q.x,y),ra,oa.xy):cell(vec2(q.x,y),rb,ob.xy);
  float eye=1.-smoothstep(.74,1.,length(vec2(x,(y-84.5)/9.9))),around=1.-smoothstep(1.3,1.8,length(vec2(x,(q.y-84.5)/9.9)));
  return mix(mix(a,b,turn.z),mix(lid>0.?b:a,open,eye),around);
}
float fronts(vec2 qa,vec2 qb){if(turn.z<=0.)return front(qa,ra,oa.zw);if(turn.z>=1.)return front(qb,rb,ob.zw);return mix(front(qa,ra,oa.zw),front(qb,rb,ob.zw),turn.z);}
/* 换姿势：过渡到一半的这一点，在原来那张图里对应哪里。五官跟着脸转，头和耳朵按左右边、头顶拉伸，下半身跟着脖子和脚底。 */
vec2 follow(vec2 q,vec4 h,vec2 t,vec4 b,vec2 l,float x,float w){return mix(vec2(mix(q.x*b.x+b.y,q.x+x,smoothstep(nose.w-4.,nose.w+14.,q.y)),q.y<nose.w?q.y*b.z+b.w:q.y*l.x+l.y),mat2(h.xy,h.zw)*q+t,w);}
void main(){
  vec2 q=p;float d=q.x-96.;float e=smoothstep(36.,58.,abs(d))*smoothstep(48.,112.,q.y)*(1.-smoothstep(136.,164.,q.y));
  q.x-=e*(ear.x+sign(d)*ear.y);q.y+=e*ear.z;
  vec2 qa=q,qb=q;
  if(nose.z>=0.){float w=1.-smoothstep(.62,1.,length((q-nose.xy)/(vec2(56.,40.)*nose.z)));qa=follow(q,faceA,shift.xy,boxA,legs.xy,hips.x,w);qb=follow(q,faceB,shift.zw,boxB,legs.zw,hips.y,w);}
  qa.x=mix(qa.x,192.-qa.x,turn.x);qb.x=mix(qb.x,192.-qb.x,turn.y);
  vec4 body;if(turn.z<=0.)body=cell(qa,ra,oa.xy);else if(turn.z>=1.)body=cell(qb,rb,ob.xy);else if(lid!=0.)body=wink(q);else body=mix(cell(qa,ra,oa.xy),cell(qb,rb,ob.xy),turn.z);
  if(mood.y>0.){float n=texture2D(fur,p*.052).r+texture2D(fur,p.yx*vec2(.021,-.021)).r-1.;float l=dot(body.rgb,vec3(.333));body.rgb+=n*mood.y*smoothstep(.36,.72,l)*body.a;}
  vec4 col=body;
  // zone：围巾一圈的上下边、绳结的左边、帽子的下边。范围以外什么都没有，跳过不算。
  bool tied=p.x>zone.z;
  if(wear.y>0.&&p.y>zone.x&&(p.y<zone.y||tied&&p.y<zone.y+34.*mood.z)){
    vec4 b=band(p)*wear.y,k=vec4(0.);
    float s=bandSoft(p-vec2(0.,2.2))*wear.y,m=fronts(qa,qb); // m：下巴、耳朵和前爪挡在围巾前面，不接它的影子
    if(tied){k=knot(p)*wear.y;float n=knotSoft(p-vec2(.7,2.2))*wear.y;s=max(s,n);b.rgb*=mix(vec3(1.),${UNDER},n*.62);}
    col.rgb*=mix(vec3(1.),${ONFUR},s*(1.-m)*.72);
    col=b+col*(1.-b.a);col=k+col*(1.-k.a);
    float cover=max(b.a,k.a);
    float c=fronts(qa-vec2(.3,1.),qb-vec2(.3,1.))*.45+fronts(qa-vec2(.7,2.4),qb-vec2(.7,2.4))*.33+fronts(qa-vec2(1.,4.2),qb-vec2(1.,4.2))*.22;
    col.rgb*=mix(vec3(1.),${UNDER},c*(1.-m)*cover*.8);
    vec4 near=body*(m*min(1.,cover*8.));col=near+col*(1.-near.a);
  }
  if(wear.x>0.&&p.y<zone.w){
    vec4 h=caps(p)*wear.x;
    col.rgb*=mix(vec3(1.),${ONFUR},capsSoft(p-vec2(.4,2.4))*wear.x*.72);
    col=h+col*(1.-h.a);
  }
  float lit=smoothstep(26.,172.,p.x);
  col.rgb*=mix(vec3(.95,.968,1.02),vec3(1.02,1.,.975),lit);
  col.rgb+=glow.rgb*glow.a*(.25+.75*lit)*col.a*(.3+.7*dot(col.rgb,vec3(.333)));
  col.rgb=mix(col.rgb,vec3(col.a),mood.x);
  gl_FragColor=clamp(col,0.,1.);
}`;

  /* 粒子：画面先切成小方块，化成细细的绒球，按颜色分成七股卷进一个倾斜的小星河，收拢成一颗立体的绒星，闪两下，
     再从底下化开，绕着小兔转半圈，从脚到帽尖一圈圈落位。收信时走同一条路，只是不聚成星星。
     a 起点和终点；s.x 星星轮廓上的位置，s.y 内外层，s.z 前后（按这个顺序画，近的压住远的），s.w 第几股和随机数。
     下面 magic2() 是同一套走位的 JavaScript 版，要一起改。 */
  const MAGIC_V = `attribute vec4 a;attribute vec4 s;attribute vec3 c0;attribute vec3 c1;
uniform vec2 view;uniform vec2 center;uniform vec2 fit;uniform vec2 body;uniform float t;uniform float px;uniform vec2 grain;uniform vec4 pace;uniform vec4 form;
varying vec4 tint;varying vec4 mixer;varying vec4 from;varying vec2 kind;
float soft(float x){x=clamp(x,0.,1.);return x*x*(3.-2.*x);}
float pulse(float x){return x<=0.||x>=.30?0.:sin(x/.30*3.1416);}
// 一股看不见的风，让绒球走成丝带，不是乱飞。
vec2 flow(vec2 p,float w){p*=2.6/form.x;return vec2(sin(p.y*1.7+t*2.2+w)+.5*sin(p.y*4.3-t*3.1+w*2.),cos(p.x*1.5-t*1.8+w*1.7)+.5*cos(p.x*3.9+t*2.7+w));}
// 绒星的轮廓，五个角都磨圆。xy 是位置，zw 是这一段朝外的方向。
vec4 star(float u){
  float q=u*5.,v=fract(q)*2.-1.,f=abs(v),a=min(f/.30,1.)*1.14,A=floor(q)*1.25664-1.5708,ca=cos(A),sa=sin(A);
  vec2 n=vec2(cos(a),sin(a)),p=mix(vec2(.665,0.)+.14*n,vec2(.388,.282),max(0.,(f-.30)/.70))*1.24;
  p.y*=sign(v);n.y*=sign(v);
  return vec4(ca*p.x-sa*p.y,sa*p.x+ca*p.y,ca*n.x-sa*n.y,sa*n.x+ca*n.y);
}
void main(){
  float lane=floor(s.w*7.),r=fract(s.w*7.),h=fract(s.x*91.7+r*13.3),k=fract(r*57.1+s.x*7.7),f=fract(h*43.7+k*91.3),S=form.x,fan=k*2.-1.;
  vec2 away=a.xy-center;
  float go=clamp((t-length(away)/length(view)*2.*pace.x-h*.14)/pace.y,0.,1.),up=sin(go*3.1416);
  // 星河：越靠里转得越快
  float arm=.16+1.12*h,th=lane*.8976+3.3*(1.-h)+t*(1.5+.5/(arm+.35))+fan*abs(fan)*.30,loose=(f-.5)*(.05+.16*h);
  vec3 disk=vec3(cos(th)*arm,sin(th)*arm*.40+loose,sin(th)*arm*.92);
  disk.xy=vec2(.966*disk.x+.259*disk.y,.966*disk.y-.259*disk.x);
  vec3 p=mix(vec3(away+flow(away,lane)*(7.+20.*k)*up,0.),disk*min(S*1.22,view.x*.42),soft(go*1.75));
  // 绒星
  float z=s.z*2.-1.,shell=sqrt(max(0.,1.-z*z))*mix(.74,1.,pow(s.y,.4)),beat=(pulse(t-form.z)+.72*pulse(t-form.z-.27))*form.y;
  float turn=.26*sin((t-form.z)*2.3)-2.9*(1.-soft((t-pace.y*.70)/.80)),cs=cos(turn),sn=sin(turn);
  vec4 edge=star(s.x);vec3 core=vec3(edge.xy*shell*(1.+step(.78,f)*.075*k)+vec2(0.,.07),z*.44);
  vec3 face=normalize(vec3(edge.zw*shell/dot(edge.xy,edge.zw),z*2.+.001));face=vec3(face.x*cs+face.z*sn,face.y,face.z*cs-face.x*sn);
  p=mix(p,vec3(core.x*cs+core.z*sn,core.y,core.z*cs-core.x*sn)*S*(1.+.10*beat),soft((go-.56)/.44)*form.y);
  float lens=1./(1.-clamp(p.z/1500.,-.8,.62));vec3 q=vec3(center+p.xy*lens,p.z);
  // 落位：近处的从左到右、远处的从右到左，合起来就是一圈往上绕的丝带
  float land=clamp((t-pace.z-clamp((fit.x-a.w)/fit.y,0.,1.)*pace.w-k*.20)/form.w,0.,1.),wrap=form.y*soft(land*2.4);
  float ph=3.1416*(step(.5,s.z)-soft(land*1.08)),R=body.y*(1.62-.62*land+.36*(f-.5)),dip=sin(ph);
  q=mix(q,vec3(body.x+cos(ph)*R*(1.+.16*dip),a.w+(dip*.25-cos(ph)*.13)*R,dip*R),wrap);
  q.xy+=flow(q.xy-center,lane)*(3.+13.*k)*sin(land*3.1416);
  q=mix(q,vec3(a.zw,0.),form.y>.5?soft((land-.36)/.64):soft(land));
  float flight=smoothstep(0.,.14,go)*(1.-smoothstep(.76,1.,land)),bare=1.-land,ready=form.y*soft((go-.68)/.32),plush=ready*bare;
  float big=step(.988,f),glint=step(.93,fract(k*23.7+h*3.1))*pow(max(0.,sin(t*(3.+4.*f)+h*44.)),16.)*flight;
  float puff=grain.x*(.68+.95*k*k*k+big*2.6)*(1.+.86*plush)/(1.-clamp(q.z/900.,-.8,.5));
  gl_PointSize=max(1.,mix(mix(grain.x,grain.y,step(.001,land)),max(puff,glint*(grain.x*3.+5.)),flight)*px);
  gl_Position=vec4(q.xy/view*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);
  float extra=step(1.5,c1.x);vec3 goal=c1-vec3(2.*extra,0.,0.);
  vec3 gold=k<.46?vec3(1.,.84,.52):k<.82?vec3(1.,.91,.70):vec3(1.,.97,.91);
  float sweep=(core.x*.80+core.y*.60-mix(-1.5,1.6,(t-form.z+.16)/.70))*4.6;
  vec3 plushy=mix(c0,gold,.96)*mix(vec3(.98,.77,.79),vec3(1.05),soft((dot(face,vec3(-.42,-.61,.67))+.12)/.82));
  vec3 c=mix(c0,mix(plushy,vec3(1.,.99,.94),min(1.,.30*beat+.62*exp(-sweep*sweep))),smoothstep(.52,.95,go)*form.y);
  c=mix(c,vec3(1.,.97,.90),.60*smoothstep(0.,.08,go)*(1.-smoothstep(.10,.36,go)));
  c=mix(c,goal,form.y>.5?soft((land-.34)/.50):smoothstep(.15,.9,go));
  c=mix(c,vec3(1.,.98,.93),.55*form.y*smoothstep(.62,.80,land)*(1.-smoothstep(.84,1.,land)));
  tint=vec4(c*mix(1.,.95-.15*ready+.20*smoothstep(-S*.9,S*.35,q.z),flight),1.-extra*smoothstep(.30,.85,land));
  mixer=vec4(1.-smoothstep(0.,.12,go),smoothstep(.80,1.,land),0.,0.);
  from=a;kind=vec2(glint>.04?5.:big>0.?floor(k*3.99)+1.:0.,s.w*6.2832*7.+t*(k-.5)*3.);
}`;
  const MAGIC_F = head + `varying vec4 tint;varying vec4 mixer;varying vec4 from;varying vec2 kind;
uniform sampler2D kit;uniform sampler2D was;uniform sampler2D next;uniform vec2 view;uniform vec2 grain;uniform vec4 ballR,sparkR,starR,flakeR;
void main(){
  vec2 g=gl_PointCoord;vec4 o=vec4(0.);
  if(mixer.x>0.){vec2 u=(from.xy+(g-.5)*grain.x)/view;o+=texture2D(was,vec2(u.x,1.-u.y))*mixer.x;}
  if(mixer.y>0.){vec2 u=(from.zw+(g-.5)*grain.y)/view;o+=texture2D(next,vec2(u.x,1.-u.y))*mixer.y*tint.a;}
  float m=1.-mixer.x-mixer.y;
  if(m>0.){
    vec2 k=g-.5;
    if(kind.x>4.5){vec2 c=abs(k)*2.;float d=max(0.,1.-length(c)),v=d*d*d*1.1+pow(max(0.,1.-c.x),3.)*max(0.,1.-c.y*9.)+pow(max(0.,1.-c.y),3.)*max(0.,1.-c.x*9.);o+=vec4(vec3(1.,.96,.84)*min(1.,v),0.)*m*tint.a;}
    else{
      vec4 r=ballR;
      if(kind.x>.5&&kind.x<3.5){float s=sin(kind.y),c=cos(kind.y);k=vec2(c*k.x-s*k.y,s*k.x+c*k.y)*1.15;r=kind.x<1.5?sparkR:kind.x<2.5?starR:flakeR;}
      vec2 u=k+.5;vec2 w=step(0.,u)*step(u,vec2(1.));vec4 q=texture2D(kit,r.xy+clamp(u,0.,1.)*r.zw)*(w.x*w.y);
      if(kind.x<.5||kind.x>3.5)q.rgb*=tint.rgb*1.10;
      o+=q*m*tint.a;
    }
  }
  gl_FragColor=o;
}`;

  /* 与着色器里同一条绒星轮廓，绕一圈取 360 个点，最后再回到起点：0 到 1 的随机数存成单精度后，偶尔会正好是 1。 */
  const STAR = Array.from({ length: 361 }, (_, i) => {
    const q = i / 72, v = (q % 1) * 2 - 1, f = Math.abs(v), side = Math.sign(v), a = Math.min(f / .3, 1) * 1.14, k = Math.max(0, (f - .3) / .7), A = Math.floor(q) * 1.25664 - 1.5708, c = Math.cos(A), s = Math.sin(A);
    const nx = Math.cos(a), ny = Math.sin(a) * side, x = ((.665 + .14 * nx) * (1 - k) + .388 * k) * 1.24, y = (.14 * Math.sin(a) * (1 - k) + .282 * k) * 1.24 * side;
    return [c * x - s * y, s * x + c * y, c * nx - s * ny, s * nx + c * ny];
  });

  let canvas, gl, ctx, scale = 1, W = 1, H = 1, skin, kit;
  let programs, textures, buffer, magicBuffer, shots;
  const norm = name => { const r = ART[name]; return [r[0] / ATLAS, r[1] / ATLAS, r[2] / ATLAS, r[3] / ATLAS]; };
  const NORM = Object.fromEntries(Object.keys(ART).map(k => [k, norm(k)]));

  /* ---------- WebGL ---------- */
  function build(vs, fs) {
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(program));
    const at = {}, u = {};
    for (let i = gl.getProgramParameter(program, gl.ACTIVE_ATTRIBUTES) - 1; i >= 0; i--) { const n = gl.getActiveAttrib(program, i).name; at[n] = gl.getAttribLocation(program, n); }
    for (let i = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) - 1; i >= 0; i--) { const n = gl.getActiveUniform(program, i).name.replace('[0]', ''); u[n] = gl.getUniformLocation(program, n); }
    return { program, at, u };
  }
  function texture(source, unit, repeat, mip = true) {
    const t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    const wrap = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    if (mip) gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    return t;
  }
  /* 现画一小块可以无缝重复的绒毛纹理，不用下载。 */
  function furTile(n = 256) {
    const c = document.createElement('canvas'); c.width = c.height = n;
    const g = c.getContext('2d');
    g.fillStyle = '#808080'; g.fillRect(0, 0, n, n); g.lineCap = 'round';
    let seed = 7; const r = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    for (let i = 0; i < 5200; i++) {
      const x = r() * n, y = r() * n, l = 7 + r() * 13, a = Math.PI / 2 + (r() - .5) * 1.1;
      g.strokeStyle = r() < .5 ? 'rgba(255,255,255,.13)' : 'rgba(0,0,0,.12)'; g.lineWidth = .7 + r() * .9;
      for (const ox of [0, -n, n]) for (const oy of [0, -n]) {
        if (x + ox < -20 || x + ox > n + 20 || y + oy > n) continue;
        g.beginPath(); g.moveTo(x + ox, y + oy); g.quadraticCurveTo(x + ox + Math.cos(a) * l * .5, y + oy + Math.sin(a) * l * .5, x + ox + Math.cos(a + .3) * l, y + oy + Math.sin(a) * l); g.stroke();
      }
    }
    return c;
  }
  function setup() {
    programs = { sprite: build(SPRITE_V, SPRITE_F), tree: build(SPRITE_V, TREE_F), rabbit: build(RABBIT_V, RABBIT_F), magic: build(MAGIC_V, MAGIC_F) };
    textures = [texture(kit, 0), texture(skin, 1), texture(furTile(), 2, true)];
    buffer = gl.createBuffer(); magicBuffer = gl.createBuffer(); shots = null;
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.clearColor(0, 0, 0, 0);
    sizeShots();
  }
  function use(p) {
    gl.useProgram(p.program);
    if (p.u.view) gl.uniform2f(p.u.view, W, H);
    if (p.u.kit) gl.uniform1i(p.u.kit, 0);
    if (p.u.skin) gl.uniform1i(p.u.skin, 1);
    if (p.u.fur) gl.uniform1i(p.u.fur, 2);
  }
  function link(p, layout, stride, from) {
    gl.bindBuffer(gl.ARRAY_BUFFER, from);
    let offset = 0;
    for (const [name, n] of layout) {
      if (p.at[name] >= 0) { gl.enableVertexAttribArray(p.at[name]); gl.vertexAttribPointer(p.at[name], n, gl.FLOAT, false, stride * 4, offset * 4); }
      offset += n;
    }
  }
  const SPRITE = [['a', 4], ['c', 4], ['k', 2]];
  const MAX = 6 * 1600 * 10;
  const heap = new Float32Array(MAX); let used = 0;
  function flush() {
    if (!used || !gl) return;
    use(programs.sprite); link(programs.sprite, SPRITE, 10, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, heap.subarray(0, used), gl.DYNAMIC_DRAW);
    gl.drawArrays(gl.TRIANGLES, 0, used / 10); used = 0;
  }
  function vertex(x, y, u, v, r, g, b, a, add, white) {
    heap[used] = x; heap[used + 1] = y; heap[used + 2] = u; heap[used + 3] = v; heap[used + 4] = r; heap[used + 5] = g; heap[used + 6] = b; heap[used + 7] = a; heap[used + 8] = add; heap[used + 9] = white; used += 10;
  }

  /* 每件贴图都以自己的“脚点”摆放，o 里可以给旋转、挤压、倾斜、颜色。 */
  const NONE = {};
  function matrix(x, y, w, h, o) {
    const s = Math.sin(o.rot || 0), c = Math.cos(o.rot || 0), sx = o.sx === undefined ? 1 : o.sx, sy = o.sy === undefined ? 1 : o.sy, k = o.skew || 0;
    const ax = o.ax === undefined ? .5 : o.ax, ay = o.ay === undefined ? .5 : o.ay;
    const a = c * w * sx, b = s * w * sx, d = (-s + k * c) * h * sy, e = (c + k * s) * h * sy;
    return [a, b, d, e, x - a * ax - d * ay, y - b * ax - e * ay];
  }
  const mul = (m, p) => [m[0] * p[0] + m[2] * p[1], m[1] * p[0] + m[3] * p[1], m[0] * p[2] + m[2] * p[3], m[1] * p[2] + m[3] * p[3], m[0] * p[4] + m[2] * p[5] + m[4], m[1] * p[4] + m[3] * p[5] + m[5]];
  const sprite = (name, x, y, w, h, o = NONE) => put(name, matrix(x, y, w, h, o), o);
  function put(name, m, o = NONE) {
    const alpha = o.alpha === undefined ? 1 : o.alpha;
    if (alpha <= .002) return;
    if (!gl) return sprite2(name, m, alpha, o);
    if (used + 60 > MAX) flush();
    const r = NORM[name], t = o.tint, R = t ? t[0] : 1, G = t ? t[1] : 1, B = t ? t[2] : 1, add = o.add || 0, white = o.white || 0;
    const p = (u, v) => vertex(m[0] * u + m[2] * v + m[4], m[1] * u + m[3] * v + m[5], r[0] + u * r[2], r[1] + v * r[3], R, G, B, alpha, add, white);
    p(0, 0); p(1, 0); p(0, 1); p(0, 1); p(1, 0); p(1, 1);
  }
  /* 有弹性的贴图：place(u,v) 决定每个网格点落在哪里。 */
  const grid = new Float32Array(2 * 41 * 25);
  function mesh(name, nx, ny, place, o = NONE, tree) {
    const alpha = o.alpha === undefined ? 1 : o.alpha;
    if (alpha <= .002) return;
    if (!gl) return mesh2(name, place, alpha, o);
    if (tree || used + nx * ny * 60 > MAX) flush();
    const r = tree ? [0, 0, 1, 1] : NORM[name], t = o.tint, R = t ? t[0] : 1, G = t ? t[1] : 1, B = t ? t[2] : 1, white = o.white || 0;
    for (let j = 0, n = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) { const q = place(i / nx, j / ny); grid[n++] = q[0]; grid[n++] = q[1]; }
    const p = (i, j) => { const n = 2 * (j * (nx + 1) + i); vertex(grid[n], grid[n + 1], r[0] + i / nx * r[2], r[1] + j / ny * r[3], R, G, B, alpha, 0, white); };
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { p(i, j); p(i + 1, j); p(i, j + 1); p(i, j + 1); p(i + 1, j); p(i + 1, j + 1); }
    if (!tree) return;
    const prog = programs.tree; use(prog); link(prog, SPRITE, 10, buffer);
    gl.uniform4fv(prog.u.rect, NORM[name]); gl.uniform1f(prog.u.aspect, ART[name][2] / ART[name][3]); gl.uniform1f(prog.u.time, tree.time);
    gl.uniform4fv(prog.u.spot, tree.spot); gl.uniform4fv(prog.u.move, tree.move);
    gl.bufferData(gl.ARRAY_BUFFER, heap.subarray(0, used), gl.DYNAMIC_DRAW); gl.drawArrays(gl.TRIANGLES, 0, used / 10); used = 0;
  }

  const BOX = [-34, -78, 226, 216];
  function hatOf(frame, flip, r) {
    const [dx, dy, da, sx, sy] = frame.h || [0, 0, 0, 1, 1];
    const lift = r.hatLift || 0, tilt = r.hatTilt || 0, w = HAT[0] * sx * (r.hatWide || 1) * (flip ? -1 : 1), h = HAT[1] * sy * (r.hatTall || 1);
    const x = 105.5 + dx, a = (.063 + da) * (flip ? -1 : 1) + tilt;
    // 帽檐压在额头上，挤压时以帽檐为准。
    const drop = HAT[1] * sy * (1 - (r.hatTall || 1)) * .36;
    return hatAt(flip ? 192 - x : x, 32.5 + dy + drop - lift, a, w, h);
  }
  function hatAt(x, y, a, w, h) { const c = Math.cos(a), s = Math.sin(a); return { m: [c / w, s / w, -s / h, c / h], c: [x, y], a, w, h }; }
  function neckOf(frame, flip) { const s = frame.s || [96.5, 1.01, 0]; return [flip ? 192 - s[0] : s[0], 131 + s[2], s[1]]; }
  /* 换姿势时，先把两张图对齐再过渡，脸始终只有一张；帽子和围巾也从一个位置滑到另一个位置，只有帽尖要换边时才叠化。
     outline：左右边、头顶、脖子、脚底、脖子的左右，还有帽檐正中（没标过帽子的动作按画面边界估）。
     mark：脸上对得上的一点。都是正脸就用鼻子，连歪的角度一起对；有侧脸就用看得见的那只眼睛，side 是左眼 -1、右眼 1。 */
  function outline(frame, flip) {
    const [x, y, w, h] = frame.r, left = flip ? 192 - x - w : x, hat = frame.h || [x + w / 2 - 97, y - 33, 0, 1], brim = 105.5 + hat[0] - Math.sign(hat[3]) * 9.5;
    return [left, left + w, y, 131 + (frame.s ? frame.s[2] : (y - 33) * .6), y + h, neckOf(frame, flip)[0], flip ? 192 - brim : brim, 32.5 + hat[1]];
  }
  function mark(frame, flip, side) {
    if (frame.e) return [flip ? 192 - frame.e[0] : frame.e[0], frame.e[1], 0];
    const [dx, dy, a] = frame.f || [0, 0, 0], u = side * (flip ? -27 : 27), v = side ? -12 : 0, c = Math.cos(a), s = Math.sin(a), x = 96 + dx + c * u - s * v;
    return [flip ? 192 - x : x, 97 + dy + s * u + c * v, side ? 0 : flip ? -a : a];
  }
  /* 以脚底为准，把整张图拉伸、倾斜一点，让帽檐对上过渡中的位置。 */
  const leanTo = (j, o) => { const tall = j[4] - j[7], sy = (o[4] - o[7]) / tall, dx = (o[6] - j[6]) / tall; return [1, 0, -dx, sy, dx * j[4], o[4] - j[4] * sy]; };
  const SHUT = new Set(['03', '32', '55', '84']); // 闭着眼的姿势
  function morph(A, B, r) {
    const k = ease(r.mix), lid = lidOf(r), side = A.e ? A.e[2] * (r.fromFlip ? -1 : 1) : B.e ? B.e[2] * (r.toFlip ? -1 : 1) : 0;
    const a = [...outline(A, r.fromFlip), ...mark(A, r.fromFlip, side)], b = [...outline(B, r.toFlip), ...mark(B, r.toFlip, side)], o = a.map((v, i) => blend(v, b[i], k)), [X, Y] = [8, 9];
    // 形状一直在动，换图只占中间一小段；正脸换侧脸、转得太多，或者睁眼换闭眼，融在一起会发灰，就到中间直接换。
    const cut = !A.e !== !B.e || Math.hypot(a[X] - b[X], a[Y] - b[Y]) > 24, swap = lid ? k : cut || SHUT.has(r.from) !== SHUT.has(r.to) ? +(k >= .5) : ease(Math.max(0, Math.min(1, k * 2 - .5))), front = !(swap ? B : A).e;
    // face：脸在哪儿、多大一块要跟着动。直接换图时侧脸整张一起倾，所以给得很大。
    return { a, b, o, k, lid, cut, swap, moving: !lid && k > 0 && k < 1, face: !side ? [o[X], o[Y], 1] : front ? [o[X] - side * 27, o[Y] + 12, 1] : [o[X] - side * 10, o[Y] + 8, cut ? 99 : .6] };
  }
  const blend = (a, b, k) => a + (b - a) * k, ease = k => k * k * (3 - 2 * k);
  function hatsOf(A, B, r) {
    const a = hatOf(A, r.fromFlip, r), b = hatOf(B, r.toFlip, r), k = ease(r.mix); if (k <= 0 || k >= 1) return [a, b];
    const on = (u, v) => blend(u, v, k), sa = Math.sign(a.w), sb = Math.sign(b.w);
    const one = s => hatAt(on(a.c[0] - sa * 9.5, b.c[0] - sb * 9.5) + s * 9.5, on(a.c[1], b.c[1]), on(a.a - sa * .063, b.a - sb * .063) + s * .063, on(Math.abs(a.w), Math.abs(b.w)) * s, on(a.h, b.h));
    const first = one(sa); return [first, sa === sb ? first : one(sb)];
  }
  const off = [-1e4, -1e4];
  const lidOf = r => r.mix <= 0 || r.mix >= 1 || r.fromFlip || r.toFlip ? 0 : r.from === '00' && r.to === '03' ? 1 : r.from === '03' && r.to === '00' ? -1 : 0;
  function bunny(r) {
    const A = FRAMES[r.from], B = FRAMES[r.to], m = r.matrix;
    if (!gl) return bunny2(r, A, B);
    flush();
    const prog = programs.rabbit, u = prog.u, t = morph(A, B, r), { a, b, o, k } = t;
    use(prog); link(prog, [['a', 4]], 4, buffer);
    const put = (x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5], x, y];
    const [x0, y0, x1, y1] = BOX;
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([...put(x0, y0), ...put(x1, y0), ...put(x0, y1), ...put(x1, y1)]), gl.DYNAMIC_DRAW);
    gl.uniform4fv(u.ra, A.r); gl.uniform4fv(u.rb, B.r);
    gl.uniform4fv(u.oa, [...A.a, ...(A.m || off)]); gl.uniform4fv(u.ob, [...B.a, ...(B.m || off)]);
    gl.uniform3f(u.turn, r.fromFlip ? 1 : 0, r.toFlip ? 1 : 0, t.swap);
    gl.uniform3fv(u.ear, r.ear);
    if (!t.moving) gl.uniform4f(u.nose, 0, 0, -1, 0);
    else {
      const legs = [], shift = [];
      for (const [j, face, box, F] of [[a, u.faceA, u.boxA, A], [b, u.faceB, u.boxB, B]]) {
        const c = Math.cos(j[10] - o[10]), s = Math.sin(j[10] - o[10]), span = (p, q) => { const z = (j[q] - j[p]) / (o[q] - o[p]); return [z, j[p] - o[p] * z]; };
        if (t.cut && F.e) { const l = leanTo(j, o); gl.uniform4f(face, 1, 0, -l[2] / l[3], 1 / l[3]); shift.push(l[2] * l[5] / l[3] - l[4], -l[5] / l[3]); }
        else { gl.uniform4f(face, c, s, -s, c); shift.push(j[8] - c * o[8] + s * o[9], j[9] - s * o[8] - c * o[9]); }
        gl.uniform4f(box, ...span(0, 1), ...span(2, 3)); legs.push(...span(3, 4));
      }
      gl.uniform4fv(u.legs, legs); gl.uniform4fv(u.shift, shift); gl.uniform2f(u.hips, a[5] - o[5], b[5] - o[5]); gl.uniform4f(u.nose, ...t.face, o[3]);
    }
    const [ha, hb] = hatsOf(A, B, r), na = neckOf(A, r.fromFlip), nb = neckOf(B, r.toFlip), mid = i => blend(na[i], nb[i], k);
    gl.uniform4fv(u.hatA, ha.m); gl.uniform4fv(u.hatB, hb.m); gl.uniform4f(u.hatC, ...ha.c, ...hb.c);
    gl.uniform4fv(u.hatR, NORM.hat); gl.uniform4fv(u.bandR, NORM.band); gl.uniform4fv(u.knotR, NORM.knot);
    gl.uniform3f(u.wear, r.hat, r.scarf, r.hatBend || 0);
    gl.uniform4f(u.neck, mid(0), mid(1), mid(2) * Math.max(.05, r.wrap === undefined ? 1 : r.wrap), r.knotSwing || 0);
    gl.uniform4fv(u.glow, r.glow || [0, 0, 0, 0]);
    const knot = r.knot === undefined ? 1 : r.knot, under = h => h.c[1] + Math.abs(h.h * Math.cos(h.a)) / 2 + Math.abs(h.w * Math.sin(h.a)) / 2 + 10 + 72 * Math.abs(r.hatBend || 0);
    gl.uniform3f(u.mood, r.white || 0, r.detail || 0, knot); gl.uniform1f(u.lid, t.lid);
    gl.uniform4f(u.zone, mid(1) - Math.max(26, 19 * knot + 6), mid(1) + Math.max(29, 19 * knot + 10), mid(0) + 27.5 * mid(2) * Math.max(.05, r.wrap === undefined ? 1 : r.wrap) - 38 * knot, Math.max(under(ha), under(hb)));
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  /* ---------- 粒子 ---------- */
  let era = 0; // 画布尺寸变了，或者显存被收走过，之前拍好的画面就作废
  function sizeShots() {
    era++; if (!gl) return;
    if (shots) for (const s of shots) { gl.deleteTexture(s.t); gl.deleteFramebuffer(s.f); }
    shots = null;
  }
  function target(w, h) {
    const t = gl.createTexture(), fb = gl.createFramebuffer();
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    return { t, f: fb, w, h };
  }
  const ready = () => shots = shots || [target(canvas.width, canvas.height), target(canvas.width, canvas.height)];
  function into(t, draw) { gl.bindFramebuffer(gl.FRAMEBUFFER, t.f); gl.viewport(0, 0, t.w, t.h); gl.clear(gl.COLOR_BUFFER_BIT); draw(); flush(); }
  function outside() { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, canvas.width, canvas.height); }
  const drop = t => { gl.deleteTexture(t.t); gl.deleteFramebuffer(t.f); };
  /* 拍一张。slot 是原尺寸画面放在哪一格（不要就给 -1），cols、rows 是缩小图的格数（不要就给 0）。
     缩小图先请显卡自己抄一份出来，抄好了（ready）再用 read() 取走，这样谁也不用等谁；老显卡没有这个本事，过两帧直接读。
     GL 读回来的是上下颠倒、预乘过透明度的。 */
  function shoot(draw, slot, cols, rows) {
    if (!gl) {
      const keep = ctx, take = (w, h, paint) => {
        const c = document.createElement('canvas'); c.width = w; c.height = h; ctx = c.getContext('2d', { willReadFrequently: true });
        base = [w / W, 0, 0, h / H]; ctx.setTransform(...base, 0, 0); paint(); ctx.setTransform(1, 0, 0, 1, 0, 0); return c;
      };
      const big = slot < 0 ? null : take(canvas.width, canvas.height, draw), small = !cols ? null : big ? null : take(cols, rows, draw); if (big) pad.shots[slot] = null;
      ctx = keep; base = [scale, 0, 0, scale];
      const pixels = c => c.getContext('2d').getImageData(0, 0, c.width, c.height).data, settle = () => { if (big && !pad.shots[slot]) pad.shots[slot] = new Uint32Array(pixels(big).buffer); };
      if (!cols) settle();
      return { settle, ready: () => true, read() { let c = small; if (!c) { c = document.createElement('canvas'); c.width = cols; c.height = rows; const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'medium'; g.drawImage(big, 0, 0, cols, rows); } return { px: pixels(c), flip: false }; }, drop() {} };
    }
    flush(); if (slot >= 0) into(ready()[slot], draw);
    const small = cols ? target(cols, rows) : null, PACK = gl.PIXEL_PACK_BUFFER; let gone = !small, copy = null, bell = null;
    if (small) {
      into(small, draw);
      if (PACK) { copy = gl.createBuffer(); gl.bindBuffer(PACK, copy); gl.bufferData(PACK, cols * rows * 4, gl.STREAM_READ); gl.readPixels(0, 0, cols, rows, gl.RGBA, gl.UNSIGNED_BYTE, 0); gl.bindBuffer(PACK, null); bell = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush(); }
    }
    outside();
    return {
      settle() {}, ready() { return gone || !bell || gl.getSyncParameter(bell, gl.SYNC_STATUS) === gl.SIGNALED || gl.isContextLost(); },
      drop() { if (gone) return; gone = true; drop(small); if (copy) { gl.deleteBuffer(copy); gl.deleteSync(bell); } },
      read() {
        const px = new Uint8Array(cols * rows * 4); if (gone) return { px, flip: true };
        if (copy) { gl.bindBuffer(PACK, copy); gl.getBufferSubData(PACK, 0, px); gl.bindBuffer(PACK, null); } else { gl.bindFramebuffer(gl.FRAMEBUFFER, small.f); gl.readPixels(0, 0, cols, rows, gl.RGBA, gl.UNSIGNED_BYTE, px); outside(); }
        this.drop(); return { px, flip: true };
      }
    };
  }
  /* 开场前试画：在看不见的地方画一遍，等它真的画完，返回花了几毫秒。第一次还会让显卡把着色器备好。 */
  function trial(draw) {
    if (!gl) return 0;
    flush(); ready(); const t = target(canvas.width, canvas.height), from = performance.now();
    into(t, draw); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); const ms = performance.now() - from; drop(t); outside(); return ms;
  }
  /* 背后的光是两大团叠在一起的柔光。没有显卡加速时每帧都放大一遍很费劲，就先画好一整张，之后直接贴。 */
  let halo = null;
  function aura(x, y, s, v, far, near) {
    if (gl || v > 1.3) { sprite('dot', x, y, s * 2.5, s * 2.5, { alpha: v * .27, add: 1, tint: far }); sprite('dot', x, y, s * 1.35, s * 1.35, { alpha: v * .30, add: 1, tint: near }); return; }
    const tint = near.map(c => Math.round(c * 24) / 24), key = [canvas.width, canvas.height, scale, x | 0, y | 0, s | 0, ...tint].join();
    if (!halo || halo.key !== key) {
      const c = halo ? halo.c : document.createElement('canvas'), keep = ctx; if (c.width !== canvas.width || c.height !== canvas.height) { c.width = canvas.width; c.height = canvas.height; }
      ctx = c.getContext('2d'); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, c.width, c.height); halo = { key, c };
      sprite('dot', x, y, s * 2.5, s * 2.5, { alpha: .351, add: 1, tint: far }); sprite('dot', x, y, s * 1.35, s * 1.35, { alpha: .39, add: 1, tint }); ctx = keep;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = v / 1.3; ctx.drawImage(halo.c, 0, 0); ctx.globalAlpha = 1;
  }
  let magicCount = 0, magicData;
  function loadMagic(data) {
    magicData = data; magicCount = data.length / 14; pad.plan = null;
    if (gl) { gl.bindBuffer(gl.ARRAY_BUFFER, magicBuffer); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); }
  }
  const brief = o => { if (!gl) pad.plan = planning(o); };
  function magic(o) {
    if (!magicCount) return;
    if (!gl) return magic2(o);
    if (!shots) return; // 显存刚被系统收走，等这段动画自己走完
    flush();
    const p = programs.magic, u = p.u; use(p); link(p, [['a', 4], ['s', 4], ['c0', 3], ['c1', 3]], 14, magicBuffer);
    for (const [i, s] of shots.entries()) { gl.activeTexture(gl.TEXTURE3 + i); gl.bindTexture(gl.TEXTURE_2D, s.t); }
    gl.uniform1i(u.was, 3); gl.uniform1i(u.next, 4);
    gl.uniform2f(u.center, ...o.center); gl.uniform2f(u.fit, ...o.fit); gl.uniform2f(u.body, ...o.body); gl.uniform1f(u.t, o.t); gl.uniform1f(u.px, scale);
    gl.uniform2f(u.grain, ...o.grain); gl.uniform4f(u.pace, ...o.pace); gl.uniform4f(u.form, ...o.form);
    gl.uniform4fv(u.ballR, NORM.pom); gl.uniform4fv(u.sparkR, NORM.spark); gl.uniform4fv(u.starR, NORM.star); gl.uniform4fv(u.flakeR, NORM.flake);
    gl.drawArrays(gl.POINTS, 0, magicCount);
  }

  /* ---------- Canvas 2D 后备 ---------- */
  let base = [1, 0, 0, 1];
  function apply(m) { ctx.setTransform(base[0] * m[0], base[3] * m[1], base[0] * m[2], base[3] * m[3], base[0] * m[4], base[3] * m[5]); }
  const glows = new Map();
  function tintedDot(t) {
    const key = t.map(v => Math.round(v * 255)).join();
    if (!glows.has(key)) {
      const c = document.createElement('canvas'); c.width = c.height = 64;
      const g = c.getContext('2d'); g.drawImage(kit, ...ART.dot, 0, 0, 64, 64); g.globalCompositeOperation = 'source-in'; g.fillStyle = 'rgb(' + key + ')'; g.fillRect(0, 0, 64, 64); glows.set(key, c);
    }
    return glows.get(key);
  }
  function sprite2(name, m, alpha, o) {
    const r = ART[name];
    if (name === 'dot' && o.tint) { ctx.globalAlpha = alpha; ctx.globalCompositeOperation = o.add ? 'lighter' : 'source-over'; apply(m); ctx.drawImage(tintedDot(o.tint), 0, 0, 1, 1); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; return; }
    ctx.globalAlpha = alpha; ctx.globalCompositeOperation = o.add ? 'lighter' : 'source-over';
    apply(m); if (name === 'pom' && o.tint) ctx.drawImage(ball(...o.tint), 0, 0, 1, 1); else ctx.drawImage(kit, r[0], r[1], r[2], r[3], 0, 0, 1, 1);
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  }
  function mesh2(name, place, alpha, o) {
    const a = place(0, 0).slice(), b = place(1, 0).slice(), c = place(0, 1).slice();
    sprite2(name, [b[0] - a[0], b[1] - a[1], c[0] - a[0], c[1] - a[1], a[0], a[1]], alpha, o);
  }
  /* 没有 WebGL 时，影子和遮挡都按姿势先画好存着，用到才画。
     scarf、hat 是围巾和帽子落在身上的影子；near 是挡在围巾前面的下巴、耳朵和前爪，chin 是它们落在围巾上的影子。 */
  const stock = new Map(), SIZE = { hat: HAT, band: BAND, knot: KNOT };
  const FUR_DARK = 'rgba(165,123,133,.72)', WOOL_DARK = 'rgba(164,72,97,.62)', CHIN_DARK = 'rgba(164,72,97,.8)';
  function keep(key, w, h, paint) {
    if (!stock.has(key)) { const c = document.createElement('canvas'); c.width = w; c.height = h; paint(c.getContext('2d')); stock.set(key, c); }
    return stock.get(key);
  }
  const fill = (g, color) => { g.globalAlpha = 1; g.globalCompositeOperation = 'source-in'; g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = color; g.fillRect(0, 0, 999, 999); };
  const dusk = (name, color) => { const q = ART[name + 'Soft']; return keep(name + color, q[2], q[3], g => { g.drawImage(kit, q[0], q[1], q[2], q[3], 0, 0, q[2], q[3]); fill(g, color); }); };
  /* 帽子、围脖和绳结摆在哪里：宽、高、中心、角度、挂点、左右。 */
  function dressing(n, h, r) {
    const wrap = r.wrap === undefined ? 1 : r.wrap, tie = r.knot === undefined ? 1 : r.knot;
    return {
      band: [BAND[0] * n[2] * wrap, BAND[1], n[0], n[1], 0, .5, .5, 1], hat: [Math.abs(h.w), h.h, h.c[0], h.c[1], h.a, .5, .5, Math.sign(h.w)],
      knot: [KNOT[0] * tie, KNOT[1] * tie, n[0] + 27.5 * n[2] * wrap, n[1] + 1, .36 + (r.knotSwing || 0), HOOK[0], HOOK[1], 1],
    };
  }
  function wear(g, set, name, [w, h, x, y, a, px, py, z], color, img) {
    const c = Math.cos(a), s = Math.sin(a), q = ART[name], kx = w / SIZE[name][0], ky = h / SIZE[name][1]; set(c * z, s * z, -s, c, x, y);
    if (color) { const d = dusk(name, color); g.drawImage(d, -w * px - 12 * kx, -h * py - 12 * ky, d.width * kx, d.height * ky); }
    else if (img) g.drawImage(img, -w * px, -h * py, w, h); else g.drawImage(kit, q[0], q[1], q[2], q[3], -w * px, -h * py, w, h);
  }
  /* 围脖上先画好绳结的影子。 */
  const tied = () => { const q = ART.band; return keep('tied', q[2], q[3], g => {
    const k = q[2] / BAND[0]; g.drawImage(kit, q[0], q[1], q[2], q[3], 0, 0, q[2], q[3]); g.globalCompositeOperation = 'source-atop';
    wear(g, (a, b, c, d, x, y) => g.setTransform(a * k, b * k, c * k, d * k, x * k, y * k), 'knot', [KNOT[0], KNOT[1], BAND[0] / 2 + 28.2, BAND[1] / 2 + 3.2, .36, HOOK[0], HOOK[1], 1], WOOL_DARK);
  }); };
  function layer(id, flip, what) {
    const fr = FRAMES[id], [x, y, w, h] = fr.r, left = flip ? 192 - x - w : x, top = what === 'hat' ? y : Math.max(y, 90), low = what === 'hat' ? 98 : Math.min(192, y + h);
    const img = keep(what + id + flip, w * 2, (low - top) * 2, g => {
      const set = (g, dx = 0, dy = 0) => (a, b, c, d, e, f) => g.setTransform(a * 2, b * 2, c * 2, d * 2, (e - left + dx) * 2, (f - top + dy) * 2), on = dressing(neckOf(fr, flip), hatOf(fr, flip, {}), {});
      const self = (g, front, dx, dy) => { set(g, dx, dy)(flip ? -1 : 1, 0, 0, 1, flip ? 192 : 0, 0); if (front) g.drawImage(skin, fr.m[0], fr.m[1], w, 86, x, 92, w, 86); else g.drawImage(skin, fr.a[0], fr.a[1], w * 2, h * 2, x, y, w, h); };
      const only = paint => { const c = document.createElement('canvas'); c.width = g.canvas.width; c.height = g.canvas.height; paint(c.getContext('2d')); g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'destination-in'; g.drawImage(c, 0, 0); };
      if (what === 'hat') wear(g, set(g, .4, 2.4), 'hat', on.hat, FUR_DARK);
      if (what === 'scarf') { wear(g, set(g, 0, 2.2), 'band', on.band, FUR_DARK); wear(g, set(g, .7, 2.2), 'knot', on.knot, FUR_DARK); }
      if (what === 'near') { if (fr.m) { self(g); only(g => self(g, true)); } }
      else if (what === 'chin') {
        if (fr.m) for (const [dx, dy, a] of [[1.2, 4.6, .12], [1, 3.6, .16], [.8, 2.6, .22], [.5, 1.7, .28], [.3, .9, .36]]) { g.globalAlpha = a; self(g, true, dx, dy); }
        fill(g, CHIN_DARK); only(g => { wear(g, set(g), 'band', on.band); wear(g, set(g), 'knot', on.knot); });
      } else only(g => self(g));
    });
    return [img, left, top, w, low - top];
  }
  /* 眨眼用的两只眼睛，边缘先羽化好。 */
  let pair = null;
  const eyes = () => pair = pair || [59.3, 114.1].map(x => {
    const c = document.createElement('canvas'), g = c.getContext('2d'), fr = FRAMES['00']; c.width = 40; c.height = 44;
    g.drawImage(skin, fr.a[0] + (x - fr.r[0]) * 2, fr.a[1] + (73.5 - fr.r[1]) * 2, 40, 44, 0, 0, 40, 44); g.globalCompositeOperation = 'destination-in'; g.setTransform(15.8, 0, 0, 19.8, 20, 22);
    const soft = g.createRadialGradient(0, 0, .74, 0, 0, 1); soft.addColorStop(0, '#000'); soft.addColorStop(1, 'transparent'); g.fillStyle = soft; g.fillRect(-2, -2, 4, 4); return [c, x];
  });
  function bunny2(r, A, B) {
    const { a, b, o, k, lid, moving } = morph(A, B, r), half = lid ? lid < 0 : r.mix < .5, id = half ? r.from : r.to, fr = half ? A : B, flip = half ? r.fromFlip : r.toFlip, m = r.matrix;
    const at = (a, b, c, d, x, y) => apply([m[0] * a + m[2] * b, m[1] * a + m[3] * b, m[0] * c + m[2] * d, m[1] * c + m[3] * d, m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]);
    // 整张图以脚底为准拉伸、倾斜，让头跟到过渡中的位置，换图的那一下就不会跳。
    let lean = m; const j = half ? a : b;
    if (moving) lean = mul(m, leanTo(j, o));
    const lay = (what, alpha) => { if (alpha <= 0) return; ctx.globalAlpha = alpha; apply(lean); ctx.drawImage(...layer(id, flip, what)); };
    const from = neckOf(A, r.fromFlip), to = neckOf(B, r.toFlip), on = dressing(from.map((v, i) => blend(v, to[i], k)), hatsOf(A, B, r)[half ? 0 : 1], r);
    apply(flip ? mul(lean, [-1, 0, 0, 1, 192, 0]) : lean); ctx.drawImage(skin, fr.a[0], fr.a[1], fr.r[2] * 2, fr.r[3] * 2, fr.r[0], fr.r[1], fr.r[2], fr.r[3]);
    // 眨眼：在闭眼的小兔上，贴压扁了的眼睛。
    if (lid) { const z = 1 - .9 * (lid > 0 ? k : 1 - k); for (const [c, x] of eyes()) ctx.drawImage(c, x, 91 - 17.5 * z, 20, 22 * z); }
    if (r.scarf > 0) {
      const snug = r.wrap === undefined ? 1 : Math.max(0, Math.min(1, r.wrap * 4 - 3)); // 围巾还没绕好时先不画影子
      lay('scarf', r.scarf * snug); ctx.globalAlpha = r.scarf; wear(ctx, at, 'band', on.band, null, snug === 1 && tied()); wear(ctx, at, 'knot', on.knot); lay('chin', r.scarf * snug); lay('near', 1);
    }
    if (r.hat > 0) { lay('hat', r.hat * (1 - Math.min(1, Math.abs(r.hatLift || 0) / 14))); ctx.globalAlpha = r.hat; wear(ctx, at, 'hat', on.hat); }
    ctx.globalAlpha = 1;
  }
  /* 预先染好色的小绒球，颜色归成几档，画起来快。 */
  const balls = new Map();
  function ball(r, g, b) {
    const q = v => Math.max(0, Math.min(12, Math.round(v * 12))), key = q(r) * 169 + q(g) * 13 + q(b);
    if (!balls.has(key)) {
      const c = document.createElement('canvas'); c.width = c.height = 32; const x = c.getContext('2d'), p = ART.pom;
      x.drawImage(kit, p[0], p[1], p[2], p[3], 0, 0, 32, 32); x.globalCompositeOperation = 'multiply'; x.fillStyle = 'rgb(' + [r, g, b].map(v => q(v) / 12 * 255 | 0) + ')'; x.fillRect(0, 0, 32, 32);
      x.globalCompositeOperation = 'destination-in'; x.drawImage(kit, p[0], p[1], p[2], p[3], 0, 0, 32, 32); balls.set(key, c);
    }
    return balls.get(key);
  }
  /* ---------- 没有 WebGL 时的粒子 ----------
     走位和着色器里完全一样。一万多颗绒球用 drawImage 画不动，就自己往像素里填：近的盖住远的，每颗只写十几个点。 */
  const soft = x => x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x), fract = v => v - Math.floor(v), PLAN = 27;
  const masks = new Map(), GILT = [[1, .84, .52], [1, .91, .70], [1, .97, .91]];
  /* 直径 d 像素的绒球：每个点的位置和明暗档位（0 最亮，3 最暗，4 是半透明的边）。 */
  function mask(d) {
    if (masks.has(d)) return masks.get(d);
    const out = [], c = (d - 1) / 2, r = d / 2;
    for (let y = 0; y < d; y++) for (let x = 0; x < d; x++) {
      const nx = (x - c) / r, ny = (y - c) / r, q = Math.hypot(nx, ny); if (q > 1.02) continue;
      const lit = -.42 * nx - .61 * ny + .67 * Math.sqrt(Math.max(0, 1 - q * q));
      out.push(x, y, d > 3 && q > 1 - .7 / r ? 4 : lit > .74 ? 0 : lit > .42 ? 1 : lit > .06 ? 2 : 3);
    }
    const m = Int16Array.from(out); masks.set(d, m); return m;
  }
  const pack = (r, g, b) => (0xff000000 | (b > 255 ? 255 : b) << 16 | (g > 255 ? 255 : g) << 8 | (r > 255 ? 255 : r)) >>> 0;
  /* 每颗绒球不随时间变的部分先算好，动起来只剩加减乘除。 */
  function planning(o) {
    const d = magicData, n = magicCount, out = new Float32Array(n * PLAN), [S, solid] = o.form, [cx, cy] = o.center, diag = Math.hypot(W, H);
    for (let m = 0, i = 0, j = 0; m < n; m++, i += 14, j += PLAN) {
      const sx = d[i + 4], z = d[i + 6] * 2 - 1, lane = Math.floor(d[i + 7] * 7), r = fract(d[i + 7] * 7), h = fract(sx * 91.7 + r * 13.3), k = fract(r * 57.1 + sx * 7.7), f = fract(h * 43.7 + k * 91.3), fan = k * 2 - 1, arm = .16 + 1.12 * h;
      const edge = STAR[sx * 360 | 0], shell = Math.sqrt(1 - z * z) * (.74 + .26 * d[i + 5] ** .4), hair = 1 + (f > .78 ? .075 * k : 0), grow = shell / (edge[0] * edge[2] + edge[1] * edge[3]), nx = edge[2] * grow, ny = edge[3] * grow, nz = z * 2 + .001, nl = Math.hypot(nx, ny, nz), tone = GILT[k < .46 ? 0 : k < .82 ? 1 : 2];
      out[j] = Math.hypot(d[i] - cx, d[i + 1] - cy) / diag * 2 * o.pace[0] + h * .14; out[j + 1] = o.pace[2] + Math.min(1, Math.max(0, (o.fit[0] - d[i + 3]) / o.fit[1])) * o.pace[3] + k * .2;
      out[j + 2] = lane; out[j + 3] = h; out[j + 4] = k; out[j + 5] = f; out[j + 6] = arm; out[j + 7] = lane * .8976 + 3.3 * (1 - h) + fan * Math.abs(fan) * .30; out[j + 8] = 1.5 + .5 / (arm + .35); out[j + 9] = (f - .5) * (.05 + .16 * h);
      out[j + 10] = edge[0] * shell * hair; out[j + 11] = edge[1] * shell * hair + .07; out[j + 12] = z * .44; out[j + 13] = nx / nl; out[j + 14] = ny / nl; out[j + 15] = nz / nl;
      out[j + 16] = d[i + 6] > .5 ? 1 : 0; out[j + 17] = f > .988 ? z > .25 && fract(h * 77.7) < .5 ? 1 + Math.floor(k * 3.99) : 4 : 0; out[j + 18] = fract(k * 23.7 + h * 3.1) > .93 ? 1 : 0; out[j + 19] = .68 + .95 * k * k * k + (f > .988 ? 2.6 : 0);
      out[j + 20] = tone[0]; out[j + 21] = tone[1]; out[j + 22] = tone[2]; out[j + 23] = d[i + 11] > 1.5 ? 1 : 0; out[j + 24] = Math.atan2(ny, nx);
    }
    return { out, S, solid };
  }
  const pad = { c: null, g: null, image: null, px: null, shots: [], plan: null, top: 0, low: 0, ms: 6, thin: 0 }; // thin：画不过来时，每八颗飞着的绒球少画几颗
  function magic2(o) {
    const w = canvas.width, tall = canvas.height, was = pad.shots[0], next = pad.shots[1], size = w * tall; if (!was || !next || was.length !== size || next.length !== size) return;
    if (!pad.px || pad.c.width !== w || pad.c.height !== tall) { pad.c = document.createElement('canvas'); pad.c.width = w; pad.c.height = tall; pad.g = pad.c.getContext('2d', { willReadFrequently: true }); pad.image = pad.g.createImageData(w, tall); pad.px = new Uint32Array(pad.image.data.buffer); pad.top = pad.low = 0; }
    const px = pad.px, d = magicData, plan = (pad.plan = pad.plan || planning(o)).out, t = o.t, s = scale, [S, solid, hit, stay] = o.form, [cx, cy] = o.center, [bx, br] = o.body, ga = Math.max(1, Math.round(o.grain[0] * s)), gb = Math.max(1, Math.round(o.grain[1] * s));
    const pulse = x => x <= 0 || x >= .3 ? 0 : Math.sin(x / .3 * Math.PI), beat = (pulse(t - hit) + .72 * pulse(t - hit - .27)) * solid, turn = .26 * Math.sin((t - hit) * 2.3) - 2.9 * (1 - soft((t - o.pace[1] * .7) / .8)), cs = Math.cos(turn), sn = Math.sin(turn), wide = Math.min(S * 1.22, W * .42), wave = 2.6 / S, band = -1.5 + 3.1 * (t - hit + .16) / .7, extras = [], whole = solid && t > hit - .1;
    const began = performance.now(), thin = pad.thin; px.fill(0, pad.top * w, pad.low * w); let top = tall, low = 0;
    /* 原封不动的小方块：还没飞走的，和已经落好的。 */
    const cell = (src, x, y, g) => {
      const l = Math.round(x * s - g / 2), u = Math.round(y * s - g / 2), r = Math.min(w, l + g), b = Math.min(tall, u + g);
      for (let v = Math.max(0, u); v < b; v++) for (let p = v * w + Math.max(0, l), e = v * w + r; p < e; p++) { const c = src[p]; if (c >= 0xe0000000 || c > 0x08000000 && !px[p]) px[p] = c; }
      if (u < top) top = u; if (b > low) low = b;
    };
    const lighten = (p, a) => { const v = px[p]; if (!v) { px[p] = (a * 255 << 24 | 0xd6f5ff) >>> 0; return; } const R = v & 255, G = v >> 8 & 255, B = v >> 16 & 255, A = v >>> 24; px[p] = ((A + (255 - A) * a) << 24 | (B + (214 - B) * a) << 16 | (G + (245 - G) * a) << 8 | R + (255 - R) * a) >>> 0; };
    for (let m = 0, i = 0, j = 0; m < magicCount; m++, i += 14, j += PLAN) {
      let go = (t - plan[j]) / o.pace[1]; if (go <= 0) { cell(was, d[i], d[i + 1], ga); continue; }
      let land = (t - plan[j + 1]) / stay; const extra = plan[j + 23];
      if (land >= 1) { if (!extra) cell(next, d[i + 2], d[i + 3], gb); continue; }
      if (extra && land > .8 || (m & 7) < thin && land < .8 && go > .04 && !plan[j + 17]) continue;
      if (go > 1) go = 1; if (land < 0) land = 0;
      if (whole && go === 1 && land === 0 && d[i + 6] < .42) continue; // 绒星背面看不见
      const lane = plan[j + 2], h = plan[j + 3], k = plan[j + 4], f = plan[j + 5], w1 = soft(go * 1.75), w2 = solid * soft((go - .56) / .44); let X = 0, Y = 0, Z = 0;
      if (w1 < 1) {
        const ax = d[i] - cx, ay = d[i + 1] - cy, amp = (7 + 20 * k) * Math.sin(go * Math.PI), u = ax * wave, v = ay * wave;
        X = ax + (Math.sin(v * 1.7 + t * 2.2 + lane) + .5 * Math.sin(v * 4.3 - t * 3.1 + lane * 2)) * amp; Y = ay + (Math.cos(u * 1.5 - t * 1.8 + lane * 1.7) + .5 * Math.cos(u * 3.9 + t * 2.7 + lane)) * amp;
      }
      if (w1 > 0 && w2 < 1) {
        const th = plan[j + 7] + t * plan[j + 8], a = Math.cos(th) * plan[j + 6], b = Math.sin(th) * plan[j + 6], c = b * .40 + plan[j + 9];
        X += ((.966 * a + .259 * c) * wide - X) * w1; Y += ((.966 * c - .259 * a) * wide - Y) * w1; Z = b * .92 * wide * w1;
      }
      if (w2 > 0) {
        const g = S * (1 + .10 * beat), a = plan[j + 10], c = plan[j + 12];
        X += ((a * cs + c * sn) * g - X) * w2; Y += (plan[j + 11] * g - Y) * w2; Z += ((c * cs - a * sn) * g - Z) * w2;
      }
      const lens = 1 / (1 - Math.max(-.8, Math.min(.62, Z / 1500))); X = cx + X * lens; Y = cy + Y * lens;
      if (land > 0) {
        if (solid) {
          const ph = Math.PI * (plan[j + 16] - soft(land * 1.08)), R = br * (1.62 - .62 * land + .36 * (f - .5)), dip = Math.sin(ph), co = Math.cos(ph), q = soft(land * 2.4);
          X += (bx + co * R * (1 + .16 * dip) - X) * q; Y += (d[i + 3] + (dip * .25 - co * .13) * R - Y) * q; Z += (dip * R - Z) * q;
        }
        const amp = (3 + 13 * k) * Math.sin(land * Math.PI), u = (X - cx) * wave, v = (Y - cy) * wave, q = solid ? soft((land - .36) / .64) : soft(land);
        X += (Math.sin(v * 1.7 + t * 2.2 + lane) + .5 * Math.sin(v * 4.3 - t * 3.1 + lane * 2)) * amp; Y += (Math.cos(u * 1.5 - t * 1.8 + lane * 1.7) + .5 * Math.cos(u * 3.9 + t * 2.7 + lane)) * amp;
        X += (d[i + 2] - X) * q; Y += (d[i + 3] - Y) * q; Z -= Z * q;
      }
      const done = solid * soft((go - .68) / .32), flight = soft(go / .14) * (1 - soft((land - .76) / .24)), puff = o.grain[0] * plan[j + 19] * (1 + 1.12 * done * (1 - land)) / (1 - Math.max(-.8, Math.min(.5, Z / 900)));
      const rest = o.grain[land > 0 ? 1 : 0], span = (rest + (puff - rest) * flight) * s, x = X * s, y = Y * s; if (x < -span || y < -span || x > w + span || y > tall + span) continue;
      if (plan[j + 17] && plan[j + 17] < 4) { extras.push(plan[j + 17], x, y, span / (1 + .6 * done), t * (k - .5) * 3 + k * 40, flight); continue; }
      // 颜色：原来的颜色 → 绒星的金色和影子 → 落位后的颜色
      let r = d[i + 8], g = d[i + 9], b = d[i + 10]; const gild = solid * soft((go - .52) / .43), flash = .60 * soft(go / .08) * (1 - soft((go - .10) / .26));
      if (gild > 0) {
        const nx = plan[j + 13] * cs + plan[j + 15] * sn, nz = plan[j + 15] * cs - plan[j + 13] * sn, lit = soft((-.42 * nx - .61 * plan[j + 14] + .67 * nz + .12) / .82), sweep = (plan[j + 10] * .8 + plan[j + 11] * .6 - band) * 4.6, shine = Math.min(1, .30 * beat + (sweep > -2.2 && sweep < 2.2 ? .62 * Math.exp(-sweep * sweep) : 0));
        const R = plan[j + 20] * (.98 + .07 * lit), G = plan[j + 21] * (.77 + .28 * lit), B = plan[j + 22] * (.79 + .26 * lit);
        r += (R + (1 - R) * shine - r) * gild; g += (G + (.99 - G) * shine - g) * gild; b += (B + (.94 - B) * shine - b) * gild;
      }
      if (flash > 0) { r += (1 - r) * flash; g += (.97 - g) * flash; b += (.90 - b) * flash; }
      const near = solid ? soft((land - .34) / .50) : soft((go - .15) / .75); if (near > 0) { r += (d[i + 11] - extra * 2 - r) * near; g += (d[i + 12] - g) * near; b += (d[i + 13] - b) * near; }
      if (solid && land > .62) { const q = .55 * soft((land - .62) / .18) * (1 - soft((land - .84) / .16)); r += (1 - r) * q; g += (.98 - g) * q; b += (.93 - b) * q; }
      const dim = (1 + (.95 - .15 * done + .20 * soft((Z / S + .9) / 1.25) - 1) * flight) * 255, D = Math.max(1, Math.min(48, Math.round(span))), spots = mask(D), L = Math.round(x - D / 2), U = Math.round(y - D / 2); r *= dim; g *= dim; b *= dim;
      const p0 = pack(r * 1.07, g * 1.07, b * 1.07), p1 = pack(r * .98, g * .98, b * .98), p2 = pack(r * .88, g * .88, b * .88), p3 = pack(r * .77, g * .77, b * .77), inside = L >= 0 && U >= 0 && L + D <= w && U + D <= tall, start = U * w + L;
      for (let q = 0; q < spots.length; q += 3) {
        const a = spots[q], c = spots[q + 1], v = spots[q + 2]; if (!inside && (L + a < 0 || L + a >= w || U + c < 0 || U + c >= tall)) continue;
        const p = start + c * w + a;
        if (v === 0) px[p] = p0; else if (v === 1) px[p] = p1; else if (v === 2) px[p] = p2; else if (v === 3) px[p] = p3;
        else { const e = px[p]; px[p] = e ? (((e & 0xfefefefe) >>> 1) + ((p2 & 0xfefefefe) >>> 1)) >>> 0 : (p2 & 0xffffff | 0x80000000) >>> 0; }
      }
      if (U < top) top = U; if (U + D > low) low = U + D;
      if (plan[j + 18] && inside) {
        const v = Math.sin(t * (3 + 4 * f) + h * 44); if (v < .8) continue; const a = v ** 16 * flight, l = Math.round((o.grain[0] * 1.5 + 2.5) * a * s), X0 = Math.round(x), Y0 = Math.round(y); if (l < 1 || X0 - l < 0 || Y0 - l < 0 || X0 + l >= w || Y0 + l >= tall) continue;
        for (let q = -l; q <= l; q++) { const e = a * (1 - Math.abs(q) / (l + 1)); lighten(Y0 * w + X0 + q, e); lighten((Y0 + q) * w + X0, e); }
        if (Y0 - l < top) top = Y0 - l; if (Y0 + l + 1 > low) low = Y0 + l + 1;
      }
    }
    pad.ms += (performance.now() - began - pad.ms) * .25; if (pad.ms > 11 && thin < 4) { pad.thin++; pad.ms = 9; } else if (pad.ms < 5 && thin) { pad.thin--; pad.ms = 8; }
    top = Math.max(0, Math.floor(top)); low = Math.min(tall, Math.ceil(low)); const from = Math.min(top, pad.top), to = Math.max(low, pad.low); pad.top = top; pad.low = Math.max(top, low);
    if (to > from) pad.g.putImageData(pad.image, 0, 0, 0, from, w, to - from);
    // 绒星里先垫一层底色，缝隙里不会漏出夜空。它跟着绒球一起从底下化开。
    const left = 1 - Math.max(0, (t - o.pace[2]) / (o.pace[3] + .1));
    if (whole && left > 0) {
      const g = S * .86 * (1 + .10 * beat); ctx.save(); ctx.setTransform(base[0], 0, 0, base[3], 0, 0); ctx.globalAlpha = 1; ctx.beginPath(); ctx.rect(0, 0, W, cy + S * (left < 1 ? 1.7 * left - .92 : 1.2)); ctx.clip();
      ctx.beginPath(); for (const [x, y] of STAR) ctx.lineTo(cx + x * g * cs, cy + y * g + .07 * S); ctx.fillStyle = '#f6d5ad'; ctx.fill(); ctx.restore();
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; if (low > top) ctx.drawImage(pad.c, 0, top, w, low - top, 0, top, w, low - top);
    for (let i = 0; i < extras.length; i += 6) { const [n, x, y, q, a, e] = extras.slice(i, i + 6), art = ART[n === 1 ? 'spark' : n === 2 ? 'star' : 'flake'], c = Math.cos(a), v = Math.sin(a); ctx.globalAlpha = e; ctx.setTransform(c, v, -v, c, x, y); ctx.drawImage(kit, art[0], art[1], art[2], art[3], -q / 2, -q / 2, q, q); }
    ctx.globalAlpha = 1;
  }

  /* ---------- 对外 ---------- */
  function resize(w, h, s) {
    W = w; H = h; scale = s;
    const cw = Math.max(1, Math.round(w * s)), ch = Math.max(1, Math.round(h * s));
    if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; sizeShots(); }
    base = [s, 0, 0, s]; if (gl) gl.viewport(0, 0, cw, ch);
  }
  function begin() {
    if (gl) { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.clear(gl.COLOR_BUFFER_BIT); }
    else { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height); }
  }
  function start(el, images, plain) {
    canvas = el; skin = images.bunny; kit = images.world;
    const want = { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false };
    if (!plain) gl = el.getContext('webgl2', want) || el.getContext('webgl', want);
    if (gl) try {
      if (gl.getParameter(gl.MAX_TEXTURE_SIZE) < ATLAS || !gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT).precision) throw new Error('显卡太旧');
      setup();
      el.addEventListener('webglcontextlost', e => e.preventDefault());
      el.addEventListener('webglcontextrestored', () => { used = 0; setup(); resize(W, H, scale); });
    } catch (error) {
      // 画布交给过 WebGL 就不能再改用 2D，换一张新的。
      console.warn(error); gl = null; canvas = el.cloneNode(); el.replaceWith(canvas);
    }
    if (!gl) ctx = canvas.getContext('2d');
    return !!gl;
  }
  return { start, resize, begin, flush, sprite, put, matrix, mul, mesh, bunny, shoot, trial, aura, brief, loadMagic, magic, art: ART, frames: FRAMES, hatOf, neckOf, HAT, STAR, get gl() { return !!gl; }, get era() { return era; } };
})();
