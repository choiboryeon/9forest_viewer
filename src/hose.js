import * as THREE from 'three';
import {Cloud,findRoute,penetration} from './hose-route.js';
import {SINK_HOLE} from './sinkstand.js';
import {FOLD_HOLE} from './fold.js';
import {VENT_HOLE} from './ventpipe.js';

// Corrugated flexible ducts. One end is clamped to the hole of its host piece; the other,
// the open mouth, is the item that is placed. The tube between them is a chain that sags
// under its weight, resists bending and lies on the floor. Metres, Z up; the mouth faces -Y.
export const HOLES={SINK:SINK_HOLE,FOLD:FOLD_HOLE,VENT:VENT_HOLE};
export const isHose=o=>o?.model==='hose';
const V=(...a)=>new THREE.Vector3(...a);
const AXES=['x','y','z'];
const smoothStart=(a,da,b,db,k,n)=>Array.from({length:n},(_,i)=>{const t=i/(n-1),t2=t*t,t3=t2*t;return V().addScaledVector(a,2*t3-3*t2+1).addScaledVector(da,(t3-2*t2+t)*k).addScaledVector(b,3*t2-2*t3).addScaledVector(db,(t3-t2)*k);});
const lengthOf=p=>p.reduce((s,q,i)=>i?s+q.distanceTo(p[i-1]):0,0);
function resample(p,n){const total=lengthOf(p),out=[];let i=1,done=0;for(let k=0;k<n;k++){const want=total*k/(n-1);while(i<p.length-1&&done+p[i].distanceTo(p[i-1])<want){done+=p[i].distanceTo(p[i-1]);i++;}const l=p[i].distanceTo(p[i-1])||1;out.push(p[i-1].clone().lerp(p[i],Math.min(1,(want-done)/l)));}return out;}

