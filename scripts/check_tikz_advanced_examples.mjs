import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { advancedExamples } from '../tikz/advanced-examples.mjs';
import { studioExamples, exampleDocumentSource, examplePreviewName } from '../tikz/examples-gallery.mjs';
import { figureCandidates } from '../tikz/figure-insert.mjs';
import { parseTikz } from '../tikz/source.mjs';
import { readDiagram } from '../tikz/diagram-model.mjs';
import { e8Projection } from '../tikz/coxeter-plane.mjs';
import { readPlot } from '../tikz/plot-model.mjs';

const source = new Map(advancedExamples.map(([title, load]) => [title, load()]));
const objects = (title) => parseTikz(source.get(title)).objects;
const near = (actual, expected, tolerance = 0.00004) =>
  assert.ok(Math.abs(actual - expected) < tolerance, actual + ' should be close to ' + expected);
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

const e8 = e8Projection();
const ip = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
assert.equal(e8.roots.length, 240);
assert.equal(new Set(e8.roots.map((r) => r.join(','))).size, 240);
assert.equal(new Set(e8.successor).size, 240);
for (const r of e8.roots) near(ip(r, r), 2, 1e-12);
near(ip(e8.axes[0], e8.axes[0]), 1, 1e-12);
near(ip(e8.axes[1], e8.axes[1]), 1, 1e-12);
near(ip(e8.axes[0], e8.axes[1]), 0, 1e-12);
assert.equal(e8.radii.length, 8);
const theta = (2 * Math.PI) / 30,
  rootIndex = new Map(e8.roots.map((r, i) => [r.join(','), i]));
const selected = new Set(e8.edges.map(([i, j]) => [i, j].join(',')));
assert.equal(selected.size, 840);
let incidenceCount = 0;
for (let i = 0; i < 240; i++) {
  const orbit = new Set();
  let pos = i;
  while (!orbit.has(pos)) {
    orbit.add(pos);
    pos = e8.successor[pos];
  }
  assert.equal(pos, i);
  assert.equal(orbit.size, 30);
  assert.equal(new Set([...orbit].map((k) => e8.rings[k])).size, 1);
  assert.equal(e8.rings.filter((r) => r === e8.rings[i]).length, 30);
  const [x, y] = e8.points[i],
    [u, v] = e8.points[e8.successor[i]];
  near(x * Math.cos(theta) - y * Math.sin(theta), u, 1e-12);
  near(x * Math.sin(theta) + y * Math.cos(theta), v, 1e-12);
  const neighbors = e8.roots.map((r, j) => (ip(r, e8.roots[i]) === 1 ? j : -1)).filter((j) => j >= 0);
  assert.equal(neighbors.length, 56);
  for (const j of neighbors.filter((j) => i < j)) {
    incidenceCount++;
    const delta = e8.roots[i].map((x, k) => x - e8.roots[j][k]);
    const k = rootIndex.get(delta.join(','));
    assert.ok(Number.isInteger(k));
    assert.equal(selected.has(i + ',' + j), e8.rings[k] === 0);
  }
}
assert.equal(incidenceCount, 6720);
const drawnE8 = objects('E8 Coxeter plane');
assert.equal(drawnE8.filter((o) => o.type === 'line').length, 840);
assert.equal(drawnE8.filter((o) => o.type === 'circle').length, 248);

const [outer, ...packing] = objects('Integral Apollonian packing').filter((obj) => obj.type === 'circle');
assert.ok(packing.length > 100);
for (const a of packing) {
  const gap = outer.r - a.r - dist(a, outer);
  let tangent = Number(Math.abs(gap) < 0.00003);
  assert.ok(gap >= -0.00003);
  near(outer.r / a.r, Math.round(outer.r / a.r), 0.015);
  for (const b of packing) {
    if (b === a) continue;
    const ab = dist(a, b) - a.r - b.r;
    assert.ok(ab >= -0.00003, 'Overlapping circles');
    if (Math.abs(ab) < 0.00003) tangent++;
  }
  assert.ok(tangent >= 3, 'Every reflected circle has three tangent parents');
}

const construction = objects('Pappus configuration');
const intersections = construction.filter((obj) => obj.type === 'circle' && obj.r > 0.06);
assert.equal(intersections.length, 3);
for (const p of intersections) {
  const incidences = construction.filter((obj) => {
    if (obj.type !== 'line') return false;
    const dx = obj.x2 - obj.x,
      dy = obj.y2 - obj.y;
    return Math.abs(dx * (p.y - obj.y) - dy * (p.x - obj.x)) / Math.hypot(dx, dy) < 0.00002;
  });
  assert.equal(incidences.length, 3);
}

const diagram = readDiagram(source.get('Subquotient nine lemma'));
assert.equal(diagram.nodes.length, 21);
assert.equal(diagram.arrows.length, 24);
const lattice = objects('Boolean lattice B4');
assert.equal(lattice.filter((o) => o.type === 'label').length, 16);
assert.equal(lattice.filter((o) => o.type === 'line').length, 32);
assert.equal(objects('Second barycentric subdivision').filter((o) => o.closed).length, 36);

const phase = objects('Pendulum separatrix').filter((o) => o.type === 'path');
assert.equal(phase.length, 14);
for (const { points } of phase) {
  const energies = points.map(({ x, y }) => (y / 0.87) ** 2 / 2 + 1 - Math.cos(x / 1.23));
  for (const h of energies) near(h, energies[0], 0.00005);
}

const densities = objects('Dirichlet simplex contours').filter((o) => o.points?.length > 100);
assert.equal(densities.length, 6);
densities.forEach(({ points }, i) => {
  for (const p of points) {
    const z = p.y / (3 * Math.sqrt(3)),
      x = (1 - z - p.x / 3) / 2,
      y = 1 - z - x;
    near(120 * x * y * z, [0.36, 1.08, 2.04, 3, 3.84, 4.26][i], 0.00005);
  }
});

const model = readPlot(source.get('Elliptic curve addition')).axes[0];
for (const { anchor, text } of model.marks) {
  const x = Number(anchor.x),
    y = Number(anchor.y);
  near(y * y, x ** 3 - 4 * x + 1);
  near(text === '$P+Q$' ? -y : y, x + 1);
}
const sums = readPlot(source.get('Gibbs phenomenon')).axes[0].curves;
assert.deepEqual(
  sums.map((c) => c.label || ''),
  ['$S_{1}$', '$S_{5}$', '$S_{15}$', '', ''],
);
const previews = new Set();
for (const sample of studioExamples) {
  const [title, , collection] = sample;
  const name = examplePreviewName(title);
  assert.ok(!previews.has(name), 'Duplicate example link or preview for ' + title);
  previews.add(name);
  const svg = await readFile(new URL('../tikz/example-previews/' + name, import.meta.url), 'utf8');
  assert.match(svg, /<svg\b/);
  assert.match(svg.split('</defs>').at(-1), /<path\b/);
  const [candidate, ...others] = figureCandidates({
    title,
    source: await exampleDocumentSource(sample),
    assets: {},
  });
  assert.equal(others.length, 0, title);
  assert.ok(['geometry', 'plot', 'surface', 'scene3d', 'diagram'].includes(candidate?.kind), title);
  if (collection === 'Surface plots') assert.equal(candidate.kind, 'surface', title);
}
console.log(
  'PASS E8 Coxeter-plane orbits and edge incidences, worked-example incidence, oriented-circle tangencies, inclusion ranks, subdivision, energy and density levels, and native editable plots',
);
