import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { readDiagram, writeDiagram, listDiagrams } from '../tikz/diagram-model.mjs';
import { squareExample } from '../tikz/specialists.mjs';

const raw = String.raw;
const mixed =
  raw`% \begin{tikzcd}ignored\end{tikzcd}
\newcommand{\sample}{\begin{tikzcd}ignored\end{tikzcd}}
\begin{document}
` +
  squareExample +
  raw`
\[
\begin{tikzcd}[ampersand replacement=\&, cramped, row sep=1cm]
 % note by collaborator
 A_0 \ar[r,"{f_{i,j}}"{pos=0.3}, "q"', red,postaction={draw}]\& B\\[4pt]
 \begin{smallmatrix}p&q\\r&s\end{smallmatrix} \& {}
 \arrow[""{name=1,anchor=center,inner sep=0},from=1-1,to=1-2,bend right=20]
 \arrow[""{name=2,anchor=center,inner sep=0},from=2-1,to=2-2]
 \arrow["{\alpha}"{description},from=1,to=2,Rightarrow]
\end{tikzcd}
\]
\end{document}`;
assert.equal(listDiagrams(mixed).length, 2);
const m = readDiagram(mixed, 1);
assert.equal(m.nodes.length, 4);
assert.equal(m.arrows.length, 4);
assert.equal(m.nodes[2].label, raw`\begin{smallmatrix}p&q\\r&s\end{smallmatrix}`);
assert.equal(m.arrows[0].label, 'f_{i,j}');
assert.equal(m.arrows[0].position, 0.3);
assert.equal(m.arrows[0].extraLabels[0].label, 'q');
assert.equal(m.arrows[3].from, m.arrows[1].id);
assert.equal(m.arrows[3].to, m.arrows[2].id);
assert.equal(m.arrows[3].side, 'center');
assert.equal(writeDiagram(mixed, m, structuredClone(m), 1), mixed);
const renamed = structuredClone(m);
renamed.nodes[0].label = 'X';
assert.equal(writeDiagram(mixed, m, renamed, 1), mixed.replace(' A_0 ', ' X '));
const labels = structuredClone(m);
labels.arrows[0].label = 'T_{a,b}';
const edited = writeDiagram(mixed, m, labels, 1);
assert.ok(edited.includes(raw`"{T_{a,b}}"{pos=0.3}, "q"'`));
assert.ok(edited.includes('postaction={draw}'));
const relocated = structuredClone(m);
relocated.nodes[0].row = 2;
relocated.nodes[0].col = 2;
const moved = writeDiagram(mixed, m, relocated, 1);
assert.ok(moved.includes(raw`\\[4pt]`) && moved.includes('note by collaborator'));
assert.deepEqual(
  readDiagram(moved, 1).arrows.map((a) => [a.from, a.to]),
  m.arrows.map((a) => [a.from, a.to]),
);
const small = readDiagram(squareExample),
  grown = structuredClone(small);
grown.nodes[0].color = 'blue';
grown.arrows.push({
  id: 'higher',
  from: small.arrows[0].id,
  to: small.arrows[3].id,
  style: 'double',
  label: '\\tau',
  side: 'right',
});
grown.arrows.push({ id: 'loop', from: small.nodes[1].id, to: small.nodes[1].id, label: 'i', loopAngle: 45 });
grown.arrows[1].tail = 'hook';
grown.arrows[1].head = 'two heads';
grown.arrows[1].style = 'dotted';
grown.colSep = '3em';
const native = writeDiagram(squareExample, small, grown);
assert.ok(native.includes('name=cdedge'));
const opened = readDiagram(native);
assert.equal(opened.arrows.find((a) => a.id === 'higher').to, small.arrows[3].id);
assert.equal(opened.nodes[0].color, 'blue');
assert.equal(opened.arrows.find((a) => a.id === 'loop').loopAngle, 45);
assert.equal(opened.colSep, '3em');
const holes = raw`\begin{tikzcd}[ampersand replacement=\&] A\&\&C\ar[ll] \end{tikzcd}`;
assert.deepEqual(
  readDiagram(holes).nodes.map((n) => n.col),
  [0, 2],
);
const old = raw`\begin{tikzcd} A\arrow[bend left]{r}[swap]{f} & B\lar["g"] \end{tikzcd}`;
const oldModel = readDiagram(old);
assert.equal(oldModel.arrows[0].side, 'right');
assert.equal(oldModel.arrows[1].label, 'g');
const beforeAlias = raw`\begin{tikzcd}|[alias=obj]|A & B\arrow[to=obj]\end{tikzcd}`;
assert.equal(readDiagram(beforeAlias).arrows[0].to, readDiagram(beforeAlias).nodes[0].id);
const blank = raw`\begin{tikzcd}
\end{tikzcd}`;
const blankModel = readDiagram(blank),
  points = structuredClone(blankModel);
