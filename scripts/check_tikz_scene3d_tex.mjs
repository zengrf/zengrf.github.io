import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { objectDefaults, sceneDefaults, validateScene } from '../tikz/scene3d-model.mjs';
import { importScene, readScene, sceneMarker, sceneTeX } from '../tikz/scene3d-tex.mjs';
import { readPGFScene, scenePGFMarker, scenePGFPicture, scenePGFPlots } from '../tikz/scene3d-pgf.mjs';
import { prepareTeX } from '../tikz/tex-import.mjs';

const native = String.raw`\begin{tikzpicture}[x={(1cm,0cm)},y={(2mm,8mm)},z={(0cm,1cm)}]
  \draw[teal,thick,->] (1,-2,.75) -- (3,0,1);
  \draw[red,<-] (1,2,3) -- (2,1,0);
  \fill[blue] (0,0,0) circle[radius=1.8pt];
  \fill[orange] (1,0,0) -- (0,1,0) -- (0,0,1) -- cycle;
  \draw[green, dashed] (0,0,0) -- (1,1,0) -- (2,3,0);
  \node[text=red] at (1,2,0) {$\alpha_{i}$};
  \node at (0,5,3) {A face};
\end{tikzpicture}`;
const imported = importScene(native);
assert.ok(imported);
assert.deepEqual(importScene(native), imported);
assert.equal(imported.axes, false);
assert.deepEqual(
  imported.objects.map((o) => o.kind),
  ['vector', 'vector', 'point', 'polygon', 'polyline', 'label', 'label'],
);
assert.deepEqual(imported.camera.basis, [
  [1, 0],
  [0.2, 0.8],
  [0, 1],
]);
assert.deepEqual(imported.objects[0].a, [1, -2, 0.75]);
assert.deepEqual(imported.objects[1].a, [2, 1, 0]);
assert.ok(Math.abs(imported.objects[2].radius - (1.8 * 96) / 72.27) < 0.00001);
assert.equal(imported.objects[3].fill, '#ff8000');
assert.equal(imported.objects[3].width, 0);
assert.equal(imported.objects[3].fillOpacity, 1);
assert.equal(imported.objects[4].dashed, true);
assert.equal(imported.objects[5].text, String.raw`\alpha_{i}`);
assert.equal(imported.objects[6].text, String.raw`\mbox{A face}`);
const nativeXYZ = String.raw`\begin{tikzpicture}\draw(0,0,0)--(2,3,4);\end{tikzpicture}`;
assert.deepEqual(importScene(nativeXYZ).camera.basis, [
  [1, 0],
  [0, 1],
  [-0.385, -0.385],
]);
const tdplot = native.replace(
  '[x={(1cm,0cm)},y={(2mm,8mm)},z={(0cm,1cm)}]',
  '[scale=1.7,tdplot_main_coords]',
);
const setup = String.raw`\documentclass[border=2pt]{standalone}
\usepackage{tikz,tikz-3dplot}
\tdplotsetmaincoords{60}{120}
\begin{document}
`;
const projected = importScene(tdplot, setup);
assert.ok(projected);
assert.equal(projected.azimuth, 30);
assert.equal(projected.elevation, 30);
assert.ok(Math.abs(projected.camera.basis[0][0] + 0.85) < 1e-9);
assert.ok(Math.abs(projected.camera.basis[0][1] + 0.85 * Math.cos(Math.PI / 6)) < 1e-9);
assert.ok(Math.abs(projected.camera.basis[2][1] - 1.7 * Math.sin(Math.PI / 3)) < 1e-9);
assert.ok(Math.abs(projected.objects[2].radius / imported.objects[2].radius - 1.7) < 1e-9);
const cameraScope = String.raw`{\tdplotsetmaincoords{40}{10}}`;
assert.deepEqual(importScene(tdplot, setup + cameraScope), projected);
assert.equal(importScene(tdplot, setup + cameraScope.slice(0, -1)).azimuth, -80);
assert.equal(importScene(tdplot, setup + '% \\tdplotsetmaincoords{0}{0}\n').azimuth, 30);
for (const prefix of [
  '',
  '% \\tdplotsetmaincoords{60}{120}',
  cameraScope,
  setup.replace('tikz-3dplot', 'graphicx'),
  setup.replace('{60}', '{\\theta}'),
  setup + '\\iftrue',
  setup + '\\unknown',
  setup + '\\tikzset{tdplot_main_coords/.style={x=2cm}}',
  '\\newcommand{\\foo}{\\tdplotsetmaincoords{60}{120}}',
  setup + '\\end{document}',
])
  assert.equal(importScene(tdplot, prefix), null, prefix);
