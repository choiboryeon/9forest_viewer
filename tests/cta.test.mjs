import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import {PANEL,CTA_SIZE,buildCta,reflectionStage,CTA_OUTLINE} from '../src/cta.js';

const def=JSON.parse(fs.readFileSync(new URL('../data/furniture.json',import.meta.url))).find(o=>o.id==='CTA');
THREE.TextureLoader.prototype.load=()=>new THREE.Texture();
const root=buildCta(def);root.updateMatrixWorld(true);
const mesh=name=>{let m;root.traverse(o=>{if(o.name===name)m=o;});return m;};
const normal=m=>new THREE.Vector3(0,0,1).transformDirection(m.matrixWorld);
const at=(m,u,v)=>m.localToWorld(new THREE.Vector3(u*PANEL.width/2,v*PANEL.height/2,0));

test('CTA panels are 0.9 x 1.8 m, stand on the floor and match the catalogue size',()=>{
 assert.equal(PANEL.width,.9);assert.equal(PANEL.height,1.8);
 const box=new THREE.Box3().setFromObject(root),s=box.getSize(new THREE.Vector3());
 assert(Math.abs(s.x-CTA_SIZE)<1e-6&&Math.abs(s.y-CTA_SIZE)<1e-6&&Math.abs(s.z-1.8)<1e-6,s.toArray().join());
 assert(Math.abs(box.min.z)<1e-6);
 assert(Math.abs(def.dimensions_m.width-CTA_SIZE)<1e-6&&def.dimensions_m.depth===def.dimensions_m.width&&def.dimensions_m.height===1.8);
});
test('CTA mirrors meet in a 90 degree inside corner without a gap',()=>{
 const l=mesh('CTA_left_mirror'),r=mesh('CTA_right_mirror');
 assert(Math.abs(normal(l).dot(normal(r)))<1e-9);
 // Seen from the front, the left panel's right edge is the right panel's left edge.
 for(const v of [-1,1])assert(at(l,1,v).distanceTo(at(r,-1,v))<1e-6);
 // Both faces look into the corner's open side.
 const open=at(l,-1,0).add(at(r,1,0)).multiplyScalar(.5);
 for(const m of [l,r])assert(open.clone().sub(m.getWorldPosition(new THREE.Vector3())).dot(normal(m))>0);
});
test('CTA reflections are drawn with the hidden walls back, once, and restored',()=>{
 const face=mesh('CTA_left_mirror'),wall={visible:false},seen=[];let entered=0;
 reflectionStage.enter=()=>{entered++;wall.visible=true;return ()=>{wall.visible=false;};};
 const camera=new THREE.PerspectiveCamera();camera.position.set(-2,-2,1);camera.up.set(0,0,1);camera.lookAt(0,0,.7);camera.updateMatrixWorld();
 const renderer={xr:{enabled:false},shadowMap:{autoUpdate:true},outputColorSpace:'srgb',autoClear:true,state:{buffers:{depth:{setMask(){}}},viewport(){}},getRenderTarget:()=>null,setRenderTarget(){},clear(){},
  render(scene,cam){seen.push(wall.visible);if(seen.length===1)mesh('CTA_right_mirror').onBeforeRender(renderer,scene,camera);}};
 face.onBeforeRender(renderer,new THREE.Scene(),camera);
 assert.deepEqual(seen,[true,true]);assert.equal(entered,1);assert.equal(wall.visible,false);
 reflectionStage.enter=null;
});
test('CTA outline gives the true lowest point at any tilt',()=>{
 const p=new THREE.Vector3();
 for(const [x,y,z] of [[30,0,90],[90,0,0],[0,-90,45],[-40,25,10],[180,0,0]]){
  const q=new THREE.Quaternion().setFromEuler(new THREE.Euler(x*Math.PI/180,y*Math.PI/180,z*Math.PI/180,'ZYX'));let real=Infinity;
  root.traverse(o=>{if(!o.isMesh)return;const a=o.geometry.attributes.position;for(let i=0;i<a.count;i++){p.fromBufferAttribute(a,i).applyMatrix4(o.matrixWorld);p.z-=PANEL.height/2;real=Math.min(real,p.applyQuaternion(q).z);}});
  const low=Math.min(...CTA_OUTLINE.flatMap(([u,v])=>[-1,1].map(k=>p.set(u,v,k*PANEL.height/2).applyQuaternion(q).z)));
  assert(Math.abs(low-real)<1e-6,`${x},${y},${z}: ${low} vs ${real}`);
 }
});
