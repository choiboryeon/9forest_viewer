import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import {PANEL,CTA_SIZE,buildCta} from '../src/cta.js';

const def=JSON.parse(fs.readFileSync(new URL('../data/furniture.json',import.meta.url))).find(o=>o.id==='CTA');
THREE.TextureLoader.prototype.load=()=>new THREE.Texture();
const root=buildCta(def);root.updateMatrixWorld(true);
const mesh=name=>{let m;root.traverse(o=>{if(o.name===name)m=o;});return m;};
const normal=m=>new THREE.Vector3(0,0,1).transformDirection(m.matrixWorld);
const at=(m,u,v)=>m.localToWorld(new THREE.Vector3(u*PANEL.width/2,v*PANEL.height/2,0));

test('CTA panels are 0.7 x 1.4 m, stand on the floor and match the catalogue size',()=>{
 assert.equal(PANEL.width,.7);assert.equal(PANEL.height,1.4);
 const box=new THREE.Box3().setFromObject(root),s=box.getSize(new THREE.Vector3());
 assert(Math.abs(s.x-CTA_SIZE)<1e-6&&Math.abs(s.y-CTA_SIZE)<1e-6&&Math.abs(s.z-1.4)<1e-6,s.toArray().join());
 assert(Math.abs(box.min.z)<1e-6);
 assert(Math.abs(def.dimensions_m.width-CTA_SIZE)<1e-6&&def.dimensions_m.depth===def.dimensions_m.width&&def.dimensions_m.height===1.4);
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
