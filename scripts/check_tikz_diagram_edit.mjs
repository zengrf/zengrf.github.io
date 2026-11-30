import assert from 'node:assert/strict';
import {
  completeSquare,
  stampCorner,
  duplicate,
  diagramSubset,
  reverseArrow,
  withDependents,
  moveObjects,
} from '../tikz/diagram-edit.mjs';
import { readDiagram, writeDiagram } from '../tikz/diagram-model.mjs';

const original = String.raw`\begin{tikzcd}
A \arrow[r,"f"] & B \\
C \arrow[u,"g"] &
\end{tikzcd}`;
const model = readDiagram(original),
  copy = structuredClone(model);
const selected = new Set(copy.nodes.map((n) => n.id));
const fourth = completeSquare(copy, selected);
fourth.label = 'D';
assert.equal(copy.nodes.length, 4);
assert.equal(copy.arrows.length, 4);
const n = (name) => copy.nodes.find((o) => o.label === name).id;
assert.ok(copy.arrows.some((a) => a.from === n('D') && a.to === n('B')));
assert.ok(copy.arrows.some((a) => a.from === n('C') && a.to === n('D')));
const native = writeDiagram(original, model, copy);
assert.match(native, /\\arrow\[r,"f"\]/);
const graph = readDiagram(native),
  marked = structuredClone(graph),
  all = new Set(marked.nodes.map((n) => n.id));
const pull = stampCorner(marked, all, 'pullback'),
  push = stampCorner(marked, all, 'pushout');
assert.equal(marked.arrows.find((a) => a.id === pull).from, n('C'));
assert.equal(marked.arrows.find((a) => a.id === push).from, n('B'));
assert.equal(stampCorner(marked, all, 'pullback'), pull);
assert.equal(marked.arrows.length, 6);
const stamped = writeDiagram(native, graph, marked);
assert.equal(readDiagram(stamped).arrows.filter((a) => a.style === 'phantom').length, 2);
const undo = structuredClone(marked.arrows[0]);
reverseArrow(undo);
reverseArrow(undo);
assert.equal(undo.from, marked.arrows[0].from);
assert.equal(undo.side, marked.arrows[0].side);
const clone = structuredClone(graph),
  allIds = new Set(clone.nodes.map((n) => n.id));
const ids = duplicate(clone, diagramSubset(clone, allIds));
assert.equal(ids.length, 8);
assert.equal(new Set(clone.nodes.map((n) => n.row + ',' + n.col)).size, 8);
assert.throws(() => moveObjects(clone, new Set([n('A')]), 0, 1), /already contains/);
clone.arrows.push({ id: 'cell', from: clone.arrows[0].id, to: clone.arrows[1].id });
assert.ok(withDependents(clone, new Set([n('A')])).has('cell'));
if (process.argv[2]) {
  const { writeFile } = await import('node:fs/promises');
  await writeFile(
    process.argv[2],
    String.raw`\documentclass{article}\usepackage{tikz-cd}\begin{document}` +
      stamped +
      String.raw`\end{document}`,
  );
}
console.log(
  'PASS square orientation, corner marks, native round trips, duplication, duality, and higher-cell dependencies',
);
