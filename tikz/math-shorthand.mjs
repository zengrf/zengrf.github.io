import { isBareFontShorthand, lookupShorthand } from './math-shorthand-catalog.mjs';
import { group, maskTex, skip } from './plot-tex.mjs';

// Ranges always refer to the authored source, including its comments and whitespace.
// A shortcut is an input convention. Existing TeX control sequences keep their own meanings.
const word = /[A-Za-z0-9]/;
const alpha = /[A-Za-z]/;
const blockingLeft = /[\p{L}\p{N}\p{M}\uDC00-\uDFFF@.\\\/]/u;
const mathEnvironments =
  /^(?:(?:equation|align(?:at)?|flalign|gather|multline|eqnarray|displaymath|math|[pbvBV]?matrix)\*?|smallmatrix|cases|dcases|rcases|aligned(?:at)?|gathered|split|array|subarray)$/;
const literalEnvironments =
  /^(?:[vV]erbatim\*?|lstlisting|minted|comment|filecontents\*?|alltt|luacode\*?|asy|pycode)$/;
const axisEnvironments = /^(?:axis|semilog[xy]axis|loglogaxis|polaraxis|groupplot)$/;
const url = /(?:[a-z][a-z\d+.-]*:\/\/|www\.)[^\s<>{}$]+/iy;
const command = /\\([A-Za-z@]+|[\s\S])/y;
const environment = /\s*\{([A-Za-z*@]+)\}/y;
const axisLabel = /(?:[xyz]label|title|legend entries|[xyz]ticklabels)\s*=\s*/y;
const declarations = new Map([
  ['newcommand', 2],
  ['renewcommand', 2],
  ['providecommand', 2],
  ['DeclareRobustCommand', 2],
  ['DeclareMathOperator', 2],
  ['NewDocumentCommand', 3],
  ['RenewDocumentCommand', 3],
  ['ProvideDocumentCommand', 3],
  ['DeclareDocumentCommand', 3],
  ['newenvironment', 3],
  ['renewenvironment', 3],
  ['NewDocumentEnvironment', 4],
  ['RenewDocumentEnvironment', 4],
  ['tikzset', 1],
  ['tikzcdset', 1],
  ['pgfkeys', 1],
  ['pgfplotsset', 1],
  ['pgfmathsetmacro', 2],
  ['definecolor', 3],
  ['colorlet', 2],
  ['tikzstyle', 1],
  ['newtheorem', 2],
]);
const opaqueArgs = new Set(
  'label ref pageref eqref autoref cref Cref cite citep citet bibitem bibliography bibliographystyle input include subfile includegraphics graphicspath url path nolinkurl detokenize csname documentclass usepackage RequirePackage usetikzlibrary usepgfplotslibrary color colorbox operatorname mathrm mathsf mathtt mathbb mathcal mathscr mathfrak mathit mathbf mathnormal DeclareMathAlphabet DeclareSymbolFont'.split(
    ' ',
  ),
);
const textCommands =
  /^(?:text(?:rm|sf|tt|bf|md|it|sl|sc|up|normal)?|mbox|hbox|textrm|texttt|intertext|shortintertext)$/;
const mathCommands = /^(?:ensuremath|frac|dfrac|tfrac|sqrt|binom|overset|underset|substack)$/;
const primitiveDefinitions = /^(?:[egx]?def|long|protected)$/;
const coordinateGroup = /^\s*at\b/;
const trimBounds = (s, lo, hi) => {
  while (lo < hi && /\s/.test(s[lo])) lo++;
  while (hi > lo && /\s/.test(s[hi - 1])) hi--;
  return [lo, hi];
};
function matchAt(regex, text, at) {
  regex.lastIndex = at;
  return regex.exec(text);
}

// An undelimited bare label may be a formula or ordinary text. Only promote a
// whole label to math if its words are mathematical tokens or single variables.
function formulaLike(value) {
  if (
    /[$%]|\\(?:[()[\]]|(?:ensuremath|begin|end|documentclass|node|draw|input|include|addplot|newcommand|def|tikzset)\b)|:\/\/|[\r\n]\s*[\r\n]/.test(
      value,
    )
  )
    return false;
  const words =
    value
      .replace(/\\(?:text|operatorname)\*?\s*\{[^{}]*\}|\\(?:[A-Za-z@]+|.)|\/[A-Za-z][A-Za-z0-9]*/g, ' ')
      .match(/[A-Za-z][A-Za-z0-9]*/g) || [];
  return words.every((w) => w.length === 1 || isBareFontShorthand(w));
}

