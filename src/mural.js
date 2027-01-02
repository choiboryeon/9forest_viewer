import * as THREE from 'three';

// Drawing made straight on a wall. It always lies on one of the room's four walls: at rotation 0
// it faces -Y (wall A) and its +X is the viewer's right. Metres, base at z=0.
export const SIDES={A:{rotation:0,u:[1,0],n:[0,-1]},B:{rotation:270,u:[0,-1],n:[-1,0]},C:{rotation:180,u:[-1,0],n:[0,1]},D:{rotation:90,u:[0,1],n:[1,0]}};
const INK=.001; // off the wall, behind a canvas hung there
export const isMural=o=>o?.model==='mural';
export const sideOf=item=>Object.keys(SIDES).find(k=>SIDES[k].rotation===item.rotation)||'B';

// Nearest wall to (x,y), with the whole width kept on it.
export function muralSpot(x,y,W,D,width){
 const far={A:D-y,B:W-x,C:y,D:x},side=Object.keys(far).sort((a,b)=>far[a]-far[b])[0],along=side==='A'||side==='C',L=along?W:D,half=Math.min(width,L)/2,c=Math.min(L-half,Math.max(half,along?x:y));
 return {side,rotation:SIDES[side].rotation,x:along?c:side==='B'?W:0,y:along?side==='A'?D:0:c};
}
// Where a ray from inside the room meets a wall, or null.
export function wallPoint(origin,dir,W,D,H){
 let best=null;
 for(const [side,{n}] of Object.entries(SIDES)){
  const d=dir.x*n[0]+dir.y*n[1];if(d>=-1e-6)continue;const px=side==='B'?W:0,py=side==='A'?D:0,t=((px-origin.x)*n[0]+(py-origin.y)*n[1])/d;if(t<=0)continue;
  const p=origin.clone().addScaledVector(dir,t);if(p.x<-.01||p.x>W+.01||p.y<-.01||p.y>D+.01||p.z<0||p.z>H)continue;if(!best||t<best.t)best={t,side,point:p};
 }
 return best;
}
// The wall as rectangles {u0,u1,v0,v1,out}: split where piers and openings begin, each at the depth
// of its foremost face. `boxes` are the wall's own parts; what none of them covers stays blank.
export function muralCells(spot,base,width,height,boxes){
 const {u,n}=SIDES[spot.side],U=(x,y)=>(x-spot.x)*u[0]+(y-spot.y)*u[1],O=(x,y)=>(x-spot.x)*n[0]+(y-spot.y)*n[1];
 const parts=boxes.map(({min,max})=>{const a=U(min.x,min.y),b=U(max.x,max.y);return {u0:Math.min(a,b),u1:Math.max(a,b),v0:min.z-base,v1:max.z-base,out:Math.max(O(min.x,min.y),O(max.x,max.y))};}).filter(p=>p.out>-.01&&p.out<.4);
 const cuts=(lo,hi,list)=>[lo,...[...new Set(list.map(v=>Math.round(v*1e4)/1e4))].filter(v=>v>lo+1e-4&&v<hi-1e-4).sort((a,b)=>a-b),hi];
 const us=cuts(-width/2,width/2,parts.flatMap(p=>[p.u0,p.u1])),vs=cuts(0,height,parts.flatMap(p=>[p.v0,p.v1])),cells=[];
 for(let i=1;i<us.length;i++)for(let j=1;j<vs.length;j++){const cu=(us[i]+us[i-1])/2,cv=(vs[j]+vs[j-1])/2,on=parts.filter(p=>p.u0<cu&&p.u1>cu&&p.v0<cv&&p.v1>cv);if(on.length)cells.push({u0:us[i-1],u1:us[i],v0:vs[j-1],v1:vs[j],out:Math.max(0,...on.map(p=>p.out))});}
 return cells;
}

const inks=new Map();
// The texture, and a coarse map of where there is ink (within about 4 cm): only there can the
// drawing be picked, so the bare wall between its lines stays empty space for the pointer.
function ink(src){
 if(inks.has(src))return inks.get(src);
 const made={map:null,hit:()=>true};inks.set(src,made);
 made.map=new THREE.TextureLoader().load(src,t=>{
  const w=230,h=66,c=document.createElement('canvas');c.width=w;c.height=h;const g=c.getContext('2d',{willReadFrequently:true});g.imageSmoothingQuality='high';g.drawImage(t.image,0,0,w,h);
  const a=g.getImageData(0,0,w,h).data;made.hit=(x,y)=>{const i=Math.floor(x*w),j=Math.floor((1-y)*h);for(let q=j-2;q<=j+2;q++)for(let p=i-2;p<=i+2;p++)if(p>=0&&q>=0&&p<w&&q<h&&a[(q*w+p)*4+3]>6)return true;return false;};
 });
 made.map.colorSpace=THREE.SRGBColorSpace;made.map.anisotropy=16;return made;
}
export function buildMural(def,cells){
 const {width,height}=def.dimensions_m,root=new THREE.Group(),pos=[],uv=[],nor=[],index=[];
 for(const c of cells){const k=pos.length/3,y=-c.out-INK;for(const [x,z] of [[c.u0,c.v0],[c.u1,c.v0],[c.u1,c.v1],[c.u0,c.v1]]){pos.push(x,y,z);uv.push(x/width+.5,z/height);nor.push(0,-1,0);}index.push(k,k+1,k+2,k,k+2,k+3);}
 const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setAttribute('normal',new THREE.Float32BufferAttribute(nor,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setIndex(index);
 const {map}=ink(def.textures.face),m=new THREE.Mesh(g,new THREE.MeshStandardMaterial({map,transparent:true,roughness:.95,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2}));
 m.name='mural';m.receiveShadow=true;
 m.raycast=function(ray,hits){const n=hits.length;THREE.Mesh.prototype.raycast.call(this,ray,hits);const own=hits.splice(n),{hit}=ink(def.textures.face);for(const h of own)if(hit(h.uv.x,h.uv.y))hits.push(h);};
 root.add(m);return root;
}
export function disposeMural(piece){piece?.traverse(o=>{o.geometry?.dispose();o.material?.dispose();});}
