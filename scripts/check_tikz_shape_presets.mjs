import assert from 'node:assert/strict';
import {
  shapePresets,
  presetById,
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

console.log(
  'PASS ' +
    shapePresets.length +
    ' shape outlines, editable native TikZ, centered and offset labels, resize and restyle, source preservation, compound contours and standalone selection round trips',
);
