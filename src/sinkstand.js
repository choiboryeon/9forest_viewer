import * as THREE from 'three';

// Stainless sink standing upright on an A-shaped timber stand, bowl opening to the front.
// Given: the timber is 900 mm high, measured plumb. The rest was solved from a front and a
// back photo with that as the scale: base 500 x 500, sink 540 x 900 and about 200 deep.
// Metres, Z up, front towards -Y. Stand values count from the bottom of the timber,
// which sits `foot` above the floor.
export const SINK={stand:.9,foot:.058,timber:.027,leg:.032,width:.5,depth:.495,apex:.213,
 sink:{width:.54,height:.9,corner:.042,bowl:.2,x:.018,z:.48,turn:-2.9,lip:.013},
 drain:{x:.337,y:.468,r:.092},speaker:{x:.263,y:.317,r:.02},tap:{x:.478,y:.232,r:.0175}};
const S=SINK,K=S.sink,D=S.drain,T=S.timber,W=S.width/2,LEAN=Math.atan2(S.apex,S.stand-T);
// Sink plane: x right and y up the slope from the lower left corner, z out of the face.
const frame=new THREE.Matrix4().makeTranslation(K.x,(K.z-T)*Math.tan(LEAN)-K.lip/Math.cos(LEAN),K.z)
 .multiply(new THREE.Matrix4().makeRotationX(Math.PI/2-LEAN)).multiply(new THREE.Matrix4().makeRotationZ(K.turn*Math.PI/180))
 .multiply(new THREE.Matrix4().makeTranslation(-K.width/2,-K.height/2,0));
const roundRect=(o,n=10)=>{const r=K.corner-o,pts=[];for(const [cx,cy,a] of [[K.width-K.corner,K.corner,-90],[K.width-K.corner,K.height-K.corner,0],[K.corner,K.height-K.corner,90],[K.corner,K.corner,180]])for(let i=0;i<=n;i++){const t=(a+90*i/n)*Math.PI/180;pts.push([cx+r*Math.cos(t),cy+r*Math.sin(t)]);}return pts;};
const solid=[
 ...[-W,W].flatMap(x=>[0,S.depth].flatMap(y=>[[x,y,-S.foot],[x,y,0],[x,y,T]])),...[-W,W].flatMap(x=>[[x,S.apex,S.stand],[x,S.apex+2*S.leg,S.stand]]),
 ...roundRect(0,4).flatMap(([x,y])=>[0,-K.lip].map(z=>new THREE.Vector3(x,y,z).applyMatrix4(frame).toArray())),
];
const lo=[0,1,2].map(i=>Math.min(...solid.map(p=>p[i]))),hi=[0,1,2].map(i=>Math.max(...solid.map(p=>p[i]))),mid=lo.map((v,i)=>(v+hi[i])/2);
export const SINK_SIZE={width:hi[0]-lo[0],depth:hi[1]-lo[1],height:hi[2]-lo[2]};
export const SINK_HULL=solid.map(p=>p.map((v,i)=>v-mid[i]));
// Drain hole, 160 mm across: centre behind the bowl and the way out of it, in the model's own frame.
export const SINK_HOLE={at:new THREE.Vector3(D.x,D.y,-K.bowl-.021).applyMatrix4(frame).add(new THREE.Vector3(-mid[0],-mid[1],S.foot)),dir:new THREE.Vector3(0,0,-1).transformDirection(frame),
 // The hole goes right through: a duct can also come out of the bowl.
 front:new THREE.Vector3(D.x,D.y,-K.bowl-.008).applyMatrix4(frame).add(new THREE.Vector3(-mid[0],-mid[1],S.foot)),depth:K.bowl};
// Bowl opening traced from the straightened front photo, anticlockwise, millimetres.
const OPENING=[[130,45],[230,43],[330,45],[375,60],[405,90],[416,130],[419,220],[428,265],[450,300],[475,335],[492,380],[500,440],[499,490],[485,545],[460,595],[437,633],[424,675],[422,720],[421,780],[410,815],[385,840],[345,852],[240,854],[150,852],[100,838],[65,808],[52,765],[47,690],[44,400],[43,130],[55,90],[85,58]];

