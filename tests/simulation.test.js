import assert from 'node:assert/strict';
import test from 'node:test';
import {pattern,createSimulation} from '../dist/fit/cloth.js';
import {project} from '../dist/project.js';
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
