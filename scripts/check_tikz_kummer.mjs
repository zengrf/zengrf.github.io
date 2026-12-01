import assert from 'node:assert/strict';
import { kummerExample, kummerQuartic } from '../tikz/kummer-example.mjs';
import { compileExpression } from '../tikz/plot-math.mjs';
import { validateScene } from '../tikz/scene3d-model.mjs';
import { readScene } from '../tikz/scene3d-tex.mjs';
import { readPGFScene, scenePGFPicture } from '../tikz/scene3d-pgf.mjs';

const scene = validateScene(kummerQuartic());
const quartic = scene.objects.find((o) => o.id === 'quartic');
const f = compileExpression(quartic.expression);
const value = ([x, y, z]) => f.evaluate({ x, y, z });
const nodes = scene.objects.filter((o) => o.kind === 'point');
const planes = scene.objects.filter((o) => o.kind === 'plane');
const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
const cross = (a, b) => a.map((_, i) => a[(i + 1) % 3] * b[(i + 2) % 3] - a[(i + 2) % 3] * b[(i + 1) % 3]);
const sub = (a, b) => a.map((x, i) => x - b[i]);
const product = (a) => a.reduce((r, x) => r * x, 1);
const near = (a, b, tolerance = 1e-8) => assert.ok(Math.abs(a - b) < tolerance, a + ' differs from ' + b);

assert.equal(nodes.length, 16);
assert.equal(planes.length, 16);
const faces = [
  [1, 1, 1],
  [1, -1, -1],
  [-1, 1, -1],
  [-1, -1, 1],
];
const sides = planes.map((plane) => {
  const [a, b, c] = plane.points;
  const raw = cross(sub(b, a), sub(c, a));
  return raw.map((v) => -v / dot(raw, a));
});
const onPlane = (p, n) => Math.abs(dot(n, p) + 1) < 1e-8;
const blocks = sides.map((n) => nodes.map((o, i) => (onPlane(o.at, n) ? i : null)).filter((i) => i !== null));
assert.ok(blocks.every((b) => b.length === 6));
for (const [i, node] of nodes.entries()) {
  const p = node.at,
    q = dot(p, p) - 2;
  assert.ok(nodes.every((o) => o === node || Math.hypot(...sub(o.at, p)) > 0.1));
  near(value(p), 0);
  assert.equal(blocks.filter((block) => block.includes(i)).length, 6);
  // Analytic first and second derivatives of Q² − 5∏L. A nonzero Hessian
  // determinant certifies an ordinary node at an actual singular point.
  const factors = faces.map((n) => 1 + dot(n, p));
  const omit = (...indices) => product(factors.filter((_, k) => !indices.includes(k)));
  const hessian = p.map((v, j) => {
    near(4 * q * v - 5 * faces.reduce((sum, n, l) => sum + n[j] * omit(l), 0), 0);
    return p.map((w, k) => {
      let d = 8 * v * w + (j === k ? 4 * q : 0);
      for (let l = 0; l < 4; l++)
        for (let m = 0; m < 4; m++) if (l !== m) d -= 5 * faces[l][j] * faces[m][k] * omit(l, m);
      return d;
    });
  });
  assert.ok(Math.abs(dot(hessian[0], cross(hessian[1], hessian[2]))) > 1);
}
for (let i = 0; i < 16; i++)
  for (let j = 0; j < i; j++) assert.equal(blocks[i].filter((k) => blocks[j].includes(k)).length, 2);

// Every plane really cuts a double conic. For the twelve normals of type
// (2,√2,√2), switch the signs and rotate the exceptional axis to X. Then
// F restricts to [Q+5((1+X)²−(Y+Z)²)]² on 1+2X+√2(Y+Z)=0.
for (const [i, n] of sides.entries()) {
  const [a, b, c] = planes[i].points;
  for (const [j, k] of [
    [0.11, 0.37],
    [0.2, 0.58],
    [0.94, 0.22],
    [0.43, 0.47],
    [1.2, 0.37],
  ]) {
    const p = a.map((v, l) => v + j * (b[l] - v) + k * (c[l] - b[l]));
    let conic = dot(p, p) - 2;
    const long = n.findIndex((x) => Math.abs(Math.abs(x) - 2) < 1e-8);
    if (long >= 0) {
      const s = p.map((v, k) => v * Math.sign(n[k]));
      const X = s[long],
        Y = s[(long + 1) % 3],
        Z = s[(long + 2) % 3];
      conic += 5 * ((1 + X) ** 2 - (Y + Z) ** 2);
    }
    near(value(p), conic ** 2, 2e-8);
  }
}
const branches = scene.objects.filter((o) => o.kind === 'curve');
assert.equal(branches.length, 24);
for (const branch of branches) {
  const id = +branch.id.match(/^conic(\d+)[ab]$/)[1] - 1;
  const xyz = ['x', 'y', 'z'].map((k) => compileExpression(branch[k]));
  for (let j = 0; j <= 64; j++) {
    const t = branch.tmin + (j * (branch.tmax - branch.tmin)) / 64;
    const point = xyz.map((f) => f.evaluate({ t }));
    assert.ok(onPlane(point, sides[id]));
    near(value(point), 0);
    const extent = Math.max(...point.map(Math.abs));
    assert.ok(extent <= quartic.max[0] + 1e-8);
    if (j === 0 || j === 64) near(extent, quartic.max[0]);
  }
}
const circles = scene.objects.filter((o) => o.kind === 'circle');
assert.equal(circles.length, 4);
for (const circle of circles) {
  near(dot(circle.center, circle.normal), -1);
  near(dot(circle.center, circle.center) + circle.radius ** 2, 2);
}
const chart = scene.objects.find((o) => o.kind === 'inset');
const six = chart.items.filter((o) => o.kind === 'point');
const chords = chart.items.filter((o) => o.kind === 'path');
assert.equal(six.length, 6);
assert.equal(chords.length, 15);
const lift = ([u, v]) => [
  -1 / 3 + u / Math.sqrt(2) + v / Math.sqrt(6),
  -1 / 3 - u / Math.sqrt(2) + v / Math.sqrt(6),
  -1 / 3 - (2 * v) / Math.sqrt(6),
];
const traces = new Set();
for (const [i, chord] of chords.entries()) {
  assert.equal(chord.points.length, 2);
  const ids = chord.points.map((pt) => {
    near(Math.hypot(...pt), Math.sqrt(5 / 3));
    const p = lift(pt);
    assert.ok(onPlane(p, sides[0]) && onPlane(p, sides[i + 1]));
    const id = nodes.findIndex((o) => Math.hypot(...sub(o.at, p)) < 1e-8);
    assert.ok(id >= 0);
    return id;
  });
  traces.add(ids.sort((a, b) => a - b).join(','));
}
assert.equal(traces.size, 15);
assert.deepEqual(readScene(kummerExample[1]()), scene);
assert.deepEqual(readPGFScene(scenePGFPicture(scene)), scene);
console.log(
  'PASS 16 real ordinary nodes, 16 double-conic plane sections, the full 16₆ incidence configuration, 15 distinct trope bisecants, and native TikZ/PGFPlots round trips',
);
