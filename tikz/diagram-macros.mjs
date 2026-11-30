// Expand literal math shorthand locally. The original document remains the
// authority for arbitrary TeX and is compiled by pdfTeX for the final proof.
const command = /\\(?:newcommand|renewcommand|providecommand|DeclareMathOperator)(\*)?(?![A-Za-z@])/y;
const control = /\\(?:[A-Za-z@]+|[^\r\n])/y;
const blank = (text, at) => {
  while (at < text.length && /\s/.test(text[at])) at++;
  return at;
};
function group(text, at, open = '{', close = '}') {
  at = blank(text, at);
  if (text[at] !== open) return null;
  let nested = 1,
    braces = 0;
  for (let i = at + 1; i < text.length; i++) {
    if (text[i] === '\\') {
      i++;
      continue;
    }
    if (open === '[') {
      if (text[i] === '{') braces++;
      else if (text[i] === '}') braces--;
      if (braces) continue;
    }
    if (text[i] === open) nested++;
    if (text[i] === close && --nested === 0) return { value: text.slice(at + 1, i), end: i + 1 };
  }
  return null;
}
function declaration(text, at) {
  command.lastIndex = at;
  const match = command.exec(text);
  if (!match) return null;
  let i = blank(text, command.lastIndex);
  const nameGroup = group(text, i);
  let name;
  if (nameGroup) {
    name = nameGroup.value.trim();
    i = nameGroup.end;
  } else {
    control.lastIndex = i;
    name = control.exec(text)?.[0];
    i = control.lastIndex;
  }
  if (!/^\\[A-Za-z@]+$/.test(name || '')) return null;
  const count = group(text, i, '[', ']');
  if (count) {
    if (!/^[0-9]$/.test(count.value)) return null;
    i = count.end;
  }
  const optional = count && group(text, i, '[', ']');
  if (optional) i = optional.end;
  const body = group(text, i);
  if (!body || body.value.length > 4096) return null;
  const operator = match[0].includes('DeclareMathOperator');
  return {
    name,
    count: Number(count?.value || 0),
    optional: optional?.value,
    end: body.end,
    body: operator ? '\\operatorname' + (match[1] || '') + '{' + body.value + '}' : body.value,
    provide: match[0].includes('providecommand'),
  };
}
function definitions(source) {
  const text = String(source || '').replace(/\\[%\\]|%[^\r\n]*/g, (m) => (m[0] === '%' ? ' ' : m));
  const found = new Map();
  let depth = 0;
  for (let i = 0; i < text.length && found.size < 128; ) {
    if (text[i] === '{') {
      depth++;
      i++;
      continue;
    }
    if (text[i] === '}') {
      depth = Math.max(0, depth - 1);
      i++;
      continue;
    }
    if (text[i] !== '\\') {
      i++;
      continue;
    }
    if (!depth && /^\\begin\s*\{(?:document|tikzcd|tikzpicture)\}/.test(text.slice(i, i + 45))) break;
    const def = !depth && declaration(text, i);
    if (def) {
      const raw = text.slice(i, def.end);
      if (!def.provide || !found.has(def.name)) found.set(def.name, { ...def, raw });
      i = def.end;
    } else {
      control.lastIndex = i;
      const m = control.exec(text);
      i = m ? control.lastIndex : i + 1;
    }
  }
  return found;
}
export function diagramMacros(source, usedBy) {
  const all = definitions(source);
  if (typeof usedBy !== 'string') return [...all.values()].map((d) => d.raw).join('\n');
  const wanted = new Set();
  function collect(text) {
    const visible = String(text || '').replace(/\\[%\\]|%[^\r\n]*/g, (m) => (m[0] === '%' ? ' ' : m));
    for (const token of visible.matchAll(/\\[A-Za-z@]+|\\[\s\S]/g)) {
      const name = token[0],
        def = all.get(name);
      if (!def || wanted.has(name)) continue;
      wanted.add(name);
      collect(def.body);
      collect(def.optional);
    }
  }
  collect(usedBy);
  return [...all.values()]
    .filter((d) => wanted.has(d.name))
    .map((d) => d.raw)
    .join('\n');
}
let cachedSource, cachedDefs;
export function expandDiagramMath(text, preamble) {
  if (!preamble || !text.includes('\\')) return text;
  if (preamble !== cachedSource) {
    cachedDefs = definitions(preamble);
    cachedSource = preamble;
  }
  let expansions = 0;
  function expand(source, stack) {
    if (!cachedDefs.size || expansions > 180 || source.length > 16000) return source;
    let result = '',
      i = 0;
    while (i < source.length) {
      const start = source.indexOf('\\', i);
      if (start < 0) return result + source.slice(i);
      control.lastIndex = start;
      const name = control.exec(source)?.[0];
      if (!name) return result + source.slice(i);
      const end = control.lastIndex;
      result += source.slice(i, start);
      const def = cachedDefs.get(name);
      i = end;
      if (!def || stack.has(name) || expansions > 180) {
        result += name;
        continue;
      }
      let j = i;
      const args = [];
      if (def.optional !== undefined) {
        const a = group(source, j, '[', ']');
        args.push(a?.value ?? def.optional);
        if (a) j = a.end;
      }
      while (args.length < def.count) {
        j = blank(source, j);
        const a = group(source, j);
        if (a) {
          args.push(a.value);
          j = a.end;
          continue;
        }
        control.lastIndex = j;
        const token = control.exec(source)?.[0] || source[j];
        if (!token) break;
        args.push(token);
        j += token.length;
      }
      if (args.length !== def.count) {
        result += name;
        continue;
      }
      expansions++;
      const next = def.body.replace(/#([1-9])/g, (whole, n) => args[Number(n) - 1] ?? whole);
      result += expand(next, new Set([...stack, name]));
      i = j;
      if (result.length > 16000) return result.slice(0, 16000);
    }
    return result;
  }
  return expand(text, new Set());
}
