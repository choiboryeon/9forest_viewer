import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import {VENT_SIZE,VENT_HULL,buildVentPipe} from '../src/ventpipe.js';

const read=n=>JSON.parse(fs.readFileSync(new URL('../data/'+n,import.meta.url)));
const near=(a,b,e=1e-6)=>assert(Math.abs(a-b)<e,`${a} vs ${b}`);
test('Vent and pipe on a stand: timber is 1200 mm high, the whole piece fills its catalogue size',()=>{
 const objects=read('objects.json'),def=read('furniture.json').find(o=>o.id==='VENT'),root=buildVentPipe((objects.objects||objects).find(o=>o.id==='R03'));
 root.updateMatrixWorld(true);const timber=new THREE.Box3(),seat=[],all=new THREE.Box3().setFromObject(root,true);
 root.traverse(m=>{if(!m.isMesh)return;for(const v of m.geometry.attributes.position.array)assert(Number.isFinite(v),m.name);if(/^stand_(base|top|leg|saddle)/.test(m.name))timber.expandByObject(m,true);if(m.name==='stand_saddle')seat.push(new THREE.Box3().setFromObject(m,true));});
 near(timber.max.z-timber.min.z,1.2);near(all.min.z,0);
 for(const b of seat){near(b.max.y-b.min.y,.207);near(b.max.z,timber.max.z);assert(b.max.x-b.min.x<.023);}
 const s=all.getSize(new THREE.Vector3()),c=all.getCenter(new THREE.Vector3());near(c.x,0,2e-3);near(c.y,0,2e-3);
 for(const [k,a] of [['width','x'],['depth','y'],['height','z']]){near(s[a],VENT_SIZE[k],2e-3);near(def.dimensions_m[k],VENT_SIZE[k],1e-3);}
 for(const p of VENT_HULL)for(const [i,k] of ['width','depth','height'].entries())assert(Math.abs(p[i])<=VENT_SIZE[k]/2+1e-9);
});
test('Vent and pipe on a stand: elbows join the level run to the upright pipes',()=>{
 const objects=read('objects.json'),root=buildVentPipe((objects.objects||objects).find(o=>o.id==='R03'));root.updateMatrixWorld(true);
 const boxes=n=>{const l=[];root.traverse(m=>{if(m.name===n)l.push(new THREE.Box3().setFromObject(m,true));});return l;};
 const [run]=boxes('pipe_run'),[stub]=boxes('pipe_stub'),[drop]=boxes('pipe_drop'),[l,r]=boxes('elbow');
 near(l.max.x,run.min.x,1e-3);near(l.max.z,stub.min.z,1e-3);near(r.min.x,run.max.x,1e-3);near(r.min.z,drop.max.z,1e-3);
});
