import * as THREE from 'three';

// R07, the ten-toothed chrome wheel cover with a star medallion. Given: 500 mm across.
// Depths were solved from two photos at once (front view and the low view on the ground).
// Metres; it lies on its back with the face towards +Z, the photo's upright side at +Y.
export const HUBCAP={radius:.25,teeth:10,half:8.36,bolt:{ring:.167,r:.0285,rise:.028},lip:.1026,disc:.0955,star:{tip:.0715,valley:.0215,turn:60.5},hub:.088,groove:.01};
const C=HUBCAP,DEG=Math.PI/180,STEP=36;
const lerp=(t,x)=>{if(x<=t[0][0])return t[0][1];for(let i=1;i<t.length;i++)if(x<=t[i][0]){const [a,p]=t[i-1],[b,q]=t[i];return p+(q-p)*(x-a)/(b-a);}return t.at(-1)[1];};
const smooth=x=>{x=Math.min(1,Math.max(0,x));return x*x*(3-2*x);};
// Face height by radius: flat ring, then teeth falling away more and more steeply.
const FACE=[[.1026,.0803],[.13,.0772],[.15,.0732],[.161,.0689],[.175,.0613],[.194,.0493],[.21,.0392],[.225,.0287],[.239,.0155],[.25,.004]];
const face=r=>{let s=0;for(const d of [-.006,-.003,0,.003,.006])s+=lerp(FACE,r+d);return r<.109||r>.243?lerp(FACE,r):s/5;};
// Notch between teeth: [half-width, radius] of the open edge, and of the groove's upper edge.
const EDGE=[[0,.194],[.008,.1951],[.016,.1985],[.0215,.204],[.0255,.2105],[.033,.2245],[.0422,.2464]];
const GROOVE=[[0,.161],[.006,.1618],[.012,.1652],[.018,.175],[.026,.2015],[.036,.228],[.0416,.2465]];
const polar=t=>t.map(([w,r])=>[Math.atan2(w,r)/DEG,Math.hypot(w,r)]);
const EDGE_P=polar(EDGE),HALF=STEP/2;
// Angle from the middle of the nearest notch, in degrees (0 to 18).
const fromNotch=a=>{const m=((a%STEP)+STEP)%STEP;return Math.abs(m-HALF);};
const rim=a=>{const n=fromNotch(a);return n>=HALF-C.half?C.radius:Math.min(C.radius,lerp(EDGE_P,n));};
// Signed distance to the groove edge; positive inside the groove.
const inGroove=(r,a)=>{
 const n=fromNotch(a)*DEG,x=r*Math.sin(n),y=r*Math.cos(n);let d=1;
 for(let i=1;i<GROOVE.length;i++){const [ax,ay]=GROOVE[i-1],[bx,by]=GROOVE[i],ux=bx-ax,uy=by-ay,t=Math.min(1,Math.max(0,((x-ax)*ux+(y-ay)*uy)/(ux*ux+uy*uy)));d=Math.min(d,Math.hypot(x-ax-t*ux,y-ay-t*uy));}
 return y>.161&&x<lerp(GROOVE.map(([w,q])=>[q,w]),y)?d:-d;
};
const surface=(r,a)=>face(r)-C.groove*smooth((inGroove(r,a)+.001)/.007)*(1-smooth((r-.232)/.018));
const TOP=lerp(FACE,C.bolt.ring)+C.bolt.rise;
export const HUBCAP_SIZE={width:.5,depth:2*C.radius*Math.cos((HALF-C.half)*DEG),height:TOP};
const on=(r,a,z)=>[r*Math.cos(a*DEG),r*Math.sin(a*DEG),z];
export const HUBCAP_HULL=Array.from({length:C.teeth},(_,i)=>i*STEP).flatMap(a=>[
 ...[-1,-.5,0,.5,1].map(k=>on(C.radius,a+k*C.half,0)),on(C.bolt.ring,a,TOP),
 ...[0,60,120,180,240,300].map(t=>{const [x,y]=on(C.bolt.ring,a,0);return [x+.018*Math.cos(t*DEG),y+.018*Math.sin(t*DEG),TOP-.0065];}),
]).map(([x,y,z])=>[x,y,z-TOP/2]);

// Medallion: rounded bronze rim, sunk dark field and the ridged star.
const FIELD=.0785;
export function medallionHeight(x,y){
 const r=Math.hypot(x,y),S=C.star,base=FIELD+.0035*smooth((r-.083)/.004)*(1-smooth((r-.0935)/.002));
 if(r<.0045)return C.hub;
 const a=((Math.atan2(y,x)/DEG-S.turn)%72+72)%72,n=Math.min(a,72-a)*DEG,px=r*Math.cos(n),py=r*Math.sin(n);
 // Triangle hub - tip - valley: height falls from the ridge to the valley line.
 const vx=S.valley*Math.cos(36*DEG),vy=S.valley*Math.sin(36*DEG),v=py/vy,u=(px-v*vx)/S.tip,h=1-u-v;
 return h<0?base:Math.max(base,h*C.hub+u*(FIELD+.0015)+v*FIELD);
}

