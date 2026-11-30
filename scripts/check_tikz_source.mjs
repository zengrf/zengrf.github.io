import assert from 'node:assert/strict';
import { parseTikz, updateTikz, standalone, selectionTikz } from '../tikz/source.mjs';
const wrap = (body) => `\\begin{tikzpicture}\n${body}\n\\end{tikzpicture}`;
const base = String.raw`% preserved: coordinate system A
\newcommand{\letter}{\alpha}
\begin{tikzpicture}
  \coordinate (A) at (2cm,10mm);
  \node (B) at (3,2) {$\letter$};
  \draw[blue, line width=1pt, ->] (A) -- node[above,pos=0.45] {$f$} (B);
  \draw[dashed, red!20] (-1,0) circle[radius=1.5cm]; % construction
\end{tikzpicture}`;
const { objects: a, diagnostics } = parseTikz(base);
assert.equal(a.length, 4);
assert.deepEqual(diagnostics, []);
assert.deepEqual([a[0].x, a[0].y], [2, 1]);
assert.equal(a[2].type, 'arrow');
assert.equal(a[2].startRef.id, a[0].id);
assert.equal(a[2].endRef.id, a[1].id);
assert.equal(a[2].labelPos, 0.45);
assert.equal(a[2].text, '$f$');
assert.equal(updateTikz(base, a, a), base);
const moved = structuredClone(a);
moved[2].text = '$g$';
assert.equal(updateTikz(base, a, moved), base.replace('{$f$}', '{$g$}'));
const radius = structuredClone(a);
radius[3].r = 2;
assert.equal(updateTikz(base, a, radius), base.replace('radius=1.5cm', 'radius=2cm'));
const labelled = structuredClone(a);
labelled[3].text = '$C$';
const plusLabel = updateTikz(base, a, labelled);
assert.ok(plusLabel.includes('\\draw[dashed, red!20] (-1,0) circle[radius=1.5cm] node at (-1,0) {$C$};'));
assert.equal(parseTikz(plusLabel).objects[3].text, '$C$');
const copy = selectionTikz(base, a, [a[2].id]);
assert.ok(copy.includes('\\newcommand'));
assert.ok(copy.includes('\\coordinate'));
assert.ok(copy.includes('(B) at'));
assert.ok(!copy.includes('circle['));
const renamed = structuredClone(a);
renamed[1].text = '$Y$';
const updated = updateTikz(base, a, renamed);
assert.equal(parseTikz(updated).objects[1].id, a[1].id);
const raw = wrap(String.raw`\foreach \x in {1,2}{\draw (\x,0) circle (1);}
\draw (0,0) rectangle (2,1);`);
assert.equal(parseTikz(raw).objects.length, 1);
const multiline = wrap(String.raw`\foreach \x in {1,2}
  \draw (0,0) circle (1);
\draw (1,1) -- (2,2);`);
assert.deepEqual(
  parseTikz(multiline).objects.map((o) => o.type),
  ['line'],
);
const scene = [
  { type: 'point', x: 0, y: 0, stroke: '#336699', id: 'p' },
  { type: 'circle', x: 1, y: 2, r: 1.25, stroke: '#332200', id: 'c' },
  {
    type: 'arrow',
    x: 0,
    y: 0,
    x2: 2.25,
    y2: 2,
    startRef: { id: 'p', anchor: 'center' },
    endRef: { id: 'c', anchor: 'east' },
    id: 'a',
    text: '$f$',
    labelPos: 0.7,
    labelSide: -1,
  },
  {
    type: 'path',
    x: 2,
    y: 2,
    points: [
      { x: 2, y: 2 },
      { x: 3, y: 3 },
      { x: 4, y: 2 },
    ],
    closed: true,
    id: 'poly',
  },
  { type: 'ellipse', x: 0, y: 1, rx: 1, ry: 3, id: 'ell' },
  { type: 'curve', x: 1, y: 0, x2: 4, y2: 2, c1x: 1, c1y: 3, c2x: 2, c2y: -1, id: 'bez' },
  { type: 'rect', x: 1, y: 2, x2: 3, y2: 4, id: 'box', text: '$A$' },
];
const drawn = updateTikz(wrap(''), [], scene),
  drawnObjects = parseTikz(drawn, scene).objects;
