import * as THREE from 'three';

// Trestle table: a 1500 x 30 mm timber top on two 700 mm steel trestles, with a shelf
// low between them. Length, thickness and trestle height are given sizes; the depth,
// shelf and leg spread were solved from the photo. Metres, Z up, centred, base at z=0.
export const TRESTLE={length:1.5,depth:.47,top:.03,legs:.7,shelfDepth:.365,shelfTop:.24,tube:.025,
 inset:.136,bend:.105,footIn:.134,footOut:.2235,headY:.2225,footY:.2875};
export const TRESTLE_SIZE={width:TRESTLE.length+2*(TRESTLE.footOut-TRESTLE.inset)+TRESTLE.tube,depth:2*TRESTLE.footY+TRESTLE.tube,height:TRESTLE.legs+TRESTLE.top};

export function trestleTable(){
 const T=TRESTLE,root=new THREE.Group();
 const wood=new THREE.MeshStandardMaterial({color:'#bd8a55',roughness:.68}),shelfWood=new THREE.MeshStandardMaterial({color:'#a47444',roughness:.74}),steel=new THREE.MeshStandardMaterial({color:'#66747d',metalness:.35,roughness:.5});
 const put=(geo,mat,name,x=0,y=0,z=0)=>{const m=new THREE.Mesh(geo,mat);m.position.set(x,y,z);m.name=name;m.castShadow=m.receiveShadow=true;root.add(m);return m;};
 // Square tube between two heights, cut level at both ends so the feet sit flat.
 const leg=(a,b,name)=>{
  const g=new THREE.BoxGeometry(T.tube,T.tube,1),p=g.attributes.position;
  for(let i=0;i<p.count;i++){const e=p.getZ(i)>0?b:a;p.setXYZ(i,p.getX(i)+e[0],p.getY(i)+e[1],e[2]);}
  g.computeVertexNormals();put(g,steel,name);
 };
 put(new THREE.BoxGeometry(T.length,T.depth,T.top),wood,'table_top',0,0,T.legs+T.top/2);
 put(new THREE.BoxGeometry(T.length,T.shelfDepth,T.top),shelfWood,'table_shelf',0,0,T.shelfTop-T.top/2);
 const knee=T.legs-T.bend,barZ=T.shelfTop-T.top-T.tube/2,k=1-barZ/knee;
 for(const s of [-1,1]){
  const x=v=>s*(T.length/2-T.inset-v);         // v: towards the middle of the table
  for(const y of [-1,1]){                       // front and back legs: bent, leaning in
   leg([x(0),y*T.headY,knee],[x(0),y*T.headY,T.legs],'trestle_leg');
   leg([x(T.footIn),y*T.footY,0],[x(0),y*T.headY,knee],'trestle_leg');
  }
  leg([x(-T.footOut),0,0],[x(0),0,T.legs],'trestle_leg'); // middle leg: straight, leaning out
  put(new THREE.BoxGeometry(T.tube,2*T.headY-T.tube,T.tube),steel,'trestle_head',x(0),0,T.legs-T.tube/2);
  put(new THREE.BoxGeometry(T.tube,2*(T.headY+(T.footY-T.headY)*k)-T.tube,T.tube),steel,'trestle_shelf_bar',x(T.footIn*k),0,barZ);
 }
 return root;
}
