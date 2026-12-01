import assert from 'node:assert/strict';
import {
  appendDiagram,
  insertedDiagram,
  includeContext,
  pastedTeX,
  prepareTeX,
  tikzPictures,
  withPlotPackage,
} from '../tikz/tex-import.mjs';
import { parseTikz, updateTikz, standalone } from '../tikz/source.mjs';
import { listDiagrams, readDiagram } from '../tikz/diagram-model.mjs';
import { projectZip, readProject } from '../tikz/documents.mjs';
import { zipSync, strToU8 } from '../tikz/lib/fflate.mjs';
const raw = String.raw;
const first = raw`\begin{tikzpicture}\draw (0,0) circle (1);\end{tikzpicture}`;
const second = raw`\begin{tikzpicture}\draw[red] (2,0) -- (3,1);\end{tikzpicture}`;
const source = raw`\documentclass{article}
\usepackage{tikz}
\newcommand{\unrelated}{\begin{tikzpicture}\draw(0,0)--(2,2);\end{tikzpicture}}
% \begin{tikzpicture}
\begin{document}
${first}
\newpage
${second}
\end{document}`;
assert.equal(standalone(source), source);
assert.equal(tikzPictures(source).length, 2);
const original = parseTikz(source, [], 1).objects;
assert.equal(original[0].type, 'line');
const moved = original.map((o) => ({ ...o, x2: 4 }));
const next = updateTikz(source, original, moved, 1);
assert.equal(next, source.replace('(3,1)', '(4,1)'));
const plus = updateTikz(source, original, [...original, { type: 'point', x: 3, y: 3, id: 'added' }], 1);
assert.equal(plus.slice(0, source.indexOf(second)), source.slice(0, source.indexOf(second)));
assert.equal(parseTikz(plus, [], 1).objects.length, 2);
const nested = raw`% preserve the parent transform
\begin{tikzpicture}[scale=2]
  \begin{scope}[rotate=45]
    \draw (0,0) -- (2,1);
  \end{scope}
  \draw (4,0) circle (1);
\end{tikzpicture}`;
const scoped = parseTikz(nested, [], 0, 0).objects;
assert.equal(scoped.length, 1);
assert.equal(updateTikz(nested, scoped, [{ ...scoped[0], x2: 3 }], 0, 0), nested.replace('(2,1)', '(3,1)'));
const scopedPlus = updateTikz(nested, scoped, [...scoped, { id: 'point', type: 'point', x: 4, y: 3 }], 0, 0);
assert.equal(parseTikz(scopedPlus, [], 0, 0).objects.length, 2);
assert.equal(
  scopedPlus.slice(scopedPlus.indexOf('\\end{scope}')),
  nested.slice(nested.indexOf('\\end{scope}')),
);
assert.equal(pastedTeX('~~~latex\n' + first + '\n~~~'), first + '\n');
assert.equal(pastedTeX('% code\n' + first), '% code\n' + first);
for (const [src, has] of [
  ['\\draw (0,0)--(1,0);', '\\begin{tikzpicture}'],
  ['\\begin{scope}\\draw (0,0)--(1,0);\\end{scope}', '\\begin{tikzpicture}'],
  ['\\addplot {x^2};', '\\begin{axis}'],
  ['\\begin{semilogyaxis}\\addplot {exp(x)};\\end{semilogyaxis}', '\\begin{tikzpicture}'],
  ['\\begin{pmatrix}1&2\\\\3&4\\end{pmatrix}', '\\(\\displaystyle'],
  ['\\chemfig{H-O-H}', '\\usepackage{chemfig}'],
])
  assert.ok(standalone(src).includes(has), src);
