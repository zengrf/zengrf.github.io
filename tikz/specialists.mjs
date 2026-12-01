export const squareExample = [
  '\\begin{tikzcd}',
  'A \\arrow[r, "f"] \\arrow[d, "g"\\prime] & B \\arrow[d, "h"] \\\\',
  'C \\arrow[r, "k"] & D',
  '\\end{tikzcd}',
  '',
]
  .join('\n')
  .replace('"g"\\prime', '"g"\u0027');
export const plotExample = [
  '\\begin{tikzpicture}',
  '\\begin{axis}[width=8cm, height=5cm, xlabel={$x$}, ylabel={$y$}, grid=major]',
  '  \\addplot[domain=-2:2, samples=81, thick, blue] {x^2};',
  '\\end{axis}',
  '\\end{tikzpicture}',
  '',
].join('\n');
// y² = x²(x + 1). The parameter values -1 and 1 meet at the origin.
export const nodalCubicExample = [
  '\\begin{tikzpicture}',
  '\\begin{axis}[width=8cm, height=7cm, axis equal image, axis lines=middle,',
  '  xmin=-1.2, xmax=1.5, ymin=-1.65, ymax=1.65, xlabel={$x$}, ylabel={$y$}]',
  '  \\addplot[brown, dashed, domain=-0.85:0.85] {x};',
  '  \\addplot[brown, dashed, domain=-0.85:0.85] {-x};',
  '  \\addplot[teal, very thick, domain=-1.5:1.5, samples=151, variable=\\t]',
  '    ({\\t^2-1},{\\t*(\\t^2-1)});',
  '  \\addplot[only marks, mark=*, mark size=1.4pt, black] coordinates {(0,0)};',
  '\\end{axis}',
  '\\end{tikzpicture}',
  '',
].join('\n');
export const geometryExample = [
  '\\begin{tikzpicture}',
  '  \\coordinate (A) at (-1.2,0);',
  '  \\coordinate (B) at (1.2,0);',
  '  \\draw[teal, thick] (A) circle (1.2);',
  '  \\draw[brown, thick] (B) circle (1.2);',
  '  \\draw[dashed] (A) -- (B);',
  '  \\fill (0,0) circle (0.045);',
  '  \\node at (0,0.35) {$T$};',
  '\\end{tikzpicture}',
  '',
].join('\n');
