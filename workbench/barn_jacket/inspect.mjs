import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [site, encodedOptions] = process.argv.slice(2);
const options = JSON.parse(encodedOptions);
const asset = path => pathToFileURL(resolve(site, path));
const { project } = await import(asset('project.js'));
const { default: garment } = await import(asset('fit/barn-data.js'));
const { body, makeSleeve, setSeedForm } = await import(asset('fit/shell-seed.js'));
const { createFormSurfaceDistance } = await import(asset('fit/mannequin.js'));
if (!createFormSurfaceDistance) throw new Error('Rebuild the site with the current workbench before inspecting it');
const forms = new Map([['reference', project.mannequin], ...project.mannequinPresets.map(form => [form.id, form])]);
const formIds = options.forms ?? [...forms.keys()];
const sampleStepMm = 2;
const [[neckX], [, tipY]] = garment.edges.front.shoulder;
const [, underarmY] = garment.edges.front.arm.at(-1);
const [, capBaseY] = garment.edges.sleeve.under_back[0];
const round = value => Number(value.toFixed(3));

function regionOf(part, x, y) {
  if (part === 'sleeve') return y <= capBaseY ? 'sleeve-cap' : 'sleeve-tube';
  if (y <= tipY + 14 && x >= neckX) return 'shoulder';
  return y <= underarmY ? 'upper-bodice' : 'lower-bodice';
}

function inspectPanel(part, side, transform, distance) {
  const coords = garment.mesh[part];
  const regions = new Map();
  function sample(x, y, z, paperX, paperY) {
    const region = regionOf(part, paperX, paperY);
    if (!options.regions.includes(region)) return;
    if (!regions.has(region)) {
      regions.set(region, { region, samples: 0, penetratingSamples: 0, maxPenetrationMm: 0 });
    }
    const row = regions.get(region);
    const depth = -distance(x, y, z);
    row.samples++;
    if (depth > options.toleranceMm) row.penetratingSamples++;
    if (depth > row.maxPenetrationMm) {
      row.maxPenetrationMm = depth;
      row.worst = { paperMm: [paperX, paperY].map(round), worldMm: [x, y, z].map(round) };
    }
  }

  // Interpolate the actual 3D triangle, including the space between vertices.
  for (let i = 0; i < coords.length; i += 6) {
    const ts = [];
    for (let j = i; j < i + 6; j += 2) {
      const x = coords[j], y = coords[j + 1];
      ts.push([...transform(x, y).map(Math.fround), x, y]);
    }
    const [a, b, c] = ts;
    const edge = (u, v) => Math.hypot(u[0] - v[0], u[1] - v[1], u[2] - v[2]);
    const steps = Math.max(1, Math.ceil(Math.max(edge(a, b), edge(b, c), edge(c, a)) / sampleStepMm));
    function at(u, v) {
      sample(...a.map((value, j) => value + u * (b[j] - value) + v * (c[j] - value)));
    }
    at(1 / 3, 1 / 3);
    for (let u = 0; u <= steps; u++) {
      for (let v = 0; v <= steps - u; v++) at(u / steps, v / steps);
    }
  }
  return [...regions.values()].map(row => ({
    panel: side + ':' + part, ...row, maxPenetrationMm: round(row.maxPenetrationMm),
  }));
}

const runs = [];
for (const formId of formIds) {
  const form = forms.get(formId);
  if (!form) throw new Error('Unknown mannequin: ' + formId);
  for (const pose of options.poses) {
    setSeedForm(form, pose);
    const distance = createFormSurfaceDistance(form, pose);
    const regions = [];
    for (const side of [-1, 1]) {
      regions.push(...inspectPanel('front', side, (x, y) => body(x, y, side), distance),
                   ...inspectPanel('back', side, (x, y) => body(x, y, side, true), distance),
                   ...inspectPanel('sleeve', side, makeSleeve(side, pose), distance));
    }
    runs.push({ form: formId, pose, ok: regions.every(row => row.penetratingSamples === 0), regions });
  }
}
console.log(JSON.stringify({ ...options, forms: formIds, ok: runs.every(run => run.ok), sampleStepMm, runs }));
