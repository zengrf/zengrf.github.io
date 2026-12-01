import assert from 'node:assert/strict';
import {
  surfacePresets,
  surfaceDefaults,
  surfacePoint,
  surfaceScene,
  surfaceShapePresets,
  surfaceTeX,
  readSurface,
} from '../tikz/surface-model.mjs';
import { relocateSurface, surfaceRanges } from '../tikz/surface-ranges.mjs';
import { figureCandidates } from '../tikz/figure-insert.mjs';

const near = (a, b, tol = 1e-8) => assert.ok(Math.abs(a - b) < tol, a + ' differs from ' + b);
const signatures = {
  ellipsoid: ([x, y, z]) => x * x + y * y + z * z - 1,
  'one-sheet-hyperboloid': ([x, y, z]) => x * x + y * y - z * z - 1,
  'two-sheet-hyperboloid': ([x, y, z]) => z * z - x * x - y * y - 1,
  'elliptic-paraboloid': ([x, y, z]) => z - x * x - y * y,
  'hyperbolic-paraboloid': ([x, y, z]) => z - x * x + y * y,
  'elliptic-cone': ([x, y, z]) => z * z - x * x - y * y,
  'elliptic-cylinder': ([x, y]) => x * x + y * y - 1,
  'hyperbolic-cylinder': ([x, y]) => x * x - y * y - 1,
  'parabolic-cylinder': ([x, , z]) => z - x * x,
};
for (const [id, residual] of Object.entries(signatures)) {
  const p = { ...surfaceDefaults(id), a: 0.87, b: 2.13, c: 1.67 };
  const count = ['two-sheet-hyperboloid', 'elliptic-cone', 'hyperbolic-cylinder'].includes(id) ? 2 : 1;
  for (let k = 0; k < count; k++)
    for (const u of [0, 0.07, 0.42, 0.61, 0.99, 1])
      for (const v of [0, 0.19, 0.55, 1]) {
        const xyz = surfacePoint(p, u, v, k);
        near(residual(xyz.map((x, i) => x / [p.a, p.b, p.c][i])), 0);
      }
  assert.equal(surfacePoint(p, 1.2, 0.5), null);
  assert.equal(surfacePoint(p, 0.3, 0.2, count), null);
}
for (const { id } of surfacePresets) {
  const config = surfaceDefaults(id),
    scene = surfaceScene(config);
  assert.ok(scene.paths.length > 4, id);
  assert.equal(scene.axes.length, 3);
  for (const path of scene.paths) {
    assert.ok(path.xyz.length >= 2);
    assert.equal(path.points.length, path.xyz.length);
    path.xyz.forEach((p, i) => {
      assert.ok(p.every(Number.isFinite));
      for (let k = 0; k < 2; k++) {
        const projected = p.reduce((sum, x, j) => sum + x * scene.basis[j][k], 0);
        near(projected, path.points[i][k]);
      }
    });
  }
  // Projection is an actual orthonormal frame, so rotation preserves lengths
  // in the screen plane and works even directly above or along a coordinate axis.
  near(
    scene.basis.reduce((s, [x]) => s + x * x, 0),
    1,
  );
  near(
    scene.basis.reduce((s, [, y]) => s + y * y, 0),
    1,
  );
  near(
    scene.basis.reduce((s, [x, y]) => s + x * y, 0),
    0,
  );
  const source = surfaceTeX(config);
  assert.deepEqual(readSurface(source), config);
  assert.deepEqual(readSurface(source.replaceAll('\n', '\r\n')), config);
  assert.equal(readSurface(source.replace('\\draw', '\\path')), null);
  assert.equal(readSurface(source + '\\fill (0,0) circle(1pt);'), null);
  assert.equal(readSurface(source.replace('"grid":7', '"grid":8')), null);
}
const ellipsoid = surfaceDefaults('ellipsoid');
for (const fast of [false, true]) {
  const s = surfaceScene(ellipsoid, { interactive: fast });
  assert.ok(s.paths.some((p) => p.back) && s.paths.some((p) => p.kind === 'outline' && !p.back));
  const more = surfaceScene({ ...ellipsoid, grid: 12 }, { interactive: fast });
  assert.ok(more.paths.length > s.paths.length);
}
const axial = surfaceScene({ ...ellipsoid, axes: false, azimuth: 0, elevation: 90 });
assert.equal(axial.axes.length, 0);
assert.ok(!axial.paths.some((p) => p.kind === 'axis'));
for (const p of axial.paths)
  for (const [x, y, z] of p.xyz)
    assert.ok(
      Math.abs(x) <= ellipsoid.a + 1e-8 &&
        Math.abs(y) <= ellipsoid.b + 1e-8 &&
        Math.abs(z) <= ellipsoid.c + 1e-8,
    );
const two = surfaceScene(surfaceDefaults('two-sheet-hyperboloid'));
for (const p of two.paths.filter((p) => p.kind !== 'axis')) {
  const signs = new Set(p.xyz.map((v) => Math.sign(v[2])));
  assert.equal(signs.size, 1);
}
const band = surfaceDefaults('mobius');
for (const s of [0.12, 0.76]) {
  const a = surfacePoint(band, 0, s),
    b = surfacePoint(band, 1, 1 - s);
  a.forEach((v, k) => near(v, b[k]));
}
const torus = surfaceDefaults('torus');
for (const v of [0.1, 0.35, 0.8]) {
  const [x, y, z] = surfacePoint(torus, 0.47, v);
  near(((Math.hypot(x, y) - torus.a) / torus.b) ** 2 + (z / torus.c) ** 2, 1);
}
const helix = surfaceDefaults('helicoid');
const lo = surfacePoint(helix, 0.75, 0),
  hi = surfacePoint(helix, 0.75, 1);
