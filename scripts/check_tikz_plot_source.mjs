import assert from 'node:assert/strict';
import {
  readPlot,
  writePlot,
  newAxis,
  effectiveConfig,
  resolvePlotAnchor,
  markGeometry,
  regionGeometry,
} from '../tikz/plot-model.mjs';
import { nodalCubicExample } from '../tikz/specialists.mjs';
import { containsPlotSeries, readEditablePlot, writeEditablePlot } from '../tikz/plot-fragment.mjs';

const fragment = String.raw`\usepackage{amsmath}
% Keep the designer's comment
\newcommand{\unrelated}{\addplot {x+7};}
\addplot[red,mark=diamond*] {x^2};
\draw[thin] (axis cs:0,0)--(axis cs:1,1);`;
assert.equal(containsPlotSeries(fragment), true);
for (const hidden of [
  String.raw`\newcommand{\f}{\addplot {x};}`,
  String.raw`\verb|\addplot| % \addplot {x};`,
  String.raw`\begin{polaraxis}\addplot {x};\end{polaraxis}`,
  String.raw`\addplot3 {x*y};`,
])
  assert.equal(containsPlotSeries(hidden), false);
const fragmentModel = readEditablePlot(fragment);
assert.equal(fragmentModel.axes[0].curves[0].expression, 'x^2');
assert.equal(writeEditablePlot(fragment, fragmentModel), fragment);
fragmentModel.axes[0].curves[0].expression = 'x+3';
const editFragment = writeEditablePlot(fragment, fragmentModel);
assert.ok(!editFragment.includes('\\begin{axis}'));
assert.ok(editFragment.includes('\\usepackage{amsmath}'));
assert.ok(editFragment.includes('mark=diamond*'));
assert.ok(editFragment.includes('\\newcommand{\\unrelated}'));
assert.ok(editFragment.includes('\\draw[thin]'));
assert.equal(readEditablePlot(editFragment).axes[0].curves[0].expression, 'x+3');
assert.equal(writeEditablePlot(editFragment, readEditablePlot(editFragment)), editFragment);
const fromEditedSource = readEditablePlot(editFragment, {}, 'inside-axis');
fromEditedSource.axes[0].curves.push({ id: 'g', kind: 'function', expression: 'x-1' });
const appendedFragment = writeEditablePlot(editFragment, fromEditedSource, {}, 'inside-axis');
assert.ok(!appendedFragment.includes('\\begin{axis}'));
assert.deepEqual(
  readEditablePlot(appendedFragment, {}, 'inside-axis').axes[0].curves.map((c) => c.expression),
  ['x+3', 'x-1'],
);
const settingsModel = readEditablePlot(appendedFragment);
settingsModel.axes[0].config.ylabel = '$v$';
assert.throws(() => writeEditablePlot(appendedFragment, settingsModel, {}, 'inside-axis'), /enclosing axis/);
const withFrame = writeEditablePlot(appendedFragment, settingsModel);
assert.ok(withFrame.indexOf('\\usepackage{amsmath}') < withFrame.indexOf('\\begin{tikzpicture}'));
assert.ok(withFrame.indexOf('\\begin{tikzpicture}') < withFrame.indexOf('\\begin{axis}'));
assert.equal(readEditablePlot(withFrame).axes[0].config.ylabel, '$v$');
assert.equal(readEditablePlot(withFrame).axes[0].curves.length, 2);
const pictureFragment = writeEditablePlot(appendedFragment, settingsModel, {}, 'inside-picture');
assert.ok(!pictureFragment.includes('\\begin{tikzpicture}'));
assert.equal(readEditablePlot(pictureFragment).axes[0].config.ylabel, '$v$');
const emptyChild = '% child\n\\coordinate (A) at (axis cs:2,3);';
assert.equal(readEditablePlot(emptyChild, {}, 'inside-axis').axes[0].marks.length, 1);
assert.equal(readEditablePlot(emptyChild).axes.length, 0);
const nativeChildPicture = String.raw`\begin{tikzpicture}[scale=2]\addplot {x};\end{tikzpicture}`;
const repaired = readEditablePlot(nativeChildPicture);
repaired.axes[0].curves[0].color = 'red';
const framed = writeEditablePlot(nativeChildPicture, repaired);
assert.ok(framed.startsWith('\\begin{tikzpicture}[scale=2]\\begin{axis}'));
assert.equal(readEditablePlot(framed).axes[0].curves[0].color, 'red');

