import assert from 'node:assert/strict';
import {
  expandLabelShorthands as label,
  expandMathShorthands as math,
  expandTeXSelection as select,
  expandTeXShorthands as tex,
  shorthandAtCaret as caret,
  expandTeXFragment,
  shorthandIncludes,
} from '../tikz/math-shorthand.mjs';

const t = String.raw;
assert.equal(
  math('/Hom(/bX,cY) = /Spec(sfA) + sF'),
  t`\operatorname{Hom}(\mathbb{X},\mathcal{Y}) = \operatorname{Spec}(\mathsf{A}) + \mathscr{F}`,
);
assert.equal(label(' /Hom(cX,/bR) '), t` $\operatorname{Hom}(\mathcal{X},\mathbb{R})$ `);
assert.equal(label('spectrum of /Spec'), t`spectrum of $\operatorname{Spec}$`);
assert.equal(label('object $cX$ over /bR'), t`object $\mathcal{X}$ over $\mathbb{R}$`);
assert.equal(tex('  /Spec(cA)'), t`  $\operatorname{Spec}(\mathcal{A})$`);
assert.equal(
  math(t`\alpha_{\Hom}\text{literal /Spec and cX, but $cY$} + \textcolor{cX}{bR}`),
  t`\alpha_{\Hom}\text{literal /Spec and cX, but $\mathcal{Y}$} + \textcolor{cX}{\mathbb{R}}`,
);
assert.equal(
  math(t`\frac{/bA}{sX} + \sqrt[/bR]{cY} + \operatorname{cX}`),
  t`\frac{\mathbb{A}}{\mathscr{X}} + \sqrt[\mathbb{R}]{\mathcal{Y}} + \operatorname{cX}`,
);
const untouched = t`\documentclass{article}
\newcommand{\custom}[1][cX]{\ensuremath{/Hom(cX,#1)}}
\DeclareMathOperator{\cX}{/Hom}
\def\rewrite#1/cX{#/bR}
\tikzset{every node/.style={label={$/Hom$},name=cX}}
\begin{document}
The tokens cX, /Hom, and sX are in text.
\href{https://example.test/cX?q=/Hom}{$\mathrm{bX}$} \input{cX/bX.tex}
\verb|$cX /Spec$| % /Hom $cX$
\begin{verbatim}
/Hom(sX)
\end{verbatim}
\begin{tabular}{cc}
cX & /Spec
\end{tabular}
\end{document}`;
assert.equal(tex(untouched), untouched);
const quotients = t`X/Hom+2/sin(x)+(A)/Spec+x/bX+G/H+1/2+\alpha/Hom + /unknownCommand + https://x.com/cX?a=/Hom + //bX + /Spec.tex`;
assert.equal(math(quotients), quotients);
const native = t`\begin{tikzcd}[cells={nodes={alias=cX}}]
 |[alias=bX]| cX \arrow[r, from=cX, "/Hom(cX,sY)"', color=bR] & /Spec(sfA) \\
 \text{cX} \ar{r}[above]{/bR} & \cX
\end{tikzcd}`;
const expanded = native
  .replace(']| cX', String.raw`]| \mathcal{X}`)
  .replace('/Hom(cX,sY)', t`\operatorname{Hom}(\mathcal{X},\mathscr{Y})`)
  .replace('/Spec(sfA)', t`\operatorname{Spec}(\mathsf{A})`)
  .replace('{/bR}', t`{\mathbb{R}}`);
assert.equal(tex(native), expanded);
const source = t`\begin{tikzpicture}
\node[above] (cX) at (0,0) {/Hom(cX,bY)};
\draw (cX) -- (1,1) node[midway] {field /bR};
\begin{axis}[xmin=0,xlabel={cX},ylabel={$/bR$},xticklabels={bX,cY,$sF$},title={Algebra /Hom},name=cX]
\addplot {x/sin(x)+bX}; \addlegendentry{/Spec(sX)}
\end{axis}
\end{tikzpicture}`;
const standard = source
  .replace('/Hom(cX,bY)', t`$\operatorname{Hom}(\mathcal{X},\mathbb{Y})$`)
  .replace('field /bR', t`field $\mathbb{R}$`)
  .replace('xlabel={cX}', t`xlabel={$\mathcal{X}$}`)
  .replace('ylabel={$/bR$}', t`ylabel={$\mathbb{R}$}`)
  .replace('bX,cY,$sF$', t`$\mathbb{X}$,$\mathcal{Y}$,$\mathscr{F}$`)
  .replace('Algebra /Hom', t`Algebra $\operatorname{Hom}$`)
  .replace('/Spec(sX)', t`$\operatorname{Spec}(\mathscr{X})$`);
