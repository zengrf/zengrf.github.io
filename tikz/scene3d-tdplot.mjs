// Recognize an executable literal camera setting only inside a small set of
// ordinary LaTeX contexts. Macro bodies, conditionals and style assignments
// can alter TeX execution or the projection, so leave those sources intact.
const angle = '([-+]?(?:\\d+(?:\\.\\d*)?|\\.\\d+))';
const camera = new RegExp(
  '\\\\tdplotsetmaincoords\\s*\\{\\s*' + angle + '\\s*\\}\\s*\\{\\s*' + angle + '\\s*\\}',
  'y',
);
const whitespace = /(?:\s+|%[^\r\n]*(?:\r\n?|\n|$))+/y;
const loader =
  /\\(documentclass|usepackage|RequirePackage)\s*(?:\[([a-zA-Z\d,= .-]*)\]\s*)?\{([a-zA-Z\d, -]+)\}/y;
const packages = new Set([
  'tikz-3dplot',
  'tikz',
  'pgfplots',
  'amsmath',
  'amssymb',
  'graphicx',
  'geometry',
  'mathtools',
]);
const classes = new Set(['article', 'standalone', 'report', 'book', 'amsart']);
const environment = /\\(begin|end)\s*\{(document|figure\*?|center)\}/y;
const placement = /\s*\[[htbpH! ]+\]/y;
const primitive = /\\(begingroup|endgroup|centering|relax)(?![A-Za-z@])|[{}]/y;
const prose = /[a-zA-Z\d .,;:!?'"-]+/y;

export function tdplotCamera(prefix) {
  if (typeof prefix !== 'string' || !prefix.includes('\\tdplotsetmaincoords')) return null;
  const stack = [{ type: 'root', angles: null }];
  let i = 0,
    hasClass = false,
    loaded = false;
  function next(pattern) {
    pattern.lastIndex = i;
    const match = pattern.exec(prefix);
    if (match) i = pattern.lastIndex;
    return match;
  }
  while (i < prefix.length) {
    if (next(whitespace)) continue;
    let m;
    const current = stack.at(-1);
    if ((m = next(camera))) {
      const angles = m.slice(1).map(Number);
      if (!angles.every((x) => Number.isFinite(x) && Math.abs(x) <= 1000)) return null;
      if (hasClass && !loaded) return null;
      current.angles = angles;
    } else if ((m = next(loader))) {
      if (stack.length !== 1) return null;
      if (m[1] === 'documentclass') {
        if (hasClass || !classes.has(m[3])) return null;
        hasClass = true;
      } else {
        const names = m[3].split(',').map((s) => s.trim());
        if (names.some((name) => !packages.has(name))) return null;
        if (names.includes('tikz-3dplot')) loaded = true;
      }
    } else if ((m = next(environment))) {
      if (m[1] === 'begin') {
        if (m[2] === 'document' && stack.length !== 1) return null;
        stack.push({ type: m[2], angles: current.angles });
        if (m[2].startsWith('figure')) next(placement);
      } else if (current.type !== m[2] || m[2] === 'document') return null;
      else stack.pop();
    } else if ((m = next(primitive))) {
      if (m[0] === '{' || m[1] === 'begingroup') stack.push({ type: m[0], angles: current.angles });
      else if (m[0] === '}' || m[1] === 'endgroup') {
        if (current.type !== (m[0] === '}' ? '{' : '\\begingroup')) return null;
        stack.pop();
      }
    } else if (!next(prose)) return null;
  }
  const angles = stack.at(-1).angles;
  if (!angles) return null;
  const [theta, phi] = angles.map((n) => ((n % 360) + 360) % 360);
  const radians = Math.PI / 180;
  const cosT = Math.cos(theta * radians),
    sinT = Math.sin(theta * radians),
    cosP = Math.cos(phi * radians),
    sinP = Math.sin(phi * radians);
  return {
    azimuth: ((phi - 90 + (theta > 180 ? 180 : 0) + 540) % 360) - 180,
    elevation: theta > 180 ? theta - 270 : 90 - theta,
    basis: [
      [cosP, -cosT * sinP],
      [sinP, cosT * cosP],
      [0, sinT],
    ],
  };
}