assert.equal(importScene(tdplot.replace('scale=1.7', 'rotate=5'), setup), null);
if (process.env.SCENE_TEX_FIXTURES) {
  mkdirSync(process.env.SCENE_TEX_FIXTURES, { recursive: true });
  writeFileSync(
    join(process.env.SCENE_TEX_FIXTURES, 'tdplot-package.tex'),
    setup + tdplot + '\n\\end{document}\n',
  );
  writeFileSync(
    join(process.env.SCENE_TEX_FIXTURES, 'tdplot-native.tex'),
    prepareTeX(sceneTeX(projected)).document,
  );
  writeFileSync(join(process.env.SCENE_TEX_FIXTURES, 'tdplot-pgf.tex'), scenePGFPlots(projected));
}
const painted = importScene(String.raw`\begin{tikzpicture}
  \path[draw=blue!50,fill=red,opacity=.8,fill opacity=.4] (0,0,0) -- (1,0,0) -- (0,1,0) -- cycle;
\end{tikzpicture}`);
assert.equal(painted.objects[0].color, '#8080ff');
assert.equal(painted.objects[0].opacity, 0.8);
assert.equal(painted.objects[0].fillOpacity, 0.5);
assert.match(sceneTeX(painted), /draw opacity=0\.8/);
assert.match(sceneTeX(painted), /fill opacity=0\.4/);
for (const unsupported of [
  nativeXYZ.replace('0,0,0', '0,0'),
  nativeXYZ.replace('(2,3,4)', '+(2,3,4)'),
  nativeXYZ.replace('\\draw', '\\draw[my style]'),
  nativeXYZ.replace('\\draw', '\\draw[draw=red=invalid]'),
  nativeXYZ.replace('\\draw', '\\draw[line width=0pt]'),
  nativeXYZ.replace('\\draw', '\\foreach \\i in {1,2} \\draw'),
  nativeXYZ.replace('\\draw', '% kept verbatim\n\\draw'),
  nativeXYZ.replace('\\draw', '\\begin{scope}\\draw'),
  nativeXYZ.replace('\\draw', '\\pgfmathsetmacro{\\foo}{3}\\draw'),
  nativeXYZ.replace('\\end', '\\node at (1,2,3)[above] {$A$};\\end'),
  nativeXYZ.replace('{tikzpicture}\\draw', '{tikzpicture}[rotate=30]\\draw'),
  nativeXYZ + nativeXYZ,
])
  assert.equal(importScene(unsupported), null, unsupported);

const scene = sceneDefaults();
const sphere = objectDefaults('surface', 'ellipsoid');
sphere.name = 'Ellipsoid';
const point = Object.assign(objectDefaults('point'), { at: [0.5, 1.25, 2], text: '/bR', opacity: 0.37 });
const note = Object.assign(objectDefaults('label'), { at: [2, 0, 0], text: 'x_{i}^{2}', opacity: 0.54 });
const curve = Object.assign(objectDefaults('curve'), { x: 'cos(t)', y: 'sin(t)', z: 't/4', samples: 80 });
const hidden = Object.assign(objectDefaults('label'), { text: 'Invisible label', visible: false });
scene.objects = [sphere, point, curve, note, hidden];
for (const [name, model] of [
  ['mixed', scene],
  ['imported', imported],
  ['empty', sceneDefaults()],
]) {
  const source = sceneTeX(model);
  const pgf = scenePGFPicture(model);
  assert.ok(pgf.includes(scenePGFMarker));
  assert.ok(scenePGFPlots(model).includes(pgf.trim()));
  assert.deepEqual(readPGFScene(pgf.replaceAll('\n', '\r\n')), validateScene(model));
  assert.equal(readScene(pgf), null);
  assert.equal(readPGFScene(source), null);
  assert.equal(readPGFScene(pgf.replace('hide axis', 'axis lines=center')), null);
  assert.equal(readPGFScene(pgf.replace('"azimuth":', '"azimuth":0,"was":')), null);
  assert.ok(source.includes(sceneMarker));
  assert.deepEqual(readScene(source), validateScene(model));
  assert.deepEqual(readScene(source.replaceAll('\n', '\r\n')), validateScene(model));
  const edited = source.replace('\\end{tikzpicture}', '\\path (1,2,3);\n\\end{tikzpicture}');
  assert.equal(readScene(edited), null);
  assert.equal(importScene(source), null);
  const portable = source
    .split('\n')
    .filter((line) => !line.startsWith('%'))
    .join('\n');
  assert.equal(importScene(edited), null);
  if (name === 'mixed') {
    assert.match(portable, /\\mathbb\{R\}/);
    assert.match(portable, /\\fill\[[^\]]*opacity=0\.37\]/);
    assert.match(portable, /\\node\[[^\]]*opacity=0\.54\]/);
    assert.ok(!portable.includes('Invisible label'));
    assert.ok(portable.includes('\\path['));
  }
  if (name === 'imported') {
    assert.ok(portable.includes('x={(1cm,0cm)}'));
    assert.ok(portable.includes('y={(0.2cm,0.8cm)}'));
    assert.ok(portable.includes('fill={rgb,255:red,255;green,128;blue,0}'));
    assert.ok(!portable.includes('line cap=round'));
    const dot = portable.indexOf('circle[radius=');
    const face = portable.indexOf('(1,0,0) -- (0,1,0)');
    assert.ok(dot >= 0 && dot < face);
    const pgfDot = pgf.indexOf('circle[radius=');
    const pgfFace = pgf.indexOf('fill={rgb,255:red,255;green,128;blue,0}');
    assert.ok(pgfDot >= 0 && pgfDot < pgfFace);
  }
  // Optional directory enables an independent pdfTeX/browser compiler run.
  if (process.env.SCENE_TEX_FIXTURES) {
    mkdirSync(process.env.SCENE_TEX_FIXTURES, { recursive: true });
    writeFileSync(join(process.env.SCENE_TEX_FIXTURES, name + '.tex'), prepareTeX(portable).document);
    writeFileSync(join(process.env.SCENE_TEX_FIXTURES, name + '.tikz'), source);
  }
}
console.log(
  'PASS native TikZ and PGFPlots round trips, native XYZ coordinates and basis, styling, paint order and conservative import',
);
