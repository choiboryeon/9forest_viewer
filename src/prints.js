import * as THREE from 'three';

// Printed matter for the table: the SSS book (115 x 175 mm, 19 mm spine, as on the
// printer's cover file) and stand-in leaflets. Metres, Z up, lying face up, top edge
// towards +Y, so a reader standing at -Y sees them the right way round.
export const BOOK={width:.115,height:.175,spine:.019,board:.0004};
// Pile from the bottom up: turn in degrees and small shifts.
const TURNS=[-14,-4,5,-9,2,13,-3],PILE=TURNS.map((turn,i)=>({turn,x:.004*Math.sin(i*2.1),y:.004*Math.cos(i*1.7),z:i*BOOK.spine,black:i%2===0}));
// Leaflet piles: sheet size, centre, turn, pile height.
export const LEAVES=[{id:'a5',w:.148,h:.21,x:-.135,y:0,turn:2,t:.012},{id:'dl',w:.099,h:.21,x:.022,y:0,turn:-2,t:.009},{id:'card',w:.105,h:.148,x:.15,y:-.026,turn:4,t:.007}];
const corners=(w,h,x,y,turn)=>{const a=turn*Math.PI/180;return [-1,1].flatMap(i=>[-1,1].map(j=>[x+i*w/2*Math.cos(a)-j*h/2*Math.sin(a),y+i*w/2*Math.sin(a)+j*h/2*Math.cos(a)]));};
const extent=(pts,height)=>{const c=[0,1].map(i=>[Math.min(...pts.map(p=>p[i])),Math.max(...pts.map(p=>p[i]))]);return {centre:c.map(([a,b])=>(a+b)/2),size:{width:c[0][1]-c[0][0],depth:c[1][1]-c[1][0],height}};};
const pile=extent(PILE.flatMap(b=>corners(BOOK.width,BOOK.height,b.x,b.y,b.turn)),PILE.length*BOOK.spine);
const leaves=extent(LEAVES.flatMap(l=>corners(l.w,l.h,l.x,l.y,l.turn)),.0135);
export const PRINT_SIZE={bookstack:pile.size,book:{width:BOOK.width,depth:BOOK.height,height:BOOK.spine},leaflets:leaves.size};

const texture=src=>{const t=new THREE.TextureLoader().load(src);t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=8;return t;};
const add=(parent,g,m,name)=>{const k=new THREE.Mesh(g,m);k.name=name;k.castShadow=k.receiveShadow=true;parent.add(k);return k;};
// Rectangle from four corners (anticlockwise seen from outside) with its part of the cover wrap.
const patch=(p,u0,u1)=>{const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(p.flat(),3));g.setAttribute('uv',new THREE.Float32BufferAttribute([u0,0,u1,0,u1,1,u0,1],2));g.setIndex([0,1,2,0,2,3]);g.computeVertexNormals();return g;};
// Box whose page lines run level on all four sides (its x faces come with u along z).
const block=(w,h,t)=>{const g=new THREE.BoxGeometry(w,h,t),uv=g.attributes.uv;for(let i=0;i<8;i++)uv.setXY(i,uv.getY(i),uv.getX(i));return g;};
function book(cover,pages,edge){
 const g=new THREE.Group(),{width:w,height:h,spine:s,board:b}=BOOK,x=w/2,y=h/2,W=2*w+s,e=.00005;
 add(g,block(w-.0004,h-.0002,s-2*b).translate(.0002,0,s/2),pages,'book_pages');
 for(const z of [b/2,s-b/2])add(g,new THREE.BoxGeometry(w,h,b-2*e).translate(0,0,z),edge,'book_board');
 add(g,patch([[-x,-y,s],[x,-y,s],[x,y,s],[-x,y,s]],(w+s)/W,1),cover,'book_front');
 add(g,patch([[x,-y,0],[-x,-y,0],[-x,y,0],[x,y,0]],0,w/W),cover,'book_back');
 add(g,patch([[-x,y,0],[-x,-y,0],[-x,-y,s],[-x,y,s]],0,0),cover,'book_spine').geometry.setAttribute('uv',new THREE.Float32BufferAttribute([w/W,1,w/W,0,(w+s)/W,0,(w+s)/W,1],2));
 return g;
}
export function buildPrints(def){
 const root=new THREE.Group(),paper=(map,roughness=.75)=>new THREE.MeshStandardMaterial({map,roughness});
 const pages=paper(texture(def.textures.pages),.9);
 if(def.model==='leaflets'){
  for(const l of LEAVES){
   const front=paper(texture(def.textures[l.id]),.6),white=new THREE.MeshStandardMaterial({color:'#e9e7e1',roughness:.8});
   // Main pile, then two loose sheets on top, a little out of line.
   [[l.t,0,0],[.0006,1.6,.0015],[.0006,-1.1,-.001]].reduce((z,[t,turn,shift],i)=>{
    const m=add(root,block(l.w-(i?0:.001),l.h-(i?0:.001),t),[i?white:pages,i?white:pages,i?white:pages,i?white:pages,front,white],'leaflet_'+l.id);
    m.position.set(l.x-leaves.centre[0]+shift*(i?1:0),l.y-leaves.centre[1],z+t/2);m.rotation.z=(l.turn+turn)*Math.PI/180;return z+t+.0001;},0);
  }
  return root;
 }
 const make=black=>{const c=paper(texture(def.textures[black?'black':'white']),.62);return ()=>book(c,pages,new THREE.MeshStandardMaterial({color:black?'#26272a':'#dedcd8',roughness:.7}));};
 if(def.model==='book'){root.add(make(def.black)());return root;}
 const kinds={true:make(true),false:make(false)};
 for(const b of PILE){const k=kinds[b.black]();k.position.set(b.x-pile.centre[0],b.y-pile.centre[1],b.z);k.rotation.z=b.turn*Math.PI/180;root.add(k);}
 return root;
}

// Where the set lies on the trestle table, in the table's own frame (x along it, reader at -Y).
const SET=[['BOOKS',-.53,.02,0],['BOOKW',-.27,-.02,6],['BOOKB',-.09,.02,-5],['LEAF',.36,0,0]];
export const isPrint=o=>['bookstack','book','leaflets'].includes(o?.model);
export function printsOn(table){
 const r=(Number(table.rotation)||0)*Math.PI/180;
 return SET.map(([type,x,y,turn])=>({type,mode:'floor',x:Number(table.x)+x*Math.cos(r)-y*Math.sin(r),y:Number(table.y)+x*Math.sin(r)+y*Math.cos(r),height:0,rotation:(((Number(table.rotation)||0)+turn)%360+360)%360,tiltX:0,tiltY:0}));
}
// Layouts saved before the printed matter existed get it once, on their first table.
export function addPrints(data){
 if(!data||data.prints||!Array.isArray(data.items))return data;
 const table=data.items.find(it=>it?.type==='T3');
 return {...data,prints:1,items:table&&data.items.length<=96?[...data.items,...printsOn(table)]:data.items};
}
