import assert from 'node:assert/strict';
import { expandTeXAssets } from '../tikz/shorthand-files.mjs';
import { portableTeX, prepareTeX } from '../tikz/tex-import.mjs';
import { projectZip, newDocument, readProject } from '../tikz/documents.mjs';
import { standalone } from '../tikz/source.mjs';
import { strToU8, strFromU8, unzipSync } from '../tikz/lib/fflate.mjs';

const raw = String.raw;
const body = raw`\begin{tikzcd}/Hom(/bX,cY)\arrow[r,"/Spec"]&sF \oplus sfV\end{tikzcd}`;
const standard = raw`\begin{tikzcd}\operatorname{Hom}(\mathbb{X},\mathcal{Y})\arrow[r,"\operatorname{Spec}"]&\mathscr{F} \oplus \mathsf{V}\end{tikzcd}`;
assert.equal(portableTeX(body), standard);
const article = raw`\documentclass{article}
\usepackage{tikz-cd}
\input{preamble}
\begin{document}
\input{figure-a}
\end{document}
`;
const assets = {
  'figure-a.tex': strToU8(body),
  'data.csv': strToU8('key,value\n/Hom,sX\n'),
  'preamble.tex': strToU8(raw`\usepackage{amsmath}`),
  'legacy.tex': Uint8Array.from([0xe9, 47, 98, 88]),
};
const normalized = expandTeXAssets(assets);
assert.equal(strFromU8(normalized['figure-a.tex']), standard);
assert.equal(strFromU8(assets['figure-a.tex']), body);
for (const key of ['data.csv', 'preamble.tex', 'legacy.tex']) assert.equal(normalized[key], assets[key]);
assert.equal(expandTeXAssets(normalized), normalized);
const full = portableTeX(article, assets);
assert.ok(full.includes(raw`\usepackage{amssymb}`));
assert.ok(full.includes(raw`\usepackage[mathscr]{euscript}`));
assert.ok(!full.includes(raw`\usepackage{amsmath}`), 'Respect the included preamble');
assert.equal(standalone(article, assets), full);
assert.equal(portableTeX(full, normalized), full);
const mapped = prepareTeX(
  article.replace(
    raw`\end{document}`,
    raw`\broken
\end{document}`,
  ),
  assets,
);
assert.equal(mapped.lineMap[mapped.document.split('\n').indexOf(raw`\broken`)], 6);
const custom =
  raw`\documentclass{article}
\usepackage{amsmath,amssymb}
\newcommand{\mathscr}[1]{\mathit{#1}}
\begin{document}` +
  '\n$' +
  raw`\mathscr{L}` +
  '$\n' +
  raw`\end{document}`;
assert.equal(standalone(custom), custom);
const paper = newDocument('Sheaves', article);
paper.assets = assets;
const zip = projectZip(paper, standalone);
const files = unzipSync(zip);
const meta = JSON.parse(strFromU8(files['project.json']));
assert.equal(strFromU8(files[meta.standaloneEntry]), full);
assert.equal(strFromU8(files['figure-a.tex']), standard);
assert.deepEqual(files['data.csv'], assets['data.csv']);
const restored = readProject(zip);
assert.equal(restored.source, full);
assert.equal(strFromU8(restored.assets['figure-a.tex']), standard);
const nested = { 'defs.tex': strToU8(raw`\input{formula}`), 'formula.tex': strToU8('/Hom(/bX,cY)') };
const mathPaper = raw`\documentclass{article}\begin{document}\[\input{defs}\]\end{document}`;
const nativeFormula = raw`\operatorname{Hom}(\mathbb{X},\mathcal{Y})`;
assert.equal(strFromU8(expandTeXAssets(nested, mathPaper)['formula.tex']), nativeFormula);
const dualUse = mathPaper.replace(raw`\end{document}`, raw`\par\input{defs}\end{document}`);
assert.equal(
  strFromU8(expandTeXAssets(nested, dualUse)['formula.tex']),
  raw`\ensuremath{` + nativeFormula + '}',
);
const cells = { 'matrix.tex': strToU8(raw`/bX \arrow[r, "/Spec"] & sY`) };
const grid = raw`\begin{tikzcd}\input{matrix}\end{tikzcd}`;
assert.equal(
  strFromU8(expandTeXAssets(cells, grid)['matrix.tex']),
  raw`\mathbb{X} \arrow[r, "\operatorname{Spec}"] & \mathscr{Y}`,
);
console.log(
  'PASS shorthand output in snippets, included figures, standalone documents and both project ZIP entries; font packages, custom preambles and line mappings',
);
