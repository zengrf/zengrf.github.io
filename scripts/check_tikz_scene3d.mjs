import assert from 'node:assert/strict';
import {
  sceneDefaults,
  objectDefaults,
  validateScene,
  editPlaneVertex,
  sceneGeometry,
  worldPoint,
  localPoint,
  project3D,
  unproject3D,
} from '../tikz/scene3d-model.mjs';
import { surfaceDefaults, surfaceScene } from '../tikz/surface-model.mjs';

function scene(...objects) {
  return { ...sceneDefaults(), axes: false, objects };
}
function close(x, y, eps = 1e-8) {
  assert.ok(Math.abs(x - y) <= eps, `${x} != ${y}`);
}
function near(a, b, eps) {
  assert.equal(a.length, b.length);
  a.forEach((x, i) => close(x, b[i], eps));
}
const patch = objectDefaults('plane');
const originalCorners = structuredClone(patch.points);
for (let index = 0; index < 4; index++) {
  const position = patch.points[index].map((v, i) => v + [0.25, 0.5, 1][i]);
  const adjusted = editPlaneVertex(patch.points, index, position);
  near(adjusted[index], position);
  for (const neighbor of [(index + 1) % 4, (index + 3) % 4]) near(adjusted[neighbor], patch.points[neighbor]);
  close(adjusted[(index + 2) % 4][2], -1);
  assert.doesNotThrow(() => validateScene(scene({ ...patch, points: adjusted })));
}
assert.deepEqual(patch.points, originalCorners);
const trapezoid = [
  [0, 0, 0],
  [4, 0, 0],
  [3, 2, 0],
  [1, 2, 0],
];
const tiltedTrapezoid = editPlaneVertex(trapezoid, 0, [0, 0, 1]);
assert.deepEqual(tiltedTrapezoid.slice(1), trapezoid.slice(1));
assert.throws(() => validateScene(scene({ ...patch, points: tiltedTrapezoid })), /coplanar/);
const kinds = [
  'point',
  'label',
  'segment',
  'vector',
  'box',
  'circle',
  'polygon',
  'plane',
  'polyline',
  'curve',
  'surface',
  'parametric',
  'implicit',
  'field',
];
const merged = scene(...kinds.map((k) => objectDefaults(k)));
assert.deepEqual(validateScene(validateScene(merged)), validateScene(merged));
const output = sceneGeometry(merged);
for (const o of merged.objects)
  assert.ok(
    output.paint.some((p) => p.objectId === o.id),
    o.kind,
  );
for (const path of output.paths) {
  assert.equal(path.xyz.length, path.points.length);
  path.xyz.forEach((pt, i) => near(project3D(merged, pt).slice(0, 2), path.points[i]));
}
for (const mark of output.marks) near(project3D(merged, mark.xyz).slice(0, 2), [mark.x, mark.y]);