export function buildHubcap(def){
 const root=new THREE.Group(),chrome=new THREE.MeshStandardMaterial({color:'#e6e9ea',metalness:.86,roughness:.17,side:THREE.DoubleSide}),dome=new THREE.MeshStandardMaterial({color:'#e4e7e9',metalness:1,roughness:.05}),dark=new THREE.MeshStandardMaterial({color:'#4c5158',metalness:.9,roughness:.3,side:THREE.DoubleSide});
 const put=(g,m,name)=>{const k=new THREE.Mesh(g,m);k.name=name;k.castShadow=k.receiveShadow=true;root.add(k);return k;};
 const grid=(rows,cols,at,uv)=>{ // closed ring of quads
  const p=[],t=[],ix=[];for(let i=0;i<rows;i++)for(let j=0;j<cols;j++){const q=at(i,j);p.push(...q);if(uv)t.push(...uv(q));}
  for(let i=1;i<rows;i++)for(let j=0;j<cols;j++){const a=(i-1)*cols+j,b=(i-1)*cols+(j+1)%cols,c=i*cols+j,d=i*cols+(j+1)%cols;ix.push(a,c,b,b,c,d);}
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));if(uv)g.setAttribute('uv',new THREE.Float32BufferAttribute(t,2));g.setIndex(ix);g.computeVertexNormals();return g;
 };
 // Angles inside one tooth pitch, closer together along the steep notch sides.
 const half=[0,2,4,6,7.4,8.36,8.7,9.1,9.6,10.1,10.7,11.3,12,12.8,13.7,14.7,15.8,17],pitch=[...half,18,...half.slice(1).reverse().map(a=>36-a)],angles=Array.from({length:C.teeth},(_,i)=>pitch.map(a=>a+i*STEP)).flat();
 const N=46;
 put(grid(N,angles.length,(i,j)=>{const a=angles[j],r=C.lip+(rim(a)-C.lip)*i/(N-1);return on(r,a,surface(r,a));}),chrome,'hubcap_shell');
 // Sheet edge around the outline.
 put(grid(2,angles.length,(i,j)=>{const a=angles[j],r=rim(a);return on(r-i*.0005,a,surface(r,a)-i*.004);}),chrome,'hubcap_edge');
 // Dark bevel around the medallion.
 put(grid(4,160,(i,j)=>on([C.lip,C.lip-.0012,C.disc+.0012,C.disc-.0005][i],j*360/160,[.0803,.0808,.0785,.074][i])),dark,'hubcap_bevel');
 const bolt=C.bolt,z0=lerp(FACE,bolt.ring);
 for(let i=0;i<C.teeth;i++){
  const [x,y]=on(bolt.ring,i*STEP,0);
  const pts=Array.from({length:19},(_,k)=>{const t=k/18*Math.PI/2;return new THREE.Vector2(k===18?0:bolt.r*Math.cos(t),bolt.rise*Math.sin(t));});
  put(new THREE.LatheGeometry([new THREE.Vector2(bolt.r,-.022),...pts],40).rotateX(Math.PI/2).translate(x,y,z0),dome,'hubcap_bolt');
  const bead=new THREE.TorusGeometry(.0315,.0026,10,48).translate(x,y,0),p=bead.attributes.position;
  for(let k=0;k<p.count;k++)p.setZ(k,p.getZ(k)+surface(Math.hypot(p.getX(k),p.getY(k)),0)+.0004);
  bead.computeVertexNormals();put(bead,chrome,'hubcap_bead');
 }
 const map=new THREE.TextureLoader().load(def.textures.medallion);map.colorSpace=THREE.SRGBColorSpace;map.anisotropy=8;
 const cols=200,radii=[.0001,.0044,.0046,...Array.from({length:48},(_,i)=>.0065+i*.0014),.075,.079,.083,.084,.085,.086,.087,.09,.0935,.0945,C.disc];
 // Columns sit on the star's ridges and valleys so its edges stay sharp.
 const g=grid(radii.length,cols,(i,j)=>{const a=C.star.turn+j*360/cols,[x,y]=on(radii[i],a,0);return [x,y,medallionHeight(x,y)];},([x,y])=>[.5+x/.192,.5+y/.192]).toNonIndexed();
 g.computeVertexNormals();put(g,new THREE.MeshStandardMaterial({map,metalness:.35,roughness:.42}),'hubcap_medallion');
 put(new THREE.CylinderGeometry(.002,.002,.0006,20).rotateX(Math.PI/2).translate(0,0,C.hub),new THREE.MeshStandardMaterial({color:'#0c0c0c',roughness:.9}),'hubcap_hole');
 return root;
}
