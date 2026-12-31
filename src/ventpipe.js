import * as THREE from 'three';

// The rotary vent (R03) joined to a PVC pipe with two elbows, carried by a timber stand.
// Given: the timber stand is 1200 mm high. Everything else was solved from one photo with
// that as the scale. Metres, Z up; the pipe runs along X, the vent is at -X. `z` values
// below count from the bottom of the timber, which stands `foot` above the floor.
export const VENT={stand:1.2,foot:.058,timber:.03,base:[.3,.42],top:[.3,.207],
 pipe:.06,socket:.069,bend:.068,axis:1.192,left:-.314,right:.312,stub:1.384,end:.42,vent:1.675,ball:.275,collar:[.067,.079]};
const V=VENT,X0=V.left-V.ball/2,X1=V.right+V.socket,CX=(X0+X1)/2;
export const VENT_SIZE={width:X1-X0,depth:V.base[1],height:V.foot+V.vent};
// Points the piece can rest on when tilted, relative to the centre of its box.
export const VENT_HULL=[
 ...[-1,1].flatMap(a=>[-1,1].map(b=>[a*V.base[0]/2,b*V.base[1]/2,0])),
 ...Array.from({length:12},(_,i)=>i*Math.PI/6).flatMap(t=>[
  ...[1.48,1.55,1.63].map(z=>[V.left+V.ball/2*Math.cos(t)*(z===1.55?1:.85),V.ball/2*Math.sin(t)*(z===1.55?1:.85),z+V.foot]),
  [V.right+V.socket*Math.cos(t),V.socket*Math.sin(t),V.end+V.foot],[V.right+V.socket*Math.cos(t),V.socket*Math.sin(t),V.axis+V.foot]]),
 [V.left,0,VENT_SIZE.height],
].map(([x,y,z])=>[x-CX,y,z-VENT_SIZE.height/2]);

