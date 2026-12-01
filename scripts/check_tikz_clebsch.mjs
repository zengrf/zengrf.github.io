import assert from 'node:assert/strict';
import { clebschCubic, clebschExample } from '../tikz/clebsch-example.mjs';
import { compileExpression } from '../tikz/plot-math.mjs';
import { cross3, dot3 } from '../tikz/scene3d-coordinates.mjs';
import { validateScene } from '../tikz/scene3d-model.mjs';
import { readScene } from '../tikz/scene3d-tex.mjs';
import { readPGFScene, scenePGFPicture } from '../tikz/scene3d-pgf.mjs';

const model = validateScene(clebschCubic());
const segments = model.objects.filter((o) => o.kind === 'segment');
const eckardt = model.objects.filter((o) => o.kind === 'point');
const sectors = model.objects.filter((o) => o.kind === 'parametric');
const polynomial = compileExpression(model.objects.find((o) => o.kind === 'implicit').expression);
const difference = (a, b) => a.map((v, i) => v - b[i]);
const norm = (v) => Math.hypot(...v);
const near = (x, y, tol = 1e-8) => assert.ok(Math.abs(x - y) < tol, x + ' differs from ' + y);
function onCubic([x, y, z]) {
  near(polynomial.evaluate({ x, y, z }), 0);
  const u = [
    z + x,
    z - x / 2 + (Math.sqrt(3) * y) / 2,
    z - x / 2 - (Math.sqrt(3) * y) / 2,
    1 - 1.5 * z,
    -1 - 1.5 * z,
  ];
  near(
    u.reduce((a, b) => a + b ** 3, 0),
    0,
  );
}
assert.equal(segments.length, 27);
assert.equal(eckardt.length, 7);
assert.equal(sectors.length, 6);
// Every displayed sheet, its spherical boundary, and every full line chord
// satisfy the projective equations independently of the generator's basis.
const radius = 2.2;
for (const s of sectors) {
  const expressions = ['x', 'y', 'z'].map((k) => compileExpression(s[k]));
  for (const f of [0, 0.00002, 0.07, 0.288, 0.57, 0.83, 1])
    for (const v of [-1, -0.851, -0.29, 0, 0.023, 0.645, 1]) {
      const u = s.umin + (s.umax - s.umin) * f,
        p = expressions.map((e) => e.evaluate({ u, v }));
      onCubic(p);
      assert.ok(norm(p) < radius + 1e-8);
      if (Math.abs(v) === 1 || f === 1) near(norm(p), radius);
    }
}
for (const s of segments) {
  for (const f of [0, 0.137, 0.54, 0.808, 1]) {
    const p = s.a.map((v, i) => v + f * (s.b[i] - v));
    onCubic(p);
    if (!f || f === 1) near(norm(p), radius);
  }
}
function intersection(l, m) {
  const a = difference(l.b, l.a),
    b = difference(m.b, m.a),
    offset = difference(m.a, l.a),
    n = cross3(a, b);
  if (norm(n) < 1e-8) {
    assert.ok(norm(cross3(offset, a)) > 1e-7, 'Distinct parallel lines');
    // Normalize the homogeneous coordinates of the unique point at infinity.
    const d = a.find((x) => Math.abs(x) > 1e-8);
    return [...a.map((x) => x / d), 0];
  }
  if (Math.abs(dot3(offset, n)) > 1e-7) return null;
  const t = dot3(cross3(offset, b), n) / dot3(n, n);
  return [...l.a.map((v, i) => v + t * a[i]), 1];
}
const incidents = new Map(segments.map((l) => [l.id, new Set()]));
const points = new Map();
for (const [i, l] of segments.entries())
  for (const m of segments.slice(i + 1)) {
    const p = intersection(l, m);
    if (!p) continue;
    incidents.get(l.id).add(m.id);
    incidents.get(m.id).add(l.id);
    const key = p.map((v) => Math.round(v * 1e6)).join(',');
    if (!points.has(key)) points.set(key, { p, lines: new Set() });
    points.get(key).lines.add(l.id).add(m.id);
  }
for (const [name, neighbors] of incidents) {
  assert.equal(neighbors.size, 10, name);
  const type = name[0],
    numbers = name.slice(1);
  for (const other of segments.map((l) => l.id).filter((id) => id !== name)) {
    const otherType = other[0],
      otherNumbers = other.slice(1);
    const shared = [...numbers].some((i) => otherNumbers.includes(i));
    const meet =
      type === 'c' && otherType === 'c'
        ? !shared
        : type === 'c' || otherType === 'c'
          ? shared
          : type !== otherType && !shared;
    assert.equal(neighbors.has(other), meet, name + ' meets ' + other);
  }
}
let tritangents = 0;
for (const [i, l] of segments.entries())
  for (const [j, m] of segments.entries()) {
    if (j <= i || !incidents.get(l.id).has(m.id)) continue;
    for (const n of segments.slice(j + 1))
      if (incidents.get(n.id).has(l.id) && incidents.get(n.id).has(m.id)) tritangents++;
  }
assert.equal(tritangents, 45);
assert.equal(points.size, 115);
const triples = [...points.values()].filter((o) => o.lines.size === 3);
assert.equal(triples.length, 10);
assert.equal(triples.filter((o) => !o.p[3]).length, 3);
for (const point of eckardt) {
  onCubic(point.at);
  assert.ok(triples.some(({ p }) => p[3] && norm(difference(point.at, p)) < 1e-8));
}
assert.deepEqual(readScene(clebschExample[1]()), model);
assert.deepEqual(readPGFScene(scenePGFPicture(model)), model);
console.log(
  'PASS Clebsch diagonal cubic, all 27 line chords, labeled double-six incidence, 45 tritangent planes, 10 Eckardt points, bounded surface and both editable TeX formats',
);
