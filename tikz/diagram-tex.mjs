import { group, maskTex as structure, patch, skip } from './plot-tex.mjs';
import { maskTex as comments } from './tex-import.mjs';

export function listDiagrams(source) {
  const t = structure(source),
    results = [];
  const pattern = /\\(begin|end)\s*\{tikzcd\}|\\[a-zA-Z@]+|\\[\s\S]|[{}]/g;
  let braces = 0,
    open;
  for (const m of t.matchAll(pattern)) {
    if (m[0] === '{') braces++;
    else if (m[0] === '}') braces = Math.max(0, braces - 1);
    else if (!braces && m[1] === 'begin' && !open) {
      const after = m.index + m[0].length,
        opt = group(t, skip(t, after), '[', ']');
      open = { start: m.index, after, opt, body: opt?.end ?? after };
    } else if (!braces && m[1] === 'end' && open) {
      results.push({ ...open, close: m.index, end: m.index + m[0].length });
      open = null;
    }
  }
  return results;
}

export function unbrace(s) {
  const g = group(comments(s), 0);
  return g?.end === s.length ? s.slice(1, -1) : s;
}

// TeX's quotes syntax protects commas, while balanced braces protect nested
// label options and math. Keep the exact separator trivia in each option.
export function options(raw) {
  const t = comments(raw),
    parts = [];
  let start = 0,
    braces = 0,
    brackets = 0,
    quote = false;
  function add(i) {
    const area = t.slice(start, i);
    const at = area.search(/\S/);
    const end = area.trimEnd().length;
    const value = at < 0 ? '' : area.slice(at, end);
    const eq = value.indexOf('=');
    parts.push({
      raw: raw.slice(start, i),
      lo: at < 0 ? 0 : at,
      hi: end,
      key: eq < 0 ? value : value.slice(0, eq).trim(),
      value: eq < 0 ? '' : unbrace(value.slice(eq + 1).trim()),
      text: value,
    });
    start = i + 1;
  }
  for (let i = 0; i < t.length; i++) {
    if (t[i] === '\\') {
      i++;
      continue;
    }
    if (t[i] === '{') braces++;
    else if (t[i] === '}') braces--;
    else if (!braces && t[i] === '"') quote = !quote;
    else if (!quote && !braces) {
      if (t[i] === '[') brackets++;
      if (t[i] === ']') brackets--;
      if (!brackets && t[i] === ',') add(i);
    }
  }
  add(t.length);
  return parts;
}

export function updateOptions(raw, replacements) {
  const parts = options(raw),
    added = [],
    result = [];
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (!replacements.has(i)) {
      if (p.raw.trim()) result.push(p.raw);
      continue;
    }
    const replacement = replacements.get(i);
    if (replacement) result.push(p.raw.slice(0, p.lo) + replacement + p.raw.slice(p.hi));
    else if (p.raw.includes('%')) {
      const kept = p.raw.slice(0, p.lo) + p.raw.slice(p.hi);
      if (kept.includes('%')) result.push(kept);
    }
  }
  for (const [key, value] of replacements) if (typeof key === 'string' && value) added.push(value);
  return [...result, ...added.map((s, i) => (result.length || i ? ' ' + s : s))].join(',');
}

export const keyValue = (parts, key) => parts.filter((p) => p.key === key).at(-1)?.value;
export function matrixParts(source, region, delimiter) {
  const rows = [];
  let cells = [],
    start = region.body;
  const t = comments(source.slice(region.body, region.close));
  const base = region.body;
  let braces = 0,
    brackets = 0,
    nested = 0;
  function cell(i) {
    cells.push(source.slice(start, base + i));
  }
  for (let i = 0; i < t.length; ) {
    const c = t[i];
    if (c === '\\') {
      const env = /^\\(begin|end)\s*\{[^{}]+\}/.exec(t.slice(i, i + 130));
      if (!braces && !brackets && env) {
        nested += env[1] === 'begin' ? 1 : -1;
        i += env[0].length;
        continue;
      }
    }
    if (!braces && !brackets && !nested) {
      if (t.startsWith(delimiter, i)) {
        cell(i);
        i += delimiter.length;
        start = base + i;
        continue;
      }
      if (t.startsWith('\\\\', i)) {
        cell(i);
        const next = i + 2 + (t[i + 2] === '*' ? 1 : 0),
          g = group(t, skip(t, next), '[', ']'),
          end = g?.end ?? next;
        rows.push({ cells, separator: source.slice(base + i, base + end) });
        cells = [];
        i = end;
        start = base + i;
        continue;
      }
    }
    if (c === '\\') {
      i += 2;
      continue;
    }
    if (c === '{') braces++;
    else if (c === '}') braces--;
    else if (!braces && c === '[') brackets++;
    else if (!braces && c === ']' && brackets) brackets--;
    i++;
  }
  cell(t.length);
  rows.push({ cells, separator: '' });
  return rows;
}

