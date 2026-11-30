import { group, skip, split, maskTex, optionsMap, cm } from './plot-tex.mjs';
import { compileExpression } from './plot-math.mjs';

function sourceScalar(text, parameters) {
  const raw = text.trim();
  const str = raw.startsWith('{') && group(raw, 0)?.end === raw.length ? raw.slice(1, -1).trim() : raw;
  try {
    const expr = compileExpression(str);
    if (
      expr.variables.some((k) => !Object.hasOwn(parameters, k)) ||
      !Number.isFinite(expr.evaluate(parameters, 'deg'))
    )
      return null;
    return str;
  } catch {
    return null;
  }
}
function atCoordinate(body, names, parameters) {
  let content = body.trim();
  const named = names.get(content);
  if (named) return { mode: 'mark', markId: named.id };
  if (content.startsWith('axis cs:')) content = content.slice('axis cs:'.length);
  const pair = split(content);
  if (pair.length !== 2) return null;
  const [x, y] = pair.map((str) => sourceScalar(str, parameters));
  if (x == null || y == null) return null;
  return { mode: 'xy', x, y, angleUnit: 'deg' };
}
export function axisMarkAt(source, text, start, axis) {
  const cmd = /^\\(node|coordinate|fill)(?![A-Za-z@])/.exec(text.slice(start, start + 20));
  if (!cmd) return null;
  const tag = cmd[1],
    after = start + cmd[0].length;
  let p = skip(text, after);
  const opt = group(text, p, '[', ']');
  const options = opt ? source.slice(opt.start + 1, opt.end - 1) : '',
    opts = optionsMap(options);
  if (opt) p = skip(text, opt.end);
  let name;
  if (text[p] === '(' && tag !== 'fill') {
    const id = group(text, p, '(', ')');
    if (!id || !/^[A-Za-z][A-Za-z0-9:_-]*$/.test(id.inner)) return null;
    name = id.inner;
    p = skip(text, id.end);
  }
  if (tag !== 'fill') {
    if (text.slice(p, p + 2) !== 'at') return null;
    p = skip(text, p + 2);
  }
  const coord = group(text, p, '(', ')');
  if (!coord) return null;
  p = skip(text, coord.end);
  const names = new Map(axis.marks.filter((m) => m.name).map((m) => [m.name, m]));
  const params = Object.fromEntries(axis.parameters.map((a) => [a.name, a.value]));
  const anchor = atCoordinate(coord.inner, names, params);
  if (!anchor) return null;
  let label;
  if (tag === 'node') {
    label = group(text, p);
    if (!label) return null;
    p = skip(text, label.end);
  } else if (tag === 'fill') {
    const circle = /^circle\s*(?:\(([^)]*)\)|\[radius\s*=\s*([^\]]+)\])/.exec(text.slice(p, p + 130));
    if (!circle) return null;
    p = skip(text, p + circle[0].length);
  }
  if (text[p] !== ';') return null;
  const value = { kind: tag === 'node' ? 'label' : 'point', anchor };
  if (name) value.name = name;
  if (tag === 'coordinate') value.coordinateOnly = true;
  if (label) value.text = source.slice(label.start + 1, label.end - 1);
  const color =
    opts.get('text') ||
    opts.get('color') ||
    opts.get('fill') ||
    ['teal', 'red', 'blue', 'green', 'brown', 'black', 'gray', 'purple'].find((k) => opts.has(k));
  if (typeof color === 'string') value.color = color;
  for (const [key, field] of [
    ['xshift', 'dxPt'],
    ['yshift', 'dyPt'],
  ])
    if (opts.has(key)) {
      const val = (cm(opts.get(key), NaN) * 72.27) / 2.54;
      if (Number.isFinite(val)) value[field] = val;
    }
  return { tag, after, opt, options, coord, label, start, end: p + 1, value };
}
export function nativeMark(source, axis) {
  const text = maskTex(source),
    start = skip(text, 0);
  const spec = axisMarkAt(source, text, start, axis);
  return spec && !text.slice(spec.end).trim() ? spec : null;
}