// Centre line from `a` (leaving along `da`) to `b` (leaving along `db`). `ground(x,y)` is the
// lowest height for the tube's underside, `bounds` the room [x0,y0,x1,y1]. With `way`, a clear
// polyline from a to b, the tube starts on it and is kept off the samples in `cloud`.
export function hosePath(a,da,b,db,radius,ground=()=>0,bounds=null,way=null,cloud=null,ease=1){
 const push=p=>{let deep=0,x=0,y=0,z=0;cloud.near(p.x,p.y,p.z,radius*1.01,(dx,dy,dz,d)=>{const k=radius*1.01-d;if(k>deep&&d>1e-6){deep=k;x=dx/d;y=dy/d;z=dz/d;}});if(deep){p.x+=x*deep;p.y+=y*deep;p.z+=z*deep;}};
 const inside=p=>{p.z=Math.max(p.z,ground(p.x,p.y)+radius);if(bounds){p.x=Math.min(bounds[2]-radius,Math.max(bounds[0]+radius,p.x));p.y=Math.min(bounds[3]-radius,Math.max(bounds[1]+radius,p.y));}return p;},keep=cloud?p=>{push(p);return inside(p);}:inside;
 const N=way?Math.round(Math.min(110,Math.max(49,lengthOf(way)/(radius*.4)))):49;
 const h=way?resample(way,N):smoothStart(a,da,b,db,Math.max(a.distanceTo(b)*1.15,radius*5),N).map(keep);
 const step=lengthOf(h)*(way?1:1.03)/(N-1),stiff=Math.min(12,Math.max(2,Math.round(radius*1.6/step))),fixed=Math.max(1,Math.min(6,Math.round(radius*.4/step))),d=V();
 const pin=()=>{for(let i=0;i<=fixed;i++){h[i].copy(a).addScaledVector(da,i*step);h[N-1-i].copy(b).addScaledVector(db,-i*step);}};
 for(let n=0;n<240*Math.sqrt(ease);n++){
  for(let i=fixed+1;i<N-1-fixed;i++)h[i].z-=.0012;
  // Bending: a stretch about as long as the tube is wide stays close to straight.
  for(let i=1;i<N-1;i++){const s=Math.min(stiff,i,N-1-i);d.addVectors(h[i-s],h[i+s]).multiplyScalar(.5).sub(h[i]);h[i].addScaledVector(d,.22);}
  for(let r=0;r<3;r++){pin();for(let i=1;i<N;i++){d.subVectors(h[i],h[i-1]);const l=d.length()||1e-6;d.multiplyScalar((l-step)/l/2);h[i-1].add(d);h[i].sub(d);}}
  for(const p of h)keep(p);pin();
 }
 // Fairing keeps the direction at both ends, so the tube leaves its hole without a crease.
 const passes=Math.min(cloud?1200:2500,Math.max(80,Math.round((radius*1.25/step)**4)))*ease;
 for(let n=0;n<passes;n++)for(let i=Math.max(2,fixed+1);i<N-Math.max(2,fixed+1);i++){
  const p=h[i],A=h[i-2],B=h[i-1],C=h[i+1],E=h[i+2];for(const k of AXES)p[k]+=.8*((4*(B[k]+C[k])-A[k]-E[k])/6-p[k]);if(cloud&&ease===1&&n%4&&n<passes-12)inside(p);else keep(p);
 }
 return h;
}
// The plain hanging tube if nothing is in its way, else one led round the things in the room.
// `holes` are the ways out of the host's hole, the preferred one first.
export function routeHose(holes,b,db,R,points,{ground,bounds,floor=0,ceiling=2.6}={}){
 let best=null;
 for(const {at:a,dir:da} of holes){
  // The rim that the tube is clamped to does not count as an obstacle.
  const all=points.filter(p=>{const x=p[0]-a.x,y=p[1]-a.y,z=p[2]-a.z,s=x*da.x+y*da.y+z*da.z;return !(s>-.12&&s<.05&&x*x+y*y+z*z-s*s<(R*1.25)**2);}),cloud=new Cloud(all);
  const plain=hosePath(a,da,b,db,R,ground,bounds),hit=penetration(plain,cloud,R,R*.5);if(hit<.008)return {path:plain,start:a,dir:da,hit};
  if(!best||hit<best.hit)best={path:plain,start:a,dir:da,hit};
  const lead=(p,d,most)=>{for(let t=R*1.3;t<most;t+=.03){const q=p.clone().addScaledVector(d,t);if(cloud.distance(q.x,q.y,q.z,R*1.1)>=R*1.05)return q;}return p.clone().addScaledVector(d,R*1.3);};
  const s=lead(a,da,.6),g=lead(b,db.clone().negate(),.5),found=findRoute(s,g,R,cloud,bounds,floor,ceiling);if(!found)continue;
  // Pull the string tight, then let the tube settle on it.
  const raw=[s,...found,g],tight=[raw[0]];for(let i=0;i<raw.length-1;){let j=raw.length-1;while(j>i+1&&penetration([raw[i],raw[j]],cloud,R*1.45)>0)j--;tight.push(raw[j]);i=j;}
  const way=[a,...tight,b],guide=resample(way,60),local=new Cloud(all.filter(p=>guide.some(q=>(q.x-p[0])**2+(q.y-p[1])**2+(q.z-p[2])**2<(R+.3)**2)));
  // Settling can drag a wide tube across a thin sheet; then keep closer to the clear way.
  for(const ease of [1,.3,.08,.02]){const path=hosePath(a,da,b,db,R,ground,bounds,way,local,ease),deep=penetration(path,cloud,R,R*.5);if(deep<best.hit)best={path,start:a,dir:da,hit:deep,ease};if(deep<.02)break;}
  if(best.hit<.02)break;
 }
 return best;
}
// Skin round the centre line with one ridge per `pitch`.
export function hoseGeometry(path,radius,ridge,pitch,segments=30){
 const curve=new THREE.CatmullRomCurve3(path,false,'centripetal');curve.arcLengthDivisions=400;
 const length=curve.getLength(),n=Math.max(8,Math.round(length/pitch)*4),pos=[],ix=[],t=V(),old=V(),u=V(),w=V(),p=V();
 for(let i=0;i<=n;i++){
  curve.getPointAt(i/n,p);curve.getTangentAt(i/n,t);
  if(!i)u.set(1,0,0).addScaledVector(t,-t.x);
  if(!i&&u.lengthSq()<.01)u.set(0,1,0).addScaledVector(t,-t.y);
  u.addScaledVector(t,-u.dot(t)).normalize();w.crossVectors(t,u);old.copy(t);
  const r=radius+ridge*[0,.55,1,.55][i%4];
  for(let j=0;j<segments;j++){const a=j/segments*Math.PI*2,c=Math.cos(a)*r,s=Math.sin(a)*r;pos.push(p.x+u.x*c+w.x*s,p.y+u.y*c+w.y*s,p.z+u.z*c+w.z*s);}
  if(i)for(let j=0;j<segments;j++){const A=(i-1)*segments+j,B=(i-1)*segments+(j+1)%segments;ix.push(A,B,A+segments,B,B+segments,A+segments);}
 }
 const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setIndex(ix);g.computeVertexNormals();return {geometry:g,length};
}
const foil=()=>new THREE.MeshStandardMaterial({color:'#d5d8da',metalness:.85,roughness:.3,side:THREE.DoubleSide});
const steel=()=>new THREE.MeshStandardMaterial({color:'#aeb3b6',metalness:.7,roughness:.35,side:THREE.DoubleSide});
// The placed item: the band round the mouth, in a box 2R x cuff x 2R with its base at zero.
export function buildHoseEnd(def){
 const root=new THREE.Group(),R=def.dimensions_m.width/2,m=new THREE.Mesh(new THREE.CylinderGeometry(R,R,.018,48,1,true),steel());
 m.position.set(0,-def.dimensions_m.depth/2+.02,R);m.name='hose_band';m.castShadow=m.receiveShadow=true;root.add(m);return root;
}
// Tube in room coordinates. `holes` are the ways out {at,dir} of the host's hole, or null when its
// piece is absent; `points` are samples of the surfaces to stay clear of.
export function buildHose(def,holes,mouth,out,{ground,bounds,floor=0,ceiling,wall=null,points=[]}={}){
 const {radius,ridge,pitch}=def.hose,R=radius+ridge,root=new THREE.Group();
 if(!holes){ // No piece to join: a loose length, trailing over the floor.
  const flat=V(out.x,out.y,0);if(flat.lengthSq()<.05)flat.set(...(wall?[-wall[0],-wall[1],0]:[0,-1,0])).negate();flat.normalize();
  const side=V(-flat.y,flat.x,0);const dir=flat.clone().addScaledVector(side,.7).normalize(),at=mouth.clone().addScaledVector(flat,-Math.max(1.3,R*5)).addScaledVector(side,-R*2.2);at.z=floor+R+.006;if(bounds){at.x=Math.min(bounds[2]-R,Math.max(bounds[0]+R,at.x));at.y=Math.min(bounds[3]-R,Math.max(bounds[1]+R,at.y));}holes=[{at,dir}];root.userData.loose=true;
 }
 const {path,start:a,dir:da,hit}=routeHose(holes,mouth,out,R,points,{ground,bounds,floor,ceiling});root.userData.hit=hit;
 const {geometry,length}=hoseGeometry(path,radius,ridge,pitch),tube=new THREE.Mesh(geometry,foil());
 tube.name='hose_tube';tube.castShadow=tube.receiveShadow=true;root.add(tube);
 if(!root.userData.loose){const band=new THREE.Mesh(new THREE.CylinderGeometry(R+.0015,R+.0015,.016,48,1,true),steel());band.quaternion.setFromUnitVectors(V(0,1,0),da);band.position.copy(a).addScaledVector(da,.02);band.name='hose_clamp';band.castShadow=true;root.add(band);}
 if(wall){ // Strap plate where the end is fixed to a wall.
  const plate=new THREE.Mesh(new THREE.BoxGeometry(R*1.5,.004,.03),steel());plate.position.copy(mouth).addScaledVector(out,-.05).addScaledVector(V(...wall,0),R+.001);plate.rotation.z=Math.atan2(wall[1],wall[0])-Math.PI/2;plate.name='hose_strap';root.add(plate);
 }
 root.userData.length=length;return root;
}
