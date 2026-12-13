import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const asset = path => pathToFileURL(resolve(process.argv[2], path));
const { project } = await import(asset('project.js'));
const { default: garment } = await import(asset('fit/barn-data.js'));
const { body, setSeedForm } = await import(asset('fit/shell-seed.js'));
const { createFormDistance } = await import(asset('fit/mannequin.js'));
const [[neckX, neckY], [tipX, tipY]] = garment.edges.front.shoulder;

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
  }
}
