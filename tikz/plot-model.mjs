import {
  axesIn,
  maskTex,
  group,
  skip,
  seriesAt,
  split,
  optionsMap,
  editOptions,
  patch,
  numeric,
  cm,
  fmt,
  hash,
} from './plot-tex.mjs';
import * as math from './plot-math.mjs';
import { readDelimited } from './plot-table.mjs';
import { tikzPictures, withPlotPackage } from './tex-import.mjs';
import { axisMarkAt, nativeMark } from './plot-axis-marks.mjs';
import { markGeometry, regionGeometry, parameterValues, scalar } from './plot-tools.mjs';
export { markGeometry, regionGeometry, resolvePlotAnchor, parameterValues } from './plot-tools.mjs';

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const uid = () =>
  globalThis.crypto?.randomUUID?.() ||
  'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
const defaults = {
  xmin: -5,
  xmax: 5,
  ymin: -5,
  ymax: 5,
  width: 8,
  height: 6,
  xlabel: '',
  ylabel: '',
  xmode: 'linear',
  ymode: 'linear',
  equal: false,
  grid: 'none',
  axisLines: 'middle',
  xtick: '',
  ytick: '',
  xticklabels: '',
  yticklabels: '',
  xCm: 0,
  yCm: 0,
};
export function newAxis(overrides = {}) {
  return {
    id: uid(),
    curves: [],
    marks: [],
    regions: [],
    parameters: [],
    opaque: [],
    ...overrides,
    config: { ...defaults, ...overrides.config },
  };
}
export function effectiveConfig(model, axis) {
  const c = { ...axis.config };
  for (const dim of ['x', 'y']) {
    const key = dim === 'x' ? 'shareX' : 'shareY',
      seen = new Set([axis.id]);
    let current = axis,
      parent;
    while ((parent = model.axes.find((other) => other.id === current.config[key])) && !seen.has(parent.id)) {
      current = parent;
      seen.add(parent.id);
      for (const k of [dim + 'min', dim + 'max', dim + 'mode', dim + 'tick', dim + 'ticklabels'])
        c[k] = parent.config[k];
    }
  }
  return c;
}
const unwrap = (s) =>
  typeof s === 'string' && s[0] === '{' && group(s, 0)?.end === s.length ? s.slice(1, -1) : s;