const imported = {
  ...sceneDefaults(),
  camera: {
    basis: [
      [2, 0.1],
      [-0.2, 1.8],
      [0.4, -0.35],
    ],
    azimuth: 38,
    elevation: 23,
  },
};
const q = [0.2, -0.5, 1];
near(project3D(imported, q).slice(0, 2), [0.9, -1.23]);
for (const s of [
  sceneDefaults(),
  imported,
  { ...imported, azimuth: -12 },
  { ...sceneDefaults(), elevation: 90 },
]) {
  for (const [plane, k] of [
    ['xy', 2],
    ['xz', 1],
    ['yz', 0],
  ]) {
    const target = unproject3D(s, project3D(s, q).slice(0, 2), plane, q[k]);
    if (target) near(q, target);
    else assert.equal(s.elevation, 90);
  }
}
assert.equal(unproject3D({ ...sceneDefaults(), elevation: 0 }, [0, 0], 'xy', 0), null);
const item = {
  ...objectDefaults('segment'),
  origin: [-2, 4, 3],
  scale: [2, -3, 0.5],
  rotation: [28, 67, 82],
};
near(localPoint(item, worldPoint(item, q)), q);
near(worldPoint({ ...item, rotation: [0, 0, 90] }, [1, 0, 0]), [-2, 6, 3]);
const circle = {
  ...objectDefaults('circle'),
  normal: [1, 2, -1],
  rotation: [12, 18, 74],
  scale: [2, 3, 4],
  origin: [3, 4, 5],
};
for (const p of sceneGeometry(scene(circle)).paths[0].xyz) {
  const v = localPoint(circle, p).map((x, i) => x - circle.center[i]);
  close(Math.hypot(...v), circle.radius);
  close(v[0] + 2 * v[1] - v[2], 0);
}
const surfaces = [
  'ellipsoid',
  'hyperbolic-paraboloid',
  'two-sheet-hyperboloid',
  'torus',
  'mobius',
  'custom-graph',
];
for (const id of surfaces) {
  const o = objectDefaults('surface', id),
    s = { ...scene(o), azimuth: o.surface.azimuth, elevation: o.surface.elevation };
  const legacy = surfaceScene({ ...o.surface, axes: false }),
    g = sceneGeometry(s);
  // A promoted native surface keeps its hidden-line classification and geometry.
  assert.equal(legacy.paths.length, g.paths.length, id);
  for (const [i, p] of g.paths.entries()) {
    near(p.xyz[0], legacy.paths[i].xyz[0], 1e-5);
    assert.equal(p.ink, legacy.paths[i].ink);
  }
  assert.ok(g.paths.some((p) => p.kind === 'back'));
}
const param = {
  ...objectDefaults('parametric'),
  x: 'u',
  y: 'v',
  z: '(u+v)/(u-0.073)',
  umin: -1,
  umax: 1,
  vmin: -1,
  vmax: 1,
  grid: 3,
  samples: 24,
};
for (const p of sceneGeometry(scene(param)).paths) {
  assert.ok(
    !(p.xyz.some(([u]) => u > 0.073) && p.xyz.some(([u]) => u < 0.073)),
    'Parametric mesh bridged a pole',
  );
}
const curve = { ...objectDefaults('curve'), x: 't', y: '1/(t-.073)', z: 'cos(t)', tmin: -1, tmax: 1 };
const branches = sceneGeometry(scene(curve)).paths;
assert.equal(branches.length, 2);
for (const p of branches) assert.ok(p.xyz.every(([x, y]) => (x - 0.073) * y > 0.99999));
const hidden = { ...objectDefaults('point'), visible: false, at: [999, 999, 999] };
assert.ok(!sceneGeometry(scene(hidden, curve)).paint.some((p) => p.objectId === hidden.id));
const nativePoint = objectDefaults('point'),
  nativeFace = objectDefaults('polygon');
const native = sceneGeometry({ ...imported, axes: false, objects: [nativePoint, nativeFace] });
assert.equal(native.paint[0].objectId, nativePoint.id);
assert.equal(native.paint.at(-1).objectId, nativeFace.id);

