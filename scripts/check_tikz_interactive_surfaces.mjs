import assert from 'node:assert/strict';
import { sceneGeometry, objectDefaults, sceneDefaults } from '../tikz/scene3d-model.mjs';
import { sceneTeX } from '../tikz/scene3d-tex.mjs';
import { scenePGFPicture } from '../tikz/scene3d-pgf.mjs';
import { project3D } from '../tikz/scene3d-coordinates.mjs';

const scene = {
  ...sceneDefaults(),
  axes: false,
  objects: [
    {
      ...objectDefaults('parametric'),
      id: 'chart',
      x: 'u',
      y: 'v',
      z: '(u-v)^2',
      grid: 8,
      samples: 60,
      umin: -0.75,
      umax: 1,
      vmin: -1,
      vmax: 0.8,
      fill: '#abcdee',
    },
  ],
};
const precise = sceneTeX(scene),
  pgf = scenePGFPicture(scene);
const vertexCount = (g) => g.paths.reduce((n, p) => n + p.xyz.length, 0);
const orbit = { interactive: true, orbiting: true };
const normal = sceneGeometry(scene),
  low = sceneGeometry(scene, orbit);
assert.ok(vertexCount(low) < vertexCount(normal) / 2);
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, a + ' differs from ' + b);
function checkPoints(model, geometry, equation) {
  const o = model.objects[0];
  assert.ok(geometry.paths.some((p) => p.fill) && geometry.paths.some((p) => p.width > 0));
  for (const p of geometry.paths)
    for (const [i, point] of p.xyz.entries()) {
      const xyz = point.map((x, i) => x - o.origin[i]);
      assert.ok(xyz[0] >= o.umin - 1e-8 && xyz[0] <= o.umax + 1e-8);
      assert.ok(xyz[1] >= o.vmin - 1e-8 && xyz[1] <= o.vmax + 1e-8);
      near(xyz[2], equation(xyz[0], xyz[1]));
      const xy = project3D(model, point);
      near(xy[0], p.points[i][0]);
      near(xy[1], p.points[i][1]);
    }
}
for (const azimuth of [-120, -43, 10, 150]) {
  const m = { ...scene, azimuth };
  checkPoints(m, sceneGeometry(m, orbit), (u, v) => (u - v) ** 2);
}
const changed = structuredClone(scene);
Object.assign(changed.objects[0], { umin: 2, umax: 3, vmin: -1, vmax: -0.2, origin: [2, 3, -1] });
checkPoints(changed, sceneGeometry(changed, orbit), (u, v) => (u - v) ** 2);
changed.objects[0].z = 'u*v';
checkPoints(changed, sceneGeometry(changed, orbit), (u, v) => u * v);
changed.objects[0].z = 'sqrt(-v-.5)';
const partial = sceneGeometry(changed, orbit);
assert.ok(partial.paths.every((p) => p.xyz.every((v) => v[1] - 3 <= -0.5 + 1e-8)));
// Missing samples in one equation cannot leak into another equation or domain.
for (let n = 0; n < 20; n++) {
  changed.objects[0].z = 'u*v+' + n;
  sceneGeometry(changed, orbit);
}
checkPoints(scene, sceneGeometry(scene), (u, v) => (u - v) ** 2);
assert.equal(sceneTeX(scene), precise);
assert.equal(scenePGFPicture(scene), pgf);
console.log(
  'PASS orbit tessellation, exact parametric sample reuse under rotation, domain/transform/equation edits, cache eviction, undefined samples, and full-resolution TikZ/PGFPlots restoration',
);
