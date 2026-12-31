import * as THREE from 'three';

// Stretched canvas, placed freely like the other objects. Metres, Z up, centred on its
// footprint with the base at z=0; the picture faces -Y. The sides continue the picture,
// mirrored at the edge.
export function canvasGeometry(w,h,d){
 const g=new THREE.BoxGeometry(w,h,d),p=g.attributes.position,uv=g.attributes.uv,n=g.attributes.normal;
 for(let i=0;i<p.count;i++){
  const back=p.getZ(i)<0?d:0,x=p.getX(i),y=p.getY(i);
  uv.setXY(i,(x-Math.abs(n.getX(i))*Math.sign(x)*back)/w+.5,(y-Math.abs(n.getY(i))*Math.sign(y)*back)/h+.5);
 }
 return g.rotateX(Math.PI/2).translate(0,0,h/2);
}
export function buildCanvas(def){
 const {width,depth,height}=def.dimensions_m,root=new THREE.Group();
 const face=new THREE.TextureLoader().load(def.textures.face);face.colorSpace=THREE.SRGBColorSpace;face.anisotropy=8;
 const paint=new THREE.MeshStandardMaterial({map:face,roughness:.8}),linen=new THREE.MeshStandardMaterial({color:'#cfc3aa',roughness:.95});
 // BoxGeometry's last face group is the back.
 const m=new THREE.Mesh(canvasGeometry(width,height,depth),[paint,paint,paint,paint,paint,linen]);
 m.name='canvas';m.castShadow=m.receiveShadow=true;root.add(m);return root;
}

// The first release hung the canvas as a wall artwork. Turn those saved entries into
// free objects at the same spot on the wall.
export function upgradeCanvas(data,def){
 if(!def||!Array.isArray(data?.artworks)||!Array.isArray(data.items)||!data.artworks.some(a=>a?.type===def.id))return data;
 const {depth,height}=def.dimensions_m,moved=data.artworks.filter(a=>a?.type===def.id).map(a=>{
  const r=(Number(a.rotation)||0)*Math.PI/180;
  return {type:def.id,mode:'free',x:Number(a.x)+Math.cos(r)*depth/2,y:Number(a.y)+Math.sin(r)*depth/2,height:Number(a.center??1.45)-height/2,rotation:((Number(a.rotation)||0)+90)%360,tiltX:0,tiltY:0};
 });
 return {...data,artworks:data.artworks.filter(a=>a?.type!==def.id),items:[...data.items,...moved].slice(0,100)};
}
