import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import {TRESTLE_SIZE,trestleTable} from '../src/trestle.js';

test('Trestle table: 1500 x 30 mm top on 700 mm trestles, matching the catalogue size',()=>{
 const def=JSON.parse(fs.readFileSync(new URL('../data/furniture.json',import.meta.url))).find(o=>o.id==='T3'),root=trestleTable();
 const box=o=>new THREE.Box3().setFromObject(o),near=(a,b)=>assert(Math.abs(a-b)<1e-6,`${a} vs ${b}`);
 const top=box(root.getObjectByName('table_top'));near(top.max.x-top.min.x,1.5);near(top.max.z-top.min.z,.03);near(top.min.z,.7);
 const all=box(root),size=all.getSize(new THREE.Vector3());near(all.min.z,0);
 for(const [k,a] of [['width','x'],['depth','y'],['height','z']]){near(size[a],TRESTLE_SIZE[k]);near(def.dimensions_m[k],TRESTLE_SIZE[k]);}
});
