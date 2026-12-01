// Source offsets refer to the original UTF-16 string, including comments.
export function maskTex(source) {
  return source.replace(
    /\\begin\{(verbatim\*?|lstlisting|minted|comment)\}[\s\S]*?\\end\{\1\}|\\verb\*?([^\sA-Za-z])([^\r\n]*?)\2|\\[%\\{}]|%[^\r\n]*/g,
    (s) => (/^\\[%\\{}]$/.test(s) ? ' '.repeat(s.length) : s.replace(/[^\r\n]/g, ' ')),
  );
}
export const skip = (text, start) => {
  while (start < text.length && /\s/.test(text[start])) start++;
  return start;
};
export function group(text, start, open = '{', close = '}') {
  if (text[start] !== open) return null;
  let depth = 0,
    braces = 0;
  for (let i = start; i < text.length; i++) {
    if (text[i] === '\\') {
      i++;
      continue;
    }
    if (open !== '{') {
      if (text[i] === '{') braces++;
      if (text[i] === '}') braces--;
      if (braces) continue;
    }
    if (text[i] === open) depth++;
    if (text[i] === close && --depth === 0) return { start, end: i + 1, inner: text.slice(start + 1, i) };
  }
  return null;
}
export function split(source, char = ',') {
  const masked = maskTex(source),
    chunks = [];
  let start = 0,
    depth = 0;
  for (let i = 0; i < source.length; i++) {
    const c = masked[i];
    if (c === '\\') {
      i++;
      continue;
    }
    if (depth === 0 && c === char) {
      chunks.push(source.slice(start, i));
      start = i + 1;
    }
    if ('{[('.includes(c)) depth++;
    if ('}])'.includes(c)) depth = Math.max(depth - 1, 0);
  }
  chunks.push(source.slice(start));
  return chunks;
}
const keyOf = (s) => maskTex(s).trim().split('=')[0].trim();
export function optionsMap(source) {
  const opts = new Map();
  for (const item of split(source)) {
    const text = maskTex(item).trim(),
      eq = text.indexOf('=');
    if (text) opts.set(keyOf(item), eq < 0 ? true : text.slice(eq + 1).trim());
  }
  return opts;
}
export function editOptions(source, changes) {
  if (!changes.size) return source;
  const items = split(source);
  for (const [key, value] of changes) {
    const indices = items.map((s, i) => (keyOf(s) === key ? i : -1)).filter((i) => i >= 0);
    const item = value == null ? null : value === true ? key : key + '=' + value;
    if (item === null) {
      for (const i of indices.reverse()) items.splice(i, 1);
    } else if (!indices.length) items.push((items.some((x) => x.trim()) ? ' ' : '') + item);
    else {
      const i = indices.at(-1),
        raw = items[i],
        masked = maskTex(raw);
      const start = masked.search(/\S/),
        end = masked.trimEnd().length;
      items[i] = raw.slice(0, start) + item + raw.slice(end);
    }
  }
  return items.filter((s) => s.trim()).join(',');
}
export function patch(source, edits) {
  const ascending = edits.sort((a, b) => a.start - b.start || a.end - b.end);
  let pos = 0,
    result = '';
  for (const edit of ascending) {
    if (edit.start < pos) throw new Error('The plot source changed during editing.');
    result += source.slice(pos, edit.start) + edit.value;
    pos = edit.end;
  }
  return result + source.slice(pos);
}
export function axesIn(source) {
  const text = maskTex(source),
    stack = [],
    found = [];
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '{') {
      depth++;
      continue;
    }
    if (text[i] === '}') {
      depth = Math.max(0, depth - 1);
      continue;
    }
    if (text[i] !== '\\') continue;
    const m = /^\\(begin|end)\s*\{(axis|semilogxaxis|semilogyaxis|loglogaxis)\}/.exec(text.slice(i, i + 80));
    if (!m || depth) continue;
    const after = i + m[0].length;
    if (m[1] === 'begin') {
      const opt = group(text, skip(text, after), '[', ']');
      stack.push({ start: i, after, type: m[2], opt, body: opt?.end ?? after });
      i = (opt?.end ?? after) - 1;
    } else {
      const axis = stack.pop();
      if (axis && axis.type === m[2] && !stack.length) found.push({ ...axis, close: i, end: after });
      i = after - 1;
    }
  }
  return found;
}
export function axisIs3D(source, axis) {
  const body = source.slice(axis.body, axis.close);
  return body.includes('\\addplot3') && /\\addplot3\+?(?![A-Za-z@0-9])/.test(maskTex(body));
}
export function seriesAt(source, text, start) {
  const match = /^\\addplot(\+?)(?![a-zA-Z@0-9])/.exec(text.slice(start, start + 15));
  if (!match) return null;
  const after = start + match[0].length;
  const opt = group(text, skip(text, after), '[', ']');
  let i = skip(text, opt?.end ?? after),
    depth = 0;
  const payload = i;
  for (; i < text.length; i++) {
    if (text[i] === '\\') {
      i++;
      continue;
    }
    if (text[i] === '{') depth++;
    if (text[i] === '}') depth--;
    if (!depth && text[i] === ';') break;
  }
  if (i >= text.length) return null;
  const end = i + 1,
    next = skip(text, end);
  const legendCmd = /^\\addlegendentry(?![a-zA-Z@])\s*/.exec(text.slice(next));
  const legend = legendCmd && group(text, next + legendCmd[0].length);
  return {
    start,
    after,
    opt,
    options: opt ? source.slice(opt.start + 1, opt.end - 1) : '',
    payload,
    payloadEnd: i,
    end,
    legend,
    legendStart: next,
    totalEnd: legend?.end ?? end,
  };
}
export function hash(text) {
  let n = 2166136261;
  for (let i = 0; i < text.length; i++) n = Math.imul(n ^ text.charCodeAt(i), 16777619);
  return (n >>> 0).toString(36);
}
export function numeric(value, fallback) {
  if (value === true || value === false || value == null || value === '') return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}
export function cm(value, fallback) {
  const m = /^([-+]?(?:\d+\.?\d*|\.\d+))(cm|mm|pt|bp|in)$/.exec(String(value || ''));
  return m ? Number(m[1]) * { cm: 1, mm: 0.1, pt: 2.54 / 72.27, bp: 2.54 / 72, in: 2.54 }[m[2]] : fallback;
}
export const fmt = (value) => String(Number(Number(value).toPrecision(10)));

export function plotEnvironmentKind(text) {
  let depth = 0,
    series = false;
  for (const m of text.matchAll(
    /\\(?:begin|end)\s*\{(?:axis|semilog[xy]axis|loglogaxis|polaraxis|groupplot)\}|\\addplot\+?(?![A-Za-z@0-9])|\\[A-Za-z@]+|\\[\s\S]|[{}]/g,
  )) {
    if (m[0] === '{') depth++;
    else if (m[0] === '}') depth = Math.max(0, depth - 1);
    else if (!depth && /^\\(?:begin|end)\s*\{/.test(m[0])) return 'axis';
    else if (!depth && /^\\addplot\+?$/.test(m[0]) && !/[0-9]/.test(text[m.index + m[0].length] || ''))
      series = true;
  }
  return series ? 'series' : null;
}
export function containsPlotSeries(source) {
  return plotEnvironmentKind(maskTex(String(source || ''))) === 'series';
}
