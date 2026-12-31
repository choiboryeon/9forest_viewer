import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import {HUBCAP,HUBCAP_SIZE,HUBCAP_HULL,buildHubcap} from '../src/hubcap.js';

const def=JSON.parse(fs.readFileSync(new URL('../data/objects.json',import.meta.url))).find(o=>o.id==='R07');
const near=(a,b,e=1e-6)=>assert(Math.abs(a-b)<e,`${a} vs ${b}`);
test('Wheel cover: 500 mm across, ten teeth and bolts, face up on the floor',()=>{
 const load=THREE.TextureLoader.prototype.load;THREE.TextureLoader.prototype.load=()=>new THREE.Texture();
 let root;try{root=buildHubcap(def);}finally{THREE.TextureLoader.prototype.load=load;}
 let reach=0,bolts=0;const all=new THREE.Box3().setFromObject(root,true),size=all.getSize(new THREE.Vector3());
 root.traverse(m=>{if(!m.isMesh)return;if(m.name==='hubcap_bolt')bolts++;const p=m.geometry.attributes.position;for(let i=0;i<p.count;i++){assert(Number.isFinite(p.getZ(i)),m.name);reach=Math.max(reach,Math.hypot(p.getX(i),p.getY(i)));}});
 near(reach*2,.5,1e-6);assert.equal(bolts,HUBCAP.teeth);near(all.min.z,0,1e-6);
 for(const [k,a] of [['width','x'],['depth','y'],['height','z']]){near(size[a],HUBCAP_SIZE[k],1e-3);near(def.dimensions_m[k],HUBCAP_SIZE[k],1e-3);}
 for(const p of HUBCAP_HULL)for(const [i,k] of ['width','depth','height'].entries())assert(Math.abs(p[i])<=HUBCAP_SIZE[k]/2+1e-9);
});
