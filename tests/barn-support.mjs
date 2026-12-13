import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const asset = path => pathToFileURL(resolve(process.argv[2], path));
const { project } = await import(asset('project.js'));
const { default: garment } = await import(asset('fit/barn-data.js'));
const { body, makeSleeve, setSeedForm } = await import(asset('fit/shell-seed.js'));
const { createFormDistance, createFormSurfaceDistance, createMannequin } = await import(asset('fit/mannequin.js'));
const { Scene } = await import(asset('fit/three.module.js'));
const [[neckX, neckY], [tipX, tipY]] = garment.edges.front.shoulder;
const [[frontCuff], [frontUnderarm, capBaseY]] = garment.edges.sleeve.under_front;
const [[backUnderarm], [backCuff, cuffY]] = garment.edges.sleeve.under_back;
const midSleeveY = (capBaseY + cuffY) / 2;
const frontEdge = (frontUnderarm + frontCuff) / 2;
const backEdge = (backUnderarm + backCuff) / 2;
const sleeveCenter = (frontCuff + backCuff) / 4;
const separation = (a, b) => Math.hypot(...a.map((value, axis) => value - b[axis]));

const mannequin = createMannequin(new Scene());
mannequin.rebuild(project.mannequin, 'lift');
const surfaceDistance = createFormSurfaceDistance(project.mannequin, 'lift');
const vertices = mannequin.group.children[0].geometry.attributes.position;
assert(vertices.count > 1_000);
for (let i = 0; i < vertices.count; i += 101) {
  assert(Math.abs(surfaceDistance(vertices.getX(i), vertices.getY(i), vertices.getZ(i))) < .001,
    'inspection surface disagrees with the rendered mannequin');
}

for (const form of [project.mannequin, ...project.mannequinPresets]) {
  for (const pose of ['lift', 'rest']) {
    setSeedForm(form, pose);
    const distance = createFormDistance(form, pose);
    const label = (form.id ?? 'reference') + ' ' + pose;
    for (const fraction of [.5, .8]) {
      const x = neckX + fraction * (tipX - neckX);
      const y = neckY + fraction * (tipY - neckY);
      const [sx, sy, sz] = body(x, y, 1);
      assert(distance(sy)(sx, sz) > 0, label + ' shoulder penetrates the form');
      assert(distance(sy - 17)(sx, sz) < 0, label + ' shoulder floats over the form');
    }
    const [cx, cy, cz] = body(30, 110, 1);
    assert(distance(cy)(cx, cz) > 0, label + ' chest penetrates the form');
    assert(distance(cy)(cx, cz - 26) < 0, label + ' chest floats in front of the form');
    const sleeve = makeSleeve(1, pose);
    const front = sleeve(frontEdge, midSleeveY);
    const back = sleeve(backEdge, midSleeveY);
    const opposite = sleeve(sleeveCenter, midSleeveY);
    assert(separation(front, back) < 1e-6, label + ' sleeve underarm seam is open');
    assert(Math.abs(separation(front, opposite) * Math.PI - (backEdge - frontEdge)) < 1e-6,
      label + ' sleeve section does not follow the pattern circumference');
  }
}
