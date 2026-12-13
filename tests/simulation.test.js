import assert from 'node:assert/strict';
import test from 'node:test';
import {pattern,createSimulation} from '../dist/fit/cloth.js';
import {project} from '../dist/project.js';
import {arm,createTorso} from '../dist/fit/body-form.js';
import {woven} from '../dist/fit/materials.js';
import {sewingSteps} from '../dist/fit/sewing-plan.js';

for(const pose of ['rest','lift']){
  test(`assembled mesh stays finite with aligned seams in ${pose}`,()=>{
    const fit=createSimulation({pose,thickness:project.material.thicknessMm,stiffness:project.material.stiffness/100});
    for(let n=0;n<70;n++)fit.step();
    assert.ok(fit.position.every(Number.isFinite));
    for(const [a,b] of pattern.seams){
      const gap=Math.hypot(...[0,1,2].map(k=>fit.position[a*3+k]-fit.position[b*3+k]));
      assert.ok(gap<.005,`${a} and ${b} gap: ${gap} mm`);
    }
    assert.ok(fit.bandPoints.every(ring=>ring.length&&ring.every(p=>p.every(Number.isFinite))));
  });
}
test('alternate mannequins move the fit and collision geometry without scaling the pattern',()=>{
  const settings={pose:'lift',thickness:project.material.thicknessMm,stiffness:project.material.stiffness/100};
  const reference=createSimulation(settings);
  for(let n=0;n<70;n++)reference.step();
  for(const form of project.mannequinPresets){
    const scale=form.height/980;
    assert.equal(arm(1,'lift',form.shoulderWidth,scale).shoulder[1],747*scale);
    const [chest]=createTorso(form)(646*scale);
    assert.ok(chest>createTorso(project.mannequin)(646)[0]);

    const fit=createSimulation({...settings,...form});
    const [a,b]=pattern.edges.find(([i,j])=>pattern.vertices[i][2]===0&&pattern.vertices[j][2]===0);
    const gap=(values,i,j)=>Math.hypot(...[0,1,2].map(axis=>values[i*3+axis]-values[j*3+axis]));
    assert.ok(Math.abs(gap(fit.initial,a,b)-gap(reference.initial,a,b))<.0001);
    if(form.height!==project.mannequin.height)assert.ok(fit.initial[a*3+1]>reference.initial[a*3+1]+40);

    for(let n=0;n<70;n++)fit.step();
    assert.ok(fit.position.every(Number.isFinite),form.id);
    assert.ok(pattern.seams.every(([i,j])=>gap(fit.position,i,j)<.005),form.id);
    assert.ok(fit.position.some((value,index)=>Math.abs(value-reference.position[index])>5));
  }
});

test('material calibration and eight finite flat sewing diagrams',()=>{
  const low=woven(0,project.material.thicknessMm),high=woven(1,project.material.thicknessMm);
  assert.ok(high.fold>low.fold);
  assert.equal(high.warp,project.material.warp);
  assert.equal(sewingSteps.length,8);
  for(const step of sewingSteps)for(const board of step.boards){
    for(const shape of [...board.pieces,...board.actions,...board.guides]){
      assert.ok(shape.points.length>=2&&shape.points.every(point=>point.length===2&&point.every(Number.isFinite)));
    }
  }
});