assert.deepEqual(
  drawnObjects.map((o) => o.type),
  scene.map((o) => o.type),
);
assert.deepEqual(
  drawnObjects.map((o) => o.id),
  scene.map((o) => o.id),
);
assert.equal(drawnObjects[0].pointMarker, true);
assert.equal(drawnObjects[1].r, 1.25);
assert.equal(drawnObjects[2].endRef.id, 'c');
assert.equal(drawnObjects[2].endRef.anchor, 'east');
assert.deepEqual(drawnObjects[3].points, scene[3].points);
assert.equal(drawnObjects[6].text, '$A$');
const movedAll = structuredClone(drawnObjects);
movedAll[6].x += 2;
movedAll[6].x2 += 2;
const movedSrc = updateTikz(drawn, drawnObjects, movedAll);
assert.ok(movedSrc.includes('node at (4,3) {$A$}'));
const pointLabel = structuredClone(drawnObjects);
pointLabel[0].text = '$T$';
const pSource = updateTikz(drawn, drawnObjects, pointLabel);
assert.equal(parseTikz(pSource).objects[0].text, '$T$');
const circleLabel = structuredClone(drawnObjects);
circleLabel[1].text = '$C$';
const labeledCircleSource = updateTikz(drawn, drawnObjects, circleLabel);
assert.equal(parseTikz(labeledCircleSource).objects[1].text, '$C$');
assert.equal(parseTikz(labeledCircleSource).objects[2].endRef.id, 'c');
const offsetSource = wrap(String.raw`\draw[teal] (0,0) circle (1) node at (1.50,2.25) {$C$};
\coordinate (A) at (3,3);`);
const offsetObjects = parseTikz(offsetSource).objects;
assert.equal(offsetObjects[0].labelDx, 1.5);
const afterOther = offsetObjects.map((o) => (o.name === 'A' ? { ...o, y: 4 } : o));
assert.ok(updateTikz(offsetSource, offsetObjects, afterOther).includes('node at (1.50,2.25)'));
const afterColor = offsetObjects.map((o) => (o.type === 'circle' ? { ...o, stroke: '#ff0000' } : o));
assert.ok(updateTikz(offsetSource, offsetObjects, afterColor).includes('node at (1.50,2.25)'));
const afterMove = offsetObjects.map((o) => (o.type === 'circle' ? { ...o, x: 3 } : o));
assert.ok(updateTikz(offsetSource, offsetObjects, afterMove).includes('node at (4.5,2.25)'));
const invisible = updateTikz(
  wrap(''),
  [],
  [{ type: 'point', id: 'point', x: 1, y: 2, name: 'T', pointMarker: false }],
);
assert.ok(invisible.includes('\\coordinate (T) at (1,2)'));
const reordered = [...drawnObjects.slice(0, 3), ...drawnObjects.slice(3).reverse()];
const ordered = updateTikz(drawn, drawnObjects, reordered);
assert.deepEqual(
  parseTikz(ordered).objects.map((o) => o.id),
  reordered.map((o) => o.id),
);
assert.throws(
  () =>
    updateTikz(drawn, drawnObjects, [
      drawnObjects[2],
      drawnObjects[1],
      drawnObjects[0],
      ...drawnObjects.slice(3),
    ]),
  /anchors/,
);
const tangentScene = [
  { type: 'circle', x: 0, y: 0, r: 1, id: 'unit' },
  {
    type: 'line',
    x: 2,
    y: 0,
    x2: 0.5,
    y2: Math.sqrt(0.75),
    id: 'tan',
    endRef: { id: 'unit', anchor: 'tangent', branch: 0 },
  },
];
const tangent = updateTikz(wrap(''), [], tangentScene);
const [circle, line] = parseTikz(tangent).objects;
assert.equal(line.endRef.id, circle.id);
assert.equal(line.endRef.branch, 0);
assert.ok(Math.abs(line.y2 - Math.sqrt(0.75)) < 1e-9);
assert.ok(standalone(tangent).includes('\\usetikzlibrary{calc}'));
const full = standalone(base);
assert.equal(standalone(full), full);
assert.ok(full.includes('\\end{document}'));
assert.ok(parseTikz(wrap('\\draw (0,0) -- (1,2)')).diagnostics.some((d) => d.severity === 'error'));
assert.ok(
  parseTikz(wrap('\\tikzset{first/.style={blue,thick}}\n\\draw[first] (0,0) -- (1,1);')).objects[0].width ===
    0.8,
);
console.log(
  'PASS: TikZ source preservation, units, anchors, visible points, paths, labels, source ranges, selection dependencies and z-order.',
);
if (process.argv[2]) {
  const fs = await import('node:fs/promises');
  await fs.writeFile(process.argv[2], standalone(ordered));
}
