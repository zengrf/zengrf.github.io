import assert from 'node:assert/strict';
import { figureCandidates } from '../tikz/figure-insert.mjs';
import { prepareTeX } from '../tikz/tex-import.mjs';
import { localPoint, objectDefaults, sceneDefaults, validateScene } from '../tikz/scene3d-model.mjs';
import {
  makeConstruction,
  resolveConstructions,
  removeSceneObject,
  constructionStatus,
} from '../tikz/scene3d-constructions.mjs';
import { obliqueSection, frenetFrame, helicalField } from '../tikz/scene3d-examples.mjs';
import { sceneRanges, readScenePicture, replaceScenePicture } from '../tikz/scene3d-pictures.mjs';
import { sceneTeX } from '../tikz/scene3d-tex.mjs';
import { scenePGFPlots, scenePGFMarker } from '../tikz/scene3d-pgf.mjs';
import { surfaceDefaults, surfaceTeX } from '../tikz/surface-model.mjs';
import { relocateSurface } from '../tikz/surface-ranges.mjs';
import { parseXYZ } from '../tikz/scene3d-data.mjs';

const approx = (a, b, epsilon = 1e-7) => assert.ok(Math.abs(a - b) < epsilon, a + ' differs from ' + b);
const at = (a, b) => a.forEach((x, i) => approx(x, b[i]));
const item = (kind, id, values) => ({ ...objectDefaults(kind), id, ...values });
const a = item('point', 'a', { at: [2, 1, 2], origin: [1, 0, 0] }),
  b = item('point', 'b', { at: [-1, 3, 4] });
const m = makeConstruction('midpoint', [a, b], b.id);
const p = item('plane', 'H', { origin: [0, 0, 1] });
const foot = makeConstruction('foot', [m, p]);
const l = item('segment', 'l', { a: [2, 1, -3], b: [2, 1, -2] });
const meet = makeConstruction('intersection', [p, l]);
const objects = [foot, meet, a, p, b, m, l];
const resolved = resolveConstructions(objects);
at(resolved[0].at, [1, 2, 1]);
at(resolved[1].at, [2, 1, 1]);
at(resolved[5].at, [1, 2, 3]);
const frozen = removeSceneObject(objects, 'a');
assert.equal(frozen.find((o) => o.id === m.id).kind, 'point');
at(resolveConstructions(frozen)[0].at, [1, 2, 1]);
assert.throws(() => resolveConstructions([{ ...m, refs: { a: m.id, b: 'b' } }, b]), /cycle/);
assert.throws(() => resolveConstructions([m]), /valid/);
l.b = [3, 1, -3];
assert.match(constructionStatus(meet, objects), /no unique/);
const part = obliqueSection(),
  [h, e, section] = part.objects;
e.rotation = [23, -7, 35];
e.scale = [0.7, 1.4, 1.1];
e.origin = [0.2, -0.1, 0.3];
for (const X of resolveConstructions(part.objects)[2].points) {
  const q = localPoint(e, X);
  approx(
    q.reduce((sum, x, i) => sum + (x / [e.surface.a, e.surface.b, e.surface.c][i]) ** 2, 0),
    1,
  );
  approx(X[2], 0.13 + 0.4 * X[0]);
}
const archived = removeSceneObject(part.objects, h.id);
assert.equal(archived[1].kind, 'polyline');
assert.doesNotThrow(() => validateScene({ ...part, objects: archived }));
const sphere = item('surface', 'sphere', { surface: { ...surfaceDefaults('ellipsoid'), a: 1, b: 1, c: 1 } });
const cut = { ...section, refs: { plane: p.id, ellipsoid: sphere.id } };
at(resolveConstructions([sphere, p, cut])[2].at, [0, 0, 1]);
p.origin = [0, 0, 2];
assert.match(constructionStatus(cut, [sphere, p, cut]), /misses/);
assert.deepEqual(removeSceneObject([sphere, p, cut], p.id), [sphere]);

