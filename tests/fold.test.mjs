import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import {FOLD,FOLD_SIZE,FOLD_HULL,buildFold} from '../src/fold.js';

const def=JSON.parse(fs.readFileSync(new URL('../data/furniture.json',import.meta.url))).find(o=>o.id==='FOLD');
const near=(a,b,e=1e-6)=>assert(Math.abs(a-b)<e,`${a} vs ${b}`);
test('Folded panel: 1100 mm high, 400 mm back side, acute fold, standing on its feet',()=>{
 const load=THREE.TextureLoader.prototype.load;THREE.TextureLoader.prototype.load=()=>new THREE.Texture();
 let root;try{root=buildFold(def);}finally{THREE.TextureLoader.prototype.load=load;}
 root.updateMatrixWorld(true);const box=n=>new THREE.Box3().setFromObject(n?root.getObjectByName(n):root,true),size=b=>b.getSize(new THREE.Vector3());
 const back=size(box('fold_back')),front=size(box('fold_front'));near(back.z,1.1);near(Math.hypot(back.x,back.y),.4);near(front.x,.5);near(front.z,1.1);
 assert(FOLD.angle<90);near(box('fold_back').max.x,box('fold_front').max.x);
 const all=box();near(all.min.z,0);
 for(const [k,a] of [['width','x'],['depth','y'],['height','z']]){near(size(all)[a],FOLD_SIZE[k],1e-3);near(def.dimensions_m[k],FOLD_SIZE[k]);}
 for(const p of FOLD_HULL){assert(Math.abs(p[0])<=FOLD_SIZE.width/2+1e-9);assert(Math.abs(p[1])<=FOLD_SIZE.depth/2+1e-9);assert(Math.abs(p[2])<=FOLD_SIZE.height/2+1e-9);}
});