const snippet = '% example\n\\usetikzlibrary{\ncalc}\n\\draw (0,0)--(1,1);\n\\unknown;';
const prepared = prepareTeX(snippet);
assert.equal(prepared.lineMap[prepared.document.split('\n').findIndex((l) => l.includes('\\unknown'))], 5);
const inputs = {
  'parts/a.tex': strToU8(raw`% nested include
\input{parts/trace}`),
  'parts/trace.tex': strToU8(raw`\addplot {x^2};`),
  'preamble.tex': strToU8(raw`\usepackage{xcolor}`),
};
const inferred = standalone(
  raw`\input{preamble}
\input{parts/a}`,
  inputs,
);
assert.ok(inferred.includes(raw`\usepackage{pgfplots}`));
assert.ok(inferred.includes(raw`\begin{axis}`));
assert.ok(inferred.indexOf(raw`\input{preamble}`) < inferred.indexOf(raw`\begin{document}`));
const docInputs = raw`\begin{tikzpicture}\begin{axis}\input{parts/a}\end{axis}\end{tikzpicture}`;
assert.equal(includeContext(docInputs, inputs, 'parts/trace.tex'), 'inside-axis');
assert.equal(includeContext(docInputs + raw`\input{parts/a}`, inputs, 'parts/trace.tex'), 'mixed');
assert.equal(withPlotPackage(withPlotPackage(source)), withPlotPackage(source));
assert.ok(withPlotPackage(source).includes(raw`\usepackage{pgfplots}`));
const cd = raw`\begin{tikzcd} A \arrow[r] & B \end{tikzcd}`;
const appended = source
  .replace(raw`\begin{document}`, raw`\usepackage{tikz-cd}` + '\n' + raw`\begin{document}`)
  .replace(raw`\end{document}`, '\n' + cd + '\n' + raw`\end{document}`);
assert.equal(appendDiagram(source, cd), appended);
assert.equal(
  appendDiagram(appended, cd),
  appended.replace(raw`\end{document}`, '\n' + cd + '\n' + raw`\end{document}`),
);
assert.equal(appendDiagram('', cd), cd);
assert.equal(appendDiagram(first, cd), first + '\n' + cd);
assert.equal(appendDiagram(cd, cd), cd + '\n' + cd);
assert.throws(() => appendDiagram(raw`\documentclass{article}\begin{document}unfinished`, cd), /document/);
const preamble = raw`\documentclass{article}
\newcommand{\templateStart}{\begin{document}}
\newcommand{\templateStyle}{\usepackage{tikz-cd}}
`;
const trailing = raw`\end{document}
Other versions kept below the real document end:
\begin{tikzcd} Z \end{tikzcd}
\end{document}`;
const paper =
  preamble +
  raw`\begin{document}
\[X^2 + Y^2\]
` +
  trailing;
const placed = insertedDiagram(paper, cd);
assert.equal(
  placed.source,
  preamble + '\\usepackage{tikz-cd}\n' + '\\begin{document}\n\\[X^2 + Y^2\\]\n\n' + cd + '\n' + trailing,
);
const regions = listDiagrams(placed.source);
assert.equal(regions.length, 2);
const index = regions.findIndex((region) => region.start === placed.start);
assert.equal(index, 0);
assert.equal(readDiagram(placed.source, index).arrows.length, 1);
assert.equal(placed.source.slice(placed.start, placed.start + cd.length), cd);
const styleInput = raw`\documentclass{article}
\input{preamble}
\begin{document}\input{pic}\end{document}`;
const projectInputs = {
  'preamble.tex': strToU8(raw`\usepackage{tikz}\usetikzlibrary{cd}`),
  'pic.tex': strToU8(first),
};
assert.equal(
  appendDiagram(styleInput, cd, projectInputs),
  styleInput.replace('\\end{document}', '\n' + cd + '\n\\end{document}'),
);
for (const original of ['', cd, first, raw`\[x^2+y^2=1\]`, raw`\draw (0,0)--(1,1);`]) {
  const target = insertedDiagram(original, '% note for this diagram\n' + cd);
  assert.equal(target.source.slice(target.start, target.start + cd.length), cd);
  assert.ok(listDiagrams(target.source).some((r) => r.start === target.start));
}
const files = { 'project/main.tex': source, 'project/figure.tex': first, 'project/data/xy.csv': 'x,y\n0,1' };
const doc = readProject(
  zipSync(Object.fromEntries(Object.entries(files).map(([name, txt]) => [name, strToU8(txt)]))),
);
assert.equal(doc.source, source);
assert.deepEqual(Object.keys(doc.assets).sort(), ['data/xy.csv', 'figure.tex']);
doc.pictureIndex = 1;
doc.pictureData = { 0: parseTikz(source).objects };
const restored = readProject(projectZip(doc, standalone));
assert.deepEqual(restored.assets, doc.assets);
assert.equal(restored.pictureIndex, 1);
assert.equal(restored.pictureData[0][0].type, 'circle');
console.log(
  'PASS TeX snippet inference, diagnostics, multi-picture edits and external project ZIP round trips',
);
