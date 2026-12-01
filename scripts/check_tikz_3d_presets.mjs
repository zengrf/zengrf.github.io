import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { library } from '../tikz/scene3d-presets.mjs';
import { thumbnailArt } from '../tikz/scene3d-preset-art.mjs';
import { sceneGeometry, sceneDefaults, objectDefaults, validateScene } from '../tikz/scene3d-model.mjs';
import {
  selectionSnapshot,
  copyPresetObjects,
  customPreset,
  customCatalog,
  changeCollection,
  readCollection,
} from '../tikz/scene3d-preset-store.mjs';
import { resolveConstructions } from '../tikz/scene3d-constructions.mjs';
import { sceneTeX, readScene } from '../tikz/scene3d-tex.mjs';
import { compileExpression } from '../tikz/plot-math.mjs';

const item = (id) => library.find((p) => p.id === id);
const scene = (objects) => ({ ...sceneDefaults(), axes: false, objects });
const sprite = await readFile(new URL('../tikz/scene3d-presets.svg', import.meta.url), 'utf8');
assert.equal(new Set(library.map((p) => p.id)).size, library.length);
assert.equal(new Set(library.map((p) => p.label)).size, library.length);
for (const p of library) {
  const art = thumbnailArt(p);
  assert.ok(art.length > 25 && !art.includes('NaN'), p.id);
  assert.ok(
    sprite.includes('<symbol id="' + p.id + '" viewBox="0 0 110 72">' + art + '</symbol>'),
    p.id + ' thumbnail must match its preset',
  );
  if (p.construction) continue;
  const objects = p.create(),
    again = p.create();
  assert.ok(
    objects.length && objects.every((o) => !again.some((a) => a.id === o.id)),
    p.id + ' reuses an object id',
  );
  const model = validateScene(scene(objects)),
    g = sceneGeometry(model);
  assert.ok(g.paths.length || g.marks.length, p.id + ' lacks geometry');
  const source = sceneTeX(model);
  assert.deepEqual(readScene(source), model, p.id + ' failed its native round trip');
}

const expected = {
  tetrahedron: [4, 6, 4],
  octahedron: [6, 12, 8],
  icosahedron: [12, 30, 20],
  dodecahedron: [20, 30, 12],
  cuboctahedron: [12, 24, 14],
  'truncated-octahedron': [24, 36, 14],
  'rhombic-dodecahedron': [14, 24, 12],
};
for (const [id, [v, e, f]] of Object.entries(expected)) {
  const shape = item(id),
    faces = shape.create(),
    edges = shape.create([], null, { outline: true });
  const vertices = new Set(edges.flatMap((p) => [p.a.join(','), p.b.join(',')]));
  assert.deepEqual([vertices.size, edges.length, faces.length], [v, e, f], id);
  const boundary = new Map();
  for (const face of faces)
    face.points.forEach((a, i) => {
      const b = face.points[(i + 1) % face.points.length];
      for (const p of face.points)
        assert.ok(Math.abs(Math.hypot(...p) - 1.5) < 1e-6 || id === 'rhombic-dodecahedron');
      const k = [a.join(','), b.join(',')].sort().join('/');
      boundary.set(k, (boundary.get(k) ?? 0) + 1);
    });
  assert.ok([...boundary.values()].every((count) => count === 2));
}
for (const name of ['prism', 'antiprism', 'bipyramid', 'frustum', 'pyramid']) {
  for (const n of [3, 7, 12]) {
    const set = item(name).create([], null, { sides: n, height: 3.6, radius: 1.5, top: 0.8 });
    const expected =
      name === 'antiprism' ? 2 * n + 2 : name === 'bipyramid' ? 2 * n : name === 'pyramid' ? n + 1 : n + 2;
    assert.equal(set.length, expected, name);
    const zs = set.flatMap((face) => face.points.map((p) => p[2]));
    assert.equal(Math.max(...zs) - Math.min(...zs), 3.6);
  }
}
const link = item('torus-link').create([], null, { p: 4, q: 6 });
assert.equal(link.length, 2);
for (const o of link) {
  const fn = [o.x, o.y, o.z].map((x) => compileExpression(x));
  for (let j = 0; j <= 80; j++) {
    const [x, y, z] = fn.map((f) => f.evaluate({ t: (j * Math.PI) / 40 }));
    assert.ok(Math.abs((Math.hypot(x, y) - 1.7) ** 2 + z * z - 0.56 ** 2) < 1e-8);
  }
}
const scaffold = item('tetrahedral-centroid').create(),
  point = scaffold.at(-1);
const subset = selectionSnapshot([...scaffold, objectDefaults('label')], [point.id]);
assert.equal(subset.length, 7);
assert.equal(subset.at(-1).id, point.id);
const copies = copyPresetObjects(subset);
assert.deepEqual(resolveConstructions(copies).at(-1).at, [0, 0, 0]);
assert.ok(!copies.some((x) => subset.some((y) => x.id === y.id)));
copies[0].at[0] += 4;
assert.equal(resolveConstructions(copies).at(-1).at[0], 1);
assert.deepEqual(resolveConstructions(scaffold).at(-1).at, [0, 0, 0]);
const parentCurve = item('figure-eight').create()[0],
  chart = objectDefaults('inset');
chart.items = [{ kind: 'projection', name: 'XY', plane: 'xy', sourceId: parentCurve.id }];
const projected = copyPresetObjects(selectionSnapshot([parentCurve, chart], [chart.id]));
assert.equal(projected.length, 2);
assert.equal(projected[1].items[0].sourceId, projected[0].id);
assert.doesNotThrow(() => sceneGeometry(scene(projected)));
const record = customPreset('My centroid', subset);
assert.throws(() => customPreset(' ', []));
globalThis.localStorage = {
  str: null,
  getItem() {
    return this.str;
  },
  setItem(k, v) {
    this.str = v;
  },
};
changeCollection((s) => s.custom.push(record));
assert.deepEqual(validateScene(scene(customCatalog(readCollection().custom[0]).create())).objects.length, 7);
localStorage.setItem = () => {
  throw new Error('quota');
};
assert.throws(() => changeCollection((s) => s.custom.push(record)), /storage/i);
assert.equal(readCollection().custom.length, 1);
console.log(
  'PASS ' +
    library.length +
    ' 3D presets and thumbnails, editable native scenes, convex polyhedron incidence, adjustable windings and dimensions, saved selection dependencies and independent IDs',
);