const native = String.raw`% An original comment
\documentclass{standalone}
\usepackage{pgfplots}
\newcommand{\example}{\begin{axis}\addplot {100};\end{axis}}
\begin{document}
\begin{tikzpicture}
\begin{axis}[xmax=2, xlabel={$x$}, axis line style={blue,dashed},% Keep this
 ytick={-4,0,4}]
\addplot+[purple, % a collaborator's option
 mark=diamond*,domain=-2:2] {x^2}; \addlegendentry{Measured trend}
  % keep unusual code
  \draw [help lines] (axis cs:1,1) -- (axis cs:2,2);
  \foreach \i in {1,2} {\addplot {\i*x};}
\end{axis}
\end{tikzpicture}
\end{document}`;
const model = readPlot(native);
assert.equal(model.axes.length, 1);
assert.equal(model.axes[0].curves.length, 1);
assert.equal(writePlot(native, model), native);
const original = model.axes[0].curves[0];
original.expression = 'x^3';
const changed = writePlot(native, model);
for (const text of [
  'axis line style={blue,dashed}',
  "a collaborator's option",
  'mark=diamond*',
  '\\foreach \\i',
  '\\newcommand{\\example}',
  '\\draw [help lines]',
  '\\addlegendentry{Measured trend}',
])
  assert.ok(changed.includes(text), text);
assert.equal(readPlot(changed).axes[0].curves[0].expression, 'x^3');
assert.equal(writePlot(changed, readPlot(changed)), changed);
const manual = changed.replace('{(x^3)};', '{x+4};').replace('{(x)^(3)};', '{x+4};');
assert.notEqual(manual, changed);
assert.equal(readPlot(manual).axes[0].curves[0].expression, 'x+4');
assert.deepEqual(readPlot('\\begin{axis}[xmin='), { axes: [] });

const inherited =
  '\\begin{axis}[domain=-pi:pi,samples=240,trig format plots=rad,variable=\\u]\n\\addplot {cos(\\u)};\n\\end{axis}';
const inheritedModel = readPlot(inherited);
const importedCosine = inheritedModel.axes[0].curves[0];
assert.equal(importedCosine.expression, 'cos(x)');
assert.deepEqual(importedCosine.domain, ['-pi', 'pi']);
assert.equal(importedCosine.samples, 240);
assert.equal(importedCosine.angleUnit, 'rad');
assert.equal(writePlot(inherited, inheritedModel), inherited);
importedCosine.expression = 'sin(x)';
const editedCosine = writePlot(inherited, inheritedModel);
assert.ok(editedCosine.includes('sin(deg(x))'));
assert.ok(editedCosine.includes('trig format plots=deg'));

const picturePair =
  '\\begin{tikzpicture}\\begin{axis}\\addplot {x};\\end{axis}\\end{tikzpicture}\n' +
  '\\begin{tikzpicture}\\begin{axis}\\addplot {x^2};\\end{axis}\\end{tikzpicture}\n' +
  '\\newcommand{\\futurePicture}{\\begin{tikzpicture}\\end{tikzpicture}}';
const pictures = readPlot(picturePair);
const inset = newAxis({ id: 'insert-in-first-picture', placeWith: pictures.axes[0].id });
pictures.axes.push(inset);
const placed = writePlot(picturePair, pictures);
assert.ok(placed.indexOf('insert-in-first-picture') < placed.indexOf('\\end{tikzpicture}'));
assert.ok(placed.endsWith('\\newcommand{\\futurePicture}{\\begin{tikzpicture}\\end{tikzpicture}}'));