// A long vector goes through the box. Its two geometric intersection points
// must split the TikZ shaft without moving the arrowhead or approximating xyz.
const box = { ...objectDefaults('box'), id: 'box' };
const crossing = { ...objectDefaults('vector'), id: 'ray', a: [-2, 0, 0], b: [2, 0, 0] };
const depthScene = { ...scene(box, crossing), azimuth: -90, elevation: 90, occlusion: 'dashed' };
const cut = (s) => sceneGeometry(s).paths.filter((p) => p.objectId === 'ray');
const throughBox = cut(depthScene);
assert.deepEqual(
  throughBox.map((p) => [!!p.hidden, p.arrow]),
  [
    [false, false],
    [true, false],
    [false, true],
  ],
);
near(throughBox[1].xyz[0], [-1, 0, 0]);
near(throughBox[1].xyz.at(-1), [1, 0, 0]);
assert.equal(cut({ ...depthScene, occlusion: 'wireframe' }).length, 1);
assert.equal(cut({ ...imported, occlusion: 'dashed', objects: [box, crossing] }).length, 1);
assert.equal(cut({ ...depthScene, objects: [{ ...box, visible: false }, crossing] }).length, 1);
const tilted = { ...crossing, a: [-1, 0, -1], b: [1, 0, 1] };
const throughPlane = cut({ ...depthScene, objects: [objectDefaults('plane'), tilted] });
assert.deepEqual(
  throughPlane.map((p) => !!p.hidden),
  [true, false],
);
near(throughPlane[1].xyz[0], [0, 0, 0], 1e-7);
const front = { ...crossing, a: [-2, 0, 1.1], b: [2, 0, 1.1] };
assert.equal(cut({ ...depthScene, objects: [box, front] }).length, 1);
const concave = {
  ...objectDefaults('polygon'),
  points: [
    [0, 0, 1],
    [3, 0, 1],
    [3, 1, 1],
    [1, 1, 1],
    [1, 3, 1],
    [0, 3, 1],
  ],
};
const notch = cut({ ...depthScene, objects: [concave, { ...crossing, a: [-1, 2, 0], b: [4, 2, 0] }] });
assert.equal(notch.length, 3);
near(notch[1].xyz[0], [0, 2, 0]);
near(notch[1].xyz.at(-1), [1, 2, 0]);
const thin = {
  ...objectDefaults('plane'),
  points: [
    [0.371, -1, 1],
    [0.372, -1, 1],
    [0.372, 1, 1],
    [0.371, 1, 1],
  ],
};
const narrow = cut({ ...depthScene, objects: [thin, crossing] });
near(narrow[1].xyz[0], [0.371, 0, 0]);
near(narrow[1].xyz.at(-1), [0.372, 0, 0]);
const torus = { ...objectDefaults('surface', 'torus'), id: 'torus' };
const central = cut({ ...depthScene, objects: [torus, { ...crossing, a: [0, -0.1, -4], b: [0, 0.1, -4] }] });
assert.equal(central.length, 1);
assert.ok(!central[0].hidden);
const throughTube = cut({ ...depthScene, objects: [torus, { ...crossing, a: [-5, 0, -4], b: [5, 0, -4] }] });
assert.deepEqual(
  throughTube.map((p) => !!p.hidden),
  [false, true, false, true, false],
);

const sphere = objectDefaults('implicit');
for (const fill of [null, '#445566']) {
  const mesh = sceneGeometry(scene({ ...sphere, fill, samples: 12 })).paths;
  assert.ok(mesh.some((p) => p.width > 0));
  assert.equal(
    mesh.some((p) => p.closed && p.fill === fill),
    !!fill,
  );
  for (const p of mesh) for (const xyz of p.xyz) close(Math.hypot(...xyz), 1, 2e-5);
}
const saddle = { ...sphere, expression: 'x^2-y^2-z', level: 0 };
for (const p of sceneGeometry(scene(saddle)).paths)
  for (const [x, y, z] of p.xyz) close(x * x - y * y, z, 1e-6);
assert.throws(() => sceneGeometry(scene({ ...sphere, expression: '1/(x+0.073)', level: 0 })), /No implicit/);
const field = objectDefaults('field'),
  flow = sceneGeometry(scene(field)).paths;
assert.equal(flow.length, 24);
for (const p of flow) {
  assert.equal(p.arrow, true);
  const [a, b] = p.xyz;
  near(
    b.map((x, i) => x - a[i]),
    [-a[1] * field.factor, a[0] * field.factor, 0],
  );
}
const unit = sceneGeometry(scene({ ...field, unit: true })).paths;
for (const {
  xyz: [a, b],
} of unit)
  close(Math.hypot(...b.map((x, i) => x - a[i])), field.factor);
for (const bad of [
  { ...curve, x: 'w' },
  { ...param, samples: 1 },
  { ...circle, normal: [0, 0, 0] },
  { ...item, scale: [0, 1, 1] },
  { ...saddle, min: [4, 3, 2] },
  { ...field, fx: 't' },
  { ...field, fx: 'Infinity' },
  { ...sphere, grid: 1000 },
  { ...item, color: 'teal!bad' },
  { ...item, origin: [0, 0, Infinity] },
])
  assert.throws(() => validateScene(scene(bad)));
assert.throws(() => validateScene(scene(item, item)), /unique/);
console.log(
  'PASS 3D transforms, camera bases and painter order, exact hidden-edge intervals, workplane inversion, 14 geometric tools, preserved surface meshes, poles, implicit level sets and vector fields.',
);