// Lower end of the 120 mm pipe. The duct slips 45 mm over it.
export const VENT_HOLE={at:new THREE.Vector3(V.right-CX,0,V.foot+V.end+.045),dir:new THREE.Vector3(0,0,-1),sill:0};
export function buildVentPipe(vent){
 const root=new THREE.Group(),body=new THREE.Group();body.position.set(-CX,0,V.foot);root.add(body);
 const std=(color,roughness,metalness=0,extra={})=>new THREE.MeshStandardMaterial({color,roughness,metalness,...extra});
 const wood=std('#b08d62',.7),dark=std('#8f6a45',.72),pvc=std('#c6beb1',.5),joint=std('#cfc7bb',.48),stain=std('#b5a768',.6),cement=std('#99978f',.9),steel=std('#b9bdc0',.35,.6),black=std('#1b1b1c',.6),red=std('#8e3a35',.6);
 const put=(g,m,name,x=0,y=0,z=0)=>{const k=new THREE.Mesh(g,m);k.position.set(x,y,z);k.name=name;k.castShadow=k.receiveShadow=true;body.add(k);return k;};
 const upright=(r,z0,z1,m,name,x,r2=r)=>put(new THREE.CylinderGeometry(r2,r,z1-z0,48).rotateX(Math.PI/2),m,name,x,0,(z0+z1)/2);
 const level=(r,x0,x1,m,name)=>put(new THREE.CylinderGeometry(r,r,x1-x0,48).rotateZ(Math.PI/2),m,name,(x0+x1)/2,0,V.axis);
 // Pipe: vent stub, elbow, level run, elbow, long drop with the speaker at its end.
 const {axis:A,bend:B,pipe:R,socket:S,left:L,right:Q}=V,sock=.066;
 upright(R,A+B,V.stub+.01,pvc,'pipe_stub',L);upright(S,A+B,A+B+sock,joint,'socket',L);
 level(R,L+B,Q-B,pvc,'pipe_run');level(S,L+B,L+B+sock,joint,'socket');level(S,Q-B-sock,Q-B,joint,'socket');
 upright(R,V.end,A-B,pvc,'pipe_drop',Q);upright(S,A-B-sock,A-B,joint,'socket',Q);
 const elbow=()=>new THREE.TorusGeometry(B,R+.004,28,24,Math.PI/2).rotateX(Math.PI/2); // quarter ring in the XZ plane
 put(elbow().rotateY(Math.PI),joint,'elbow',L+B,0,A+B);
 put(elbow(),joint,'elbow',Q-B,0,A-B);
 for(const [x0,x1] of [[-.045,-.023],[-.004,.02]])level(R+.0006,x0,x1,stain,'pipe_stain');
 put(new THREE.CylinderGeometry(R+.0015,R+.0015,.028,32,1,true,-2.2,3.6).rotateX(Math.PI/2),cement,'pipe_cement',Q,0,V.end+.05);
 upright(R-.002,V.end-.004,V.end,red,'speaker_rim',Q);upright(.032,V.end-.022,V.end-.004,black,'speaker',Q);
 // Vent: the library mesh, sized to the photo. Its collar is slimmer and taller there.
 const [cr,ch]=V.collar,top=V.vent-V.stub;
 for(const m of vent.meshes){
  const v=Float32Array.from(m.vertices.flat()),collar=/^(01|08)/.test(m.name),k=collar?cr/.111:V.ball/.38;
  for(let i=0;i<v.length;i+=3){v[i]*=k;v[i+1]*=k;v[i+2]=v[i+2]<=.071?v[i+2]*ch/.071:ch+(v[i+2]-.071)*(top-ch)/(.39-.071);}
  let g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.BufferAttribute(v,3));g.setIndex(m.faces.flat());if(m.flat)g=g.toNonIndexed();g.computeVertexNormals();
  put(g,std(m.color||'#9a9f98',m.roughness??.6,m.metalness??.4,{side:THREE.DoubleSide,flatShading:!!m.flat}),'vent_'+m.name,L,0,V.stub);
 }
 // Timber stand: base frame, four legs leaning in, top rails and two saddles under the pipe.
 const t=V.timber,[bx,by]=V.base,[tx,ty]=V.top,H=V.stand,plate=.022;
 for(const s of [-1,1]){
  put(new THREE.BoxGeometry(bx,t,t),dark,'stand_base',0,s*(by-t)/2,t/2);put(new THREE.BoxGeometry(t,by-2*t,t),wood,'stand_base',s*(bx-t)/2,0,t/2);
  put(new THREE.BoxGeometry(tx-2*plate,t*.8,t),wood,'stand_top',0,s*(ty-t*.8)/2,H-t/2);
  // Saddle: half-round plate with a round seat for the pipe.
  const seat=R+.001,edge=Math.sqrt(seat**2-(A-H)**2),from=Math.atan2(H-A,-edge),to=Math.atan2(H-A,edge),sh=new THREE.Shape();
  sh.moveTo(-ty/2,H);sh.lineTo(-edge,H);sh.absarc(0,A,seat,from,to,false);sh.lineTo(ty/2,H);sh.absellipse(0,H,ty/2,.086,0,-Math.PI,true);
  put(new THREE.ExtrudeGeometry(sh,{depth:plate,bevelEnabled:false,curveSegments:32}).rotateX(Math.PI/2).rotateZ(Math.PI/2),wood,'stand_saddle',s<0?-tx/2:tx/2-plate,0,0);
  for(const u of [-1,1]){
   const g=new THREE.BoxGeometry(t,t*.9,1),p=g.attributes.position,a=[s*(bx-t)/2,u*(by-t)/2,t],b=[s*(tx/2-plate-t/2),u*(ty-t*.9)/2,H-t];
   for(let i=0;i<p.count;i++){const e=p.getZ(i)>0?b:a;p.setXYZ(i,p.getX(i)+e[0],p.getY(i)+e[1],e[2]);}
   g.computeVertexNormals();put(g,wood,'stand_leg');
   const fx=s*(bx-t)/2,fy=u*(by-t)/2;
   put(new THREE.CylinderGeometry(.012,.015,.01,24).rotateX(Math.PI/2),steel,'stand_foot',fx,fy,-V.foot+.005);
   put(new THREE.CylinderGeometry(.004,.004,V.foot-.01,12).rotateX(Math.PI/2),steel,'stand_foot_rod',fx,fy,-V.foot/2+.005);
  }
 }
 return root;
}
