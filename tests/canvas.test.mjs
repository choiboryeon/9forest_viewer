import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import {canvasGeometry,upgradeCanvas} from '../src/canvas.js';

const def=JSON.parse(fs.readFileSync(new URL('../data/furniture.json',import.meta.url))).find(o=>o.id==='CANVAS');
const near=(a,b,e=1e-6)=>assert(Math.abs(a-b)<e,`${a} vs ${b}`);

test('Canvas: 960 x 1300 mm, picture upright and facing -Y, sides taken from its edges',()=>{
 const {width,depth,height}=def.dimensions_m;near(width,.96);near(height,1.3);
 const g=canvasGeometry(width,height,depth);g.computeBoundingBox();const s=g.boundingBox.getSize(new THREE.Vector3());near(s.x,.96);near(s.y,depth);near(s.z,1.3);near(g.boundingBox.min.z,0);
 const p=g.attributes.position,uv=g.attributes.uv,n=g.attributes.normal;let front=0;
 for(let i=0;i<p.count;i++){for(const v of [uv.getX(i),uv.getY(i)])assert(v>-1e-6&&v<1+1e-6);if(n.getY(i)<-.5){front++;near(uv.getX(i),p.getX(i)>0?1:0);near(uv.getY(i),p.getZ(i)>.6?1:0);}}
 assert.equal(front,4);
});
test('Canvas: a layout saved with the wall version keeps its place',()=>{
 const old={items:[{type:'R01'}],artworks:[{type:'CANVAS',x:2.3,y:4.6,rotation:270,center:1.2}]},now=upgradeCanvas(old,def);
 assert.equal(now.artworks.length,0);assert.equal(now.items.length,2);assert.equal(old.items.length,1);
 const c=now.items[1];near(c.x,2.3);near(c.y,4.6-def.dimensions_m.depth/2);near(c.height,.55);assert.equal(c.rotation,0);assert.equal(c.mode,'free');
 assert.equal(upgradeCanvas({items:[]},def).items.length,0);
});
test('Large canvas: 1300 x 1620 mm with its picture in the same proportion',()=>{
 const big=JSON.parse(fs.readFileSync(new URL('../data/furniture.json',import.meta.url))).find(o=>o.id==='CANVAS162');
 near(big.dimensions_m.width,1.3);near(big.dimensions_m.height,1.62);assert.equal(big.model,'canvas');
 assert(fs.existsSync(new URL('../'+big.textures.face,import.meta.url)));
});
