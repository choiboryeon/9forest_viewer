import * as THREE from 'three';
import {Reflector} from 'three/addons/objects/Reflector.js';

// CTA (Compulsive Credit Architecture): two mirror panels, each 0.9 m wide and
// 1.8 m high, joined at 90° with the printed side on the inside of the corner.
// Local frame (metres, Z up, base at z=0, centred on the footprint): the seam is at
// +X/+Y, the left panel runs along -X, the right one along -Y, and the work is
// looked at from -X/-Y. Behind each panel is a softwood frame.
export const PANEL={width:.9,height:1.8,sheet:.003,frame:.035,bar:.045};
export const CTA_SIZE=PANEL.width+PANEL.sheet+PANEL.frame; // outer footprint, each way
const INNER=CTA_SIZE/2-PANEL.sheet-PANEL.frame;            // mirror faces: x=INNER, y=INNER
// Plan outline of the L: tilted, the work rests on these corners, not on the empty
// quarter of its bounding box.
export const CTA_OUTLINE=(o=>[[-o,o],[o,o],[o,-o],[INNER,-o],[-o,INNER]])(CTA_SIZE/2);
const TINT='#e9ebe9',FLAT='#a9aaa7',TARGET=1024;
// Mirrors see each other, so every one drawn inside a reflection would render the
// scene again. Two levels show the corner's double image; deeper ones stay plain.
const MAX_DEPTH=2;let depth=0;
// The viewer hides walls between the camera and the room. Those still belong in a
// reflection: `enter()` puts the scene in its reflected state and returns the undo.
export const reflectionStage={enter:null};

const MirrorShader={
 name:'CtaMirror',
 uniforms:{color:{value:null},tDiffuse:{value:null},textureMatrix:{value:null},flatColor:{value:new THREE.Color(FLAT)},plain:{value:0}},
 vertexShader:`uniform mat4 textureMatrix;varying vec4 vUv;
#include <common>
#include <logdepthbuf_pars_vertex>
void main(){vUv=textureMatrix*vec4(position,1.);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
#include <logdepthbuf_vertex>
}`,
 fragmentShader:`uniform vec3 color;uniform vec3 flatColor;uniform float plain;uniform sampler2D tDiffuse;varying vec4 vUv;
#include <logdepthbuf_pars_fragment>
void main(){
#include <logdepthbuf_fragment>
gl_FragColor=vec4(plain>.5?flatColor:texture2DProj(tDiffuse,vUv).rgb*color,1.);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`
};

function mirror(){
 const m=new Reflector(new THREE.PlaneGeometry(PANEL.width,PANEL.height),{color:TINT,textureWidth:TARGET,textureHeight:TARGET,clipBias:.001,shader:MirrorShader});
 const reflect=m.onBeforeRender;
 m.onBeforeRender=function(renderer,scene,camera){
  const plain=depth>=MAX_DEPTH||!camera.isPerspectiveCamera;
  // Hide the whole panel, not only its mirror: in the corner's double reflection the
  // view passes behind this panel, and its own back would block it.
  if(!plain){
   const leave=depth===0?reflectionStage.enter?.():null;depth++;m.parent.visible=false;
   try{reflect.call(m,renderer,scene,camera);}finally{m.parent.visible=true;depth--;leave?.();}
  }
  m.material.uniforms.plain.value=plain?1:0;
 };
 // The path tracer cannot read the shader; it gets a real mirror material instead.
 m.userData.traceMaterial=new THREE.MeshStandardMaterial({color:TINT,metalness:1,roughness:.02});
 return m;
}

const textures=new Map();
function ink(src){
 if(!textures.has(src)){const t=new THREE.TextureLoader().load(src);t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=8;textures.set(src,t);}
 return textures.get(src);
}

// One panel in its own frame: X right, Y up, mirror facing +Z at z=0.
function panel(name,image){
 const g=new THREE.Group(),{width:w,height:h,sheet,frame,bar}=PANEL;g.name=name;
 const face=mirror();face.name=name+'_mirror';
 const print=new THREE.Mesh(new THREE.PlaneGeometry(w,h),new THREE.MeshStandardMaterial({map:ink(image),transparent:true,roughness:.7,metalness:0,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2}));
 print.position.z=.0006;print.renderOrder=2;print.name=name+'_print';
 const back=new THREE.Mesh(new THREE.BoxGeometry(w,h,sheet-.0005),new THREE.MeshStandardMaterial({color:'#8d908d',roughness:.45,metalness:.3}));
 back.position.z=-.0005-(sheet-.0005)/2;back.name=name+'_sheet';back.castShadow=back.receiveShadow=true;
 const wood=new THREE.MeshStandardMaterial({color:'#c9a26c',roughness:.78,metalness:0});
 const beam=(bw,bh,x,y)=>{const m=new THREE.Mesh(new THREE.BoxGeometry(bw,bh,frame),wood);m.position.set(x,y,-sheet-frame/2);m.name=name+'_frame';m.castShadow=m.receiveShadow=true;g.add(m);};
 for(const s of [-1,1])beam(bar,h,s*(w-bar)/2,0);
 for(const y of [-(h-bar)/2,0,(h-bar)/2])beam(w-bar*2,bar,0,y);
 g.add(back,face,print);return g;
}

export function buildCta(def){
 const root=new THREE.Group(),mid=INNER-PANEL.width/2,z=PANEL.height/2;root.name='CTA';
 const place=(g,x,y,right,normal)=>{g.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(...right),new THREE.Vector3(0,0,1),new THREE.Vector3(...normal)));g.position.set(x,y,z);root.add(g);};
 place(panel('CTA_left',def.textures.left),mid,INNER,[1,0,0],[0,-1,0]);
 place(panel('CTA_right',def.textures.right),INNER,mid,[0,-1,0],[-1,0,0]);
 // Corner post closing the outside of the right angle.
 const t=PANEL.sheet+PANEL.frame,post=new THREE.Mesh(new THREE.BoxGeometry(t,t,PANEL.height),new THREE.MeshStandardMaterial({color:'#c39b65',roughness:.78}));
 post.position.set(INNER+t/2,INNER+t/2,z);post.name='CTA_post';post.castShadow=post.receiveShadow=true;root.add(post);
 return root;
}
// Shared ink textures stay cached; everything else belongs to this one copy.
export function disposeCta(root){
 root?.traverse(o=>{if(!o.isMesh)return;o.geometry.dispose();o.userData.traceMaterial?.dispose();if(o.isReflector)o.dispose();else o.material.dispose();});
}
