import * as THREE from 'three';

// Finding a way for a duct round the things in the room. Surfaces are point samples; a tube
// of radius R is clear while its centre line stays R away from every sample.
const CELL=.22,key=(x,y,z)=>x*4000000+y*2000+z;
export class Cloud{
 constructor(points=[]){this.points=points;this.cells=new Map();points.forEach((p,i)=>{const k=key(Math.floor(p[0]/CELL),Math.floor(p[1]/CELL),Math.floor(p[2]/CELL)),c=this.cells.get(k);c?c.push(i):this.cells.set(k,[i]);});}
 // Calls fn(dx,dy,dz,distance) for samples closer than r to (x,y,z).
 near(x,y,z,r,fn){
  const lo=v=>Math.floor((v-r)/CELL),hi=v=>Math.floor((v+r)/CELL);
  for(let a=lo(x);a<=hi(x);a++)for(let b=lo(y);b<=hi(y);b++)for(let c=lo(z);c<=hi(z);c++){const cell=this.cells.get(key(a,b,c));if(cell)for(const i of cell){const p=this.points[i],dx=x-p[0],dy=y-p[1],dz=z-p[2],d=dx*dx+dy*dy+dz*dz;if(d<r*r)fn(dx,dy,dz,Math.sqrt(d));}}
 }
 distance(x,y,z,r){let best=r;this.near(x,y,z,r,(a,b,c,d)=>{if(d<best)best=d;});return best;}
}
// Points about `gap` apart over every solid mesh below `root`, in the frame of `matrix` (world by default).
export function sampleSurface(root,gap=.035,skip=()=>false){
 const seen=new Map(),a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3(),p=new THREE.Vector3();root.updateWorldMatrix(true,true);
 root.traverse(m=>{
  if(!m.isMesh||skip(m))return;const material=Array.isArray(m.material)?m.material[0]:m.material;if(material?.depthWrite===false||material?.visible===false)return;
  const pos=m.geometry.attributes.position,ix=m.geometry.index,n=ix?ix.count:pos.count,at=(v,i)=>v.fromBufferAttribute(pos,ix?ix.getX(i):i).applyMatrix4(m.matrixWorld);
  for(let i=0;i+2<n;i+=3){
   at(a,i);at(b,i+1);at(c,i+2);const k=Math.min(120,Math.max(1,Math.ceil(Math.max(a.distanceTo(b),b.distanceTo(c),c.distanceTo(a))/gap)));
   for(let u=0;u<=k;u++)for(let v=0;u+v<=k;v++){p.copy(a).multiplyScalar((k-u-v)/k).addScaledVector(b,u/k).addScaledVector(c,v/k);const id=Math.round(p.x/gap*1.4)+','+Math.round(p.y/gap*1.4)+','+Math.round(p.z/gap*1.4);if(!seen.has(id))seen.set(id,[p.x,p.y,p.z]);}
  }
 });
 return [...seen.values()];
}
// Largest depth by which a tube of radius R along `path` cuts into the samples. The first `skip`
// metres do not count: a ball there would reach back behind the open end of the tube.
export function penetration(path,cloud,R,skip=0){
 let worst=0,run=0;for(let i=1;i<path.length;i++){const a=path[i-1],b=path[i],n=Math.max(1,Math.ceil(a.distanceTo(b)/.03));for(let k=0;k<n;k++){const t=k/n;if(run+t*a.distanceTo(b)<skip)continue;worst=Math.max(worst,R-cloud.distance(a.x+(b.x-a.x)*t,a.y+(b.y-a.y)*t,a.z+(b.z-a.z)*t,R));}run+=a.distanceTo(b);}
 return worst;
}
// Shortest clear way from `a` to `b` on a grid, or null. Low and roomy ways are preferred.
export function findRoute(a,b,R,cloud,bounds,floor,ceiling){
 const h=Math.min(.12,Math.max(.055,R*.62)),nx=Math.floor((bounds[2]-bounds[0]-2*R)/h)+1,ny=Math.floor((bounds[3]-bounds[1]-2*R)/h)+1,nz=Math.floor((ceiling-floor-2*R)/h)+1;if(nx<2||ny<2||nz<2)return null;
 const X=i=>bounds[0]+R+i*h,Y=j=>bounds[1]+R+j*h,Z=k=>floor+R+k*h,id=(i,j,k)=>(k*ny+j)*nx+i,blocked=new Uint8Array(nx*ny*nz),clear=R*1.03,wide=R+Math.max(.07,R*.8),reach=Math.ceil(wide/h);
 for(const p of cloud.points){
  const ci=Math.round((p[0]-X(0))/h),cj=Math.round((p[1]-Y(0))/h),ck=Math.round((p[2]-Z(0))/h);
  for(let k=Math.max(0,ck-reach);k<=Math.min(nz-1,ck+reach);k++)for(let j=Math.max(0,cj-reach);j<=Math.min(ny-1,cj+reach);j++)for(let i=Math.max(0,ci-reach);i<=Math.min(nx-1,ci+reach);i++){
   const d=(X(i)-p[0])**2+(Y(j)-p[1])**2+(Z(k)-p[2])**2;if(d<clear*clear)blocked[id(i,j,k)]=2;else if(d<wide*wide&&!blocked[id(i,j,k)])blocked[id(i,j,k)]=1;
  }
 }
 const cell=p=>{let best=null;const c=[Math.round((p.x-X(0))/h),Math.round((p.y-Y(0))/h),Math.round((p.z-Z(0))/h)];for(let r=0;r<=5&&!best;r++)for(let k=c[2]-r;k<=c[2]+r;k++)for(let j=c[1]-r;j<=c[1]+r;j++)for(let i=c[0]-r;i<=c[0]+r;i++){if(i<0||j<0||k<0||i>=nx||j>=ny||k>=nz||blocked[id(i,j,k)]===2)continue;const d=(X(i)-p.x)**2+(Y(j)-p.y)**2+(Z(k)-p.z)**2;if(!best||d<best.d)best={d,i,j,k};}return best&&id(best.i,best.j,best.k);};
 const s=cell(a),g=cell(b);if(s==null||g==null)return null;
 const cost=new Float32Array(nx*ny*nz).fill(Infinity),from=new Int32Array(nx*ny*nz).fill(-1),gi=g%nx,gj=Math.floor(g/nx)%ny,gk=Math.floor(g/nx/ny),heap=[[0,s]];cost[s]=0;
 const up=i=>{while(i){const p=(i-1)>>1;if(heap[p][0]<=heap[i][0])break;[heap[p],heap[i]]=[heap[i],heap[p]];i=p;}},down=()=>{let i=0;for(;;){let m=i,l=2*i+1;if(l<heap.length&&heap[l][0]<heap[m][0])m=l;if(l+1<heap.length&&heap[l+1][0]<heap[m][0])m=l+1;if(m===i)break;[heap[m],heap[i]]=[heap[i],heap[m]];i=m;}};
 while(heap.length){
  const [f,c]=heap[0],last=heap.pop();if(heap.length){heap[0]=last;down();}
  if(c===g)break;const ci=c%nx,cj=Math.floor(c/nx)%ny,ck=Math.floor(c/nx/ny);if(f>cost[c]+Math.hypot(ci-gi,cj-gj,ck-gk)+1e-3)continue;
  for(let dk=-1;dk<=1;dk++)for(let dj=-1;dj<=1;dj++)for(let di=-1;di<=1;di++){
   const i=ci+di,j=cj+dj,k=ck+dk;if(!(di||dj||dk)||i<0||j<0||k<0||i>=nx||j>=ny||k>=nz)continue;const q=id(i,j,k);if(blocked[q]===2)continue;
   const w=cost[c]+Math.hypot(di,dj,dk)*(1+k*h*.25+(blocked[q]?1.2:0));if(w<cost[q]-1e-5){cost[q]=w;from[q]=c;heap.push([w+Math.hypot(i-gi,j-gj,k-gk),q]);up(heap.length-1);}
  }
 }
 if(!Number.isFinite(cost[g]))return null;
 const way=[];for(let c=g;c>=0;c=from[c])way.push(new THREE.Vector3(X(c%nx),Y(Math.floor(c/nx)%ny),Z(Math.floor(c/nx/ny))));return way.reverse();
}
