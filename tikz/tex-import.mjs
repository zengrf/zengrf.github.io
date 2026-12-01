// Authoring shorthands expand to native TeX. Standalone wrappers and inferred
// packages belong to exports and proofs. Line mappings point back to the editor.
import { maskTex as maskStructure } from './plot-tex.mjs';
import { expandTeXShorthands, shorthandIncludes } from './math-shorthand.mjs';
import { mathPackagesFor } from './math-shorthand-catalog.mjs';

import { expandTeXAssets } from './shorthand-files.mjs';

export const maskTex = (text) =>
  text.replace(/\\[%\\]|%[^\r\n]*/g, (s) => (s[0] === '%' ? ' '.repeat(s.length) : s));

export function pastedTeX(text) {
  const match = /^[ \t]*(```|~~~)(?:tex|latex|tikz|pgfplots)?[ \t]*\r?\n([\s\S]*?)\r?\n\1[ \t]*$/i.exec(
    text.trim(),
  );
  return match ? match[2] + '\n' : text.replace(/^\uFEFF/, '');
}
export function looksLikeTeX(text) {
  return /\\(?:[A-Za-z@]+|[\[(])|\$\$?[^$]+\$/.test(text);
}
export function tikzPictures(source) {
  const text = maskStructure(source),
    result = [],
    pattern = /\\(begin|end)\s*\{tikzpicture\}|\\[\s\S]|[{}]/g;
  let depth = 0,
    nesting = 0,
    current;
  for (const m of text.matchAll(pattern)) {
    if (m[0] === '{') depth++;
    else if (m[0] === '}') depth = Math.max(0, depth - 1);
    else if (m[1] === 'begin' && (!depth || current)) {
      if (!nesting++)
        current = { start: m.index, body: m.index + m[0].length, end: text.length, complete: false };
    } else if (m[1] === 'end' && current && !--nesting) {
      result.push({ ...current, end: m.index, complete: true });
      current = undefined;
    }
  }
  if (current) result.push(current);
  return result;
}
// Scopes in macro bodies and foreach blocks remain indivisible TeX.
export function tikzScopes(source, picture) {
  if (!picture) return [];
  const text = maskStructure(source.slice(picture.body, picture.end));
  let braces = 0;
  const found = [],
    stack = [];
  for (const m of text.matchAll(/\\(begin|end)\s*\{scope\}|\\[\s\S]|[{}]/g)) {
    if (m[0] === '{') braces++;
    else if (m[0] === '}') braces = Math.max(0, braces - 1);
    else if (!braces && m[1] === 'begin')
      stack.push({ start: picture.body + m.index, body: picture.body + m.index + m[0].length });
    else if (!braces && m[1] === 'end' && stack.length)
      found.push({ ...stack.pop(), end: picture.body + m.index, complete: true });
  }
  return found.sort((a, b) => a.start - b.start);
}
function groupEnd(text, i) {
  while (/\s/.test(text[i] || 'x')) i++;
  const open = text[i],
    close = open === '{' ? '}' : open === '[' ? ']' : null;
  if (!close) return i;
  let level = 1,
    braces = 0;
  for (let j = i + 1; j < text.length; j++) {
    if (text[j] === '\\') {
      j++;
      continue;
    }
    if (open === '[') {
      if (text[j] === '{') braces++;
      if (text[j] === '}') braces--;
    }
    if (braces) continue;
    if (text[j] === open) level++;
    else if (text[j] === close && --level === 0) return j + 1;
  }
  return text.length;
}
// Walk complete preamble declarations, including multiline styles, while
// leaving the original string available for byte-preserving source edits.
export function preambleEnd(text, inputs = new Map()) {
  const sizes = {
    usepackage: 1,
    RequirePackage: 1,
    usetikzlibrary: 1,
    usepgfplotslibrary: 1,
    PassOptionsToPackage: 2,
    definecolor: 3,
    tdplotsetmaincoords: 2,
    colorlet: 2,
    tikzset: 1,
    tikzstyle: 1,
    tikzcdset: 1,
    pgfplotsset: 1,
    pgfkeys: 1,
    graphicspath: 1,
    DeclareGraphicsExtensions: 1,
    DeclareRobustCommand: 2,
    newenvironment: 3,
    renewenvironment: 3,
    pgfmathsetmacro: 2,
    DeclareMathOperator: 2,
    newcommand: 2,
    renewcommand: 2,
    providecommand: 2,
  };
  let at = 0;
  while (at < text.length) {
    const first = /^\s*/.exec(text.slice(at))[0].length + at;
    const m = /^\\([A-Za-z@]+)\*?/.exec(text.slice(first));
    if (!m) return first;
    if (/^(?:def|edef|gdef|xdef)$/.test(m[1])) {
      const open = text.indexOf('{', first + m[0].length);
      if (open < 0) return first;
      at = groupEnd(text, open);
      continue;
    }
    if (m[1] === 'input' || m[1] === 'include') {
      const argument = /^\s*\{([^{}]+)\}/.exec(text.slice(first + m[0].length));
      const included = argument && inputs.get(argument[1].trim());
      if (included && preambleEnd(included) === included.length) {
        at = first + m[0].length + argument[0].length;
        continue;
      }
    }
    if (!Object.hasOwn(sizes, m[1])) return first;
    let args = 0,
      i = first + m[0].length;
    while (args < sizes[m[1]]) {
      while (/\s/.test(text[i] || 'x')) i++;
      if (text[i] === '[') i = groupEnd(text, i);
      else if (text[i] === '{') {
        i = groupEnd(text, i);
        args++;
      } else if (!args && /command|Operator/.test(m[1]) && text[i] === '\\') {
        const cmd = /^\\(?:[A-Za-z@]+|.)/.exec(text.slice(i));
        if (!cmd) return first;
        i += cmd[0].length;
        args++;
      } else return first;
    }
    if (m[1] === 'tikzstyle') {
      const setting = /^\s*=?\s*(?=\[)/.exec(text.slice(i));
      if (!setting) return first;
      i = groupEnd(text, i + setting[0].length);
    }
    at = i;
  }
  return at;
}
// Resolve literal project inputs for wrapper detection only. TeX still executes the
// authored files with its own normal scoping and input semantics.
function projectInputs(text, assets) {
  const inputs = new Map(),
    decoder = new TextDecoder(),
    seen = new Set();
  function visit(body) {
    if (!/\\(?:input|include|subfile)\b/.test(body)) return;
    for (const { name } of shorthandIncludes(body)) {
      const path = name.replace(/^\.\//, '');
      const file = [path, path + '.tex'].find((key) => Object.hasOwn(assets, key));
      if (!file || seen.has(file)) continue;
      seen.add(file);
      const child = maskTex(decoder.decode(assets[file]));
      inputs.set(name, child);
      visit(child);
    }
  }
  visit(text);
  return inputs;
}
export function includeContext(source, assets, target) {
  if (!target) return undefined;
  const contexts = new Set(),
    visited = new Set(),
    decoder = new TextDecoder();
  function visit(body, parentContext, name) {
    const key = JSON.stringify([name, parentContext]);
    if (visited.has(key)) return;
    visited.add(key);
    const stack = [parentContext];
    for (const m of maskTex(body).matchAll(
      /\\(begin|end)\s*\{(tikzpicture|axis|semilogxaxis|semilogyaxis|loglogaxis|polaraxis|groupplot)\}|\\(?:input|include)\s*\{([^{}]+)\}/g,
    )) {
      if (m[1] === 'begin') stack.push(m[2] === 'tikzpicture' ? 'inside-picture' : 'inside-axis');
      else if (m[1] === 'end') {
        if (stack.length > 1) stack.pop();
      } else {
        const path = m[3].trim(),
          file = [path, path + '.tex'].find((n) => Object.hasOwn(assets, n));
        if (!file) continue;
        const context = stack.at(-1);
        if (file === target) contexts.add(context);
        else visit(decoder.decode(assets[file]), context, file);
      }
    }
  }
  visit(source, 'after-content', '/');
  return contexts.size > 1 ? 'mixed' : contexts.values().next().value;
}
export function withPlotPackage(source) {
  const text = maskTex(source);
  if (
    !/\\documentclass\b/.test(text) ||
    /\\(?:usepackage|RequirePackage)\s*(?:\[[^\]]*\]\s*)?\{[^{}]*\bpgfplots\b[^{}]*\}/.test(text)
  )
    return source;
  const at = /\\begin\s*\{document\}/.exec(text)?.index;
  if (at === undefined) throw new Error('Finish the main document before inserting axes.');
  return source.slice(0, at) + '\\usepackage{pgfplots}\n\\pgfplotsset{compat=1.17}\n' + source.slice(at);
}
function mathPackageLines(body, preamble, assets) {
  const needed = mathPackagesFor(body);
  if (!needed.length) return [];
  const loaded = [preamble, ...projectInputs(preamble, assets).values()].join('\n');
  const packages = new Set();
  for (const m of loaded.matchAll(/\\(?:usepackage|RequirePackage)\s*(?:\[[^\]]*\]\s*)?\{([^{}]+)\}/g))
    for (const name of m[1].split(',')) packages.add(name.trim());
  const has = (...names) => names.some((name) => packages.has(name));
  const lines = [];
  const amsClass = /\\documentclass\s*(?:\[[^\]]*\]\s*)?\{ams(?:art|book|proc)\}/.test(loaded);
  if (needed.includes('amsmath') && !amsClass && !has('amsmath', 'mathtools', 'unicode-math'))
    lines.push('\\usepackage{amsmath}');
  if (needed.includes('amssymb') && !has('amssymb', 'unicode-math')) lines.push('\\usepackage{amssymb}');
  if (
    needed.includes('euscript') &&
    !has('mathrsfs', 'rsfso', 'unicode-math', 'mathalpha', 'mathalfa') &&
    !/\\(?:DeclareMathAlphabet|DeclareRobustCommand|newcommand|providecommand|def|let)\*?\s*\{?\s*\\mathscr\b/.test(
      loaded,
    )
  ) {
    if (!has('euscript')) lines.push('\\usepackage[mathscr]{euscript}');
    else if (!/\\(?:usepackage|RequirePackage|PassOptionsToPackage)\s*[[{][^\]}]*\bmathscr\b/.test(loaded))
      lines.push('\\providecommand{\\mathscr}{\\EuScript}');
  }
  return lines;
}

// A copied fragment belongs in the body of the recipient's paper. A complete
// document can carry any missing standard math packages in its own preamble.
export function documentLayout(text) {
  const tokens =
    /\\(begin|end)\s*\{([\w*-]+)\}|\\(usepackage|RequirePackage|usetikzlibrary)\s*(?:\[[^\]]*\]\s*)?\{([^{}]+)\}|\\[A-Za-z@]+|\\[\s\S]|[{}]/g;
  let depth = 0,
    begin,
    end,
    hasClass = false,
    loadsDiagram = false;
  let match;
  while ((match = tokens.exec(text))) {
    const [token, action, environment, loader, argumentsList] = match;
    if (token === '{') depth++;
    else if (token === '}') depth = Math.max(0, depth - 1);
    else if (!depth) {
      if (action === 'begin' && /^(?:filecontents|Verbatim)\*?$/.test(environment)) {
        const terminator = '\\end{' + environment + '}';
        const close = text.indexOf(terminator, tokens.lastIndex);
        tokens.lastIndex = close < 0 ? text.length : close + terminator.length;
      } else if (environment === 'document') {
        if (action === 'begin' && begin === undefined) begin = match.index;
        else if (action === 'end' && begin !== undefined) {
          end = match.index;
          break;
        }
      } else if (begin === undefined) {
        if (token === '\\documentclass') hasClass = true;
        if (loader) {
          const names = argumentsList.split(',').map((name) => name.trim());
          loadsDiagram ||=
            loader === 'usetikzlibrary'
              ? names.includes('cd')
              : names.some((name) => name === 'tikz-cd' || name === 'quiver');
        }
      }
    }
  }
  return { begin, end, hasClass, loadsDiagram };
}
function fullMathDocument(source, clean, assets) {
  const { begin } = documentLayout(clean);
  if (begin === undefined) return { document: source, lineMap: null };
  const body = clean.slice(begin);
  const probe = [body, ...projectInputs(body, assets).values()].join('\n');
  const additions = mathPackageLines(probe, clean.slice(0, begin), assets);
  if (!additions.length) return { document: source, lineMap: null };
  const before = source.slice(0, begin);
  const oldLine = before.split('\n').length;
  const padding = before && !before.endsWith('\n') ? '\n' : '';
  const insertion = padding + additions.join('\n') + '\n';
  const document = before + insertion + source.slice(begin);
  const extra = insertion.split('\n').length - 1;
  const lineMap = document.split('\n').map((_, i) => {
    if (i < oldLine - 1) return i + 1;
    if (i < oldLine - 1 + extra) return padding && i === oldLine - 1 ? oldLine : null;
    return i + 1 - extra;
  });
  return { document, lineMap };
}

export function portableTeX(source, assets = {}) {
  const expanded = expandTeXShorthands(source);
  const clean = maskStructure(expanded);
  return /\\documentclass\b/.test(clean)
    ? fullMathDocument(expanded, clean, expandTeXAssets(assets, expanded)).document
    : expanded;
}
export function prepareTeX(source, assets = {}) {
  source = expandTeXShorthands(source);
  assets = expandTeXAssets(assets, source);
  const clean = maskTex(source);
  if (/\\documentclass\b/.test(clean)) return fullMathDocument(source, maskStructure(source), assets);
  const inputs = projectInputs(clean, assets);
  const probe = inputs.size ? [clean, ...inputs.values()].join('\n') : clean;
  const p = preambleEnd(clean, inputs);
  let body = clean.slice(p).trimStart();
  const seen = new Set();
  for (let m; (m = /^\\(?:input|include)\s*\{([^{}]+)\}/.exec(body)); ) {
    const key = m[1].trim();
    if (!inputs.has(key) || seen.has(key)) break;
    seen.add(key);
    body = inputs.get(key).trimStart() + ' ' + body.slice(m[0].length);
  }
  const hasDocument = /\\begin\s*\{document\}/.test(body);
  const drawing =
    /^\\(?:draw|filldraw|fill|shade|clip|path|node|coordinate|matrix|foreach|graph|pic|useasboundingbox|pgfdeclarelayer|begin\s*\{(?:scope|pgfonlayer|pgfinterruptboundingbox)\})\b/.test(
      body,
    ) || /^\\begin\s*\{(?:scope|pgfonlayer|pgfinterruptboundingbox)\}/.test(body);
  const axisOnly = /^\\begin\s*\{(?:axis|polaraxis|groupplot|loglogaxis|semilogxaxis|semilogyaxis)\}/.test(
    body,
  );
  const seriesOnly = /^\\addplot\b/.test(body);
  const mathEnv =
    /^\\begin\s*\{(?:[pbvBV]?matrix\*?|smallmatrix|cases|aligned(?:at)?|gathered|array|split)\}/.test(body);
  const bareMath =
    /^\\(?:frac|dfrac|tfrac|sqrt|sum|prod|int|lim|left|mathbb|mathbf|mathcal|mathscr|mathsf|mathfrak|mathrm|mathtt|mathit|operatorname|boldsymbol|overline|binom|underbrace|overbrace)\b/.test(
      body,
    );
  const article = /\\begin\s*\{(?:figure|table|document)\*?\}|\\(?:section|chapter)\b/.test(body);
  const display = /\\\[|\\begin\s*\{(?:align|gather|equation|multline)\*?\}|\$\$/.test(body);
  const head = [
    article
      ? '\\documentclass{article}'
      : display
        ? '\\documentclass[varwidth=17cm,border=2pt]{standalone}'
        : '\\documentclass[border=2pt]{standalone}',
  ];
  for (const m of clean.slice(0, p).matchAll(/\\(?:usepackage|RequirePackage)\s*\[([^\]]+)\]\s*\{([^}]+)\}/g))
    for (const name of m[2].split(','))
      head.push('\\PassOptionsToPackage{' + m[1] + '}{' + name.trim() + '}');
  head.push('\\usepackage{tikz}', '\\usepackage{amsmath,amssymb}');
  head.push(...mathPackageLines(probe, head.join('\n') + '\n' + clean.slice(0, p), assets));
  if (article) head.push('\\pagestyle{empty}');
  const autoPackages = [
    [/\\tdplot[a-zA-Z]+\b|\btdplot_(?:main|rotated)_coords\b/, 'tikz-3dplot'],
    [/\\begin\s*\{tikzcd\}/, 'tikz-cd'],
    [/\\begin\s*\{circuitikz\}/, 'circuitikz'],
    [/\\(?:chemfig|schemestart)\b/, 'chemfig'],
    [/\\(?:toprule|midrule|bottomrule)\b/, 'booktabs'],
    [/\\(?:includegraphics|resizebox|scalebox)\b/, 'graphicx'],
  ];
  for (const [re, name] of autoPackages) if (re.test(probe)) head.push('\\usepackage{' + name + '}');
  if (
    /\\begin\s*\{tikzcd\}/.test(probe) &&
    /\b(?:curve\s*=\s*\{|between\s*=\s*\{|(?:scaling )?nfold\b|no body\b|tail reversed\b|2tail\b|coil\b|multimap\b|squiggly\b)/.test(
      probe,
    )
  )
    head.push('\\usepackage{quiver}');
  if (
    /\\(?:begin\s*\{(?:axis|polaraxis|groupplot|loglogaxis|semilogxaxis|semilogyaxis)\}|addplot|pgfplots|usepgfplotslibrary)/.test(
      probe,
    )
  )
    head.push('\\usepackage{pgfplots}', '\\pgfplotsset{compat=1.17}');
  const libs = [];
  if (/\$\(|tangent cs:|!.*!/.test(probe)) libs.push('calc');
  if (/name intersections|name path/.test(probe)) libs.push('intersections');
  if (/(?:Stealth|Latex)/.test(probe)) libs.push('arrows.meta');
  if (/(?:above|right|below|left)\s*=.*\bof\b/.test(probe)) libs.push('positioning');
  if (/\\(?:pic|draw)[^\n]*\{angle\s*=/.test(probe)) libs.push('angles', 'quotes');
  if (libs.length) head.push('\\usetikzlibrary{' + libs.join(',') + '}');
  for (const [re, lib] of [
    [/\\begin\s*\{polaraxis\}/, 'polar'],
    [/\\begin\s*\{groupplot\}/, 'groupplots'],
    [/fill between\s*\[/, 'fillbetween'],
  ])
    if (re.test(probe)) head.push('\\usepgfplotslibrary{' + lib + '}');
  const parts = [],
    lineMap = [];
  function append(text, firstLine) {
    if (!text) return;
    const lines = text.split('\n');
    for (const line of lines) parts.push(line);
    for (let i = 0; i < lines.length; i++) lineMap.push(firstLine == null ? null : firstLine + i);
  }
  append(head.join('\n'));
  append(source.slice(0, p), 1);
  if (!hasDocument) append('\\begin{document}');
  if (!hasDocument && (drawing || axisOnly || seriesOnly)) append('\\begin{tikzpicture}');
  if (!hasDocument && seriesOnly) append('\\begin{axis}');
  if (!hasDocument && (mathEnv || bareMath)) append('\\(\\displaystyle');
  append(source.slice(p), source.slice(0, p).split('\n').length);
  if (!hasDocument && (mathEnv || bareMath)) append('\\)');
  if (!hasDocument && seriesOnly) append('\\end{axis}');
  if (!hasDocument && (drawing || axisOnly || seriesOnly)) append('\\end{tikzpicture}');
  if (!hasDocument) append('\\end{document}');
  return { document: parts.join('\n') + '\n', lineMap };
}

export function insertedDiagram(source, diagram, assets = {}) {
  const mask = maskStructure(source);
  const layout = documentLayout(mask);
  const localStart = maskStructure(diagram).search(/\\begin\s*\{tikzcd\}/);
  if (localStart < 0) throw new Error('The new diagram needs a tikzcd environment.');
  const insert = (before, after = '') => ({
    source: before + diagram + after,
    start: before.length + localStart,
  });
  if (!source.trim() || /^\\begin\s*\{tikzpicture\}\s*\\end\s*\{tikzpicture\}\s*$/.test(source.trim()))
    return insert('');
  if (
    !layout.hasClass &&
    layout.begin === undefined &&
    /^\\begin\s*\{(?:tikzpicture|tikzcd|circuitikz)\}/.test(mask.slice(preambleEnd(mask)))
  )
    return insert(source + '\n');
  const full = layout.hasClass ? source : prepareTeX(source, assets).document;
  const { begin, end, loadsDiagram } = full === source ? layout : documentLayout(maskStructure(full));
  if (begin === undefined || end === undefined)
    throw new Error('Finish the document environment before adding another diagram.');
  const preamble = full.slice(0, begin);
  const loaded =
    loadsDiagram ||
    [...projectInputs(maskStructure(preamble), assets).values()].some(
      (text) => documentLayout(maskStructure(text)).loadsDiagram,
    );
  return insert(
    preamble + (loaded ? '' : '\\usepackage{tikz-cd}\n') + full.slice(begin, end) + '\n',
    '\n' + full.slice(end),
  );
}

export function appendDiagram(source, diagram, assets = {}) {
  return insertedDiagram(source, diagram, assets).source;
}
