import * as THREE from 'three';

// Folded sheet-metal panel on a triangular plywood board with three levelling feet.
// Given: 1100 mm high, 400 mm wide on one side. Solved from two photos: the pierced
// front side is 500 mm wide, the 400 mm side folds back behind it at about 34°, and the
// board, feet and flanges below. Metres, Z up, base at z=0; the front faces -Y.
// Plan coordinates start at the front panel's lower left corner, x towards the fold.
export const FOLD={front:.5,back:.4,height:1.1,angle:34,board:.015,lift:.08,
 corners:[[-.05,-.035],[.568,-.03],[.038,.325]],feet:[[-.02,-.01],[.51,-.013],[.05,.293]],footR:.022,
 opening:{x:.26,z:.549,r:.234,lip:.2,out:.025},port:{x:.0727,z:1.0128,r:.0205},knob:{x:.3586,z:1.042,r:.034}};
const xs=FOLD.corners.map(c=>c[0]),ys=FOLD.corners.map(c=>c[1]);
const CX=(Math.min(...xs)+Math.max(...xs))/2,CY=(Math.min(...ys)+Math.max(...ys))/2;
export const FOLD_SIZE={width:Math.max(...xs)-Math.min(...xs),depth:Math.max(...ys)-Math.min(...ys),height:FOLD.lift+FOLD.height};
const a=FOLD.angle*Math.PI/180,END=[FOLD.front-FOLD.back*Math.cos(a),FOLD.back*Math.sin(a)];
// Points the piece can rest on when tilted, relative to the centre of its box.
export const FOLD_HULL=[
 ...FOLD.feet.flatMap(([x,y])=>Array.from({length:8},(_,i)=>[x+FOLD.footR*Math.cos(i*Math.PI/4),y+FOLD.footR*Math.sin(i*Math.PI/4),0])),
 ...FOLD.corners.flatMap(([x,y])=>[[x,y,FOLD.lift-FOLD.board],[x,y,FOLD.lift]]),
 ...[[0,0],[FOLD.front,0],END].map(([x,y])=>[x,y,FOLD_SIZE.height]),
].map(([x,y,z])=>[x-CX,y-CY,z-FOLD_SIZE.height/2]);

// The 400 mm opening: middle of its collar's rim and the way out, in the model's own frame.
export const FOLD_HOLE={at:new THREE.Vector3(FOLD.opening.x-CX,-FOLD.opening.out-CY,FOLD.lift+FOLD.opening.z),dir:new THREE.Vector3(0,-1,0)};
export const FOLD_FEET=FOLD.feet.map(([x,y])=>[x-CX,y-CY,-FOLD_SIZE.height/2]);
export function buildFold(def){
 const root=new THREE.Group(),body=new THREE.Group(),{front:W,height:H,lift,opening:o,port,knob}=FOLD;body.position.set(-CX,-CY,0);root.add(body);
 const load=src=>{const t=new THREE.TextureLoader().load(src);t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=8;return t;};
 const tile=load(def.textures.sheet);tile.wrapS=tile.wrapT=THREE.RepeatWrapping;const TILE=[.56,.20];
 const face=new THREE.MeshStandardMaterial({map:load(def.textures.front),metalness:.25,roughness:.55});
 const sheet=new THREE.MeshStandardMaterial({map:tile,metalness:.25,roughness:.55,side:THREE.DoubleSide});
 const rim=new THREE.MeshStandardMaterial({color:'#b4b6b3',metalness:.35,roughness:.45,side:THREE.DoubleSide});
 const steel=new THREE.MeshStandardMaterial({color:'#b9bdc0',metalness:.6,roughness:.35}),ply=new THREE.MeshStandardMaterial({color:'#d0ad78',roughness:.7});
 const black=new THREE.MeshStandardMaterial({color:'#17181a',roughness:.45}),white=new THREE.MeshStandardMaterial({color:'#e9e9e6',roughness:.5});
 const put=(g,m,name,x=0,y=0,z=0)=>{const k=new THREE.Mesh(g,m);k.position.set(x,y,z);k.name=name;k.castShadow=k.receiveShadow=true;body.add(k);return k;};
 // Upright strip between two plan points, tiled at true scale.
 const strip=(p,q,z0,z1,name)=>{
  const g=new THREE.BufferGeometry(),l=Math.hypot(q[0]-p[0],q[1]-p[1])/TILE[0],v0=z0/TILE[1],v1=z1/TILE[1];
  g.setAttribute('position',new THREE.Float32BufferAttribute([...p,z0,...q,z0,...q,z1,...p,z1],3));g.setAttribute('uv',new THREE.Float32BufferAttribute([0,v0,l,v0,l,v1,0,v1],2));g.setIndex([0,1,2,0,2,3]);g.computeVertexNormals();put(g,sheet,name,0,0,lift);
 };
 const shape=new THREE.Shape([[0,0],[W,0],[W,H],[0,H]].map(p=>new THREE.Vector2(...p)));
 for(const c of [{...o},port])shape.holes.push(new THREE.Path().absarc(c.x,c.z,c.r,0,Math.PI*2,true));
 const skin=(sx,sy)=>{const g=new THREE.ShapeGeometry(shape,48),uv=g.attributes.uv;for(let i=0;i<uv.count;i++)uv.setXY(i,uv.getX(i)/sx,uv.getY(i)/sy);return g.rotateX(Math.PI/2);};
 put(skin(W,H),face,'fold_front',0,-.0008,lift);put(skin(...TILE),sheet,'fold_front_inside',0,.0008,lift);
 put(new THREE.LatheGeometry([[o.r,.001],[o.r-.004,-o.out*.45],[o.lip,-o.out]].map(p=>new THREE.Vector2(...p)),72),rim,'fold_collar',o.x,0,lift+o.z);
 strip([W,0],END,0,H,'fold_back');
 strip(END,[END[0]-.025*Math.sin(a),END[1]-.025*Math.cos(a)],0,H,'fold_back_flange');
 strip([0,0],[.05,.1],0,H,'fold_front_return');strip([.05,.1],[.085,.165],0,H-.025,'fold_front_flange');
 put(new THREE.CylinderGeometry(knob.r,knob.r*.8,.026,40),black,'fold_knob',knob.x,-.0135,lift+knob.z);
 put(new THREE.CylinderGeometry(.0185,.0185,.003,32),white,'fold_knob_dial',knob.x,-.0275,lift+knob.z);
 const mark=put(new THREE.BoxGeometry(.018,.001,.003),black,'fold_knob_mark',knob.x,-.0293,lift+knob.z);mark.rotation.y=-.75;
 const tri=new THREE.Shape(FOLD.corners.map(p=>new THREE.Vector2(...p)));
 put(new THREE.ExtrudeGeometry(tri,{depth:FOLD.board,bevelEnabled:false}),ply,'fold_board',0,0,lift-FOLD.board);
 const under=lift-FOLD.board;
 for(const [x,y] of FOLD.feet){
  put(new THREE.CylinderGeometry(FOLD.footR*.75,FOLD.footR,.012,28).rotateX(Math.PI/2),steel,'fold_foot',x,y,.006);
  put(new THREE.CylinderGeometry(.005,.005,under-.012,14).rotateX(Math.PI/2),steel,'fold_foot_rod',x,y,(under+.012)/2);
  put(new THREE.CylinderGeometry(.009,.009,.008,6).rotateX(Math.PI/2),steel,'fold_foot_nut',x,y,.018);
 }
 return root;
}
