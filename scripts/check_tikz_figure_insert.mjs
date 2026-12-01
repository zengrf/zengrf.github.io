import assert from 'node:assert/strict';
import {
  canPlaceInPicture,
  figureCandidates,
  figureObjectMetadata,
  figurePreview,
  insertExistingFigure,
  rasterFigure,
} from '../tikz/figure-insert.mjs';
import { listDiagrams } from '../tikz/diagram-model.mjs';
import { editablePictures, parseTikz } from '../tikz/source.mjs';
import { projectZip, readProject, newDocument, EMPTY } from '../tikz/documents.mjs';
import { prepareTeX } from '../tikz/tex-import.mjs';
const tex = String.raw,
  bytes = (s) => new TextEncoder().encode(s),
  read = (b) => new TextDecoder().decode(b);
const pic = tex`\begin{tikzpicture}\draw[red] (0,0) -- (1,1);\end{tikzpicture}`;
const diagram = tex`\begin{tikzcd}\Foo\arrow[r,"/Hom"]&B\end{tikzcd}`;
const plot = tex`\begin{tikzpicture}\begin{axis}\addplot table[x=x,y=y,col sep=comma]{data.csv};\end{axis}\end{tikzpicture}`;
const last = tex`\begin{figure}\fbox{Independent typeset drawing}\caption{Caption}\end{figure}`;
const imported = newDocument(
  'Paper',
  tex`\documentclass{article}
\usepackage{tikz-cd}
\input{style}
\begin{document}
Never insert this prose.
` +
    pic +
    '\n' +
    tex`\input{figs/square}` +
    '\n' +
    plot +
    '\n' +
    last +
    tex`
\end{document}
\begin{tikzpicture}\fill (5,5) circle (10);\end{tikzpicture}`,
);
imported.assets = {
  'style.tex': bytes(tex`\newcommand{\Foo}{F}\newcommand{\Private}{HIDDEN}`),
  'figs/square.tex': bytes(diagram),
  'data.csv': bytes('x,y\n0,1'),
  'unused.csv': bytes('unrelated'),
};
const project = readProject(projectZip(imported, (s, a) => prepareTeX(s, a).document));
const candidates = figureCandidates(project);
assert.deepEqual(
  candidates.map((c) => c.kind),
  ['geometry', 'diagram', 'plot', 'compiled'],
);
assert.equal(candidates[1].file, 'figs/square.tex');
const separated = figureCandidates({
  source: tex`\documentclass{article}\begin{document}\begin{tikzpicture}\input{piece}\end{tikzpicture}\end{document}`,
  assets: {
    'sibling.tex': bytes(pic),
    'incomplete.tex': bytes(tex`\documentclass{article}`),
    'piece.tex': bytes(tex`\draw (0,0)--(1,1);`),
  },
});
assert.equal(separated.length, 2);
assert.equal(separated[1].file, 'sibling.tex');
assert.ok(candidates[1].preamble.includes('\\Foo') && !candidates[1].preamble.includes('Private'));
assert.deepEqual(Object.keys(candidates[2].assets), ['data.csv']);
assert.deepEqual(candidates[2].assets['data.csv'], imported.assets['data.csv']);
const paper =
  tex`\documentclass{article}
\usepackage{tikz}
\newcommand{\Foo}{Destination}
\begin{document}
The old drawing stays here.
` +
  pic +
  '\n' +
  tex`\end{document}
% ignored template follows
\begin{tikzcd}T\end{tikzcd}`;
const destination = { source: paper, assets: { 'data.csv': bytes('x,y\n0,700') } };
for (const item of candidates) {
  const next = insertExistingFigure(destination, item);
  assert.ok(next.source.includes('The old drawing stays here.\n' + pic));
  assert.ok(next.start < next.source.indexOf('\\end{document}'));
  assert.ok(!next.source.includes('Never insert'));
  assert.ok(next.source.includes(tex`\newcommand{\Foo}{Destination}`));
  assert.ok(figurePreview(item).includes('\\begin{document}'));
  if (item.kind === 'geometry') assert.equal(editablePictures(next.source)[1].start, next.start);
  if (item.kind === 'diagram') {
    assert.equal(listDiagrams(next.source)[0].start, next.start);
    assert.ok(next.source.slice(next.start).startsWith(tex`\begin{tikzcd}\Foo`));
    assert.ok(next.source.includes('\\begingroup') && next.source.includes('\\endgroup'));
  }
  if (item.kind === 'plot') {
    assert.ok(next.source.slice(next.start).includes('{inserted-figure/data.csv}'));
    assert.equal(read(next.assets['inserted-figure/data.csv']), 'x,y\n0,1');
    assert.equal(read(next.assets['data.csv']), 'x,y\n0,700');
    assert.ok(!Object.hasOwn(next.assets, 'unused.csv'));
  }
}
assert.equal(destination.source, paper);
assert.deepEqual(Object.keys(destination.assets), ['data.csv']);
assert.throws(
  () =>
    insertExistingFigure({ source: '\\documentclass{article}\\begin{document}', assets: {} }, candidates[0]),
  /Finish/,
);
const rawShapes = figureCandidates({ source: tex`\draw[blue] (0,0) circle (1);` })[0];
assert.equal(rawShapes.kind, 'geometry');
assert.ok(editablePictures(insertExistingFigure({ source: EMPTY }, rawShapes).source).length === 1);
for (const code of [tex`\tikz\draw (0,0)--(1,0);`, tex`\tikz{\draw (0,0)--(1,0);}`]) {
  const [inline] = figureCandidates({ source: code });
  assert.equal(inline.source, code);
}
const nested = figureCandidates({
  source: tex`\begin{tikzpicture}\begin{axis}\addplot table {\input{D}};\end{axis}\end{tikzpicture}`,
  assets: { 'D.tex': bytes(tex`\input{dataset}`), 'dataset.tex': bytes('1 2') },
})[0];
const merged = insertExistingFigure({ source: EMPTY, assets: { 'dataset.tex': bytes('9 8') } }, nested);
assert.ok(read(merged.assets['inserted-figure/D.tex']).includes('inserted-figure/dataset.tex'));
const png = Uint8Array.from(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j3xkAAAAASUVORK5CYII=',
    'base64',
  ),
);
const image = rasterFigure('my image.png', png);
assert.equal(image.kind, 'geometry');
assert.equal(image.assets['my-image.png'], png);
const other = insertExistingFigure(
  { source: EMPTY, assets: { 'my-image.png': bytes('another image') } },
  image,
);
assert.ok(other.source.includes('\\includegraphics[width=6cm]{inserted-figure/my-image.png}'));
assert.equal(other.assets['inserted-figure/my-image.png'], png);
assert.throws(() => rasterFigure('invalid.png', bytes('no image')), /PNG|JPEG/);
const named = figureCandidates({
  source: tex`\tikz{\coordinate (A) at (1,1);\coordinate (B) at (0,2);\draw (A)--(B);}`,
})[0];
const two = { source: paper.replace(pic, named.source + '\n' + pic) };
assert.equal(canPlaceInPicture(two, named, 0), false);
assert.equal(canPlaceInPicture(two, named, 1), true);
assert.equal(canPlaceInPicture(two, named, 2), false);
const placed = insertExistingFigure(two, named, { intoPicture: 1 });
assert.equal(editablePictures(placed.source).length, 2);
assert.equal(placed.start, editablePictures(placed.source)[1].start);
assert.equal(placed.source.slice(placed.insertStart, placed.insertEnd), named.source.slice(6, -1));
const placedObjects = parseTikz(placed.source, [], 1).objects;
assert.equal(placedObjects.length, 4);
assert.equal(placedObjects[3].endRef.id, placedObjects[2].id);
assert.equal(placedObjects[3].startRef.id, placedObjects[1].id);
assert.equal(placedObjects[1].sourceStart, placed.insertStart);
assert.equal(placedObjects[3].sourceEnd, placed.insertEnd);
assert.throws(() => insertExistingFigure(two, named, { intoPicture: 0 }), /separate picture/);
for (const source of [
  tex`\begin{tikzpicture}[scale=2]\draw (0,0)--(1,1);\end{tikzpicture}`,
  tex`\begin{tikzpicture}\draw (0,0)--(1,1);\begin{scope}\end{scope}\end{tikzpicture}`,
  tex`\tikz{\draw[name path=A] (0,0)--(1,1);}`,
]) {
  const c = figureCandidates({ source })[0];
  assert.equal(canPlaceInPicture(two, c, 1), false);
}
const traced = insertExistingFigure(
  { ...destination, assets: { 'my-image.png': bytes('different') } },
  image,
  { intoPicture: 0 },
);
assert.ok(traced.source.slice(traced.insertStart, traced.insertEnd).includes('inserted-figure/my-image.png'));
assert.equal(editablePictures(traced.source).length, 1);
assert.equal(traced.assets['inserted-figure/my-image.png'], png);
const gallery = figureCandidates({
  source: tex`\documentclass{article}\usepackage{graphicx}\graphicspath{{absent/}{photo/}}\begin{document}\includegraphics[width=6cm]{my-image}\end{document}`,
  assets: { 'photo/my-image.png': png },
});
assert.equal(gallery.length, 1);
assert.deepEqual(Object.keys(gallery[0].assets), ['photo/my-image.png']);
const rebased = insertExistingFigure(
  { source: EMPTY, assets: { 'photo/my-image.png': bytes('another image') } },
  gallery[0],
);
assert.ok(rebased.source.includes(tex`\includegraphics[width=6cm]{inserted-figure/photo/my-image.png}`));
const linkedModel = newDocument('Linked', pic + '\n' + named.source);
linkedModel.pictureIndex = 1;
linkedModel.objects = parseTikz(linkedModel.source, [], 1).objects.map((o, i) => ({
  ...o,
  id: 'local-' + i,
  group: 'original',
  locked: i === 1,
}));
linkedModel.objects[1].constraint = { type: 'align', axis: 'x', a: 'local-0' };
const portable = readProject(projectZip(linkedModel, (s, a) => prepareTeX(s, a).document));
const saved = figureCandidates(portable);
assert.equal(saved[0].metadata, undefined);
assert.equal(saved[1].metadata.length, 3);
const linked = figureObjectMetadata(saved[1], placedObjects.slice(1));
assert.equal(linked[1].locked, true);
assert.ok(linked.every((o) => o.group === linked[0].group && o.group !== 'original'));
assert.equal(linked[1].constraint.a, linked[0].id);
assert.ok(!linkedModel.objects[1].constraint.a.startsWith('named-'));
assert.notEqual(figureObjectMetadata(saved[1], placedObjects.slice(1))[0].group, linked[0].group);
const rawStyle = figureCandidates({
  source: tex`\usetikzlibrary{arrows.meta}
\tikzstyle{beam}=[blue,very thick]
\draw[beam,-Stealth] (0,0)--(1,1);`,
})[0];
assert.ok(rawStyle.preamble.includes(tex`\tikzstyle{beam}=[blue,very thick]`));
const wrapped = figurePreview(rawStyle);
assert.ok(wrapped.indexOf(tex`\usepackage{tikz}`) < wrapped.indexOf(tex`\usetikzlibrary{arrows.meta}`));
const simple = figureCandidates({
  source:
    tex`\documentclass{article}\usepackage[margin=4cm]{geometry}\usepackage{pgfplots,tikz-cd}
\pgfplotsset{compat=1.18}\begin{document}` +
    pic +
    tex`\end{document}`,
})[0];
assert.equal(simple.preamble, '');
const scope = figureCandidates({
  source: tex`\begin{tikzpicture}\begin{scope}[shift={(1,2)}]\draw (0,0) circle (1);\end{scope}\end{tikzpicture}`,
})[0];
assert.equal(scope.kind, 'geometry');
assert.equal(canPlaceInPicture(two, scope, 1), false);
const dataMacro = figureCandidates({
  source: tex`\documentclass{article}\usepackage{pgfplotstable}\pgfplotstableread[col sep=comma]{data.csv}\Data
  \begin{document}\begin{tikzpicture}\begin{axis}\addplot table[x=x,y=y] {\Data};\end{axis}\end{tikzpicture}\end{document}`,
  assets: { 'data.csv': bytes('x,y\n0,1\n2,3') },
})[0];
assert.ok(dataMacro.preamble.includes(tex`\pgfplotstableread[col sep=comma]{data.csv}\Data`));
assert.equal(read(dataMacro.assets['data.csv']), 'x,y\n0,1\n2,3');
assert.ok(insertExistingFigure(destination, dataMacro).source.includes('{inserted-figure/data.csv}'));
console.log(
  'PASS figure discovery, scoped macros, native editable ranges, included figures, external tables, safe asset rebasing, raster placement, failure atomicity and project ZIP insertion',
);
