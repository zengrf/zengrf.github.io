import assert from 'node:assert/strict';
import { compileExpression } from '../tikz/plot-math.mjs';
import { validateScene } from '../tikz/scene3d-model.mjs';
import { readScene } from '../tikz/scene3d-tex.mjs';
import { readPGFScene, scenePGFPicture } from '../tikz/scene3d-pgf.mjs';
import { ellipticQuarticPencil, tropicalQuarticDuality, dualityExamples } from '../tikz/duality-examples.mjs';

function near(a, b) {
  assert.ok(Math.abs(a - b) < 1e-8, a + ' ≠ ' + b);
}
function coordinates(o, names, parameters) {
  return names.map((name) => compileExpression(o[name]).evaluate(parameters));
}
const quartic = ellipticQuarticPencil();
const quadricA = ([x, y, z]) => x * x + y * y + z * z - 2;
const quadricB = ([x, y, z]) => -3 * x * x + y * y + 3 * z * z + 2;
const sphere = quartic.objects.find((o) => o.id === 'A').surface;
assert.equal(sphere.id, 'ellipsoid');
for (const r of [sphere.a, sphere.b, sphere.c]) near(r * r, 2);
for (const sheet of quartic.objects.filter((o) => o.kind === 'parametric')) {
  for (const u of [0.1, 1.67, 3.72])
    for (const v of [0, 0.17, 0.4, sheet.vmax]) {
      near(quadricB(coordinates(sheet, ['x', 'y', 'z'], { u, v })), 0);
    }
}
const realComponents = quartic.objects.filter((o) => o.kind === 'curve');
assert.equal(realComponents.length, 2);
for (const branch of realComponents)
  for (let i = 0; i <= 48; i++) {
    const t = branch.tmin + ((branch.tmax - branch.tmin) * i) / 48;
    const p = coordinates(branch, ['x', 'y', 'z'], { t });
    near(quadricA(p), 0);
    near(quadricB(p), 0);
    assert.equal(Math.sign(p[0]), branch.id === 'C-minus' ? -1 : 1);
  }
const origin = quartic.objects.find((o) => o.id === 'origin').at;
assert.deepEqual(origin, [1, 1, 0]);
near(quadricA(origin), 0);
near(quadricB(origin), 0);
const pencil = (t) => [-3 - t, 1 - t, 3 - t, 2 + 2 * t];
const determinant = (t) => pencil(t).reduce((a, b) => a * b);
const chart = quartic.objects.at(-1),
  roots = chart.items.filter((i) => i.kind === 'point').map((i) => i.at[0]);
assert.deepEqual(roots, [-3, -1, 1, 3]);
for (const t of roots) {
  const diagonal = pencil(t),
    active = diagonal.findIndex((x) => x === 0);
  assert.equal(diagonal.filter((x) => x !== 0).length, 3);
  // A rank-three pencil member has a unique vertex. None of its four vertices
  // lie on A. Thus the base locus is smooth over C, including at infinity.
  assert.notEqual([1, 1, 1, -2][active], 0);
}
for (const branch of chart.items.filter((i) => i.kind === 'curve')) {
  for (let i = 0; i <= 42; i++) {
    const p = coordinates(branch, ['x', 'y'], { t: (i * Math.PI) / 21 });
    near(p[1] * p[1], determinant(p[0]));
  }
}

const tropical = tropicalQuarticDuality(),
  graph = tropical.objects.at(-1);
const points = tropical.objects.filter((o) => o.id.startsWith('monomial')).map((o) => o.at);
const indexOf = (point) => points.findIndex((p) => p[0] === point[0] && p[1] === point[1]);
const minimizing = (x, y) => {
  const weights = points.map(([i, j, h]) => h + i * x + j * y);
  const min = Math.min(...weights);
  return weights.flatMap((w, k) => (Math.abs(w - min) < 1e-8 ? [k] : []));
};
const sites = graph.items.filter((i) => i.kind === 'point');
const facets = tropical.objects.filter((o) => o.kind === 'polygon');
assert.equal(points.length, 15);
assert.equal(facets.length, 16);
assert.equal(sites.length, 16);
for (const [i, facet] of facets.entries()) {
  const [p, q, r] = facet.points;
  near((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]), 1);
  const site = sites[i];
  assert.equal(site.color, facet.fill);
  assert.deepEqual(
    minimizing(...site.at),
    facet.points.map(indexOf).sort((a, b) => a - b),
  );
}
const dualEdges = graph.items.filter((i) => i.kind === 'path' && !i.closed);
const primalEdges = tropical.objects.filter((o) => o.id.startsWith('ridge'));
assert.equal(dualEdges.length, 30);
assert.equal(primalEdges.length, 30);
const siteKey = ([x, y]) => x + ',' + y;
const rays = new Map();
const adjacency = new Map(sites.map((site) => [siteKey(site.at), []]));
for (const [i, edge] of dualEdges.entries()) {
  const [p, q] = edge.points,
    primal = primalEdges[i],
    mid = p.map((v, j) => (v + q[j]) / 2);
  const dualSlopes = [indexOf(primal.a), indexOf(primal.b)].sort((a, b) => a - b);
  assert.deepEqual(minimizing(...mid), dualSlopes);
  near((q[0] - p[0]) * (primal.b[0] - primal.a[0]) + (q[1] - p[1]) * (primal.b[1] - primal.a[1]), 0);
  const diff = q.map((v, j) => v - p[j]),
    units = Math.max(...diff.map(Math.abs)),
    direction = diff.map((v) => v / units);
  adjacency.get(siteKey(p)).push(direction);
  const end = adjacency.get(siteKey(q));
  if (end) end.push(direction.map((v) => -v));
  else {
    rays.set(siteKey(direction), (rays.get(siteKey(direction)) ?? 0) + 1);
    assert.deepEqual(minimizing(q[0] + 3 * direction[0], q[1] + 3 * direction[1]), dualSlopes);
  }
}
assert.deepEqual([...rays].sort(), [
  ['-1,-1', 4],
  ['0,1', 4],
  ['1,0', 4],
]);
for (const directions of adjacency.values()) {
  assert.equal(directions.length, 3);
  near(
    directions.reduce((v, p) => v + p[0], 0),
    0,
  );
  near(
    directions.reduce((v, p) => v + p[1], 0),
    0,
  );
}
// The three bounded regions are dual to the three interior lattice points of 4Δ₂.
const cells = graph.items.filter((i) => i.closed);
assert.equal(cells.length, 3);
const interiors = [
  [1, 1],
  [2, 1],
  [1, 2],
];
for (const [i, cell] of cells.entries()) {
  assert.equal(cell.points.length, 6);
  for (const p of cell.points) assert.ok(minimizing(...p).includes(indexOf(interiors[i])));
  const middle = [0, 1].map((i) => cell.points.reduce((v, p) => v + p[i] / cell.points.length, 0));
  assert.deepEqual(minimizing(...middle), [indexOf(interiors[i])]);
}
for (const [i, scene] of [quartic, tropical].entries()) {
  const [, load] = dualityExamples[i],
    normalized = validateScene(scene);
  assert.deepEqual(readScene(load()), normalized);
  assert.deepEqual(readPGFScene(scenePGFPicture(scene)), normalized);
  assert.equal(load(), load());
}
console.log(
  'PASS smooth elliptic quartic, two real components, rational base point, branch quadrics and discriminant cover; tropical lower facets, Newton duality, trivalent balancing, twelve ends, three genus-generating cycles and both native TeX round trips',
);
