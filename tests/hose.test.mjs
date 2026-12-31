import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import {HOLES,buildHose,hosePath,isHose} from '../src/hose.js';
import {SINK} from '../src/sinkstand.js';
import {FOLD} from '../src/fold.js';
import {VENT} from '../src/ventpipe.js';
const defs=JSON.parse(fs.readFileSync(new URL('../data/furniture.json',import.meta.url))).filter(isHose),V=(...a)=>new THREE.Vector3(...a),near=(a,b,e=1e-6)=>assert.ok(Math.abs(a-b)<e,`${a} vs ${b}`);

test('holes measure 160, 120 and 400 mm and each duct fits its own',()=>{
 near((SINK.drain.r-.012)*2,.16);near(VENT.pipe*2,.12);near(FOLD.opening.lip*2,.4);assert.equal(defs.length,3);
 for(const [host,hole] of [['SINK',.16],['VENT',.12],['FOLD',.4]]){const o=defs.find(d=>d.host===host);assert.ok(o.hose.radius*2>=hole&&o.hose.radius*2<hole+.005);near(o.dimensions_m.width,2*(o.hose.radius+o.hose.ridge));near(HOLES[host].dir.length(),1);}
});
test('the tube leaves along both ends, stays above the floor and never kinks',()=>{
 for(const o of defs){
  const R=o.dimensions_m.width/2,a=V(0,0,.65),da=V(0,-1,0),b=V(.3,-1.4,R),db=V(.3,-.95,0).normalize(),h=hosePath(a,da,b,db,R);
  near(h[0].distanceTo(a),0);near(h.at(-1).distanceTo(b),0);near(h[1].clone().sub(h[0]).normalize().dot(da),1,1e-3);near(h.at(-1).clone().sub(h.at(-2)).normalize().dot(db),1,1e-3);
  for(let i=1;i<h.length-1;i++){
   assert.ok(h[i].z>=R-1e-6);const p=h[i].clone().sub(h[i-1]),q=h[i+1].clone().sub(h[i]),bend=p.length()/Math.max(1e-6,p.angleTo(q));assert.ok(bend>R*1.1,`${o.id} bends at ${bend}`);
  }
 }
});
test('a duct without its piece is still drawn, and stays in the room',()=>{
 const o=defs[0],R=o.dimensions_m.width/2,g=buildHose(o,null,V(.3,.3,R),V(-1,0,0),{bounds:[0,0,6,4.6]}),b=new THREE.Box3().setFromObject(g,true);
 assert.ok(g.userData.length>.8);assert.ok(b.min.x>-.02&&b.min.y>-.02&&b.min.z>-.01);
});
test('a duct is led round a panel instead of through it',async()=>{
 const {routeHose}=await import('../src/hose.js'),{Cloud,penetration}=await import('../src/hose-route.js'),pts=[];
 for(let x=1.4;x<=2.6;x+=.03)for(let z=0;z<=1.4;z+=.03)pts.push([x,2,z]);
 const R=.085,hole={at:V(2,1,.5),dir:V(0,1,0)},end=V(2,3.2,R),r=routeHose([hole],end,V(0,1,0),R,pts,{bounds:[0,0,4,4]});
 assert.ok(r.hit<.015,`cuts in by ${r.hit}`);assert.ok(penetration(r.path,new Cloud(pts),R)<.015);near(r.path[0].distanceTo(hole.at),0);near(r.path.at(-1).distanceTo(end),0);
});
test('a duct leaves the sink on the side where its mouth lies',()=>{
 const {at,dir,front}=HOLES.SINK;assert.ok(dir.y>.5);assert.ok(front.distanceTo(at)<.02);
});
