import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import * as THREE from 'three';
import {muralCells,muralSpot,wallPoint} from '../src/mural.js';
const room=JSON.parse(fs.readFileSync(new URL('../data/nightshift-room.json',import.meta.url)));
const boxes=s=>room.meshes.filter(m=>m.group==='wall_'+s&&!/infill/.test(m.name)).map(m=>{const v=m.vertices.flat(),b=new THREE.Box3();for(let i=0;i<v.length;i+=3)b.expandByPoint(new THREE.Vector3(v[i],v[i+1],v[i+2]));return b;});
const area=c=>c.reduce((s,q)=>s+(q.u1-q.u0)*(q.v1-q.v0),0),near=(a,b)=>assert.ok(Math.abs(a-b)<1e-3,`${a} ${b}`);
test('on wall B the mural spans the wall and runs over the front of the pier',()=>{
 const s=muralSpot(5.5,1,6,4.6,4.6);assert.deepEqual(s,{side:'B',rotation:270,x:6,y:2.3});
 const c=muralCells(s,.5,4.6,1.32,boxes('B'));near(area(c),4.6*1.32);const p=c.filter(q=>q.out>.1);near(p[0].out,.12);near(p[0].u0,-1.5);near(p.at(-1).u1,-1.2);
});
test('nothing is drawn across the door or the window',()=>{
 near(area(muralCells(muralSpot(3.7,4.5,6,4.6,4.6),.5,4.6,1.32,boxes('A'))),(4.6-.9)*1.32);
 near(area(muralCells(muralSpot(.1,2.3,6,4.6,4.6),.5,4.6,1.32,boxes('D'))),4.6*1.32-1.6*.52);
});
test('it stays within the wall, and the pointer finds the wall it looks at',()=>{
 near(muralSpot(.5,.1,6,4.6,4.6).x,2.3);const h=wallPoint(new THREE.Vector3(3,2,1.5),new THREE.Vector3(1,0,0),6,4.6,3.5);assert.equal(h.side,'B');near(h.point.y,2);
});