near(hi[2] - lo[2], helix.b * helix.extent);
const cat = surfaceDefaults('catenoid'),
  [cx, cy, cz] = surfacePoint(cat, 0.17, 0.68);
near(Math.hypot(cx, cy), cat.a * Math.cosh(cz / cat.a));
assert.throws(() => surfaceScene({ ...torus, b: torus.a }), /narrower/);
assert.throws(() => surfaceScene({ ...ellipsoid, a: NaN }), /between/);
assert.throws(() => surfaceScene({ ...ellipsoid, grid: 4.5 }), /whole/);

const graph = { ...surfaceDefaults('custom-graph'), expression: '1/(x - 0.147)', axes: false };
for (const fast of [false, true]) {
  const g = surfaceScene(graph, { interactive: fast });
  for (const p of g.paths) {
    const sides = new Set();
    for (const [x, , z] of p.xyz) {
      assert.ok(z >= graph.zmin && z <= graph.zmax);
      near(z, 1 / (x - 0.147));
      sides.add(Math.sign(x - 0.147));
    }
    assert.equal(sides.size, 1, 'A grid curve bridged the pole.');
  }
}
for (const expression of ['0.00001/(x-0.151234)', '0.000000001/(x-0.151234)^2', '0.00001*tan(x)']) {
  const zero = expression.includes('tan') ? Math.PI / 2 : 0.151234;
  const scene = surfaceScene({ ...graph, expression });
  for (const path of scene.paths) {
    const xs = path.xyz.map((p) => p[0]);
    assert.ok(!(Math.min(...xs) < zero && Math.max(...xs) > zero), expression + ' crossed its pole');
  }
}
const root = surfaceScene({ ...graph, expression: 'sqrt(1-x^2-y^2)' });
for (const p of root.paths) for (const [x, y, z] of p.xyz) near(x * x + y * y + z * z, 1);
assert.throws(() => surfaceScene({ ...graph, expression: 'sqrt(-1)' }), /No visible/);
assert.throws(() => surfaceScene({ ...graph, expression: 'x+other' }), /variables/);
assert.throws(() => surfaceScene({ ...graph, xmax: graph.xmin }), /maximum/);
const candidates = figureCandidates({
  source: '\\begin{tikzpicture}\\draw (0,0) circle(1);\\end{tikzpicture}\n' + surfaceTeX(graph),
  assets: {},
});
assert.deepEqual(readSurface(candidates.at(-1).source), graph);

// Keep the absolute picture ordinal used by the drawing canvas even when a
// surface loses its signature after a raw TeX edit. Both supported forms of
// ordinary TikZ picture must occupy their own slot.
const inline = String.raw`\tikz{\draw (0,0) -- (1,1); };`;
const ordinary = String.raw`\begin{tikzpicture}\draw (0,0) circle (1);\end{tikzpicture}`;
const sourceA = surfaceTeX(surfaceDefaults('torus')).trim();
const sourceB = surfaceTeX(surfaceDefaults('catenoid')).trim();
const priorPictures = [inline, ordinary];
const paper = [...priorPictures, sourceA, sourceB].join('\n% over to the next figure\n');
assert.deepEqual(
  surfaceRanges(paper).map((r) => [r.pictureIndex, r.model.id]),
  [
    [2, 'torus'],
    [3, 'catenoid'],
  ],
);
const localEdit = sourceA.replace('\\draw[msaxis]', '\\draw[msaxis, red]');
assert.notEqual(sourceA, localEdit);
const manual = paper.replace(sourceA, localEdit);
const survivors = surfaceRanges(manual);
assert.deepEqual(
  survivors.map((r) => [r.pictureIndex, r.model.id]),
  [[3, 'catenoid']],
);
const { start, end } = survivors[0];
assert.equal(manual.slice(start, end), sourceB);
const replacement = surfaceTeX({ ...surfaceDefaults('catenoid'), grid: 9 }).trim();
assert.equal(manual.slice(0, start) + replacement + manual.slice(end), manual.replace(sourceB, replacement));

const reordered = [sourceB, ordinary, sourceA, inline].join('\n');
assert.equal(relocateSurface(paper, reordered, 2), 2);
assert.equal(relocateSurface(paper, reordered, 3), 0);
assert.equal(relocateSurface(paper, paper.replace(inline, ''), 3), 2);
assert.equal(relocateSurface(paper, manual, 3), 3);
assert.equal(relocateSurface(paper, manual, 2), undefined);
assert.equal(relocateSurface(paper, paper.replace(sourceA, ''), 2), undefined);
assert.equal(relocateSurface(paper, paper.replace(sourceB, replacement), 3), undefined);
const twins = [sourceA, ordinary, sourceA].join('\n');
assert.equal(relocateSurface(twins, '% prologue\n' + twins, 0), 0);
assert.equal(relocateSurface(twins, twins + '\n' + inline, 2), 2);
assert.equal(relocateSurface(twins, sourceA, 0), undefined);
assert.equal(relocateSurface(sourceA, twins, 0), undefined);

const schematics = surfaceShapePresets();
assert.equal(schematics.length, surfacePresets.length - 1);
for (const shape of schematics) {
  assert.ok(shape.outline.length > 100);
  assert.ok(shape.aspect > 0 && Number.isFinite(shape.aspect));
  assert.match(shape.id, /^wire-/);
  assert.ok(!/NaN|Infinity/.test(shape.outline));
}
console.log(
  'PASS ' +
    surfacePresets.length +
    ' mathematical surfaces, exact quadrics, sheet topology, camera and visibility, finite-domain gaps, native-source recognition and ' +
    schematics.length +
    ' projected wireframe stamps',
);
