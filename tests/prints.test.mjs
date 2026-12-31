import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
globalThis.document??={createElementNS:()=>({addEventListener(){},removeEventListener(){},style:{}})};
const {BOOK,PRINT_SIZE,addPrints,buildPrints,printsOn}=await import('../src/prints.js');
const {TRESTLE}=await import('../src/trestle.js');
const defs=JSON.parse(fs.readFileSync(new URL('../data/furniture.json',import.meta.url))).filter(o=>['bookstack','book','leaflets'].includes(o.model));
const near=(a,b,e=.0006)=>assert.ok(Math.abs(a-b)<e,`${a} != ${b}`);

test('books and leaflets match their listed size, centred with the base at zero',()=>{
 assert.deepEqual([BOOK.width,BOOK.height,BOOK.spine],[.115,.175,.019]);assert.equal(defs.length,4);
 for(const o of defs){
  const b=new THREE.Box3().setFromObject(buildPrints(o),true),s=b.getSize(new THREE.Vector3()),c=b.getCenter(new THREE.Vector3()),d=o.dimensions_m;
  // Loose top sheets lie a little out of line with their pile.
  const e=o.model==='leaflets'?.008:.0006;near(s.x,d.width,e);near(s.y,d.depth,e);near(s.z,d.height);near(c.x,0,e);near(c.y,0,e);near(b.min.z,0);
  near(PRINT_SIZE[o.model].width,d.width);
  for(const f of [o.photo,...Object.values(o.textures)])assert.ok(fs.existsSync(new URL('../'+f,import.meta.url)),f);
 }
});
test('the cover wraps round: front up, spine on the left, back below',()=>{
 const g=buildPrints(defs.find(o=>o.id==='BOOKW')),n=name=>{const m=g.getObjectByName(name),a=m.geometry.attributes.normal;return [a.getX(0),a.getY(0),a.getZ(0)].map(Math.round);};
 assert.deepEqual([n('book_front'),n('book_back'),n('book_spine')].map(String),['0,0,1','0,0,-1','-1,0,0']);
 const uv=g.getObjectByName('book_front').geometry.attributes.uv;near(uv.getX(0),134/249);near(uv.getX(1),1);
});
test('the set lies inside the table top, apart, and is added once to older layouts',()=>{
 const set=printsOn({x:0,y:0,rotation:0}),size=t=>defs.find(o=>o.id===t).dimensions_m;
 for(const it of set){assert.ok(Math.abs(it.x)+size(it.type).width/2<TRESTLE.length/2);assert.ok(Math.abs(it.y)+size(it.type).depth/2<TRESTLE.depth/2);}
 for(let i=1;i<set.length;i++)assert.ok(set[i].x-set[i-1].x>(size(set[i].type).width+size(set[i-1].type).width)/2);
 const turned=printsOn({x:2,y:1,rotation:90})[0];near(turned.x,1.98);near(turned.y,.47);
 const once=addPrints({items:[{type:'T3',x:2,y:2,rotation:0}]});assert.equal(once.items.length,5);assert.equal(addPrints(once),once);
 assert.equal(addPrints({items:[{type:'CTA'}]}).items.length,1);
});
