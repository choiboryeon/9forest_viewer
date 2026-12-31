import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import {SINK,SINK_SIZE,SINK_HULL,buildSinkStand} from '../src/sinkstand.js';

const def=JSON.parse(fs.readFileSync(new URL('../data/furniture.json',import.meta.url))).find(o=>o.id==='SINK');
const near=(a,b,e=1e-6)=>assert(Math.abs(a-b)<e,`${a} vs ${b}`);
test('Sink on a stand: timber is 900 mm high and the piece fills its catalogue size',()=>{
 const root=buildSinkStand();root.updateMatrixWorld(true);const timber=new THREE.Box3(),all=new THREE.Box3().setFromObject(root,true);
 root.traverse(m=>{if(!m.isMesh)return;for(const v of m.geometry.attributes.position.array)assert(Number.isFinite(v),m.name);if(/^stand_(base|top|leg)/.test(m.name))timber.expandByObject(m,true);});
 near(timber.max.z-timber.min.z,.9);near(all.min.z,0);near(timber.min.z,SINK.foot);
 const s=all.getSize(new THREE.Vector3()),c=all.getCenter(new THREE.Vector3());near(c.x,0,2e-3);near(c.y,0,2e-3);
 for(const [k,a] of [['width','x'],['depth','y'],['height','z']]){near(s[a],SINK_SIZE[k],2e-3);near(def.dimensions_m[k],SINK_SIZE[k],1e-3);}
 for(const p of SINK_HULL)for(const [i,k] of ['width','depth','height'].entries())assert(Math.abs(p[i])<=SINK_SIZE[k]/2+1e-9);
});
test('Sink on a stand: the bowl opens to the front and stays between the A-frames',()=>{
 const root=buildSinkStand();root.updateMatrixWorld(true);const box=n=>new THREE.Box3().setFromObject(root.getObjectByName(n),true);
 const rim=box('sink_rim'),bowl=box('sink_bowl');assert(bowl.max.y>rim.max.y);assert(rim.min.y<bowl.min.y);
 assert(bowl.min.x>-SINK.width/2&&bowl.max.x<SINK.width/2);
});
