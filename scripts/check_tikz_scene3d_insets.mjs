import assert from 'node:assert/strict';
import { sceneDefaults, objectDefaults, sceneGeometry, validateScene } from '../tikz/scene3d-model.mjs';
import { scenePrintScale, project3D } from '../tikz/scene3d-coordinates.mjs';
import { sceneTeX, readScene } from '../tikz/scene3d-tex.mjs';
import { scenePGFPicture, readPGFScene } from '../tikz/scene3d-pgf.mjs';
import { removeSceneObject } from '../tikz/scene3d-constructions.mjs';
import { fitInsetData, insetGeometry, normalizeInset, insetItem } from '../tikz/scene3d-inset.mjs';
import { recolorScene } from '../tikz/scene3d-appearance.mjs';

const o = {
  ...objectDefaults('inset'),
  id: 'chart',
  dock: 'right',
  xmin: -1,
  xmax: 1,
  ymin: -1,
  ymax: 1,
  w: 2,
  h: 2,
  items: [],
};
const curve = {
  ...objectDefaults('curve'),
  id: 'c',
  x: 't',
  y: '0',
  z: 't/3',
  tmin: -0.9,
  tmax: 0.9,
  origin: [0, 0.2, 0],
};
function normalizedInk(items) {
  return insetGeometry({ ...o, ...normalizeInset({ ...o, items }) }).filter((s) => s.item != null);
}
const crossing = normalizedInk([
  {
    kind: 'path',
    points: [
      [-4, 0],
      [4, 0],
      [5, 5],
      [0, 0.5],
    ],
    arrow: true,
  },
]);
assert.equal(crossing.length, 2);
assert.deepEqual(crossing[0].points, [
  [-1, 0],
  [1, 0],
]);
assert.equal(crossing[1].arrow, true);
const clipped = normalizedInk([
  {
    kind: 'path',
    points: [
      [-3, -2],
      [3, -2],
      [0, 2],
    ],
    closed: true,
    fill: '#901830',
  },
]);
assert.ok(clipped.some((s) => s.fill && s.closed && !s.width));
assert.ok(clipped.every((s) => s.points.every((p) => p.every((x) => Math.abs(x) <= 1 + 1e-8))));
const pole = normalizedInk([{ ...insetItem('curve'), x: 't', y: '0.1/(t-0.13)', tmin: -1, tmax: 1 }]);
assert.ok(pole.length >= 2);
assert.ok(pole.every((s) => s.points.every((p) => p[0] < 0.13) || s.points.every((p) => p[0] > 0.13)));
const s = {
  ...sceneDefaults(),
  axes: false,
  objects: [
    curve,
    {
      ...o,
      items: [
        { kind: 'projection', plane: 'xz', sourceId: 'c' },
        { kind: 'label', at: [0.5, 0.5], text: 'A' },
      ],
    },
  ],
};
for (const camera of [
  null,
  {
    basis: [
      [0.7, 0.5],
      [-0.6, 1.2],
      [0.5, 0.4],
    ],
    azimuth: 0,
    elevation: 20,
  },
]) {
  for (const azimuth of [-75, 0, 40, 165]) {
    const m = { ...s, azimuth, ...(camera ? { camera } : {}) },
      g = sceneGeometry(m),
      f = g.insetFrames.get('chart');
    const points = g.paths.find((p) => p.page && p.item === 0);
    assert.ok(Math.abs(points.points[0][0] - (f.cx - 0.9)) < 1e-8);
    assert.ok(Math.abs(points.points[0][1] - (f.cy - 0.3)) < 1e-8);
    for (const [i, xyz] of points.xyz.entries()) {
      const v = project3D(m, xyz);
      assert.ok(Math.hypot(v[0] - points.points[i][0], v[1] - points.points[i][1]) < 1e-8);
    }
    const native = sceneTeX(m),
      pgf = scenePGFPicture(m);
    assert.deepEqual(readScene(native), validateScene(m));
    assert.deepEqual(readPGFScene(pgf), validateScene(m));
    assert.match(native, /cm,[-.\d]+cm\)/);
  }
}
const fit = fitInsetData(
  normalizeInset({
    ...o,
    items: [
      { kind: 'curve', x: '3+t', y: '2', tmin: 1, tmax: 4 },
      { kind: 'projection', sourceId: 'c', plane: 'xz' },
    ],
  }),
  () => ({
    runs: [
      [
        [-12, 3],
        [5, 4],
      ],
    ],
  }),
);
assert.ok(fit.xmin < -12 && fit.xmax > 7 && fit.ymin < 2 && fit.ymax > 4);
assert.throws(() => fitInsetData({ ...o, items: [] }), /finite point/);
const shifted = structuredClone(s);
shifted.objects[0].origin[2] += 0.4;
const g = sceneGeometry(shifted),
  f = g.insetFrames.get('chart');
assert.ok(Math.abs(g.paths.find((p) => p.page && p.item === 0).points[0][1] - f.cy - 0.1) < 1e-8);
assert.equal(removeSceneObject(s.objects, 'c')[0].items.length, 1);
assert.throws(() => validateScene({ ...s, objects: [s.objects[1]] }), /original space curve/);
const styled = {
  ...s,
  axes: true,
  axisStyle: { color: '#113344', width: 2, labels: ['u', '', 'v'], arrows: false },
  printWidth: 14,
};
const geom = sceneGeometry(styled);
assert.equal(scenePrintScale(styled, geom.bounds) * (geom.bounds.right - geom.bounds.left), 14);
assert.ok(
  geom.paths.filter((l) => l.kind === 'axis').every((l) => l.ink === '#113344' && !l.arrow && l.width === 2),
);
assert.deepEqual(
  geom.marks.filter((m) => !m.objectId).map((m) => m.text),
  ['u', 'v'],
);
assert.equal(readPGFScene(scenePGFPicture(styled)).printWidth, 14);
const original = JSON.stringify(s.objects);
const colored = recolorScene(s.objects, ['#008077', '#aa5320']);
assert.equal(JSON.stringify(s.objects), original);
assert.equal(colored[0].color, '#008077');
assert.throws(() => normalizeInset({ ...o, items: [{ kind: 'curve', x: 'abc', y: 't' }] }), /Use t/);
console.log(
  'PASS independent 2D layouts, clipped paths and polygons, asymptotes, live projections and deletion, camera bases, native and PGFPlots round trips, axis styling, palettes and print dimensions',
);