function analyze(s, initial, probe, root = true, includes) {
  const edits = [];
  let eligible = false;
  // maskTex blanks comments, escaped characters, inline verbatim, and literal
  // environments without moving offsets. Read replacement text from s itself.
  const masked = maskTex(s);
  const atGroup = (i, open = '{', close = '}') => group(masked, skip(masked, i), open, close);
  const endOfLine = (i) => {
    while (i < s.length && s[i] !== '\r' && s[i] !== '\n') i++;
    return i;
  };
  function skipArgs(i, count) {
    if (s[i] === '*') i++;
    for (let n = 0; n < count; n++) {
      let start = skip(masked, i);
      while (s[start] === '[') {
        const opt = atGroup(start, '[', ']');
        if (!opt) return s.length;
        start = skip(masked, opt.end);
      }
      if (s[start] === '{') i = atGroup(start)?.end ?? s.length;
      else if (s[start] === '\\') i = start + (matchAt(command, s, start)?.[0].length || 1);
      else return i;
    }
    return i;
  }
  function label(lo, hi, depth, shared = false) {
    if (!formulaLike(s.slice(lo, hi))) {
      scan(lo, hi, shared ? 'shared' : 'label', depth);
      return;
    }
    [lo, hi] = trimBounds(s, lo, hi);
    const previous = edits.length;
    scan(lo, hi, 'math', depth);
    if (edits.length === previous) return;
    // Keep paired delimiters together if only part of a label is copied.
    edits.splice(previous, 0, { start: lo, end: lo, tex: shared ? '\\ensuremath{' : '$', pair: [lo, hi] });
    edits.push({ start: hi, end: hi, tex: shared ? '}' : '$', pair: [lo, hi] });
  }
  function quotes(lo, hi, depth) {
    let opening = -1,
      braces = 0;
    for (let i = lo; i < hi; i++) {
      if (masked[i] === '\\') {
        i++;
        continue;
      }
      if (masked[i] === '{') braces++;
      else if (masked[i] === '}') braces--;
      else if (!braces && masked[i] === '"') {
        if (opening < 0) opening = i + 1;
        else {
          scan(opening, i, 'math', depth);
          opening = -1;
        }
      }
    }
    if (opening >= 0) scan(opening, hi, 'math', depth);
  }
  function axisOptions(lo, hi, depth) {
    // Only the contents of label keys are text. Expressions, styles, names,
    // numeric keys and table references have their own PGF grammars.
    let braces = 0;
    for (let i = lo; i < hi; ) {
      const c = masked[i];
      if (c === '\\') {
        i += 2;
        continue;
      }
      if (c === '{') braces++;
      else if (c === '}') braces--;
      if (!braces && (i === lo || c === ',')) {
        const start = skip(masked, i === lo ? lo : i + 1);
        const key = matchAt(axisLabel, masked, start);
        if (key) {
          const at = start + key[0].length;
          const braced = atGroup(at);
          const begin = braced ? braced.start + 1 : at;
          let end = begin;
          if (braced) end = braced.end - 1;
          else while (end < hi && masked[end] !== ',') end++;
          if (/ticklabels|legend entries/.test(key[0])) {
            let nesting = 0,
              part = begin;
            for (let j = begin; j <= end; j++) {
              if (j === end || (!nesting && masked[j] === ',')) {
                label(part, j, depth);
                part = j + 1;
              } else if (masked[j] === '\\') j++;
              else if (masked[j] === '{') nesting++;
              else if (masked[j] === '}') nesting--;
            }
          } else label(begin, end, depth);
          i = braced?.end ?? end;
          if (i === lo) i++;
          continue;
        }
      }
      i++;
    }
  }
  function nodeLabel(i, hi, depth, matrix = false) {
    // \node[above] (name) at (1,2) {...} and node[midway] {...}
    let j = skip(masked, i);
    const options = [];
    while (j < hi) {
      const c = masked[j];
      if (c === '[' || c === '(') {
        const item = atGroup(j, c, c === '[' ? ']' : ')');
        if (!item) return i;
        if (c === '[') options.push(item);
        j = skip(masked, item.end);
      } else if (c === 'a' && coordinateGroup.test(masked.slice(j, j + 4))) j = skip(masked, j + 2);
      else break;
    }
    const body = atGroup(j) || (s[j] === '{' ? { start: j, end: hi + 1 } : null);
    if (!body || j >= hi) return i;
    for (const option of options) scan(option.start + 1, option.end - 1, 'tex', depth);
    if (matrix) {
      const mathNodes = options.some((o) => /\bmatrix of math nodes\b/.test(o.inner));
      scan(body.start + 1, Math.min(body.end - 1, hi), mathNodes ? 'diagram' : 'tex', depth);
    } else label(body.start + 1, Math.min(body.end - 1, hi), depth);
    return Math.min(body.end, hi);
  }
  // Keep subscripts and balanced arguments in the same math span as their
  // operator when an author mixes ordinary text and a formula in one label.
  function expressionEnd(i, hi) {
    while (i < hi) {
      const c = s[i];
      if ('{(['.includes(c)) {
        const g = atGroup(i, c, { '{': '}', '(': ')', '[': ']' }[c]);
        if (!g || g.end > hi) break;
        i = g.end;
      } else if ((c === '_' || c === '^') && i + 1 < hi) {
        i++;
        if (s[i] === '{') continue;
        if (s[i] === '\\') i += matchAt(command, s, i)?.[0].length || 1;
        else if (s[i] === '/') {
          i++;
          while (i < hi && word.test(s[i])) i++;
        } else i++;
      } else if (c === "'") i++;
      else break;
    }
    return i;
  }
  function scan(lo, hi, mode, depth = 0, stop = '') {
    if (depth > 100) return hi;
    let boundaryStart = lo;
    for (let i = lo; i < hi; ) {
      const c = s[i];
      if (stop && c === stop[0] && s.startsWith(stop, i)) return i + stop.length;
      if (c === '%') {
        i = endOfLine(i);
        continue;
      }
      if (c === '$') {
        if (
          mode === 'picture' &&
          /\(\s*$/.test(masked.slice(Math.max(lo, i - 8), i)) &&
          /^\s*\(/.test(masked.slice(i + 1, i + 9))
        ) {
          const close = masked.indexOf('$', i + 1);
          if (close !== -1 && close < hi) {
            i = close + 1;
            continue;
          }
        }
        const delim = s[i + 1] === '$' ? '$$' : '$';
        i = scan(i + delim.length, hi, 'math', depth + 1, delim);
        continue;
      }
      if (c === '\\') {
        const m = matchAt(command, s, i);
        if (!m) {
          i++;
          continue;
        }
        const name = m[1];
        i += m[0].length;
        if (name === '\\') {
          if (s[i] === '*') i++;
          i = atGroup(i, '[', ']')?.end ?? i;
          boundaryStart = i;
          continue;
        }
        if (name === '(' || name === '[') {
          i = scan(i, hi, 'math', depth + 1, name === '(' ? '\\)' : '\\]');
          continue;
        }
        if (name === 'verb' || name === 'Verb' || name === 'lstinline') {
          if (s[i] === '*') i++;
          if (name === 'lstinline') i = atGroup(i, '[', ']')?.end ?? i;
          const end = endOfLine(i),
            delim = s[i],
            close = s.indexOf(delim, i + 1);
          i = close >= 0 && close < end ? close + 1 : end;
          continue;
        }
        if (name === 'begin' || name === 'end') {
          const env = matchAt(environment, s, i);
          if (!env) continue;
          i += env[0].length;
          if (name === 'end') {
            if (stop === '\\end{' + env[1] + '}') return i;
            continue;
          }
          const kind = env[1],
            end = '\\end{' + kind + '}';
          if (literalEnvironments.test(kind)) {
            const close = s.indexOf(end, i);
            i = close < 0 ? hi : close + end.length;
            continue;
          }
          if (
            kind === 'tikzcd' ||
            axisEnvironments.test(kind) ||
            mathEnvironments.test(kind) ||
            kind === 'tikzpicture'
          ) {
            const opt = atGroup(i, '[', ']');
            if (opt && axisEnvironments.test(kind)) axisOptions(opt.start + 1, opt.end - 1, depth + 1);
            if (opt) i = opt.end;
            if (
              kind === 'array' ||
              kind === 'subarray' ||
              kind === 'alignat' ||
              kind === 'alignat*' ||
              kind === 'alignedat'
            )
              i = skipArgs(i, 1);
            i = scan(
              i,
              hi,
              kind === 'tikzcd' ? 'diagram' : mathEnvironments.test(kind) ? 'math' : 'picture',
              depth + 1,
              end,
            );
          }
          continue;
        }
        if (declarations.has(name)) {
          i = skipArgs(i, declarations.get(name));
          continue;
        }
        if (primitiveDefinitions.test(name)) {
          if (name === 'long' || name === 'protected') continue;
          const open = masked.indexOf('{', i);
          i = open < 0 ? hi : (atGroup(open)?.end ?? hi);
          continue;
        }
        if (name === 'csname') {
          const j = masked.indexOf('\\endcsname', i);
          i = j < 0 ? hi : j + '\\endcsname'.length;
          continue;
        }
        if (name === 'href' || name === 'textcolor' || name === 'colorbox') {
          i = skipArgs(i, 1);
          continue;
        }
        if (name === 'input' || name === 'include' || name === 'subfile') {
          const start = skip(masked, i),
            arg = atGroup(start);
          let path;
          if (arg) {
            path = s.slice(start + 1, arg.end - 1).trim();
            i = arg.end;
          } else {
            i = start;
            while (i < hi && !/[\s%{}\\]/.test(s[i])) i++;
            path = s.slice(start, i);
          }
          if (includes && path && !/[{}\\%#$]/.test(path)) includes.push({ name: path, mode });
          continue;
        }
        if (opaqueArgs.has(name)) {
          i = skipArgs(i, 1);
          continue;
        }
        if (
          textCommands.test(name) ||
          mathCommands.test(name) ||
          name === 'addlegendentry' ||
          name === 'addlegendentryexpanded'
        ) {
          let count = /^(?:(?:[dt]?frac|binom)|[ou](?:ver|nder)set)$/.test(name) ? 2 : 1;
          if (s[i] === '*') i++;
          const opt = atGroup(i, '[', ']');
          if (opt) {
            if (name === 'sqrt') scan(opt.start + 1, opt.end - 1, 'math', depth + 1);
            i = opt.end;
          }
          while (count--) {
            const start = skip(masked, i);
            if (s[start] !== '{') break;
            const arg = atGroup(start) || { start, end: hi + 1 };
            if (name.startsWith('addlegendentry')) label(arg.start + 1, arg.end - 1, depth + 1);
            else scan(arg.start + 1, arg.end - 1, textCommands.test(name) ? 'tex' : 'math', depth + 1);
            i = arg.end;
          }
          continue;
        }
        if (mode === 'diagram' && /^(?:ar|arrow|[udlr]{1,2}ar)$/.test(name)) {
          const start = skip(masked, i);
          if (s[start] === '[') {
            const opt = atGroup(start, '[', ']');
            quotes(start + 1, opt ? Math.min(opt.end - 1, hi) : hi, depth + 1);
            i = opt ? Math.min(opt.end, hi) : hi;
          }
          const direction = /^(?:ar|arrow)$/.test(name) ? atGroup(i) : null;
          if (direction || /^(?:[udlr]{1,2})ar$/.test(name)) {
            i = direction?.end ?? i;
            while (i < hi) {
              const settings = atGroup(i, '[', ']');
              const arg = atGroup(settings?.end ?? i);
              if (!arg || arg.end > hi) break;
              scan(arg.start + 1, arg.end - 1, 'math', depth + 1);
              i = arg.end;
            }
          }
          continue;
        }
        if (name === 'node' || name === 'matrix') {
          i = nodeLabel(i, hi, depth + 1, name === 'matrix');
          continue;
        }
        if (name === 'tikz') {
          i = atGroup(i, '[', ']')?.end ?? i;
          const body = atGroup(i);
          if (body) {
            scan(body.start + 1, body.end - 1, 'picture', depth + 1);
            i = body.end;
          }
        }
        continue;
      }
      if (mode === 'diagram' && c === '|' && s[i + 1] === '[') {
        const opt = atGroup(i + 1, '[', ']');
        if (opt) {
          i = opt.end;
          continue;
        }
      }
      if (c === '/' || alpha.test(c)) {
        if (alpha.test(c) && (i === 0 || !word.test(s[i - 1]))) {
          const address = matchAt(url, s, i);
          if (address) {
            i += address[0].length;
            continue;
          }
        }
        const explicit = c === '/';
        const start = i + (explicit ? 1 : 0);
        let end = start;
        while (end < hi && word.test(s[end])) end++;
        // Matching the entire identifier avoids rewriting /Homography or the
        // tail of a word. Adjacent operands denote division, not an invocation.
        const name = s.slice(start, end);
        if (!explicit && name === 'node' && mode === 'picture') {
          const next = nodeLabel(end, hi, depth + 1);
          if (next !== end) {
            i = next;
            continue;
          }
        }
        const left = i > boundaryStart ? s[i - 1] : '';
        const right = s[end] || '';
        const boundary = (!left || !blockingLeft.test(left)) && (!explicit || !/[})\]'"]/.test(left));
        const path = right === '/' || (right === '.' && alpha.test(s[end + 1] || ' '));
        if (
          boundary &&
          !path &&
          mode !== 'tex' &&
          mode !== 'picture' &&
          (explicit || (mode !== 'label' && mode !== 'shared' && isBareFontShorthand(name)))
        ) {
          if (explicit && probe === i) eligible = true;
          const tex = lookupShorthand(name);
          if (tex) {
            if (mode === 'label' || mode === 'shared') {
              const last = expressionEnd(end, hi),
                pair = [i, last];
              edits.push(
                { start: i, end: i, tex: mode === 'shared' ? '\\ensuremath{' : '$', pair },
                { start: i, end, tex },
              );
              scan(end, last, 'math', depth + 1);
              edits.push({ start: last, end: last, tex: mode === 'shared' ? '}' : '$', pair });
              i = last;
              continue;
            }
            edits.push({ start: i, end, tex });
          }
        }
        i = Math.max(i + 1, end);
        continue;
      }
      i++;
    }
    return hi;
  }
  const firstCommand = initial === 'tex' && /^\s*\\([A-Za-z@]+)/.exec(s)?.[1];
  if (initial === 'shared') label(0, s.length, 0, true);
  else if (
    initial === 'label' ||
    (root && initial === 'tex' && (!firstCommand || mathCommands.test(firstCommand)) && formulaLike(s))
  )
    label(0, s.length, 0);
  else if (initial === 'tex' && /^(?:draw|path|fill|filldraw|shade|clip|node|matrix)$/.test(firstCommand))
    scan(0, s.length, 'picture');
  else scan(0, s.length, initial);
  return { edits, eligible };
}
function apply(s, mode, lo = 0, hi = s.length, root = true) {
  let out = '',
    cursor = lo;
  for (const { start, end, tex, pair } of analyze(s, mode, undefined, root).edits) {
    if (start < lo || end > hi || (pair && (pair[0] < lo || pair[1] > hi))) continue;
    out += s.slice(cursor, start) + tex;
    cursor = end;
  }
  return out + s.slice(cursor, hi);
}
export const expandMathShorthands = (s) => apply(s, 'math');
export const expandTeXShorthands = (s) => apply(s, 'tex');
export const expandLabelShorthands = (s) => apply(s, 'label');
export const expandTeXSelection = (s, start, end, mode) =>
  apply(s, mode || 'tex', start, end, mode === undefined);
export const expandTeXFragment = (s, mode = 'tex') => apply(s, mode, 0, s.length, false);
export function shorthandIncludes(s, mode = 'tex') {
  const includes = [];
  analyze(s, mode, undefined, false, includes);
  return includes;
}
export function shorthandAtCaret(s, caret, mode = 'math') {
  let p = caret;
  while (p && word.test(s[p - 1])) p--;
  if (!p || s[p - 1] !== '/') return null;
  let end = caret;
  while (end < s.length && word.test(s[end])) end++;
  return analyze(s, mode, p - 1).eligible ? { start: p - 1, end, query: s.slice(p, caret) } : null;
}
