import assert from 'node:assert/strict';
import {
  shapePresets,
  presetById,
  surfaceIdForShape,
  presetPath,
  presetCommands,
  presetContours,
  presetTeXBody,
  identifyPresetBody,
} from '../tikz/shape-presets.mjs';
import { parseTikz, updateTikz, selectionTikz, standalone } from '../tikz/source.mjs';

const blank = String.raw`\begin{tikzpicture}
\end{tikzpicture}`;
const primitives = new Set(['rect', 'circle', 'ellipse']);
const nearly = (a, b, delta = 0.000015) => assert.ok(Math.abs(a - b) < delta, a + ' != ' + b);
const labels = new Set(),
  ids = new Set();
for (const preset of shapePresets) {
  const { id, label, aspect } = preset;
  assert.equal(presetById(id), preset);
  assert.ok(!labels.has(label) && !ids.has(id), label);
  labels.add(label);
  ids.add(id);
  assert.ok(aspect > 0 && Number.isFinite(aspect));
  assert.match(presetPath(id), /^M/);
  const contours = presetContours(id, -1, -1, 1, 1, 35);
  assert.ok(contours.length);
  const points = contours.flat();
  const xs = points.map((p) => p.x),
    ys = points.map((p) => p.y);
  nearly(Math.min(...xs), -1, 0.018);
  nearly(Math.max(...xs), 1, 0.018);
  nearly(Math.min(...ys), -1, 0.018);
  nearly(Math.max(...ys), 1, 0.018);
  if (primitives.has(id)) continue;
  assert.equal(identifyPresetBody(presetTeXBody(id)), id);
  const object = {
    type: 'preset',
    preset: id,
    id: 'example',
    x: -1.5,
    y: 1.25,
    x2: 2.5,
    y2: 3.25,
    stroke: '#008080',
    fill: '#f0a321',
    width: 0.8,
    text: '$X_0$',
    labelDx: 0.125,
    labelDy: -0.5,
  };
  const tex = updateTikz(blank, [], [object]);
  assert.match(tex, /\\draw\[/);
  assert.doesNotMatch(tex, /tikz-studio|\\usetikzlibrary/);
  const result = parseTikz(tex);
  assert.equal(result.diagnostics.length, 0, id);
  assert.equal(result.objects.length, 1, id);
  const [o] = result.objects;
  assert.equal(o.preset, id);
  assert.equal(o.text, '$X_0$');
  for (const key of ['x', 'y', 'x2', 'y2', 'labelDx', 'labelDy', 'width']) nearly(o[key], object[key]);
  assert.equal(o.fill, object.fill);
  assert.equal(o.stroke, object.stroke);
  assert.equal(updateTikz(tex, [o], [{ ...o }]), tex);
}

const template = String.raw`\begin{tikzpicture}
% surrounding text and options must survive editing
\draw (6,6)--(7,7);
\end{tikzpicture}`;
const before = parseTikz(template).objects;
const geometry = { id: 'db', type: 'preset', preset: 'database', x: 0, y: 0, x2: 4, y2: 2 };
const source = updateTikz(template, before, [...before, geometry])
  .replace('shift={', 'line join=round, shift={')
  .replace('(-1,0.7)', '( -1.00, +0.7000 )');
const objects = parseTikz(source).objects;
const db = objects.find((o) => o.preset === 'database');
assert.ok(db);
assert.equal(updateTikz(source, objects, objects), source);
const after = {
  ...db,
  x: 1,
  y: -2,
  x2: 7,
  y2: 2,
  fill: '#ff0000',
  text: '$A \\to B$',
  labelDx: 1.5,
  labelDy: -1,
};
const revised = updateTikz(
  source,
  objects,
  objects.map((o) => (o === db ? after : o)),
);
const parsed = parseTikz(revised).objects;
const edited = parsed.find((o) => o.type === 'preset');
assert.ok(revised.includes('line join=round'));
assert.ok(revised.includes('( -1.00, +0.7000 )'));
assert.ok(revised.includes('% surrounding text and options must survive editing'));
assert.equal(parsed.find((o) => o.type === 'line').sourceRaw, before[0].sourceRaw);
assert.equal(edited.text, after.text);
nearly(edited.labelDx, 1.5);
nearly(edited.labelDy, -1);
assert.equal(edited.fill, '#ff0000');
const selected = selectionTikz(revised, parsed, [edited.id]);
assert.equal(parseTikz(standalone(selected)).objects[0].preset, 'database');
const changedGeometry = revised.replace('(-1,1.1)', '(-.1,1.1)');
assert.ok(!parseTikz(changedGeometry).objects.some((o) => o.preset === 'database'));
assert.equal(
  updateTikz(changedGeometry, parseTikz(changedGeometry).objects, parseTikz(changedGeometry).objects),
  changedGeometry,
);
const outline = presetCommands('database');
outline[0][1] = 42;
assert.notEqual(presetCommands('database')[0][1], 42);
for (const id of ['ring', 'gear']) {
  const [exterior, hole] = presetContours(id);
  const area = (loop) => loop.slice(1).reduce((sum, p, i) => sum + loop[i].x * p.y - loop[i].y * p.x, 0);
  assert.ok(area(exterior) * area(hole) < 0, 'Visible cutout in ' + id);
}

// Incidence matters at apparent crossings. Recover the true vertices from
// their circular markers and assign each shortened edge to the nearest marker.
function degrees(id) {
  const contours = presetContours(id);
  const markers = contours
    .filter((c) => c.length > 2)
    .map((c) => {
      const xs = c.map((p) => p.x),
        ys = c.map((p) => p.y);
      return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
    });
  const valencies = markers.map(() => 0);
  for (const edge of contours.filter((c) => c.length === 2))
    for (const endpoint of edge) {
      const d = markers.map((p) => Math.hypot(p.x - endpoint.x, p.y - endpoint.y));
      valencies[d.indexOf(Math.min(...d))]++;
    }
  return valencies.sort((a, b) => a - b);
}
assert.deepEqual(degrees('petersen-graph'), Array(10).fill(3));
assert.deepEqual(degrees('complete-k5'), Array(5).fill(4));
assert.deepEqual(degrees('bipartite-k33'), Array(6).fill(3));
assert.deepEqual(degrees('boolean-lattice'), Array(8).fill(3));
assert.deepEqual(degrees('dynkin-e6'), [1, 1, 1, 2, 2, 3]);
assert.equal(presetContours('trefoil-diagram').length, 3);
assert.equal(presetContours('hopf-diagram').length, 2);

// The elliptic curve must not join the oval [-1,0] to the unbounded
// branch [1,infinity). Test every sampled point against its implicit equation.
const elliptic = presetContours('real-elliptic-curve', -1, -1, 1, 1, 29);
assert.equal(elliptic.length, 2);
const xmax = 1 + 0.67 ** 2,
  ymax = 0.67 * Math.sqrt(xmax * (xmax + 1));
for (const [i, curve] of elliptic.entries())
  for (const point of curve) {
    const x = -1 + ((1 + point.x) * (1 + xmax)) / 2,
      y = point.y * ymax;
    assert.ok(i === 0 ? x <= 0.0001 : x >= 0.9999);
    nearly(y * y, x * x * x - x, 0.0005);
  }
const ford = presetContours('ford-circles')
  .slice(1)
  .map((c) => {
    const xs = c.map((p) => p.x + 0.5),
      ys = c.map((p) => (p.y + 1) / 2);
    return { x: (Math.max(...xs) + Math.min(...xs)) / 2, r: Math.max(...ys) / 2 };
  });
const fractions = [
  [0, 1],
  [1, 4],
  [1, 3],
  [1, 2],
  [2, 3],
  [3, 4],
  [1, 1],
];
for (const [i, [p, q]] of fractions.entries()) {
  nearly(ford[i].x, p / q);
  nearly(ford[i].r, 1 / (2 * q * q));
  for (const [j, [r, s]] of fractions.slice(0, i).entries()) {
    const d = Math.hypot(ford[i].x - ford[j].x, ford[i].r - ford[j].r) - ford[i].r - ford[j].r;
    if (Math.abs(p * s - r * q) === 1) nearly(d, 0);
    else assert.ok(d > 0.001);
  }
}
const tropicalVertices = new Map();
for (const edge of presetContours('tropical-conic')) {
  assert.equal(edge.length, 2);
  for (const p of edge) {
    const k = p.x + ',' + p.y;
    tropicalVertices.set(k, (tropicalVertices.get(k) || 0) + 1);
  }
}
assert.deepEqual(
  [...tropicalVertices.values()].sort((a, b) => a - b),
  [1, 1, 1, 1, 1, 1, 3, 3, 3, 3],
);
assert.equal(surfaceIdForShape('wire-ellipsoid'), 'ellipsoid');
assert.equal(surfaceIdForShape('wire-unknown'), undefined);
assert.equal(surfaceIdForShape('cube'), undefined);

console.log(
  'PASS ' +
    shapePresets.length +
    ' shape outlines, editable native TikZ, centered and offset labels, resize and restyle, source preservation, compound contours and standalone selection round trips',
);
