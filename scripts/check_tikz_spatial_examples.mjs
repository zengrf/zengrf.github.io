import assert from 'node:assert/strict';
import { compileExpression } from '../tikz/plot-math.mjs';
import { sceneGeometry, validateScene } from '../tikz/scene3d-model.mjs';
import { readScene } from '../tikz/scene3d-tex.mjs';
import { readPGFScene, scenePGFPicture } from '../tikz/scene3d-pgf.mjs';
import {
  spatialExamples,
  hopfFibers,
  hyperboloidRulings,
  stereographicCircles,
  logarithmHelicoid,
  saddleContours,
} from '../tikz/spatial-examples.mjs';

const tau = 2 * Math.PI;
function near(a, b, tolerance = 2e-7) {
  assert.ok(Math.abs(a - b) <= tolerance, a + ' differs from ' + b);
}
const value = (expression, t) => compileExpression(expression).evaluate({ t });
function sample(o, t) {
  return (o.z === undefined ? ['x', 'y'] : ['x', 'y', 'z']).map((k) => value(o[k], t));
}
function interpolated(a, b, f) {
  return a.map((v, i) => v + (b[i] - v) * f);
}
const norm = (a) => Math.hypot(...a);
const difference = (a, b) => a.map((v, i) => v - b[i]);

const hopf = hopfFibers(),
  [torus, ...fibers] = hopf.objects;
for (const [i, fiber] of fibers.entries()) {
  for (const t of [0.01, 1.7, 3.2, 5.1]) {
    const [x, y, z] = sample(fiber, t),
      q = x * x + y * y + z * z,
      d = 1 + q;
    // Invert stereographic projection to recover the Hopf fiber in the unit S³.
    const a = [(2 * x) / d, (2 * y) / d],
      b = [(2 * z) / d, (q - 1) / d];
    near(norm(a) ** 2 + norm(b) ** 2, 1);
    near(norm(a), 1 / torus.surface.a);
    const mixed = [a[0] * b[0] + a[1] * b[1], a[0] * b[1] - a[1] * b[0]];
    const phase = (i * tau) / fibers.length;
    near(mixed[0] / norm(mixed), Math.cos(phase));
    near(mixed[1] / norm(mixed), Math.sin(phase));
    near((Math.hypot(x, y) - torus.surface.a) ** 2 + z * z, torus.surface.b ** 2);
  }
}
const ruling = hyperboloidRulings(),
  lines = ruling.objects.filter((o) => o.kind === 'segment');
assert.equal(lines.length, 36);
for (const line of lines)
  for (const f of [0, 0.19, 0.5, 0.73, 1]) {
    const [x, y, z] = interpolated(line.a, line.b, f);
    near(x * x + y * y - z * z, 1);
  }
for (let i = 0; i < lines.length; i += 2) {
  near(
    norm(
      difference(
        interpolated(lines[i].a, lines[i].b, 0.5),
        interpolated(lines[i + 1].a, lines[i + 1].b, 0.5),
      ),
    ),
    0,
  );
  assert.ok(norm(difference(lines[i].a, lines[i + 1].a)) > 1);
}
const stereo = stereographicCircles(),
  stereoplot = stereo.objects.at(-1),
  sphereRadius = stereo.objects[0].surface.a;
for (const item of stereoplot.items.filter((o) => o.kind === 'curve' || o.kind === 'path')) {
  const circle = stereo.objects.find((o) => o.name === item.name);
  for (const f of [0.05, 0.27, 0.49, 0.68, 0.93]) {
    const [x, y] =
      item.kind === 'curve'
        ? sample(item, item.tmin + f * (item.tmax - item.tmin))
        : interpolated(...item.points, f);
    const q = x * x + y * y;
    const X = [2 * x, 2 * y, q - 1].map((v) => (sphereRadius * v) / (1 + q));
    const delta = difference(X, circle.center);
    near(norm(X), sphereRadius);
    near(norm(delta), circle.radius);
    near(
      delta.reduce((s, v, i) => s + v * circle.normal[i], 0),
      0,
    );
  }
}
const log = logarithmHelicoid();
const lift = log.objects.find((o) => o.id === 'lift'),
  start = log.objects.find((o) => o.id === 'start');
