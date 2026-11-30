// A plain TikZ path works in a tikz-cd-only document, including documents
// without the AMS symbol fonts. Locations are relative to the marked object.
const keys = ['\\lrcorner', '\\llcorner', '\\urcorner', '\\ulcorner'];
export const cornerTeX = [
  '\\tikz{\\draw (0,0) -| (.45em,.45em);}',
  '\\tikz{\\draw (.45em,0) -| (0,.45em);}',
  '\\tikz{\\draw (0,.45em) -| (.45em,0);}',
  '\\tikz{\\draw (.45em,.45em) -| (0,0);}',
];
export function cornerSymbol(tex) {
  const i = cornerTeX.indexOf(tex);
  return i < 0 ? tex : keys[i];
}