assert.equal(tex(source), standard);
assert.equal(tex(standard), standard);
assert.equal(
  label('maps /Hom(/bA,cB)_k and /frac{cX}{bY}'),
  t`maps $\operatorname{Hom}(\mathbb{A},\mathcal{B})_k$ and $\frac{\mathcal{X}}{\mathbb{Y}}$`,
);
assert.equal(tex(t`\section{cX, /Spec}`), t`\section{cX, /Spec}`);
assert.equal(
  tex(t`\draw ($(cX)+(bX)$) -- (cY) node {sF};`),
  t`\draw ($(cX)+(bX)$) -- (cY) node {$\mathscr{F}$};`,
);
assert.equal(
  tex(t`\matrix (m) [matrix of math nodes] { cX & /Hom \\[3pt]/Spec & bY \\};`),
  t`\matrix (m) [matrix of math nodes] { \mathcal{X} & \operatorname{Hom} \\[3pt]\operatorname{Spec} & \mathbb{Y} \\};`,
);
assert.equal(label(t`\ensuremath{/bX}`), t`\ensuremath{\mathbb{X}}`);
assert.equal(tex(expanded), expanded);
assert.equal(
  tex(t`\begin{align*} f &: bX\to /Spec(cY)\\ x &\in cZ \end{align*}`),
  t`\begin{align*} f &: \mathbb{X}\to \operatorname{Spec}(\mathcal{Y})\\ x &\in \mathcal{Z} \end{align*}`,
);
assert.equal(
  tex(t`\begin{array}{cX} bX & cY \end{array}`),
  t`\begin{array}{cX} \mathbb{X} & \mathcal{Y} \end{array}`,
);
const sample = t`name cX and $cX+/Spec cY$ done.`;
const pos = sample.indexOf('/Spec');
assert.equal(select(sample, pos, pos + 5), t`\operatorname{Spec}`);
assert.equal(select(sample, pos + 1, pos + 5), 'Spec');
assert.equal(select(sample, 0, 7), 'name cX');
assert.deepEqual(caret('/Spexx', 4), { start: 0, end: 6, query: 'Spe' });
assert.deepEqual(caret('A+/', 3), { start: 2, end: 3, query: '' });
assert.deepEqual(caret('$A+/H$', 5, 'tex'), { start: 3, end: 5, query: 'H' });
for (const s of ['X/Hom', 'https://host/bX', '//bX', t`\text{/Hom`, t`\verb|/Hom`, '% /Hom'])
  assert.equal(caret(s, s.length), null, s);
const inputs = t`\newcommand{\hidden}{\input{skip}}
\input{chapter}
\begin{tikzpicture}\node at (0,1) {\input{title}};\input axes.tex\end{tikzpicture}
\begin{tikzcd}\input{row} & X \arrow[r, "\input{arrow}"] \end{tikzcd}
\[ \input{equation} \text{\input{text}} \]`;
assert.deepEqual(shorthandIncludes(inputs), [
  { name: 'chapter', mode: 'tex' },
  { name: 'title', mode: 'label' },
  { name: 'axes.tex', mode: 'picture' },
  { name: 'row', mode: 'diagram' },
  { name: 'arrow', mode: 'math' },
  { name: 'equation', mode: 'math' },
  { name: 'text', mode: 'tex' },
]);
assert.equal(expandTeXFragment('/Hom(cX,bR)', 'math'), t`\operatorname{Hom}(\mathcal{X},\mathbb{R})`);
assert.equal(expandTeXFragment('/Hom(cX,bR)', 'label'), t`$\operatorname{Hom}(\mathcal{X},\mathbb{R})$`);
assert.equal(expandTeXFragment('file contains /Spec', 'tex'), 'file contains /Spec');
assert.equal(
  expandTeXFragment('/Hom_1(/bX,cY)', 'shared'),
  t`\ensuremath{\operatorname{Hom}_1(\mathbb{X},\mathcal{Y})}`,
);
assert.equal(
  expandTeXFragment('Compare /Hom(cX)_k with /Spec^2.', 'shared'),
  t`Compare \ensuremath{\operatorname{Hom}(\mathcal{X})_k} with \ensuremath{\operatorname{Spec}^2}.`,
);
assert.equal(select('/Hom_1(cX)', 0, 10, 'math'), t`\operatorname{Hom}_1(\mathcal{X})`);
console.log(
  'PASS shorthand context, source preservation, text/math labels, diagram and plot syntax, selections and completion.',
);
