import assert from 'node:assert/strict';
import {
  shorthandEntries,
  isBareFontShorthand,
  lookupShorthand,
  mathPackagesFor,
} from '../tikz/math-shorthand-catalog.mjs';

const raw = String.raw;
for (const [name, tex] of [
  ['bX', raw`\mathbb{X}`],
  ['cX', raw`\mathcal{X}`],
  ['sX', raw`\mathscr{X}`],
  ['sfX', raw`\mathsf{X}`],
  ['bbR', raw`\mathbb{R}`],
  ['calF', raw`\mathcal{F}`],
  ['scrH', raw`\mathscr{H}`],
  ['frg', raw`\mathfrak{g}`],
  ['bfx', raw`\mathbf{x}`],
  ['rm0', raw`\mathrm{0}`],
  ['Hom', raw`\operatorname{Hom}`],
  ['Spec', raw`\operatorname{Spec}`],
  ['ker', raw`\ker`],
  ['pi', raw`\pi`],
  ['Var', raw`\operatorname{Var}`],
  ['cov', raw`\operatorname{Cov}`],
  ['argmin', raw`\operatorname*{arg\,min}`],
  ['colim', raw`\operatorname*{colim}`],
  ['NP', raw`\mathsf{NP}`],
  ['QQ', raw`\mathbb{Q}`],
  ['RNfake', null],
  ['toString', null],
])
  assert.equal(lookupShorthand(name), tex, name);

for (const name of ['bX', 'calY', 'scrF', 'sfZ', 'frA']) assert.ok(isBareFontShorthand(name), name);
for (const name of ['its', 'rms', 'frg', 'sf9', 'i', 'Hom', 'RR', 'b', 'sf']) {
  assert.equal(isBareFontShorthand(name), false, name);
}
for (const name of ['ba', 'b1', 'c4', 'scrv']) assert.equal(lookupShorthand(name), null, name);

const seen = new Set();
for (const entry of shorthandEntries) {
  assert.match(entry.name, /^[A-Za-z][A-Za-z0-9]*$/);
  assert.ok(entry.tex && entry.description && entry.category, entry.name);
  assert.equal(lookupShorthand(entry.name), entry.tex);
  assert.ok(!seen.has(entry.name));
  seen.add(entry.name);
}
assert.deepEqual(mathPackagesFor(raw`\mathscr{F}+\mathfrak{g}+\operatorname{Spec}`), [
  'amsmath',
  'amssymb',
  'euscript',
]);
assert.deepEqual(mathPackagesFor(raw`\mathscrExtra + \ker + \mathrm{d}`), []);
assert.deepEqual(
  mathPackagesFor(raw`% \mathscr{X}
\verb|\mathfrak{g}| \begin{verbatim}\operatorname{Spec}\end{verbatim}
\\mathscr \% \mathbb{Z}`),
  ['amssymb'],
);
assert.deepEqual(mathPackagesFor(lookupShorthand('isoto')), ['amsmath']);
assert.deepEqual(mathPackagesFor(lookupShorthand('surj')), ['amssymb']);
console.log('PASS portable math aliases, glyph coverage, bare-token boundaries and TeX package inference');
