import assert from 'node:assert/strict';
import {
  hexagonSeeds,
  grassmannianAssociahedron,
  exchangePanel,
  hurwitzUnits,
  schlegel24,
  hurwitzMcKay,
} from '../tikz/cluster-mckay-examples.mjs';
import { sceneTeX, readScene } from '../tikz/scene3d-tex.mjs';
import { scenePGFPicture, readPGFScene } from '../tikz/scene3d-pgf.mjs';
import { validateScene } from '../tikz/scene3d-model.mjs';

const seeds = hexagonSeeds(),
  A = grassmannianAssociahedron();
assert.equal(seeds.length, 14);
assert.equal(new Set(seeds.map((s) => s.coordinates.join(','))).size, 14);
for (const seed of seeds) {
  assert.equal(
    seed.coordinates.reduce((sum, x) => sum + x, 0),
    18,
  );
  for (const d of seed.diagonals)
    for (const e of seed.diagonals) {
      assert.ok(!(d[0] < e[0] && e[0] < d[1] && d[1] < e[1]));
    }
}
const facets = A.objects.filter((o) => o.kind === 'polygon');
assert.deepEqual(facets.map((o) => o.points.length).sort(), [4, 4, 4, 5, 5, 5, 5, 5, 5]);
const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
for (const f of facets) {
  const [a, b, c] = f.points,
    sub = (x, y) => x.map((n, i) => n - y[i]),
    u = sub(b, a),
    v = sub(c, a);
  const normal = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const signed = seeds.map((s) => dot(normal, sub(s.point, a)));
  assert.equal(signed.filter((h) => Math.abs(h) < 1e-8).length, f.points.length);
  assert.ok(Math.min(...signed) > -1e-8 || Math.max(...signed) < 1e-8);
}
const flips = A.objects.filter((o) => o.kind === 'segment');
assert.equal(flips.length, 21);
assert.throws(() => exchangePanel('12-14-15', '14-15-24'), /adjacent hexagon seeds/);
const degree = new Map();
for (const edge of flips) {
  const [a, b] = edge.id.slice(5).split('_'),
    chart = exchangePanel(a, b);
  for (const seed of [a, b]) degree.set(seed, 1 + (degree.get(seed) || 0));
  const old = a.split('-').find((d) => !b.includes(d)),
    next = b.split('-').find((d) => !a.includes(d));
  const [i, j, k, l] = [...old, ...next].sort();
  const rel = chart.items.find((item) => item.name === 'Plücker exchange relation').text;
  assert.equal(
    rel,
    'p_{' +
      i +
      k +
      '}p_{' +
      j +
      l +
      '}=p_{' +
      i +
      j +
      '}p_{' +
      k +
      l +
      '}+p_{' +
      i +
      l +
      '}p_{' +
      j +
      k +
      '}',
  );
  const columns = [
    [2, 1],
    [1, 4],
    [3, -5],
    [2, -2],
    [4, 3],
    [-1, 5],
  ];
  const p = (i, j) => columns[i - 1][0] * columns[j - 1][1] - columns[j - 1][0] * columns[i - 1][1];
  assert.equal(p(i, k) * p(j, l), p(i, j) * p(k, l) + p(i, l) * p(j, k));
  assert.equal(chart.items.filter((i) => i.name.startsWith('Shared diagonal')).length, 2);
}
assert.ok(degree.size === 14 && [...degree.values()].every((d) => d === 3));

const units = hurwitzUnits(),
  H = hurwitzMcKay();
const product = ([a, b, c, d], [e, f, g, h]) => [
  a * e - b * f - c * g - d * h,
  a * f + b * e + c * h - d * g,
  a * g - b * h + c * e + d * f,
  a * h + b * g - c * f + d * e,
];
const group = new Set(units.map((q) => q.join(',')));
assert.equal(group.size, 24);
for (const a of units) {
  assert.equal(dot(a, a), 1);
  for (const b of units) assert.ok(group.has(product(a, b).join(',')));
}
const edges = H.objects.filter((o) => o.kind === 'segment');
assert.equal(edges.length, 96);
for (const [i, q] of units.entries()) {
  const adjacent = edges.filter((e) => e.id.split('-').slice(1).map(Number).includes(i));
  assert.equal(adjacent.length, 8);
  const xyz = schlegel24(q),
    octaNorm = xyz.reduce((s, v) => s + Math.abs(v), 0);
  assert.ok(q[0] + q[1] === 1 ? Math.abs(octaNorm - 2.35) < 1e-9 : octaNorm < 2.35 - 1e-6);
}
const graph = H.objects.find((o) => o.kind === 'inset').items.filter((i) => i.kind === 'path');
assert.equal(graph.length, 6);
// Character orthogonality recovers each displayed McKay edge. Choose a
// generator of 2T/Q8, then compute its cosets by quaternion multiplication.
const generator = [-0.5, -0.5, -0.5, -0.5],
  Q8 = units.slice(0, 8),
  cosets = new Map();
let g = [1, 0, 0, 0];
for (let k = 0; k < 3; k++) {
  for (const q of Q8) cosets.set(product(g, q).join(','), k);
  g = product(g, generator);
}
assert.equal(cosets.size, 24);
const irrep = [
  ['1', 1, 0],
  ['\\chi', 1, 1],
  ['\\chi^2', 1, 2],
  ['V', 2, 0],
  ['V\\chi', 2, 1],
  ['V\\chi^2', 2, 2],
  ['W', 3, 0],
];
for (const [name, d, power] of irrep)
  for (const [target, e, other] of irrep) {
    let multiplicity = 0;
    for (const q of units) {
      const tr = 2 * q[0],
        value = (n) => (n === 1 ? 1 : n === 2 ? tr : tr * tr - 1);
      const angle = (2 * Math.PI * (power - other) * cosets.get(q.join(','))) / 3;
      multiplicity += (tr * value(d) * value(e) * Math.cos(angle)) / 24;
    }
    const edge = graph.some(
      (item) =>
        item.name === 'Tensor V · ' + name + ' to ' + target ||
        item.name === 'Tensor V · ' + target + ' to ' + name,
    );
    assert.ok(Math.abs(multiplicity - Number(edge)) < 1e-9);
  }
for (const scene of [A, H]) {
  const normalized = validateScene(scene);
  assert.deepEqual(readScene(sceneTeX(scene)), normalized);
  assert.deepEqual(readPGFScene(scenePGFPicture(scene)), normalized);
}
console.log(
  'PASS all hexagon seeds, 21 Plücker mutations, supporting facet planes, 24-cell graph, binary tetrahedral group, McKay multiplicities from characters, and both native TeX formats',
);