const axis = newAxis({ id: 'main', config: { xmin: -2, xmax: 2, ymin: -2, ymax: 2, equal: true } });
axis.parameters = [{ name: 'a', value: 2, min: 0.1, max: 3, step: 0.1 }];
axis.curves = [
  { id: 'f', kind: 'function', expression: 'a*x^2', domain: [-2, 2], color: 'teal', label: 'Parabola' },
  {
    id: 'p',
    kind: 'parametric',
    xExpression: 't^2-1',
    yExpression: 't*(t^2-1)',
    domain: [-1.5, 1.5],
    color: 'brown',
  },
  { id: 'i', kind: 'implicit', expression: 'x^2+y^2=1', color: 'blue' },
  {
    id: 'd',
    kind: 'data',
    style: 'points',
    points: [
      { x: 0, y: 0, errorY: 0.1 },
      { x: 1, y: 0.5, errorY: 0.2 },
    ],
    color: 'red',
  },
  { id: 'r', kind: 'polar', expression: '1+cos(theta)', domain: [0, '2*pi'], color: 'purple' },
  { id: 'g', kind: 'sideways', expression: 'y^2-1', domain: [-1, 1], color: 'olive' },
];
const exact = { mode: 'xy', x: '3/2', y: 'sqrt(2)' },
  ref = { mode: 't', curveId: 'p', t: 1, branch: 0 };
