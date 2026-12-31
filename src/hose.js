import * as THREE from 'three';
import {SINK_HOLE} from './sinkstand.js';
import {FOLD_HOLE} from './fold.js';
import {VENT_HOLE} from './ventpipe.js';

// Corrugated flexible ducts. One end is clamped to the hole of its host piece; the other,
// the open mouth, is the item that is placed. The tube between them is a chain that sags
// under its weight, resists bending and lies on the floor. Metres, Z up; the mouth faces -Y.
export const HOLES={SINK:SINK_HOLE,FOLD:FOLD_HOLE,VENT:VENT_HOLE};
export const isHose=o=>o?.model==='hose';
const V=(...a)=>new THREE.Vector3(...a);
const NODES=49;

// Centre line from `a` (leaving along `da`) to `b` (leaving along `db`). `ground(x,y)` is the
// lowest height for the tube's underside, `bounds` the room [x0,y0,x1,y1].
export function hosePath(a,da,b,db,radius,ground=()=>0,bounds=null){
 const far=a.distanceTo(b),k=Math.max(far*1.15,radius*5),h=[],keep=p=>{p.z=Math.max(p.z,ground(p.x,p.y)+radius);if(bounds){p.x=Math.min(bounds[2]-radius,Math.max(bounds[0]+radius,p.x));p.y=Math.min(bounds[3]-radius,Math.max(bounds[1]+radius,p.y));}return p;};
 for(let i=0;i<NODES;i++){const t=i/(NODES-1),t2=t*t,t3=t2*t;h.push(keep(V().addScaledVector(a,2*t3-3*t2+1).addScaledVector(da,(t3-2*t2+t)*k).addScaledVector(b,3*t2-2*t3).addScaledVector(db,(t3-t2)*k)));}
 let length=0;for(let i=1;i<NODES;i++)length+=h[i].distanceTo(h[i-1]);
 const step=length*1.03/(NODES-1),stiff=Math.min(12,Math.max(2,Math.round(radius*1.6/step))),fixed=Math.max(1,Math.min(6,Math.round(radius*.4/step))),d=V();
 const pin=()=>{for(let i=0;i<=fixed;i++){h[i].copy(a).addScaledVector(da,i*step);h[NODES-1-i].copy(b).addScaledVector(db,-i*step);}};
 for(let n=0;n<240;n++){
  for(let i=fixed+1;i<NODES-1-fixed;i++)h[i].z-=.0012;
  // Bending: a stretch about as long as the tube is wide stays close to straight.
  for(let i=1;i<NODES-1;i++){const s=Math.min(stiff,i,NODES-1-i);d.addVectors(h[i-s],h[i+s]).multiplyScalar(.5).sub(h[i]);h[i].addScaledVector(d,.22);}
  for(let r=0;r<3;r++){pin();for(let i=1;i<NODES;i++){d.subVectors(h[i],h[i-1]);const l=d.length()||1e-6;d.multiplyScalar((l-step)/l/2);h[i-1].add(d);h[i].sub(d);}}
  for(const p of h)keep(p);pin();
 }
 // Even out kinks a real tube of this width could not make.
 // Fairing keeps the direction at both ends, so the tube leaves its hole without a crease.
 const passes=Math.min(2500,Math.max(80,Math.round((radius*1.25/step)**4)));
 for(let n=0;n<passes;n++)for(let i=Math.max(2,fixed+1);i<NODES-Math.max(2,fixed+1);i++){
  const p=h[i],A=h[i-2],B=h[i-1],C=h[i+1],E=h[i+2];for(const k of ['x','y','z'])p[k]+=.8*((4*(B[k]+C[k])-A[k]-E[k])/6-p[k]);keep(p);
 }
 return h;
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
// Tube in room coordinates. `host` is the hole {at,dir} in the room, or null when its piece is absent.
export function buildHose(def,host,mouth,out,{ground,bounds,floor=0,wall=null}={}){
 const {radius,ridge,pitch}=def.hose,R=radius+ridge,root=new THREE.Group();
 let a,da;
 if(host){a=host.at;da=host.dir;}
 else{ // No piece to join: a loose length, trailing over the floor.
  const flat=V(out.x,out.y,0);if(flat.lengthSq()<.05)flat.set(...(wall?[-wall[0],-wall[1],0]:[0,-1,0])).negate();flat.normalize();
  const side=V(-flat.y,flat.x,0);da=flat.clone().addScaledVector(side,.7).normalize();a=mouth.clone().addScaledVector(flat,-Math.max(1.3,R*5)).addScaledVector(side,-R*2.2);a.z=floor+R+.006;
 }
 const {geometry,length}=hoseGeometry(hosePath(a,da,mouth,out,R,ground,bounds),radius,ridge,pitch),tube=new THREE.Mesh(geometry,foil());
 tube.name='hose_tube';tube.castShadow=tube.receiveShadow=true;root.add(tube);
 if(host){const band=new THREE.Mesh(new THREE.CylinderGeometry(R+.0015,R+.0015,.016,48,1,true),steel());band.quaternion.setFromUnitVectors(V(0,1,0),da);band.position.copy(a).addScaledVector(da,.02);band.name='hose_clamp';band.castShadow=true;root.add(band);}
 if(wall){ // Strap plate where the end is fixed to a wall.
  const plate=new THREE.Mesh(new THREE.BoxGeometry(R*1.5,.004,.03),steel());plate.position.copy(mouth).addScaledVector(out,-.05).addScaledVector(V(...wall,0),R+.001);plate.rotation.z=Math.atan2(wall[1],wall[0])-Math.PI/2;plate.name='hose_strap';root.add(plate);
 }
 root.userData.length=length;return root;
}
