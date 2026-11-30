import assert from 'node:assert/strict';
import { editablePictures, parseTikz, updateTikz } from '../tikz/source.mjs';

const source = String.raw`\documentclass{article}
\usepackage{tikz}
\newcommand{\unused}{\tikz{\draw (9,9) circle (3);}}
\begin{document}
Before \verb|\tikz{\draw (9,9) circle (3);}| % \tikz \node at (9,9) {fake};
Here \tikz[red,thick] {% inside group: } ;
  \coordinate (C) at (1cm,20mm);
  \draw (C) circle (1);
  \foreach \n in {1,2}{\draw (\n,0) circle (.1);}
} between \tikz[blue] % single path
  \draw[dashed] (0,0) -- node[above] {a;b} (2cm,0); next.
\begin{tikzpicture}\draw (4,0) rectangle (5,1);\end{tikzpicture}
and \tikz[scale=2]{\draw (7,0) circle (2);}
\end{document}`;
const frames = editablePictures(source);
assert.deepEqual(
  frames.map((p) => p.inline || 'environment'),
  ['braced', 'single', 'environment', 'braced'],
);
const objects = (i) => parseTikz(source, [], i).objects;
const [center, circle] = objects(0);
assert.equal(center.y, 2);
assert.equal(circle.startRef.id, center.id);
assert.equal(circle.stroke, '#ff0000');
assert.equal(circle.width, 0.8);
assert.equal(
  updateTikz(source, [center, circle], [center, { ...circle, r: 2 }]),
  source.replace('(C) circle (1)', '(C) circle (2)'),
);
const [edge] = objects(1);
assert.equal(edge.stroke, '#0000ff');
assert.equal(edge.text, 'a;b');
assert.equal(updateTikz(source, [edge], [{ ...edge, x2: 3 }], 1), source.replace('(2cm,0);', '(3,0);'));
const single = String.raw`\draw[dashed] (0,0) -- node[above] {a;b} (2cm,0);`;
assert.equal(updateTikz(source, [edge], [], 1), source.replace(single, '{}'));
const next = { type: 'line', id: 'new-inline-line', x: 1, y: 0, x2: 3, y2: 1 };
const two = updateTikz(source, [edge], [edge, next], 1);
assert.equal(two, source.replace(single, '{' + single + '\n\\draw (1,0) -- (3,1);\n}'));
assert.deepEqual(
  parseTikz(two, [], 1).objects.map((o) => o.id),
  [edge.id, next.id],
);
const withSibling = updateTikz(source, [center, circle], [center, circle, next]);
assert.equal(withSibling, source.replace('} between', '\\draw (1,0) -- (3,1);\n} between'));
assert.equal(objects(2)[0].type, 'rect');
assert.deepEqual(objects(3), []);
assert.throws(() => updateTikz(source, [], [next], 3), /transformed/);
const opaque = String.raw`\tikz \draw (0,0) sin (1,1); another word`;
assert.deepEqual(parseTikz(opaque).objects, []);
assert.throws(() => updateTikz(opaque, [], [next]), /source-only/);
for (const text of [
  '\\tikz[blue] \\shade (0,0) circle (1); then',
  '\\tikz \\draw (0,0) -- (1,2)',
  '\\tikz{\\draw (0,0) -- (1,2);',
]) {
  assert.deepEqual(parseTikz(text).objects, []);
  assert.throws(() => updateTikz(text, [], [next]), /source-only/);
}
assert.throws(() => updateTikz('\\tikz[rotate=45]{}', [], [next]), /transformed/);
assert.deepEqual(editablePictures('\\let\\savetk=\\tikz \\relax'), []);
const nested = String.raw`\begin{tikzpicture}\node at (0,0) {\tikz{\draw (0,0) circle (1);}};\end{tikzpicture}`;
assert.equal(editablePictures(nested).length, 1);
const example = String.raw`\def\tikz#1{test} \string\tikz{\draw (0,0) circle (1);}`;
assert.deepEqual(editablePictures(example), []);
if (process.argv[2]) {
  const fs = await import('node:fs/promises');
  await fs.writeFile(process.argv[2], two);
}
console.log(
  'PASS braced and single-path inline TikZ, inherited styles, exact edits, safe insertion and surrounding TeX.',
);
