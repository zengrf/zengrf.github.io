import { cornerTeX } from './diagram-corners.mjs';

export const emptyDiagram = '\\begin{tikzcd}\n\\end{tikzcd}\n';

export const diagramExamples = [
  [
    'Natural transformation',
    String.raw`\begin{tikzcd}[column sep=huge]
  \mathcal{C}
    \arrow[r, bend left=38, "F", ""{name=upper, anchor=center, inner sep=0pt}]
    \arrow[r, bend right=38, "G"', ""{name=lower, anchor=center, inner sep=0pt}]
    & \mathcal{D}
  \arrow[Rightarrow, from=upper, to=lower, "\eta"]
\end{tikzcd}`,
  ],
  [
    'Pullback',
    String.raw`\begin{tikzcd}[column sep=large, row sep=large]
  X \times_Z Y \arrow[r, "\pi_Y"] \arrow[d, "\pi_X"'] \arrow[dr, phantom, "{${cornerTeX[0]}}"{description, pos=0.18}]
    & Y \arrow[d, "g"] \\
  X \arrow[r, "f"'] & Z
\end{tikzcd}`,
  ],
  [
    'Short exact sequence',
    String.raw`\begin{tikzcd}
  0 \arrow[r] & K \arrow[r, hook, "\iota"] & E \arrow[r, two heads, "p"] & Q \arrow[r] & 0
\end{tikzcd}`,
  ],
];
