import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {buildLegs,legExtent,planLegs} from '../src/legs.js';
const box=(w,d,h)=>[-1,1].flatMap(x=>[-1,1].flatMap(y=>[-1,1].map(z=>new THREE.Vector3(x*w/2,y*d/2,z*h/2))));
const verts=g=>{const p=g.attributes.position;return Array.from({length:p.count},(_,i)=>new THREE.Vector3().fromBufferAttribute(p,i));};
const near=(a,b,e=.002)=>assert.ok(Math.abs(a-b)<e,`${a} != ${b}`);

test('a flat rectangle gets a leg inside each corner',()=>{
 const p=planLegs(box(1.8,.9,.03));assert.equal(p.legs.length,4);assert.equal(p.rails.length,0);
 for(const [x,y] of p.legs){near(Math.abs(x),.9-p.timber/2);near(Math.abs(y),.45-p.timber/2);near(p.at(x,y),-.015);}
 const b=new THREE.Box3().setFromObject(buildLegs(p,.5,0),true);near(b.min.z,0,.003);near(b.max.z,.485);near(b.max.x,.9);near(b.max.y,.45);
 const e=legExtent(p,90);assert.ok(e.hx<.47&&e.hy>.87);
});
test('a triangle gets three legs, a disc four even ones',()=>{
 const tri=[[-.4,-.3],[.4,-.3],[0,.5]].flatMap(([x,y])=>[0,1].map(z=>new THREE.Vector3(x,y,z)));assert.equal(planLegs(tri).legs.length,3);
 const p=planLegs(verts(new THREE.CylinderGeometry(.3,.3,.1,48).rotateX(Math.PI/2)));assert.equal(p.legs.length,4);
 for(const [x,y] of p.legs){near(Math.abs(x),Math.abs(y));assert.ok(Math.hypot(x,y)<.3);}
});
test('a leaning slab gets legs cut to its slope',()=>{
 const p=planLegs(box(1,.6,.04).map(v=>v.applyEuler(new THREE.Euler(0,.3,0))));assert.equal(p.legs.length,4);
 const z=p.legs.map(([x,y])=>p.at(x,y));near(Math.max(...z)-Math.min(...z),(1*Math.cos(.3)-p.timber)*Math.tan(.3),.02);
});
test('thin edges and round undersides stand on a frame',()=>{
 for(const pts of [box(.96,.045,1.3),verts(new THREE.CylinderGeometry(.06,.06,1,32)),verts(new THREE.SphereGeometry(.15,32,24))]){
  const p=planLegs(pts),low=Math.min(...pts.map(v=>v.z));assert.equal(p.legs.length,4);assert.equal(p.rails.length,3);near(p.at(...p.rails[0].c),low,.004);
  const b=new THREE.Box3().setFromObject(buildLegs(p,.5-low,30),true);near(b.max.z,.5,.005);assert.ok(b.min.z>=0&&b.min.z<.004);
 }
});
test('an underside without clear corners gets a level frame',()=>{
 const pts=[[-.2,-.03],[.22,-.14],[.22,.14],[-.2,.03]].flatMap(([x,y])=>[0,.2].map(z=>new THREE.Vector3(x,y,z))),p=planLegs(pts);
 assert.equal(p.rails.length,3);assert.equal(p.legs.length,4);near(p.at(.2,.1),0);
});
test('the folded panel stands on three legs, one under each foot',async()=>{
 const {FOLD,FOLD_HULL,FOLD_FEET}=await import('../src/fold.js'),V=v=>new THREE.Vector3(...v),p=planLegs(FOLD_HULL.map(V),FOLD_FEET.map(V));assert.equal(p.legs.length,3);assert.equal(p.rails.length,0);
 const xs=FOLD.corners.map(c=>c[0]),ys=FOLD.corners.map(c=>c[1]),cx=(Math.min(...xs)+Math.max(...xs))/2,cy=(Math.min(...ys)+Math.max(...ys))/2;
 for(const [x,y] of FOLD.feet)assert.ok(p.legs.some(l=>Math.hypot(l[0]-x+cx,l[1]-y+cy)<.001));
 assert.notEqual(planLegs(FOLD_HULL.map(v=>V(v).applyEuler(new THREE.Euler(Math.PI/2,0,0))),FOLD_FEET.map(v=>V(v).applyEuler(new THREE.Euler(Math.PI/2,0,0)))).legs.length,0);
});
