import * as THREE from 'three';
import {ConvexHull} from 'three/addons/math/ConvexHull.js';

// Timber legs that lift an object off the floor. Where they go follows the face the object
// rests on: one leg under each corner of a flat face (three for a triangle, four for a
// rectangle or a disc). Thin edges and round undersides get a small H-frame on four legs.
// Plan coordinates are the object's own: tilted, but not yet turned about Z.
const cross=(o,a,b)=>(a[0]-o[0])*(b[1]-o[1])-(a[1]-o[1])*(b[0]-o[0]);
export function hull2(points){
 const p=[...points].sort((a,b)=>a[0]-b[0]||a[1]-b[1]),half=list=>{const h=[];for(const q of list){while(h.length>1&&cross(h.at(-2),h.at(-1),q)<=1e-9)h.pop();h.push(q);}h.pop();return h;};
 return p.length<3?p:[...half(p),...half([...p].reverse())];
}
const area=p=>p.reduce((s,a,i)=>{const b=p[(i+1)%p.length];return s+a[0]*b[1]-b[0]*a[1];},0)/2;
const length=(a,b)=>Math.hypot(b[0]-a[0],b[1]-a[1]);
function centroid(p){
 const A=area(p);if(p.length<3||A<1e-7)return [0,1].map(i=>(Math.min(...p.map(q=>q[i]))+Math.max(...p.map(q=>q[i])))/2);
 let x=0,y=0;p.forEach((a,i)=>{const b=p[(i+1)%p.length],k=a[0]*b[1]-b[0]*a[1];x+=(a[0]+b[0])*k;y+=(a[1]+b[1])*k;});return [x/(6*A),y/(6*A)];
}
// The face of the convex hull straight below the middle of the object: z = z0 + sx x + sy y.
function restingFace(points){
 const low=new Map();for(const p of points){const k=Math.round(p.x/.004)+','+Math.round(p.y/.004),q=low.get(k);if(!q||p.z<q.z)low.set(k,p);}
 const list=[...low.values()],c=centroid(hull2(list.map(p=>[p.x,p.y]))),top=Math.max(...points.map(p=>p.z)),apex=new THREE.Vector3(c[0],c[1],top+1);
 let best=null;
 for(const f of new ConvexHull().setFromPoints([...list,apex]).faces){
  const n=f.normal;if(n.z>-.5)continue;
  const z=f.midpoint.z-(n.x*(c[0]-f.midpoint.x)+n.y*(c[1]-f.midpoint.y))/n.z;
  if(!best||z>best.z)best={z,sx:-n.x/n.z,sy:-n.y/n.z};
 }
 if(!best)best={z:Math.min(...list.map(p=>p.z)),sx:0,sy:0};
 const at=(x,y)=>best.z+best.sx*(x-c[0])+best.sy*(y-c[1]);
 return {at,corners:hull2(list.filter(p=>p.z-at(p.x,p.y)<.004).map(p=>[p.x,p.y])),centre:c};
}
function simplify(p){
 p=[...p];const total=area(p);
 while(p.length>3){
  const loss=p.map((q,i)=>Math.abs(cross(p.at(i-1),q,p[(i+1)%p.length]))/2),i=loss.indexOf(Math.min(...loss));
  if(p.length<=4&&loss[i]>total*.04)break;p.splice(i,1);
 }
 return p;
}
// Direction and size of the narrowest box around the outline.
function narrowest(p,centre){
 let best=null;const dirs=p.length>1?p.map((a,i)=>{const b=p[(i+1)%p.length],l=length(a,b);return l>1e-6?[(b[0]-a[0])/l,(b[1]-a[1])/l]:null;}).filter(Boolean):[];
 for(const u of dirs.length?dirs:[[1,0]]){
  const s=p.map(q=>q[0]*u[0]+q[1]*u[1]),t=p.map(q=>-q[0]*u[1]+q[1]*u[0]),r=[Math.min(...s),Math.max(...s),Math.min(...t),Math.max(...t)],L=r[1]-r[0],W=r[3]-r[2];
  if(!best||Math.min(L,W)<best.width-1e-6){const m=[(r[0]+r[1])/2,(r[2]+r[3])/2],mid=p.length?[m[0]*u[0]-m[1]*u[1],m[0]*u[1]+m[1]*u[0]]:centre;best={u:L>=W?u:[-u[1],u[0]],length:Math.max(L,W),width:Math.min(L,W),mid};}
 }
 return best;
}
// `feet`, when the piece has its own: with all of them on the resting face, each gets a leg.
export function planLegs(points,feet=[]){
 const {at,corners,centre}=restingFace(points),base=narrowest(corners,centre),timber=Math.max(.028,Math.min(.045,base.width*.12));
 if(feet.length>2&&feet.every(f=>Math.abs(f.z-at(f.x,f.y))<.004))return {at,legs:feet.map(f=>[f.x,f.y]),rails:[],timber,angle:Math.atan2(base.u[1],base.u[0])};
 let box=base,uneven=false;
 if(box.width>=.14){
  const perimeter=corners.reduce((s,a,i)=>s+length(a,corners[(i+1)%corners.length]),0),round=corners.length>6&&4*Math.PI*area(corners)/perimeter**2>.93;
  let legs;
  if(round){const r=box.width/2-timber*.75,k=Math.SQRT1_2*r;legs=[[1,1],[-1,1],[-1,-1],[1,-1]].map(([a,b])=>[box.mid[0]+a*k,box.mid[1]+b*k]);}
  else{
   // Coils and moulded undersides have no clear corners, or two of them close together: use the frame.
   const p=simplify(corners);uneven=area(p)<area(corners)*.82||p.some((q,i)=>length(q,p[(i+1)%p.length])<box.width*.7);legs=p.map((q,i)=>{const o=[p.at(i-1),p[(i+1)%p.length]];return [0,1].map(j=>q[j]+o.reduce((s,n)=>s+(n[j]-q[j])/length(q,n),0)*timber/2);});}
  if(!uneven)return {at,legs,rails:[],timber,angle:round?0:Math.atan2(box.u[1],box.u[0])};
 }
 // An uneven underside takes its frame from the whole outline, a little inside it.
 if(uneven){box=narrowest(hull2(points.map(p=>[p.x,p.y])),centre);box.length*=.75;box.width*=.75;}
 const [ux,uy]=box.u,angle=Math.atan2(uy,ux);
 // On a round underside the facet's own slope means nothing: carry it level at its lowest point.
 const L=Math.max(box.length,.24)/2-timber/2,W=Math.max(.14,box.width/2-timber/2),P=(a,b)=>[box.mid[0]+a*ux-b*uy,box.mid[1]+a*uy+b*ux];
 const low=Math.min(...points.map(p=>p.z)),rise=Math.abs(at(ux,uy)-at(0,0)),level=uneven||box.length<.1||rise<.1;
 return {at:(x,y)=>{if(level)return low;const a=(x-box.mid[0])*ux+(y-box.mid[1])*uy;return at(box.mid[0]+a*ux,box.mid[1]+a*uy);},angle,timber,
  legs:[P(L,W),P(-L,W),P(-L,-W),P(L,-W)],rails:[[P(-L,0),2*L-timber,timber,0],...[-L,L].map(a=>[P(a,0),timber,2*W+timber,1])].map(([c,l,w,i])=>i?{c,l,w}:{c:box.mid,l,w})};
}
// Half extents of the legs in plan once the object is turned by `rotation` degrees.
export function legExtent(plan,rotation){
 const r=rotation*Math.PI/180,c=Math.cos(r),s=Math.sin(r),m=plan.timber*.71;
 return {hx:Math.max(...plan.legs.map(([x,y])=>Math.abs(x*c-y*s)))+m,hy:Math.max(...plan.legs.map(([x,y])=>Math.abs(x*s+y*c)))+m};
}
// `lift` is how far the object's own zero stands above the floor.
export function buildLegs(plan,lift,rotation){
 const root=new THREE.Group(),wood=new THREE.MeshStandardMaterial({color:'#d2b081',roughness:.78}),c=Math.cos(plan.angle),s=Math.sin(plan.angle),t=plan.timber;
 // A square timber whose top is cut to the slope of the face it carries.
 const timber=(at,l,w,under,name)=>{
  const g=new THREE.BoxGeometry(l,w,1),p=g.attributes.position;
  for(let i=0;i<p.count;i++){const x=at[0]+p.getX(i)*c-p.getY(i)*s,y=at[1]+p.getX(i)*s+p.getY(i)*c,top=lift+plan.at(x,y)-(under==='rail'||!plan.rails.length?0:t);p.setXYZ(i,x,y,p.getZ(i)>0?top:under==='rail'?top-t:.002);}
  g.computeVertexNormals();const m=new THREE.Mesh(g,wood);m.name=name;m.castShadow=m.receiveShadow=true;root.add(m);
 };
 for(const q of plan.legs)timber(q,t,t,'leg','timber_leg');
 for(const r of plan.rails)timber(r.c,r.l,r.w,'rail','timber_rail');
 root.rotation.z=rotation*Math.PI/180;return root;
}