const colors = [
  'black',
  'blue',
  'teal',
  'red',
  'purple',
  'orange',
  'green',
  'gray',
  'brown',
  'cyan',
  'magenta',
  'olive',
  'violet',
  'pink',
  'yellow',
];
const numPattern = '[-+]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][-+]?\\d+)?';
function parseData(s) {
  const pair = '\\(\\s*(' + numPattern + ')\\s*,\\s*(' + numPattern + ')\\s*\\)';
  const re = new RegExp(pair + '(?:\\s*\\+-\\s*' + pair + ')?', 'gy'),
    points = [];
  let i = skip(s, 0);
  while (i < s.length) {
    re.lastIndex = i;
    const m = re.exec(s);
    if (!m) return null;
    const p = { x: Number(m[1]), y: Number(m[2]) };
    if (m[3]) {
      p.errorX = Number(m[3]);
      p.errorY = Number(m[4]);
    }
    points.push(p);
    i = skip(s, re.lastIndex);
  }
  return points;
}
function decodeTable(payload, assets) {
  let i = skip(payload, 5);
  const spec = group(payload, i, '[', ']');
  if (spec) i = skip(payload, spec.end);
  const table = group(payload, i);
  if (!table || payload.slice(table.end).trim()) return null;
  const opts = optionsMap(spec?.inner || ''),
    path = table.inner.trim();
  if (
    [...opts.keys()].some((k) =>
      /(?: expr|\.code|create on use|input path|read completely|ignore chars)/.test(k),
    )
  )
    return null;
  let input = table.inner;
  const attached = Object.hasOwn(assets, path);
  if (attached) {
    const data = assets[path];
    if (typeof data !== 'string' && (!(data instanceof Uint8Array) || data.length > 3 * 1024 * 1024))
      return null;
    input = typeof data === 'string' ? data : new TextDecoder().decode(data);
  }
  if (!attached && !/[\r\n]|\\\\/.test(input)) return null;
  if (/row\s+sep\s*=\s*\{?\\\\/.test(spec?.inner || '')) input = input.replace(/\\\\/g, '\n');
  input = input
    .trim()
    .split(/\r?\n/)
    .filter((l) => l.trim() && !/^\s*[#%]/.test(l))
    .join('\n');
  // Native PGFPlots defaults to whitespace-separated fields. Preserve the
  // original table options and filename when only the surrounding style changes.
  if (!opts.has('col sep') || opts.get('col sep') === 'space')
    input = input
      .split('\n')
      .map((l) => l.trim().split(/\s+/).join('\t'))
      .join('\n');
  let tableData;
  try {
    tableData = readDelimited(input);
  } catch {
    return null;
  }
  const { names, rows } = tableData;
  const cols = {};
  for (const [key, fallback] of [
    ['x', 0],
    ['y', 1],
    ['x error', null],
    ['y error', null],
  ]) {
    const name = opts.get(key);
    const col = name != null ? names.indexOf(unwrap(name)) : numeric(opts.get(key + ' index'), fallback);
    if (col != null && (col < 0 || !Number.isInteger(col) || col >= names.length)) return null;
    cols[key] = col;
  }
  const points = [];
  for (const row of rows) {
    const p = {};
    for (const [key, attr] of [
      ['x', 'x'],
      ['y', 'y'],
      ['x error', 'errorX'],
      ['y error', 'errorY'],
    ]) {
      if (cols[key] == null) continue;
      const v = numeric(row[cols[key]], NaN);
      if (!Number.isFinite(v)) return null;
      p[attr] = v;
    }
    points.push(p);
  }
  return { points, ...(attached ? { dataFile: path } : {}) };
}
function nativeCurve(raw, spec, id, assets, axisOptions) {
  const options = optionsMap(spec.options),
    opt = (key) => unwrap(options.get(key)),
    inherited = (key) => opt(key) ?? unwrap(axisOptions.get(key));
  const from = spec.payload,
    to = spec.payloadEnd;
  const inner = maskTex(raw.slice(from, to)).trim(),
    legend = spec.legend ? raw.slice(spec.legend.start + 1, spec.legend.end - 1) : '';
  const c = {
    id,
    kind: '',
    color: String(opt('color') || opt('draw') || colors.find((v) => options.has(v)) || 'blue'),
    label: legend,
    angleUnit: inherited('trig format plots') === 'rad' ? 'rad' : 'deg',
  };
  if (options.has('dashed') || options.has('densely dashed')) c.dashed = true;
  const domain = split(String(inherited('domain') || '-5:5'), ':').map((v) => unwrap(v.trim()));
  if (domain.length === 2 && domain.every((v) => Number.isFinite(scalar(v)))) {
    c.domain = domain.map((v) => numeric(v, v));
  } else if (inner.startsWith('coordinates') || inner.startsWith('table')) c.domain = [-5, 5];
  else return null;
  const sampleCount = numeric(inherited('samples'), null);
  if (sampleCount) c.samples = sampleCount;
  const variable = String(inherited('variable') || 'x').replace(/^\\/, '');
  if (!/^[a-zA-Z]+$/.test(variable)) return null;
  const expr = (s, parameter) =>
    s
      .replace(/\\([a-zA-Z]+)/g, (all, name) => (name === variable ? name : all))
      .replace(new RegExp('\\b' + variable + '\\b', 'g'), parameter);
  if (inner[0] === '{' && group(inner, 0)?.end === inner.length) {
    c.kind = 'function';
    c.expression = expr(inner.slice(1, -1), 'x');
  } else if (inner[0] === '(' && group(inner, 0, '(', ')')?.end === inner.length) {
    const pair = split(inner.slice(1, -1));
    if (pair.length !== 2) return null;
    c.kind = 'parametric';
    c.xExpression = expr(unwrap(pair[0].trim()), 't');
    c.yExpression = expr(unwrap(pair[1].trim()), 't');
  } else if (/^coordinates\s*\{|^table\b/.test(inner)) {
    let result;
    if (inner.startsWith('table')) result = decodeTable(raw.slice(from, to).trim(), assets);
    else {
      const data = group(inner, inner.indexOf('{'));
      if (!data || data.end !== inner.length) return null;
      const points = parseData(data.inner);
      if (points) result = { points };
    }
    if (!result) return null;
    c.kind = 'data';
    Object.assign(c, result);
    c.style = options.has('only marks') ? 'points' : options.has('smooth') ? 'smooth' : 'line';
    if (options.has('const plot')) c.interpolation = 'step';
    if (options.has('smooth')) c.interpolation = 'smooth';
  } else return null;
  if (c.kind !== 'data') {
    try {
      math.curveExpressions(c);
    } catch {
      return null;
    }
  }
  return c;
}
function readConfig(source, r) {
  const o = optionsMap(r.opt ? source.slice(r.opt.start + 1, r.opt.end - 1) : ''),
    c = { ...defaults };
  for (const key of ['xmin', 'xmax', 'ymin', 'ymax']) c[key] = numeric(unwrap(o.get(key)), c[key]);
  for (const key of ['xlabel', 'ylabel', 'xtick', 'ytick', 'xticklabels', 'yticklabels'])
    if (o.has(key)) c[key] = unwrap(o.get(key));
  for (const key of ['width', 'height']) c[key] = cm(unwrap(o.get(key)), c[key]);
  for (const axis of ['x', 'y']) {
    const log = o.get(axis + 'mode');
    c[axis + 'mode'] =
      log === 'log' || (!log && ['loglogaxis', 'semilog' + axis + 'axis'].includes(r.type))
        ? 'log'
        : 'linear';
    if (c[axis + 'mode'] === 'log' && !o.has(axis + 'min')) c[axis + 'min'] = 0.1;
  }
  c.equal = ['axis equal image', 'axis equal'].some((k) => o.has(k) && o.get(k) !== 'false');
  c.grid = String(o.get('grid') || 'none');
  c.axisLines = String(o.get('axis lines') || o.get('axis lines*') || 'box');
  const at = /^\(\s*([^,]+),\s*([^)]+)\)$/.exec(unwrap(o.get('at')) || '');
  if (at) {
    c.xCm = cm(at[1].trim(), 0);
    c.yCm = cm(at[2].trim(), 0);
  }
  return c;
}
function inferBounds(axis, options) {
  const limits = { x: [Infinity, -Infinity], y: [Infinity, -Infinity] };
  function add(p) {
    if (!p) return;
    for (const d of ['x', 'y']) {
      const v = p[d],
        e = Number(p[d === 'x' ? 'errorX' : 'errorY']) || 0;
      if (!Number.isFinite(v) || (axis.config[d + 'mode'] === 'log' && v <= 0)) continue;
      limits[d][0] = Math.min(limits[d][0], axis.config[d + 'mode'] === 'log' && v - e <= 0 ? v : v - e);
      limits[d][1] = Math.max(limits[d][1], v + e);
    }
  }
  if (['xmin', 'xmax', 'ymin', 'ymax'].every((k) => options.has(k))) return;
  for (const c of axis.curves) {
    if (c.kind === 'data') {
      c.points.forEach(add);
      continue;
    }
    if (c.kind === 'implicit') continue;
    try {
      const params = parameterValues(axis),
        [lo, hi] = c.domain.map((v) => scalar(v, params));
      for (let i = 0; i <= 64; i++)
        add(math.curvePoint(c, lo + ((hi - lo) * i) / 64, { parameters: params, angleUnit: c.angleUnit }));
    } catch {}
  }
  for (const d of ['x', 'y']) {
    let [lo, hi] = limits[d];
    if (!Number.isFinite(lo + hi)) continue;
    if (hi === lo) {
      const pad = Math.abs(lo) * 0.1 || 1;
      lo -= pad;
      hi += pad;
    }
    if (axis.config[d + 'mode'] === 'log' && lo <= 0) lo = hi / 10;
    if (!options.has(d + 'min') && (!options.has(d + 'max') || lo < axis.config[d + 'max']))
      axis.config[d + 'min'] = lo;
    if (!options.has(d + 'max') && hi > axis.config[d + 'min']) axis.config[d + 'max'] = hi;
  }
}
// Metadata describes constructions that native TikZ represents by their result.
// The checksum binds that description to its own emitted TeX. A hand edit in
// Source invalidates only that record and the native commands take precedence.
const blockRE = /^[ \t]*% !tikz-studio (axis|curve|mark|region) ([a-z0-9]+) (\{[^\r\n]*\})\r?\n/gm;
function supportedRecord(kind, value) {
  if (kind === 'axis') return true;
  if (kind === 'region') return ['under', 'between', 'inequality', 'enclosed'].includes(value.kind);
  if (kind === 'mark')
    return [
      'point',
      'label',
      'tangent',
      'normal',
      'projection-x',
      'projection-y',
      'slope',
      'distance',
      'angle',
    ].includes(value.kind);
  if (!['function', 'sideways', 'parametric', 'polar', 'implicit', 'data'].includes(value.kind)) return false;
  if (value.kind === 'data')
    return (
      typeof value.dataFile === 'string' ||
      (Array.isArray(value.points) &&
        value.points.every((p) => Number.isFinite(p?.x) && Number.isFinite(p?.y)))
    );
  return value.kind === 'parametric'
    ? typeof value.xExpression === 'string' && typeof value.yExpression === 'string'
    : typeof value.expression === 'string';
}
function readBlocks(body) {
  const records = [],
    re = new RegExp(blockRE.source, blockRE.flags);
  let m;
  while ((m = re.exec(body))) {
    const start = re.lastIndex,
      endRE = /^[ \t]*% !tikz-studio end[ \t]*(?=\r?$)/gm;
    endRE.lastIndex = start;
    const end = endRE.exec(body);
    if (!end) break;
    const content = body.slice(start, end.index).replace(/\r?\n$/, '');
    try {
      const value = JSON.parse(m[3]);
      if (!value || typeof value.id !== 'string') continue;
      records.push({
        kind: m[1],
        start: m.index,
        end: endRE.lastIndex,
        content,
        value,
        valid: supportedRecord(m[1], value) && hash(content.replace(/\r\n/g, '\n')) === m[2],
      });
      re.lastIndex = endRE.lastIndex;
    } catch {}
  }
  return records;
}
function pack(kind, value, content) {
  if (kind === 'curve' && value.dataFile && /^\\addplot(?:\+)?[\s\S]*?\btable[\s[{]/.test(content)) {
    value = { ...value };
    delete value.points; // The attached file remains the source of these values.
  }
  return (
    '% !tikz-studio ' +
    kind +
    ' ' +
    hash(content.replace(/\r\n/g, '\n')) +
    ' ' +
    JSON.stringify(value) +
    '\n' +
    content +
    '\n% !tikz-studio end'
  );
}
const safeParameters = (value) =>
  (Array.isArray(value) ? value : []).filter(
    (p) => p && typeof p.name === 'string' && Number.isFinite(p.value),
  );
function nativeParameters(block) {
  const text = maskTex(block.content),
    params = [];
  for (const p of safeParameters(block.value.parameters)) {
    const cmd = '\\pgfmathsetmacro{' + macro(p.name) + '}',
      at = text.indexOf(cmd);
    if (at < 0) continue;
    const bracket = group(text, skip(text, at + cmd.length));
    const val = scalar(bracket?.inner);
    if (Number.isFinite(val))
      params.push({ ...p, value: val, min: Math.min(p.min, val), max: Math.max(p.max, val) });
  }
  return params;
}
function scannedAxis(source, r, index, assets) {
  const body = source.slice(r.body, r.close),
    text = maskTex(body),
    axisOptions = optionsMap(r.opt ? source.slice(r.opt.start + 1, r.opt.end - 1) : ''),
    blocks = readBlocks(body),
    blockStarts = new Map(blocks.map((m) => [m.start, m]));
  const axis = newAxis({ id: 'axis-' + (index + 1), config: readConfig(source, r) }),
    records = [],
    occurrences = new Map();
  let header,
    env = 0,
    depth = 0,
    unclaimed = 0;
  function addOpaque(start, end) {
    if (maskTex(body.slice(start, end)).trim())
      axis.opaque.push({ start: r.body + start, end: r.body + end, raw: body.slice(start, end) });
  }
  function recordNative(start, end, content, forcedId) {
    const code = maskTex(content),
      at = skip(code, 0),
      spec = seriesAt(content, code, at);
    if (!spec || code.slice(spec.totalEnd).trim()) return false;
    const key = hash(content),
      n = occurrences.get(key) || 0;
    occurrences.set(key, n + 1);
    const id = forcedId || axis.id + '-s' + key + (n ? '-' + n : '');
    const value = nativeCurve(content, spec, id, assets, axisOptions);
    if (!value) return false;
    records.push({ kind: 'curve', start, end, content, value, native: true });
    axis.curves.push(value);
    return true;
  }
  function recordMark(start, end, content, spec, forcedId) {
    if (!spec) return false;
    const k = 'mark' + hash(content),
      n = occurrences.get(k) || 0;
    occurrences.set(k, n + 1);
    const value = { ...spec.value, id: forcedId || axis.id + '-' + k + (n ? '-' + n : '') };
    records.push({ kind: 'mark', start, end, content, value });
    axis.marks.push(value);
    return true;
  }
  for (let i = 0; i < body.length; ) {
    const block = blockStarts.get(i);
    if (block && !depth && !env) {
      addOpaque(unclaimed, i);
      if (block.kind === 'axis' && !header) {
        header = block;
        axis.id = block.value.id;
        if (typeof block.value.name === 'string') axis.name = block.value.name;
        axis.parameters = block.valid ? safeParameters(block.value.parameters) : nativeParameters(block);
        for (const k of ['shareX', 'shareY', 'insetOf'])
          if (typeof block.value.links?.[k] === 'string') axis.config[k] = block.value.links[k];
        if (!block.valid) addOpaque(i, block.end);
      } else if (block.valid && ['curve', 'mark', 'region'].includes(block.kind)) {
        const items =
          block.kind === 'curve' ? axis.curves : block.kind === 'mark' ? axis.marks : axis.regions;
        if (
          block.kind === 'curve' &&
          block.value.dataFile &&
          /^\\addplot(?:\+)?[\s\S]*?\btable[\s[{]/.test(block.content)
        ) {
          if (!recordNative(i, block.end, block.content, block.value.id)) addOpaque(i, block.end);
        } else {
          records.push(block);
          items.push(block.value);
        }
      } else if (
        block.kind === 'mark' &&
        recordMark(i, block.end, block.content, nativeMark(block.content, axis), block.value.id)
      ) {
        // Direct source changes become the mark's new coordinates and label.
      } else if (block.kind !== 'curve' || !recordNative(i, block.end, block.content, block.value.id))
        addOpaque(i, block.end);
      i = block.end;
      unclaimed = i;
      continue;
    }
    if (text[i] === '\\') {
      const e = /^\\(begin|end)\s*\{[^{}]*\}/.exec(text.slice(i, i + 90));
      if (e) {
        env = Math.max(0, env + (e[1] === 'begin' ? 1 : -1));
        i += e[0].length;
        continue;
      }
      if (!env && !depth && text.startsWith('\\addplot', i)) {
        const spec = seriesAt(body, text, i);
        if (spec) {
          addOpaque(unclaimed, i);
          const raw = body.slice(i, spec.totalEnd);
          if (!recordNative(i, spec.totalEnd, raw)) addOpaque(i, spec.totalEnd);
          i = spec.totalEnd;
          unclaimed = i;
          continue;
        }
      }
      if (!env && !depth) {
        const mark = axisMarkAt(body, text, i, axis);
        if (mark) {
          addOpaque(unclaimed, i);
          recordMark(i, mark.end, body.slice(i, mark.end), mark);
          i = mark.end;
          unclaimed = i;
          continue;
        }
      }
      i += 2;
      continue;
    }
    if (text[i] === '{') depth++;
    else if (text[i] === '}') depth = Math.max(0, depth - 1);
    i++;
  }
  addOpaque(unclaimed, body.length);
  inferBounds(axis, axisOptions);
  return { r, body, axis, records, header };
}
function scan(source, assets) {
  return axesIn(source).map((r, i) => scannedAxis(source, r, i, assets || {}));
}
export function readPlot(source, assets = {}) {
  return { axes: scan(String(source || ''), assets).map((v) => v.axis) };
}

function color(value, fallback = 'teal') {
  const s = String(value || fallback),
    hex = /^#([a-f\d]{6})$/i.exec(s);
  if (hex) {
    const [r, g, b] = hex[1].match(/../g).map((v) => parseInt(v, 16));
    return '{rgb,255:red,' + r + ';green,' + g + ';blue,' + b + '}';
  }
  return s;
}
function macro(name) {
  return (
    '\\studioParam' +
    Array.from(String(name), (c) =>
      String.fromCharCode(97 + (Math.floor(c.charCodeAt(0) / 26) % 26), 97 + (c.charCodeAt(0) % 26)),
    ).join('')
  );
}
function vars(axis) {
  return Object.fromEntries((axis.parameters || []).map((p) => [p.name, macro(p.name)]));
}
function exact(value, axis, angleUnit = 'rad') {
  if (typeof value === 'number') return fmt(value);
  return math.compileExpression(String(value)).pgf({ angleUnit, variables: vars(axis) });
}
function parameterCode(axis, oldHeader) {
  const definition = (p) => '\\pgfmathsetmacro{' + macro(p.name) + '}{' + fmt(Number(p.value)) + '}';
  if (!oldHeader || oldHeader.valid) return axis.parameters.map(definition).join('\n');
  // Keep hand-authored TeX and comments in a modified parameter record.
  const body = oldHeader.content,
    text = maskTex(body),
    wanted = new Map(axis.parameters.map((p) => [p.name, p])),
    edits = [];
  for (const p of safeParameters(oldHeader.value.parameters)) {
    const cmd = '\\pgfmathsetmacro{' + macro(p.name) + '}',
      pos = text.indexOf(cmd);
    if (pos < 0) continue;
    const arg = group(text, skip(text, pos + cmd.length));
    if (!arg) continue;
    const next = wanted.get(p.name);
    wanted.delete(p.name);
    if (!next) edits.push({ start: pos, end: arg.end, value: '' });
    else if (scalar(arg.inner) !== next.value)
      edits.push({ start: arg.start + 1, end: arg.end - 1, value: fmt(next.value) });
  }
  return [patch(body, edits), ...[...wanted.values()].map(definition)].filter(Boolean).join('\n');
}
function headerBlock(axis, oldHeader) {
  const links = {};
  for (const k of ['shareX', 'shareY', 'insetOf']) if (axis.config[k]) links[k] = axis.config[k];
  return pack(
    'axis',
    { id: axis.id, name: axis.name, parameters: axis.parameters, links },
    parameterCode(axis, oldHeader),
  );
}
function configChanges(prev, next, all = false) {
  const map = new Map(),
    changed = (k) => all || prev[k] !== next[k];
  for (const k of ['xmin', 'xmax', 'ymin', 'ymax']) if (changed(k)) map.set(k, fmt(next[k]));
  for (const k of ['width', 'height']) if (changed(k)) map.set(k, fmt(next[k]) + 'cm');
  for (const k of ['xlabel', 'ylabel', 'xtick', 'ytick', 'xticklabels', 'yticklabels'])
    if (changed(k)) map.set(k, next[k] ? '{' + next[k] + '}' : null);
  for (const k of ['xmode', 'ymode'])
    if (changed(k)) map.set(k, next[k] === 'log' ? 'log' : all ? null : 'normal');
  if (changed('equal')) {
    map.set('axis equal', null);
    map.set('axis equal image', next.equal ? true : null);
  }
  if (changed('grid')) map.set('grid', next.grid && next.grid !== 'none' ? next.grid : 'none');
  if (changed('xCm') || changed('yCm')) {
    map.set('at', '{(' + fmt(next.xCm || 0) + 'cm,' + fmt(next.yCm || 0) + 'cm)}');
    map.set('anchor', 'south west');
  }
  if (changed('axisLines')) {
    map.set('axis lines*', null);
    map.set('axis lines', next.axisLines || 'middle');
  }
  if (all) map.set('scale only axis', true);
  return map;
}
function coords(points) {
  return points.map((p) => '(' + fmt(p.x) + ',' + fmt(p.y) + ')').join(' ');
}
function curveBody(axis, c, original, previous) {
  let oldSpec,
    options = '',
    command = '\\addplot';
  if (original) {
    const code = maskTex(original),
      pos = skip(code, 0);
    oldSpec = seriesAt(original, code, pos);
    if (oldSpec) {
      options = oldSpec.options;
      command = original.slice(pos, oldSpec.after);
    }
  }
  const edits = new Map(),
    opts = optionsMap(options),
    changed = (k) => !previous || !same(c[k], previous[k]);
  if (changed('dashed') && (original || c.dashed)) {
    edits.set('densely dashed', null);
    edits.set('dashed', c.dashed ? true : null);
  }
  if (!original || changed('color')) {
    for (const key of opts.keys()) if (colors.includes(key) || key === 'draw') edits.set(key, null);
    edits.set('color', color(c.color));
  }
  if (c.kind !== 'data') {
    if (!oldSpec || changed('domain'))
      edits.set(
        'domain',
        (c.domain || [axis.config.xmin, axis.config.xmax]).map((v) => exact(v, axis)).join(':'),
      );
    if (!oldSpec || changed('samples'))
      edits.set('samples', String(Math.max(2, Math.min(2001, Math.floor(c.samples || 151)))));
  }
  let payload, bodies;
  const ps = parameterValues(axis),
    angleUnit = c.angleUnit || 'rad';
  if (c.kind === 'function') {
    if (!oldSpec || changed('expression') || changed('kind') || changed('angleUnit')) {
      const xvar = String(unwrap(opts.get('variable')) || 'x');
      edits.set('trig format plots', 'deg');
      edits.set('variable', xvar.startsWith('\\') ? xvar : '\\' + xvar);
      payload =
        '{' + math.curveExpressions(c).y.pgf({ angleUnit, variables: { ...vars(axis), t: xvar } }) + '}';
    }
  } else if (['parametric', 'sideways', 'polar'].includes(c.kind)) {
    if (
      !oldSpec ||
      !['parametric', 'sideways', 'polar'].includes(previous?.kind) ||
      changed('xExpression') ||
      changed('yExpression') ||
      changed('expression') ||
      changed('angleUnit') ||
      changed('kind')
    ) {
      const expressions = math.curveExpressions(c),
        variables = { ...vars(axis), t: '\\t' };
      edits.set('trig format plots', 'deg');
      edits.set('variable', '\\t');
      payload =
        '({' +
        expressions.x.pgf({ angleUnit, variables }) +
        '},{' +
        expressions.y.pgf({ angleUnit, variables }) +
        '})';
    }
  } else if (c.kind === 'data') {
    if (!oldSpec || changed('kind') || changed('style') || changed('interpolation')) {
      for (const k of ['only marks', 'smooth', 'const plot']) edits.set(k, null);
      if (c.style === 'points') edits.set('only marks', true);
      if (c.interpolation === 'step') edits.set('const plot', true);
    }
    if (!oldSpec || changed('points') || changed('kind') || changed('interpolation') || changed('style')) {
      const errors = c.points?.some((p) => p.errorX || p.errorY);
      if (errors) {
        edits.set('error bars/.cd', true);
        edits.set('x dir', 'both');
        edits.set('x explicit', true);
        edits.set('y dir', 'both');
        edits.set('y explicit', true);
        edits.set('/pgfplots/.cd', true);
      }
      if (!errors && (c.style === 'smooth' || ['smooth', 'spline'].includes(c.interpolation))) {
        const sampled = math.sampleCurve(c, axis.config, { parameters: ps });
        bodies = sampled.branches.map((b) => 'coordinates {' + coords(b) + '}');
      } else
        payload =
          'coordinates {' +
          (c.points || [])
            .map(
              (p) =>
                '(' +
                fmt(p.x) +
                ',' +
                fmt(p.y) +
                ')' +
                (errors ? ' +- (' + fmt(p.errorX || 0) + ',' + fmt(p.errorY || 0) + ')' : ''),
            )
            .join(' ') +
          '}';
    }
  } else if (c.kind === 'implicit') {
    edits.set('domain', null);
    edits.set('samples', null);
    const sampled = math.sampleCurve(c, axis.config, { parameters: ps, angleUnit, tolerance: c.tolerance });
    const branches = [...sampled.branches];
    bodies = branches.filter((b) => b.length > 1).map((b) => 'coordinates {' + coords(b) + '}');
    if (sampled.isolated?.length) {
      const opt = editOptions(options, edits),
        marks =
          '\\addplot[' +
          [opt, 'only marks', 'mark=*', 'forget plot'].filter(Boolean).join(',') +
          '] coordinates {' +
          coords(sampled.isolated) +
          '};';
      const lines = bodies.map(
        (v, i) =>
          command +
          (opt || i ? '[' + [opt, i ? 'forget plot' : ''].filter(Boolean).join(',') + ']' : '') +
          ' ' +
          v +
          ';',
      );
      if (c.label && lines.length) lines.splice(1, 0, '\\addlegendentry{' + c.label + '}');
      return '% ' + String(c.expression).replace(/[\r\n]+/g, ' ') + '\n' + [...lines, marks].join('\n');
    }
  } else throw new Error('This series is available in Source.');
  if (
    ['function', 'sideways', 'parametric', 'polar'].includes(c.kind) &&
    /\/|\b(?:tan|cot|sec|csc|ln|log|sqrt|asin|acos)\s*\(|\^\s*-/.test(
      [c.expression, c.xExpression, c.yExpression].join(' '),
    )
  ) {
    // PGFPlots otherwise joins the last finite sample before a pole to the
    // first one after it. Each visible branch retains its original formula.
    const samples = math.sampleCurve(c, axis.config, { parameters: ps, angleUnit, tolerance: c.tolerance });
    const intervals = samples.branches.filter((b) => b.length > 1).map((b) => [b[0].t, b.at(-1).t]);
    if (intervals.length > 1) {
      const expression = payload ?? original.slice(oldSpec.payload, oldSpec.payloadEnd);
      const lines = intervals.map(([lo, hi], i) => {
        const branchOpts = new Map(edits);
        branchOpts.set('domain', fmt(lo) + ':' + fmt(hi));
        branchOpts.set('unbounded coords', 'jump');
        if (i) branchOpts.set('forget plot', true);
        return command + '[' + editOptions(options, branchOpts) + '] ' + expression + ';';
      });
      if (c.label) lines.splice(1, 0, '\\addlegendentry{' + c.label + '}');
      return lines.join('\n');
    }
    edits.set('unbounded coords', 'jump');
  }
  const opt = editOptions(options, edits);
  if (!bodies && oldSpec) {
    const edits = [];
    if (opt !== options)
      edits.push({
        start: oldSpec.opt?.start ?? oldSpec.after,
        end: oldSpec.opt?.end ?? oldSpec.after,
        value: opt ? '[' + opt + ']' : '',
      });
    if (payload !== undefined)
      edits.push({ start: oldSpec.payload, end: oldSpec.payloadEnd, value: payload });
    if (changed('label')) {
      if (oldSpec.legend && c.label)
        edits.push({ start: oldSpec.legend.start + 1, end: oldSpec.legend.end - 1, value: c.label });
      else if (oldSpec.legend) edits.push({ start: oldSpec.legendStart, end: oldSpec.legend.end, value: '' });
      else if (c.label)
        edits.push({ start: oldSpec.end, end: oldSpec.end, value: '\n\\addlegendentry{' + c.label + '}' });
    }
    return patch(original, edits);
  }
  if (!bodies) bodies = [payload];
  const out = bodies.map((v, i) => {
    const o = [opt, i ? 'forget plot' : ''].filter(Boolean).join(',');
    return command + (o ? '[' + o + ']' : '') + ' ' + v + ';';
  });
  if (c.label && out.length) out.splice(1, 0, '\\addlegendentry{' + c.label + '}');
  if (c.kind === 'implicit') out.unshift('% ' + String(c.expression).replace(/[\r\n]+/g, ' '));
  return out.join('\n');
}

function axisPoint(p) {
  return '(axis cs:{' + fmt(p.x) + '},{' + fmt(p.y) + '})';
}
function anchorCoordinate(axis, a, p, seen = new Set()) {
  if (!a) return axisPoint(p);
  let x, y;
  if (a.mode === 'mark' && !seen.has(a.markId)) {
    const other = axis.marks.find((m) => m.id === a.markId);
    seen.add(a.markId);
    if (other) return anchorCoordinate(axis, other.anchor, p, seen);
  }
  if (a.mode === 'xy' || (!a.mode && !a.curveId)) {
    x = exact(a.x, axis, a.angleUnit);
    y = exact(a.y, axis, a.angleUnit);
  } else if (
    a.mode === 't' ||
    a.mode === 'parameter' ||
    (a.mode === 'x' && axis.curves.find((c) => c.id === a.curveId)?.kind === 'function')
  ) {
    const curve = axis.curves.find((c) => c.id === a.curveId);
    if (curve && ['function', 'sideways', 'polar', 'parametric'].includes(curve.kind)) {
      const e = math.curveExpressions(curve),
        t = '(' + exact(a.value ?? a.t ?? a.x, axis) + ')',
        v = { angleUnit: curve.angleUnit || 'rad', variables: { ...vars(axis), t } };
      x = e.x.pgf(v);
      y = e.y.pgf(v);
    }
  }
  return x != null && y != null ? '(axis cs:{' + x + '},{' + y + '})' : axisPoint(p);
}
function markBody(axis, mark, old) {
  const g = markGeometry(axis, mark);
  if (g.unresolved) return '% Construction is undefined for the current inputs.';
  const out = [],
    ink = color(mark.color, 'black'),
    ref = mark.anchor || mark.anchors?.[0];
  let anchor;
  const spec = old && nativeMark(old.content, axis);
  if (spec && mark.kind === old.value.kind && (spec.tag === 'node' || !mark.text)) {
    const edits = [],
      opts = new Map();
    if (!same(mark.anchor, old.value.anchor)) {
      const p = g.point || g.label;
      if (p)
        edits.push({
          start: spec.coord.start,
          end: spec.coord.end,
          value: anchorCoordinate(axis, mark.anchor, p),
        });
    }
    if (spec.label && mark.text !== old.value.text)
      edits.push({ start: spec.label.start + 1, end: spec.label.end - 1, value: mark.text || '' });
    if (mark.color !== old.value.color) opts.set(spec.tag === 'node' ? 'text' : 'color', ink);
    for (const [k, name] of [
      ['dxPt', 'xshift'],
      ['dyPt', 'yshift'],
    ])
      if (mark[k] !== old.value[k]) opts.set(name, fmt(mark[k] || 0) + 'pt');
    if (opts.size) {
      const options = editOptions(spec.options, opts);
      edits.push({
        start: spec.opt?.start ?? spec.after,
        end: spec.opt?.end ?? spec.after,
        value: '[' + options + ']',
      });
    }
    return patch(old.content, edits);
  }
  if (g.point || (g.label && mark.kind === 'label')) {
    const p = g.point || g.label;
    const name = /^[A-Za-z][\w:-]*$/.test(mark.name || '')
      ? mark.name
      : 'studio-' + String(mark.id).replace(/[^A-Za-z0-9-]/g, '');
    out.push('\\coordinate (' + name + ') at ' + anchorCoordinate(axis, ref, p) + ';');
    anchor = '(' + name + ')';
    if (g.point && !mark.coordinateOnly)
      out.push('\\fill[color=' + ink + '] ' + anchor + ' circle[radius=1.35pt];');
  }
  for (const path of g.paths)
    if (path.length > 1)
      out.push(
        '\\draw[color=' +
          ink +
          (['projection-x', 'projection-y', 'slope'].includes(mark.kind) ? ', dashed' : '') +
          '] ' +
          path.map(axisPoint).join(' -- ') +
          ';',
      );
  if (g.label)
    out.push(
      '\\node[anchor=west, text=' +
        ink +
        ', xshift=' +
        fmt(g.label.dxPt) +
        'pt, yshift=' +
        fmt(g.label.dyPt) +
        'pt] at ' +
        (anchor || axisPoint(g.label)) +
        ' {' +
        g.label.text +
        '};',
    );
  return out.join('\n');
}
function regionBody(axis, region) {
  const polys = regionGeometry(axis, region);
  if (!polys.length) return '% No bounded region at the current parameter values.';
  let opacity = Number(region.opacity ?? 0.22);
  if (opacity > 1) opacity /= 100;
  return (
    '\\path[even odd rule, fill=' +
    color(region.color, 'teal') +
    ', fill opacity=' +
    fmt(Math.max(0, Math.min(1, opacity))) +
    ']\n  ' +
    polys.map((r) => r.map(axisPoint).join(' -- ') + ' -- cycle').join('\n  ') +
    ';'
  );
}
function itemCode(kind, axis, value, old) {
  let code;
  if (kind === 'curve') {
    const original = old?.content;
    // A generated contour can have several branches. Never patch only its
    // first branch when resampling; its checksum covers the complete contour.
    const oldSpec = original && seriesAt(original, maskTex(original), skip(maskTex(original), 0));
    const one = oldSpec && !maskTex(original.slice(oldSpec.totalEnd)).trim();
    code = curveBody(axis, value, one ? original : null, one ? old.value : null);
  } else if (kind === 'mark') code = markBody(axis, value, old);
  else code = regionBody(axis, value);
  return pack(kind, value, code);
}
const lists = { region: 'regions', curve: 'curves', mark: 'marks' };
function renderNewAxis(axis) {
  const opts = editOptions('', configChanges({}, axis.config, true));
  const content = [headerBlock(axis)];
  for (const [kind, key] of Object.entries(lists))
    for (const value of axis[key]) content.push(itemCode(kind, axis, value));
  return '\\begin{axis}[' + opts + ']\n' + content.join('\n') + '\n\\end{axis}';
}
function updateAxis(original, entry, axis) {
  const old = entry.axis,
    r = entry.r,
    edits = [];
  const changes = configChanges(old.config, axis.config);
  if (changes.size) {
    const raw = r.opt ? original.slice(r.opt.start + 1, r.opt.end - 1) : '',
      options = editOptions(raw, changes);
    edits.push({
      start: r.opt?.start ?? r.after,
      end: r.opt?.end ?? r.after,
      value: options ? '[' + options + ']' : '',
    });
  }
  const oldHeader = entry.header,
    header = headerBlock(axis, oldHeader);
  const paramsChanged = !same(old.parameters, axis.parameters);
  const contextChanged =
    paramsChanged ||
    !same(old.config, axis.config) ||
    !same(old.curves, axis.curves) ||
    !same(old.marks, axis.marks);
  let prepend = '';
  const headerChanged =
    !oldHeader ||
    old.name !== axis.name ||
    !same(old.parameters, axis.parameters) ||
    ['shareX', 'shareY', 'insetOf'].some((k) => old.config[k] !== axis.config[k]);
  if (headerChanged) {
    if (oldHeader)
      edits.push({ start: r.body + oldHeader.start, end: r.body + oldHeader.end, value: header });
    else prepend = '\n' + header + '\n';
  }
  const wanted = new Map();
  for (const [kind, list] of Object.entries(lists))
    for (const value of axis[list]) {
      if (wanted.has(value.id)) throw new Error('Duplicate plot object ID.');
      wanted.set(value.id, { kind, value });
    }
  for (const rec of entry.records) {
    const item = wanted.get(rec.value.id),
      start = r.body + rec.start,
      end = r.body + rec.end;
    wanted.delete(rec.value.id);
    if (!item) {
      edits.push({ start, end, value: '' });
      continue;
    }
    const changed = !same(rec.value, item.value),
      derived =
        rec.kind !== 'curve' ||
        rec.value.kind === 'implicit' ||
        (!rec.native && (paramsChanged || changes.size > 0));
    if (!changed && !(contextChanged && derived)) continue;
    const body = itemCode(item.kind, axis, item.value, rec);
    if (!changed && body === pack(item.kind, item.value, rec.content)) continue;
    // Both marker lines must start on a fresh line even for adjacent imported
    // TeX commands that originally occupied a single line.
    edits.push({
      start,
      end,
      value: (original[start - 1] === '\n' ? '' : '\n') + body + (original[end] === '\n' ? '' : '\n'),
    });
  }
  const before = [],
    after = [];
  for (const { kind, value } of wanted.values())
    (kind === 'region' ? before : after).push(itemCode(kind, axis, value));
  if (prepend || before.length) {
    // Put region code after local parameter macros, ahead of plotted strokes.
    if (oldHeader && before.length)
      edits.push({
        start: r.body + oldHeader.end,
        end: r.body + oldHeader.end,
        value: '\n' + before.join('\n') + '\n',
      });
    else if (before.length) prepend += '' + before.join('\n') + '\n';
    if (prepend) edits.push({ start: r.body, end: r.body, value: prepend });
  }
  if (after.length) edits.push({ start: r.close, end: r.close, value: '\n' + after.join('\n') + '\n' });
  return edits;
}
export function writePlot(source, model, assets = {}, { insertion } = {}) {
  source = String(source || '');
  if (!Array.isArray(model?.axes)) throw new Error('Invalid plot model.');
  const before = scan(source, assets),
    byId = new Map(model.axes.map((a) => [a.id, a])),
    edits = [];
  const priorModel = { axes: before.map((e) => e.axis) };
  for (const e of before) {
    const next = byId.get(e.axis.id);
    byId.delete(e.axis.id);
    if (!next) {
      edits.push({ start: e.r.start, end: e.r.end, value: '' });
      continue;
    }
    const config = effectiveConfig(model, next);
    if (
      same(next, e.axis) &&
      same(config, effectiveConfig(priorModel, e.axis)) &&
      (e.header || before.length === model.axes.length)
    )
      continue;
    edits.push(...updateAxis(source, e, { ...next, config }));
  }
  if (byId.size) {
    const text = maskTex(source);
    const pictures = tikzPictures(text);
    if (pictures.some((p) => !p.complete)) throw new Error('Finish the TikZ picture before adding axes.');
    const rendered = [...byId.values()].map((a) => [
      a,
      renderNewAxis({ ...a, config: effectiveConfig(model, a) }),
    ]);
    const axes = rendered.map(([, code]) => code).join('\n');
    if (pictures.length || before.length) {
      const atById = new Map(
        before.map(({ axis, r }) => [
          axis.id,
          pictures.find((p) => p.body <= r.start && r.end <= p.end)?.end ?? r.end,
        ]),
      );
      const fallback = pictures.at(-1)?.end ?? before.at(-1).r.end;
      for (const [a, code] of rendered) {
        const at =
          [a.placeWith, a.config.insetOf, a.config.shareX, a.config.shareY]
            .map((id) => atById.get(id))
            .find(Number.isFinite) ?? fallback;
        edits.push({ start: at, end: at, value: '\n' + code + '\n' });
        atById.set(a.id, at);
      }
    } else if (/\\documentclass\b/.test(text)) {
      const end = text.lastIndexOf('\\end{document}');
      if (end < 0) throw new Error('Finish the TeX document before inserting axes.');
      edits.push({ start: end, end, value: '\\begin{tikzpicture}\n' + axes + '\n\\end{tikzpicture}\n' });
    } else if (insertion === 'inside-picture') {
      return source + '\n' + axes + '\n';
    } else if (insertion === 'after-content') {
      return source + '\n\\begin{tikzpicture}\n' + axes + '\n\\end{tikzpicture}\n';
    } else {
      return (
        '\\begin{tikzpicture}\n' + (source.trim() ? source + '\n' : '') + axes + '\n\\end{tikzpicture}\n'
      );
    }
  }
  const result = patch(source, edits);
  return edits.length && model.axes.length ? withPlotPackage(result) : result;
}