// In addition to modern quotes syntax tikz-cd implements the older
// \arrow[options]{direction}[label options]{label} and \rar shortcuts.
export function commands(raw) {
  const t = comments(raw),
    found = [];
  let depth = 0;
  for (let i = 0; i < t.length; ) {
    if (t[i] === '{') depth++;
    else if (t[i] === '}') depth--;
    else if (t[i] === '\\') {
      const m = /^\\(arrow|ar|([udlr]{1,2})ar)(?![A-Za-z@])/.exec(t.slice(i, i + 18));
      if (!m || depth) {
        i += 2;
        continue;
      }
      const after = i + m[0].length;
      const opt = group(t, skip(t, after), '[', ']');
      let end = opt?.end ?? after;
      const dir = m[2] ? null : group(t, skip(t, end));
      if (dir) end = dir.end;
      const legacy = [];
      if (dir || m[2]) {
        while (end < t.length) {
          const settings = group(t, skip(t, end), '[', ']');
          const label = group(t, skip(t, settings?.end ?? end));
          if (!label) break;
          legacy.push({
            text: raw.slice(label.start + 1, label.end - 1),
            options: settings ? raw.slice(settings.start + 1, settings.end - 1) : '',
          });
          end = label.end;
        }
      }
      if (!dir && !opt && !m[2]) {
        i = after;
        continue;
      }
      const extra = [];
      if (m[2] || dir) extra.push(m[2] ?? raw.slice(dir.start + 1, dir.end - 1));
      for (const l of legacy) extra.push('"{' + l.text + '}"' + (l.options ? '{' + l.options + '}' : ''));
      const original = opt ? raw.slice(opt.start + 1, opt.end - 1) : '';
      found.push({
        at: i,
        end,
        raw: raw.slice(i, end),
        opts: [original, ...extra].filter(Boolean).join(', '),
        modern: !dir && !m[2],
        prefix: raw.slice(i, opt ? opt.start + 1 : after),
        suffix: ']',
      });
      i = end;
      continue;
    }
    i++;
  }
  return found;
}

export function nodeInfo(raw, arrows) {
  const spans = [];
  let start = 0;
  for (const a of [...arrows, { at: raw.length, end: raw.length }]) {
    const seg = comments(raw.slice(start, a.at)),
      offset = seg.search(/\S/);
    if (offset >= 0) spans.push([start + offset, start + seg.trimEnd().length]);
    start = a.end;
  }
  const [lo = 0, hi = 0] = spans[0] || [];
  const at = comments(raw.slice(lo, hi)),
    data = raw.slice(lo, hi);
  const optionStart = /^\|\s*(?=\[)/.exec(at)?.[0].length;
  const g = optionStart != null && group(at, optionStart, '[', ']');
  const bar = g && skip(at, g.end);
  const prefix = bar && at[bar] === '|' ? skip(at, bar + 1) : 0;
  const label = data.slice(prefix);
  const parts = prefix ? options(data.slice(g.start + 1, g.end - 1)) : [];
  const inner = comments(label);
  const textcolor = /^\\textcolor\s*/.exec(inner);
  const colorGroup = textcolor && group(inner, textcolor[0].length);
  const labelGroup = colorGroup && group(inner, skip(inner, colorGroup.end));
  const wrapped = labelGroup && labelGroup.end === label.length;
  const color = wrapped
    ? label.slice(colorGroup.start + 1, colorGroup.end - 1)
    : keyValue(parts, 'text') || keyValue(parts, 'color') || 'black';
  return {
    lo,
    hi,
    raw: data,
    prefix: data.slice(0, prefix),
    g,
    parts,
    label: wrapped ? label.slice(labelGroup.start + 1, labelGroup.end - 1) : label === '{}' ? '' : label,
    wrap: wrapped ? { colorGroup, labelGroup, raw: label } : null,
    color,
    name: keyValue(parts, 'alias') || keyValue(parts, 'name'),
    present: !!spans.length,
    complex: spans.length > 1,
  };
}

export function nodeCode(node, prior) {
  if (!node) return '';
  const label = node.label || '{}',
    color = node.color || 'black',
    value = /[,=]/.test(color) ? '{' + color + '}' : color;
  if (!prior) return (color === 'black' ? '' : '|[text=' + value + ']| ') + label;
  const n = prior.info;
  if (color === n.color && node.label === n.label) return n.raw || '{}';
  let prefix = n.prefix;
  if (n.wrap) {
    const { colorGroup, labelGroup, raw } = n.wrap;
    return (
      prefix +
      patch(raw, [
        { start: colorGroup.start + 1, end: colorGroup.end - 1, value: color },
        { start: labelGroup.start + 1, end: labelGroup.end - 1, value: node.label || '' },
      ])
    );
  }
  if (color !== n.color) {
    if (n.g && prefix) {
      const edits = new Map();
      n.parts.forEach((p, i) => {
        if (['color', 'text'].includes(p.key)) edits.set(i, null);
      });
      if (color !== 'black') edits.set('color', 'text=' + value);
      const opts = updateOptions(n.raw.slice(n.g.start + 1, n.g.end - 1), edits);
      prefix = opts ? patch(prefix, [{ start: n.g.start + 1, end: n.g.end - 1, value: opts }]) : '';
    } else prefix = color === 'black' ? '' : '|[text=' + value + ']| ';
  }
  return prefix + label;
}