const raw = String.raw`\begin{tikzpicture}\draw[->] (0,0,0) -- (1,2,3);\end{tikzpicture}`;
const tdPicture = raw.replace('\\begin{tikzpicture}', '\\begin{tikzpicture}[tdplot_main_coords]');
const tdSetting = String.raw`\tdplotsetmaincoords{65}{125}`;
const tdDoc = prepareTeX(tdSetting + '\n' + tdPicture).document;
assert.match(tdDoc, /\\usepackage\{tikz-3dplot\}/);
const [tdRange] = sceneRanges(tdDoc);
assert.ok(tdRange.model.camera);
const edited = replaceScenePicture(tdDoc, tdRange, { ...tdRange.model, axes: true });
assert.ok(edited.includes(tdSetting));
assert.ok(edited.includes('!tikz-studio-scene3d '));
const [tdFigure] = figureCandidates({ source: tdDoc });
assert.equal(tdFigure.kind, 'scene3d');
assert.equal(tdFigure.source.includes('tdplot_main_coords'), false);
assert.doesNotMatch(tdFigure.preamble, /tdplot/);
assert.ok(readScenePicture(tdFigure.source).camera);
const original = surfaceTeX({ ...surfaceDefaults('torus'), azimuth: 21, elevation: 17 });
const flat = String.raw`\begin{tikzpicture}\draw (0,0) -- (2,1);\end{tikzpicture}`;
const wrapper =
  String.raw`\documentclass{article}
\begin{document}
` +
  flat +
  '\n% Keep this comment.\n' +
  raw +
  '\n' +
  original +
  '\n' +
  String.raw`\end{document}`;
const [rawRange, oldRange] = sceneRanges(wrapper);
assert.equal(wrapper.slice(rawRange.start, rawRange.end), raw);
assert.equal(rawRange.model.objects[0].kind, 'vector');
assert.equal(wrapper.slice(oldRange.start, oldRange.end), original.trimEnd());
assert.equal(oldRange.model.objects[0].surface.id, 'torus');
assert.equal(oldRange.model.azimuth, 21);
assert.equal(
  relocateSurface(wrapper, wrapper.replace(flat, flat + '\n' + flat), rawRange.pictureIndex, sceneRanges),
  2,
);
assert.equal(
  relocateSurface(wrapper, wrapper.replace('1,2,3', '7,4,2'), rawRange.pictureIndex, sceneRanges),
  undefined,
);
assert.equal(readScenePicture(flat), null);
const signed = sceneTeX(part);
assert.deepEqual(readScenePicture(signed), validateScene(part));
assert.equal(readScenePicture(signed.replace(/\\path\[/, '\\draw[')), null);
assert.deepEqual(parseXYZ('x, y, z\r\n-1.5,.3,2E-2\n# comment\n1\t4\t7'), [
  [-1.5, 0.3, 0.02],
  [1, 4, 7],
]);
assert.throws(() => parseXYZ('1,2,Infinity'), /Row 1/);
assert.throws(() => parseXYZ('x,y,z\n2,,4'), /Row 2/);
const pgf = scenePGFPlots(frenetFrame());
assert.match(pgf, /\\usepackage\{pgfplots\}/);
assert.match(pgf, /\\addplot3/);
assert.match(pgf, /axis cs:/);
assert.match(pgf, /\\mathbf\{T\}/);
const [pgfRange] = sceneRanges(pgf);
assert.ok(pgfRange.pgfPlots);
const modifiedPGF = replaceScenePicture(pgf, pgfRange, part);
assert.ok(modifiedPGF.includes(scenePGFMarker));
assert.deepEqual(sceneRanges(modifiedPGF)[0].model, validateScene(part));
assert.equal(modifiedPGF.slice(0, pgfRange.start), pgf.slice(0, pgfRange.start));
assert.equal(modifiedPGF.slice(sceneRanges(modifiedPGF)[0].end), pgf.slice(pgfRange.end));
assert.deepEqual(sceneRanges(pgf.replace('scale mode=none', 'scale mode=auto')), []);
assert.doesNotThrow(() => scenePGFPlots(sceneDefaults()));
const field = helicalField(),
  curve = field.objects[1];
assert.equal(readScenePicture(sceneTeX(field)).objects[0].kind, 'field');
assert.ok(curve.samples >= 100);
console.log(
  'PASS associative 3D constructions and degeneracies, preserved TeX picture ranges, XYZ data and PGFPlots export',
);