points.nodes.push({ id: 'created', row: 0, col: 0, label: '' });
const added = writeDiagram(blank, blankModel, points);
assert.equal(readDiagram(added).nodes[0].id, 'created');
assert.ok(added.includes('{}'));
assert.throws(() => {
  const invalid = structuredClone(grown);
  invalid.arrows.at(-1).from = 'loop';
  writeDiagram(squareExample, small, invalid);
}, /itself/);
assert.throws(() => {
  const conflict = structuredClone(small);
  conflict.nodes[0].row = 1;
  writeDiagram(squareExample, small, conflict);
}, /occupies/);
const opaque = raw`\begin{tikzcd} A\arrow[r] & B\arrow[to=\custom] \end{tikzcd}`;
const opaqueModel = readDiagram(opaque);
assert.equal(opaqueModel.preserved, 1);
const intact = structuredClone(opaqueModel);
intact.nodes[0].label = 'Q';
assert.equal(writeDiagram(opaque, opaqueModel, intact), opaque.replace(' A', ' Q'));
const multiple = raw`\begin{tikzcd}
 \textcolor{rgb,255:red,214;green,92;blue,92}{A_1}\arrow["f" description,"g"'{pos=0.3, very thick},from=1-1,to=1-2] & B
 \arrow[""{name=cp,anchor=center,pos=0.2,inner sep=0},from=1-2,to=1-1,bend right=30]
 \arrow[from=cp,to=1-2,Rightarrow,dashed,shorten <=2pt]
\end{tikzcd}`;
const model = readDiagram(multiple);
assert.equal(model.nodes[0].label, 'A_1');
assert.equal(model.nodes[0].color, 'rgb,255:red,214;green,92;blue,92');
assert.equal(model.arrows[0].side, 'center');
assert.equal(model.arrows[2].fromPosition, 0.2);
assert.equal(model.arrows[2].style, 'double');
assert.equal(model.arrows[2].line, 'dashed');
assert.equal(model.arrows[2].shortenStartPt, 2);
const changed = structuredClone(model);
changed.nodes[0].label = 'V';
changed.arrows[0].extraLabels[0].side = 'left';
changed.arrows[0].extraLabels[0].label = 'g_1';
changed.arrows[0].extraLabels.push({ side: 'center', label: 'h', color: 'red', position: 0.7 });
changed.arrows[0].labelColor = 'violet';
const multipleEdit = writeDiagram(multiple, model, changed);
assert.ok(multipleEdit.includes('very thick'));
assert.ok(multipleEdit.includes('{V}'));
const labelsRead = readDiagram(multipleEdit).arrows[0];
assert.equal(labelsRead.extraLabels[1].label, 'h');
assert.equal(labelsRead.extraLabels[0].side, 'left');
assert.equal(labelsRead.extraLabels[1].color, 'red');
assert.equal(labelsRead.labelColor, 'violet');
const reverse = readDiagram(
  raw`\begin{tikzcd}A \arrow[r,leftarrow,"h",pos=0.25,bend left=15] & B\end{tikzcd}`,
);
assert.equal(reverse.arrows[0].from, reverse.nodes[1].id);
assert.equal(reverse.arrows[0].side, 'right');
assert.equal(reverse.arrows[0].position, 0.75);
assert.equal(reverse.arrows[0].bend, -15);
const addAnchor = structuredClone(model);
addAnchor.arrows.push({
  id: 'another-level',
  from: model.arrows[1].id,
  to: model.nodes[0].id,
  fromPosition: 0.7,
  style: 'double',
  label: '\\phi',
});
const namedOutput = writeDiagram(multiple, model, addAnchor);
const namedArrow = readDiagram(namedOutput).arrows.find((a) => a.id === 'another-level');
assert.equal(namedArrow.fromPosition, 0.7);
assert.ok(namedOutput.includes('pos=0.7'));
const rawCurve = raw`\begin{tikzcd}A\arrow[r, curve={height=-9pt}]&B\end{tikzcd}`;
const curve = readDiagram(rawCurve),
  flat = structuredClone(curve);
assert.equal(curve.arrows[0].curveHeightPt, -9);
delete flat.arrows[0].curveHeightPt;
assert.ok(!writeDiagram(rawCurve, curve, flat).includes('curve='));
if (process.argv[2]) {
  await writeFile(
    process.argv[2],
    raw`\documentclass{article}
\usepackage{amsmath,tikz-cd}
\begin{document}
` +
      native +
      '\n' +
      moved.slice(moved.indexOf('\\['), moved.indexOf('\\]') + 2) +
      '\n' +
      multipleEdit +
      '\n' +
      old +
      '\n' +
      beforeAlias +
      '\n' +
      holes +
      '\n\\end{document}\n',
  );
}
console.log(
  'PASS multi-diagram TikZ source, higher arrows, legacy directions, moved endpoints, source fidelity, error recovery, loops and empty cells.',
);
