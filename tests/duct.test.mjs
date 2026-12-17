import test from 'node:test';
import assert from 'node:assert/strict';
import {planDuct,normalizeDuctParams} from '../src/duct.js';
const params={seed:780,complexity:8,type:'mix',mode:'floor',W:8,D:5,H:5.7};
test('Same seed and parameters give the same ducts',()=>{
  const a=planDuct(params),b=planDuct(params);
  assert.deepEqual(a.stats,b.stats);
  assert.deepEqual(a.samples,b.samples);
  assert(a.totals.ducts>0&&a.totals.length>1);
});
test('Duct centrelines stay inside their W×D×H region',()=>{
  for(const mode of ['floor','wall','ceiling','mixed'])for(const seed of [1,2,3]){
    const p=planDuct({...params,mode,seed});
    for(const [x,y,z,r] of p.samples){
      assert(x-r>=-params.W/2-1e-6&&x+r<=params.W/2+1e-6,`x ${mode}`);
      // Wall and ceiling ends run into the back face / top face they connect to.
      assert(z>=-params.D/2-1e-6&&z+r<=params.D/2+1e-6,`z ${mode}`);
      assert(y>=-1e-6&&y<=params.H+1e-6,`y ${mode}`);
    }
  }
});
test('Placed objects inside the region are avoided when generating',()=>{
  const box={x0:-1,x1:1,y0:0,y1:1.5,z0:-1,z1:1};
  const hits=p=>p.samples.filter(([x,y,z,r])=>x>box.x0-r&&x<box.x1+r&&y>box.y0-r&&y<box.y1+r&&z>box.z0-r&&z<box.z1+r).length;
  let without=0,withObstacle=0;
  for(let seed=1;seed<=12;seed++){without+=hits(planDuct({...params,seed,avoid:false},[box]));withObstacle+=hits(planDuct({...params,seed,avoid:true},[box]));}
  assert(without>0,'the test box lies on duct routes when ignored');
  assert(withObstacle<without/4,`avoidance should remove most hits (${withObstacle} vs ${without})`);
});
test('Parameters are clamped to the simulator ranges',()=>{
  const p=normalizeDuctParams({complexity:40,diameter:0,count:3.6,W:1,type:'bad',seed:'abc'});
  assert.equal(p.complexity,10);assert.equal(p.diameter,.2);assert.equal(p.count,4);assert.equal(p.W,2);assert.equal(p.type,'auto');assert.equal(p.seed,1);
});
const pipe={profile:'pipe',seed:42,complexity:6,mode:'floor',W:2.4,D:1.6,H:2.2};
test('Pipe profile uses the R01 곡관 파이프 spec at room scale',()=>{
  const p=normalizeDuctParams({profile:'pipe',diameter:.9,type:'flex',W:20});
  assert.equal(p.diameter,.11);assert.equal(p.type,'pipe');assert.equal(p.W,8);assert.equal(p.D,1.6);assert.equal(p.H,2.2);
  for(const mode of ['floor','wall','ceiling','mixed'])for(const seed of [1,2,3,4]){
    const plan=planDuct({...pipe,mode,seed});
    assert.equal(plan.scale,.25);assert.equal(plan.typeMode,'pipe');
    for(const [x,y,z,r] of plan.samples){
      assert(Math.abs(r-.055)<1e-9,'every run is Ø110');
      assert(x-r>=-pipe.W/2-1e-6&&x+r<=pipe.W/2+1e-6&&z>=-pipe.D/2-1e-6&&z+r<=pipe.D/2+1e-6&&y>=-1e-6&&y<=pipe.H+1e-6,`inside ${mode}`);
    }
  }
  assert(planDuct(pipe).totals.length>.5);
});
test('Pipe routes avoid a desk inside a small region',()=>{
  const desk={x0:-.4,x1:.4,y0:0,y1:.75,z0:-.3,z1:.3};
  const hits=p=>p.samples.filter(([x,y,z,r])=>x>desk.x0-r&&x<desk.x1+r&&y>desk.y0-r&&y<desk.y1+r&&z>desk.z0-r&&z<desk.z1+r).length;
  let without=0,withObstacle=0;
  for(let seed=1;seed<=12;seed++){without+=hits(planDuct({...pipe,seed,avoid:false},[desk]));withObstacle+=hits(planDuct({...pipe,seed,avoid:true},[desk]));}
  assert(without>0);assert(withObstacle<without/4,`${withObstacle} vs ${without}`);
});
test('Duct profile is unchanged by default',()=>{
  const p=normalizeDuctParams({});assert.equal(p.profile,'duct');assert.equal(planDuct({...params}).scale,1);
});
test('Pipes really fill the width, height and depth the user sets',()=>{
  for(const mode of ['floor','wall','ceiling'])for(const D of [1,3,4.4]){
    const size=[2.4,2.4,D],mean=[0,0,0],n=12;
    for(let seed=1;seed<=n;seed++){
      const p=planDuct({profile:'pipe',seed:seed*7919,mode,complexity:4,W:2.4,D,H:2.4});
      size.forEach((S,i)=>{mean[i]+=(Math.max(...p.samples.map(s=>s[i]+s[3]))-Math.min(...p.samples.map(s=>s[i]-s[3])))/S/n;});
    }
    mean.forEach((m,i)=>assert(m>.75,`${mode} depth ${D}: ${'WHD'[i]} only ${Math.round(m*100)}% used`));
  }
});