axis.marks = [
  { id: 'A', kind: 'point', anchor: exact, text: '$A$' },
  { id: 'T', kind: 'tangent', anchor: ref },
  { id: 'N', kind: 'normal', anchor: ref },
  { id: 'D', kind: 'distance', anchors: [{ mode: 'mark', markId: 'A' }, ref] },
  { id: 'S', kind: 'slope', anchor: ref },
  { id: 'X', kind: 'projection-x', anchor: ref },
  { id: 'Q', kind: 'angle', anchors: [exact, ref, { mode: 'xy', x: -1, y: 0 }] },
];
axis.regions = [
  { id: 'U', kind: 'inequality', curveId: 'i', inequality: '<=', color: 'teal', opacity: 0.15 },
];
const second = newAxis({ id: 'inset', config: { xCm: 8.8, width: 3, height: 3, shareX: 'main' } });
const doc = { axes: [axis, second] };
assert.equal(effectiveConfig(doc, second).xmin, -2);
assert.ok(
  Math.abs(resolvePlotAnchor(axis, ref).tangent.y / resolvePlotAnchor(axis, ref).tangent.x - 1) < 1e-5,
);
assert.ok(
  Math.abs(
    resolvePlotAnchor(axis, { ...ref, t: -1 }).tangent.y /
      resolvePlotAnchor(axis, { ...ref, t: -1 }).tangent.x +
      1,
  ) < 1e-5,
);
const crossing = resolvePlotAnchor(axis, {
  mode: 'feature',
  feature: 'self',
  curveId: 'p',
  t: 0.98,
  otherT: -1.01,
  branch: 0,
});
assert.ok(crossing && Math.abs(crossing.x) + Math.abs(crossing.y) < 1e-6 && crossing.t > 0);
assert.equal(markGeometry(axis, axis.marks[3]).paths.length, 1);
assert.ok(regionGeometry(axis, axis.regions[0]).length);
assert.ok(regionGeometry(axis, { kind: 'enclosed', seed: { x: -0.5, y: 0.1 } }).length);
const out = writePlot('', doc);
const read = readPlot(out);
assert.deepEqual(read.axes[0].curves, axis.curves);
assert.deepEqual(read.axes[0].parameters, axis.parameters);
assert.deepEqual(read.axes[0].marks, axis.marks);
assert.deepEqual(read.axes[0].regions, axis.regions);
assert.equal(read.axes.length, 2);
assert.equal(writePlot(out, read), out);
read.axes[0].parameters[0].value = 1;
const updated = writePlot(out, read);
assert.equal(readPlot(updated).axes[0].parameters[0].value, 1);
assert.ok(updated.includes('3/2') || updated.includes('(3)/(2)'));
const nested = readPlot(nodalCubicExample).axes[0];
assert.equal(nested.curves.length, 4);
assert.equal(nested.curves[2].xExpression, 't^2-1');
assert.equal(writePlot(nodalCubicExample, { axes: [nested] }), nodalCubicExample);
const old = '\\begin{tikzpicture}\\draw (0,0)--(1,1);\\end{tikzpicture}';
const added = writePlot(old, { axes: [newAxis()] });
assert.ok(added.includes('\\draw (0,0)--(1,1);'));
assert.equal(readPlot(added).axes.length, 1);
for (const picture of [old, 'Text before the figure.']) {
  const full =
    '\\documentclass{standalone}\n\\usepackage{tikz}\n\\begin{document}\n' + picture + '\n\\end{document}';
  const withAxes = writePlot(full, { axes: [newAxis()] });
  assert.equal(withAxes.match(/\\usepackage\{pgfplots\}/g)?.length, 1);
  assert.ok(withAxes.indexOf('\\usepackage{pgfplots}') < withAxes.indexOf('\\begin{document}'));
  assert.ok(withAxes.includes(picture.includes('tikzpicture') ? '\\draw (0,0)--(1,1);' : picture));
}
const table = String.raw`\begin{axis}\addplot[thick] table[x=year,y=loss,col sep=comma] {measure.csv};\end{axis}`;
const assets = { 'measure.csv': new TextEncoder().encode('year,loss\n1,4\n2,3') };
const imported = readPlot(table, assets);
assert.deepEqual(imported.axes[0].curves[0].points, [
  { x: 1, y: 4 },
  { x: 2, y: 3 },
]);
assert.equal(writePlot(table, imported, assets), table);
assert.equal(readPlot(table).axes[0].opaque.length, 1);
imported.axes[0].curves[0].color = 'red';
const styled = writePlot(table, imported, assets);
assert.ok(styled.includes('table[x=year,y=loss,col sep=comma] {measure.csv}'));
assert.equal(readPlot(styled, { 'measure.csv': 'year,loss\n1,3' }).axes[0].curves[0].points[0].y, 3);
const cells = readPlot(styled, assets);
cells.axes[0].curves[0].points[0].y = 9;
const expanded = writePlot(styled, cells, assets);
assert.ok(expanded.includes('coordinates {(1,9) (2,3)}'));
const marks = String.raw`\begin{axis}
\coordinate (A) at (axis cs:{3/2},{sqrt(2)});
\node[above right, inner sep=2pt] at (A) {$P$};
\fill[teal] (axis cs:1,2) circle[radius=2pt];
\end{axis}`;
const anno = readPlot(marks);
assert.equal(anno.axes[0].marks.length, 3);
assert.equal(anno.axes[0].marks[1].anchor.markId, anno.axes[0].marks[0].id);
assert.equal(writePlot(marks, anno), marks);
anno.axes[0].marks[1].text = '$Q$';
const editLabel = writePlot(marks, anno);
assert.ok(editLabel.includes('\\node[above right, inner sep=2pt] at (A) {$Q$};'));
assert.ok(editLabel.includes('\\coordinate (A) at (axis cs:{3/2},{sqrt(2)});'));
const reciprocal = newAxis({
  curves: [{ id: 'pole', kind: 'function', expression: '1/x', domain: [-2, 2] }],
});
const branches = writePlot('', { axes: [reciprocal] });
assert.equal((branches.match(/\\addplot\[/g) || []).length, 2);
assert.ok(branches.includes('forget plot') && branches.includes('unbounded coords=jump'));
console.log(
  'PASS native TeX plot edits, imports, manual source, math attachments, region geometry, exact points, multiple axes and source round trips.',
);
if (process.env.TIKZ_CHECK_WRITE_TEX) {
  const { writeFileSync } = await import('node:fs');
  const { standalone } = await import('../tikz/source.mjs');
  writeFileSync(process.env.TIKZ_CHECK_WRITE_TEX, standalone(out));
}
