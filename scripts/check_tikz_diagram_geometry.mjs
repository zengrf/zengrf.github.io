import assert from 'node:assert/strict';
import { diagramLayout } from '../tikz/diagram-geometry.mjs';
import { diagramMacros, expandDiagramMath } from '../tikz/diagram-macros.mjs';
const m = (text, kind) => ({ width: text.length * (kind === 'node' ? 10 : 8), height: 16 });
const near = (a, b, epsilon = 1e-4) => assert.ok(Math.abs(a - b) < epsilon, a + ' ≠ ' + b);
const nodes = [
  { id: 'a', row: 0, col: -1, label: 'X' },
  { id: 'b', row: 0, col: 1, label: 'Long object label' },
  { id: 'c', row: 2, col: -1, label: 'Y' },
];
const arrows = [
  { id: 'f', from: 'a', to: 'b', bend: 32, label: 'f' },
  { id: 'g', from: 'a', to: 'b', bend: -32, label: 'g', side: 'right' },
  { id: 'phi', from: 'f', to: 'g', style: 'double', label: 'eta' },
  { id: 'other', from: 'f', fromPosition: 0.25, to: 'g', toPosition: 0.25 },
  { id: 'loop', from: 'b', to: 'b', loopAngle: 90, label: 'id' },
  { id: 'vert', from: 'a', to: 'c', label: 'u' },
  { id: 'short', from: 'a', to: 'c', shortenStart: 25, shortenEnd: 30 },
  { id: 'bad-1', from: 'bad-2', to: 'a' },
  { id: 'bad-2', from: 'bad-1', to: 'b' },
];
const scene = diagramLayout({ nodes, arrows }, m);
for (const { row, col, id } of nodes) {
  const expected = scene.gridPoint(row, col);
  assert.deepEqual(scene.pointOf(id), expected);
  assert.deepEqual(scene.cellAt(expected.x, expected.y), { row, col });
}
for (let i = -30; i <= 30; i++) {
  const p = scene.gridPoint(-i, i);
  assert.deepEqual(scene.cellAt(p.x + 0.001, p.y), { row: -i || 0, col: i });
}
const f = scene.pointOf('f'),
  g = scene.pointOf('g');
assert.ok(f.y < g.y && scene.edgeAt('phi', 0.5).dy > 0);
assert.ok(scene.pointOf('other').x < scene.pointOf('phi').x);
assert.ok(scene.pointOf('loop').y < scene.pointOf('b').y - 35);
assert.ok(scene.edgeAt('short', 0).y > scene.edgeAt('vert', 0).y);
assert.ok(scene.edgeAt('short', 1).y < scene.edgeAt('vert', 1).y);
assert.equal(scene.routes.get('bad-1'), null);
const box = scene.nodeBox('b'),
  end = scene.edgeAt('f', 1);
assert.ok(end.x <= box.x - 1.95 || end.y <= box.y - 1.95);
for (const { box: b } of scene.labels) {
  assert.ok(b.x >= scene.bounds.x && b.x + b.width <= scene.bounds.x + scene.bounds.width);
}
const fixed = diagramLayout({ nodes, arrows: [], colSep: '5em,between origins' }, m);
near(fixed.pointOf('b').x - fixed.pointOf('a').x, 221);
const raw = String.raw;
const preamble = raw`\newcommand{\C}{\mathcal C}
\newcommand{\F}[1]{\operatorname{Fun}(#1,\C)}
\newcommand{\U}{Z}
\DeclareMathOperator*{\Lim}{lim}
\newcommand{\HomT}[2][\C]{\operatorname{Hom}_{#1}(#2)}
% \newcommand{\No}{No}
\begin{document}\newcommand{\Ignored}{X}`;
const subset = diagramMacros(preamble, raw`\F A+\HomT{B}+ \Lim % \U`);
assert.ok(subset.includes(raw`\newcommand{\C}`));
assert.ok(!subset.includes(raw`\U`) && !subset.includes('Ignored'));
assert.equal(expandDiagramMath(raw`\F{X}`, subset), raw`\operatorname{Fun}(X,\mathcal C)`);
assert.equal(expandDiagramMath(raw`\HomT[D]{X}`, subset), raw`\operatorname{Hom}_{D}(X)`);
assert.equal(expandDiagramMath(raw`\HomT{X}`, subset), raw`\operatorname{Hom}_{\mathcal C}(X)`);
assert.equal(expandDiagramMath(raw`\Lim`, subset), raw`\operatorname*{lim}`);
console.log(
  'PASS diagram glyph-aware grid, path clipping, loops, higher cells, shortened edges, label bounds and transitive TeX shorthand',
);
