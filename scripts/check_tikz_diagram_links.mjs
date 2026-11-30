import assert from 'node:assert/strict';
import { diagramLink, readDiagramLink } from '../tikz/diagram-links.mjs';
import { readDiagram } from '../tikz/diagram-model.mjs';
import { prepareTeX } from '../tikz/tex-import.mjs';

const base = 'https://example.org/tikz/';
const family = [
  0,
  2,
  [0, 0, '\\mathcal C'],
  [1, 0, '\\mathcal D'],
  [0, 1, 'F', 0, { curve: 3 }],
  [0, 1, 'G', 2, { curve: -3 }],
  [2, 3, '\\eta'],
];
const encoded = (data) => Buffer.from(JSON.stringify(data)).toString('base64');
const parse = (data, separator = '#') =>
  readDiagramLink('https://q.uiver.app/' + separator + 'q=' + encoded(data), base);
const fragment = parse(family).source;
assert.equal(parse(family, '?').source, fragment);
const { nodes, arrows } = readDiagram(fragment);
assert.equal(nodes.length, 2);
assert.equal(arrows.length, 3);
assert.equal(arrows[0].curveHeightPt, 18);
assert.equal(arrows[1].side, 'right');
assert.equal(arrows[2].from, arrows[0].id);
assert.equal(arrows[2].to, arrows[1].id);
assert.equal(arrows[2].style, 'double');
assert.match(prepareTeX(fragment).document, /\\usepackage\{quiver\}/);
const source = '% Ελληνικά 日本語\n' + fragment;
assert.equal(readDiagramLink(diagramLink(source, base), base).source, source);
assert.equal(readDiagramLink('https://other.example/#diagram=YWJj', base), null);
const rich = parse([
  0,
  2,
  [0, 0, 'A', [180, 100, 25]],
  [1, 1, 'B'],
  [0, 0, 's', 2, { style: { body: { name: 'dashed' } }, angle: 90 }],
  [0, 1, 'p', 2, { style: { head: { name: 'epi' } }, shorten: { source: 10 } }],
]).source;
assert.match(rich, /\\textcolor\{rgb,255:red,0;green,128;blue,128\}\{A\}/);
assert.match(rich, /loop,/);
assert.match(rich, /dashed/);
assert.match(rich, /two heads/);
assert.match(rich, /between=\{0.1\}\{1\}/);
const custom = readDiagramLink(
  'https://q.uiver.app/#r=svg&q=' + encoded(family) + '&macros=' + encodeURIComponent('\\newcommand{\\A}{A}'),
  base,
);
assert.ok(custom.source.startsWith('\\newcommand{\\A}{A}'));
assert.throws(() => parse([0, 1, [0, 0], [0, 9]]), /endpoint/);
assert.throws(() => parse([0, 2, [0, 0], [99999, 99999]]), /too large/);
assert.throws(() => parse([0, 1, [1e20, 1e20]]), /Invalid Quiver object/);
assert.throws(() => readDiagramLink('https://q.uiver.app/#q=A', base), /invalid/i);
console.log(
  'PASS portable diagram links, Unicode, Quiver compatibility, native higher cells and malformed link handling',
);