export function buildSinkStand(){
 const root=new THREE.Group(),body=new THREE.Group(),sink=new THREE.Group();body.position.set(-mid[0],-mid[1],S.foot);root.add(body);sink.applyMatrix4(frame);body.add(sink);
 const std=(color,roughness,metalness=0,extra={})=>new THREE.MeshStandardMaterial({color,roughness,metalness,...extra}),two={side:THREE.DoubleSide};
 const steel=std('#c3c0b8',.4,.6,two),rimSteel=std('#cbc9c3',.33,.65,two),wood=std('#b08d62',.7),dark=std('#8f6a45',.72),metal=std('#b9bdc0',.35,.6),black=std('#1c1c1d',.6);
 const put=(g,m,name,parent=body)=>{const k=new THREE.Mesh(g,m);k.name=name;k.castShadow=k.receiveShadow=true;parent.add(k);return k;};
 // Skin through closed rings of [x,y,z] points.
 const loft=(rings,m,name)=>{const n=rings[0].length,ix=[];for(let i=1;i<rings.length;i++)for(let j=0;j<n;j++){const a=(i-1)*n+j,b=(i-1)*n+(j+1)%n,c=a+n,d=b+n;ix.push(a,b,c,b,d,c);}
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(rings.flat(2),3));g.setIndex(ix);g.computeVertexNormals();return put(g,m,name,sink);};
 // Rolled outer edge, then the sunk deck with its two openings.
 loft([[0,-K.lip],[0,-.003],[.0025,0],[.012,0],[.018,-.001],[.022,-.006]].map(([o,z])=>roundRect(o).map(([x,y])=>[x,y,z])),rimSteel,'sink_rim');
 const N=260,curve=new THREE.CatmullRomCurve3(OPENING.map(([x,y])=>new THREE.Vector3(x/1000,y/1000,0)),true,'centripetal'),line=curve.getSpacedPoints(N).slice(0,N).map(p=>[p.x,p.y]);
 const normal=line.map((_,i)=>{const a=line[(i+N-2)%N],b=line[(i+2)%N],l=Math.hypot(b[0]-a[0],b[1]-a[1]);return [-(b[1]-a[1])/l,(b[0]-a[0])/l];}); // points into the bowl
 const inset=(o,z)=>line.map(([x,y],i)=>[x+normal[i][0]*o,y+normal[i][1]*o,z]);
 const deck=new THREE.Shape(roundRect(.022).map(p=>new THREE.Vector2(...p)));deck.holes.push(new THREE.Path(line.map(p=>new THREE.Vector2(...p))),new THREE.Path().absarc(S.tap.x,S.tap.y,S.tap.r,0,Math.PI*2,true));
 put(new THREE.ShapeGeometry(deck,32).translate(0,0,-.006),rimSteel,'sink_deck',sink);
 // Bowl: rounded lip, drafted wall, fillet, then a floor that dips to the drain. One dent.
 const B=K.bowl,dent=(x,y)=>.02*Math.exp(-((x-.395)**2+(y-.555)**2)/(2*.026**2)),wall=[[0,-.006],[.002,-.0075],[.0035,-.011]];
 for(const k of [.2,.4,.6,.8,1])wall.push([.0035+.0115*k,-.011-(B-.039)*k]);
 for(const a of [18,36,54,72,90])wall.push([.015+.028*(1-Math.cos(a*Math.PI/180)),-(B-.028)-.028*Math.sin(a*Math.PI/180)]);
 const rings=wall.map(([o,z])=>inset(o,z)),edge=rings.at(-1);
 for(let k=1;k<=14;k++)rings.push(edge.map(([x,y])=>{const a=Math.atan2(y-D.y,x-D.x),t=k/14,px=x+(D.x+D.r*Math.cos(a)-x)*t,py=y+(D.y+D.r*Math.sin(a)-y)*t;return [px,py,-B-.012*t+dent(px,py)*Math.min(1,4*t)*Math.min(1,4*(1-t))];}));
 loft(rings,steel,'sink_bowl');
 const circle=(r,z)=>Array.from({length:72},(_,i)=>[D.x+r*Math.cos(i*Math.PI/36),D.y+r*Math.sin(i*Math.PI/36),z]);
 loft([circle(D.r+.001,-B-.0115),circle(D.r-.002,-B-.017),circle(D.r-.011,-B-.018),circle(D.r-.012,-B-.021)],rimSteel,'sink_drain');
 // Embossed lines around the two flat panels beside the bowl.
 for(const l of [[[517,574],[482,600],[452,642],[438,700],[437,800],[437,850],[428,872]],[[517,328],[482,311],[446,276],[434,232],[433,130],[433,28]]])
  put(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(l.map(([x,y])=>new THREE.Vector3(x/1000,y/1000,-.006))),40,.0016,8),rimSteel,'sink_emboss',sink);
 put(new THREE.TorusGeometry(S.tap.r+.003,.0022,8,40).translate(S.tap.x,S.tap.y,-.006),rimSteel,'sink_tap_hole',sink);
 put(new THREE.TorusGeometry(.0085,.0014,8,28).translate(.48,.842,-.006),rimSteel,'sink_mark',sink);
 // Small speaker driver fixed to the back of the bowl.
 const back=-B-.011;for(const [r,h,z,m] of [[S.speaker.r,.007,.0035,metal],[S.speaker.r*.8,.014,.014,black],[S.speaker.r*.86,.004,.022,metal]])put(new THREE.CylinderGeometry(r,r,h,32).rotateX(Math.PI/2).translate(S.speaker.x,S.speaker.y,back-z),m,'speaker',sink);
 // Stand: square base, two A-frames and a rail between their tops.
 const box=(x0,x1,y0,y1,z0,z1,m,name)=>put(new THREE.BoxGeometry(x1-x0,y1-y0,z1-z0).translate((x0+x1)/2,(y0+y1)/2,(z0+z1)/2),m,name);
 const L=S.leg,H=S.stand,A=S.apex;
 for(const s of [-1,1]){
  const x0=s<0?-W:W-T,x1=x0+T;box(x0,x1,0,S.depth,0,T,dark,'stand_base');
  for(const [y0,y1] of [[0,A],[S.depth-L,A+L]]){
   const g=new THREE.BoxGeometry(T,L,1),p=g.attributes.position;for(let i=0;i<p.count;i++){const top=p.getZ(i)>0;p.setXYZ(i,p.getX(i)+(x0+x1)/2,p.getY(i)+(top?y1:y0)+L/2,top?H:T);}
   g.computeVertexNormals();put(g,wood,'stand_leg');
  }
  for(const y of [T/2+.004,S.depth-T/2-.004]){
   const x=(x0+x1)/2;put(new THREE.CylinderGeometry(.013,.016,.011,24).rotateX(Math.PI/2).translate(x,y,-S.foot+.0055),metal,'stand_foot');
   put(new THREE.CylinderGeometry(.0042,.0042,S.foot-.01,12).rotateX(Math.PI/2).translate(x,y,-S.foot/2+.005),metal,'stand_foot_rod');
  }
 }
 box(-W+T,W-T,0,T,0,T,wood,'stand_base');box(-W+T,W-T,S.depth-T,S.depth,0,T,wood,'stand_base');box(-W+T,W-T,A+.006,A+.006+T,H-T,H,wood,'stand_top');
 return root;
}