const base = log.objects.at(-1).items.find((o) => o.name === 'Base loop');
for (const t of [-Math.PI, -0.2, 0.4, Math.PI]) {
  const [x, y, z] = sample(lift, t);
  const projected = sample(base, z * Math.PI);
  near(norm(difference([x, y], projected)), 0);
}
near(norm(difference(sample(lift, lift.tmin), start.at)), 0);
const displacement = difference(sample(lift, lift.tmax), start.at);
near(displacement[0], 0);
near(displacement[1], 0);
near(displacement[2] * Math.PI, tau);
const saddle = saddleContours(),
  saddleplot = saddle.objects.at(-1);
function contourVertices(model) {
  const geometry = sceneGeometry(model),
    inset = model.objects.at(-1),
    frame = geometry.insetFrames.get(inset.id);
  const x0 = frame.cx - frame.w / 2,
    y0 = frame.cy - frame.h / 2;
  return inset.items.map((_, index) =>
    geometry.paths
      .filter((p) => p.objectId === inset.id && p.item === index)
      .flatMap((p) =>
        p.points.map(([x, y]) => [
          inset.xmin + ((inset.xmax - inset.xmin) * (x - x0)) / frame.w,
          inset.ymin + ((inset.ymax - inset.ymin) * (y - y0)) / frame.h,
        ]),
      ),
  );
}
const initialTraces = contourVertices(saddle);
for (const branch of saddle.objects.filter((o) => o.kind === 'curve')) {
  const map = saddleplot.items.find((o) => o.name === branch.name);
  assert.equal(map.kind, 'projection');
  assert.equal(map.sourceId, branch.id);
  assert.equal(map.plane, 'xy');
  const ink = initialTraces[saddleplot.items.indexOf(map)];
  assert.ok(ink.length > 10);
  for (const [x, y] of ink) near((x * y) / 2, value(branch.z, 0), 0.003);
  for (const f of [0, 0.2, 0.5, 0.8, 1]) {
    const t = branch.tmin + (branch.tmax - branch.tmin) * f,
      [x, y, z] = sample(branch, t);
    near(z, (x * y) / 2);
    assert.ok(Math.hypot(x, y) < 2.0000001);
    if (f === 0 || f === 1) near(Math.hypot(x, y), 2);
  }
}
const moved = structuredClone(saddle);
const changing = moved.objects.find((o) => o.kind === 'curve');
changing.origin[1] = 0.1;
const changedIndex = saddleplot.items.findIndex((item) => item.sourceId === changing.id);
const afterTraces = contourVertices(moved);
for (const [i, trace] of initialTraces.entries()) {
  assert.equal(trace.length, afterTraces[i].length);
  for (const [j, [x, y]] of trace.entries()) {
    near(afterTraces[i][j][0], x);
    near(afterTraces[i][j][1], y + (i === changedIndex ? 0.1 : 0));
  }
}
const builders = [hopfFibers, hyperboloidRulings, stereographicCircles, logarithmHelicoid, saddleContours];
for (const [i, [name, load, collection]] of spatialExamples.entries()) {
  const model = validateScene(builders[i]()),
    native = load();
  assert.deepEqual(readScene(native), model, name);
  assert.deepEqual(readPGFScene(scenePGFPicture(model)), model, name);
  assert.equal(native, load(), 'Source must be deterministic for ' + name);
  const geo = sceneGeometry(model);
  assert.ok(geo.paths.length > 10);
  if (collection === '3D + 2D') {
    assert.ok(geo.paths.some((o) => o.page && o.item !== undefined));
    const frame = geo.insetFrames.get(model.objects.at(-1).id);
    assert.ok(frame.h > 2 && frame.w > 2);
  }
}
console.log(
  'PASS five native 3D and mixed gallery examples, both TeX round trips, Hopf fibers, ruled quadric incidence, stereographic pencils, logarithm monodromy and saddle level sets',
);
