import { renderLabel } from './math-labels.mjs';
import { pretty } from './plot-editors.mjs';

const ns = 'http://www.w3.org/2000/svg';
export function svg(tag, attrs = {}, parent) {
  const node = document.createElementNS(ns, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) node.setAttribute(k, String(v));
  if (parent) parent.append(node);
  return node;
}
const finite = (p) => p && Number.isFinite(p.x) && Number.isFinite(p.y);
export function ink(color, fallback = '#236d68') {
  const basic = {
    teal: '#206e68',
    blue: '#3b6695',
    brown: '#8b5537',
    red: '#ae3f31',
    violet: '#82558d',
    orange: '#b56c18',
    black: '#302d29',
    green: '#4f7843',
    gray: '#777064',
    cyan: '#398698',
    magenta: '#a34d76',
  };
  return basic[color] || (/^#[\da-f]{3,8}$/i.test(color) ? color : fallback);
}
export function viewFor(config, w, h, camera) {
  const bounds = camera || config,
    logX = config.xmode === 'log',
    logY = config.ymode === 'log';
  const worldX = (x) => (logX ? Math.log10(x) : x),
    worldY = (y) => (logY ? Math.log10(y) : y);
  const fromX = (x) => (logX ? 10 ** x : x),
    fromY = (y) => (logY ? 10 ** y : y);
  let left = worldX(bounds.xmin),
    right = worldX(bounds.xmax),
    bottom = worldY(bounds.ymin),
    top = worldY(bounds.ymax);
  if (!Number.isFinite(left + right) || right <= left) {
    left = logX ? -1 : -5;
    right = logX ? 1 : 5;
  }
  if (!Number.isFinite(bottom + top) || top <= bottom) {
    bottom = logY ? -1 : -5;
    top = logY ? 1 : 5;
  }
  const margin = { l: w < 410 ? 38 : 55, r: w < 410 ? 16 : 34, t: h < 220 ? 14 : 28, b: h < 220 ? 25 : 38 };
  const width = Math.max(22, w - margin.l - margin.r),
    height = Math.max(22, h - margin.t - margin.b);
  const ratio = config.equal
    ? (right - left) / (top - bottom)
    : Math.max(0.05, Math.min(20, (config.width || 8) / (config.height || 6)));
  const pw = Math.min(width, height * ratio),
    ph = Math.min(height, width / ratio);
  const l = margin.l + (width - pw) / 2,
    t = margin.t + (height - ph) / 2;
  const project = (p) => ({
    x: l + ((worldX(p.x) - left) / (right - left)) * pw,
    y: t + ((top - worldY(p.y)) / (top - bottom)) * ph,
  });
  const unproject = (p) => ({
    x: fromX(left + ((p.x - l) / pw) * (right - left)),
    y: fromY(top - ((p.y - t) / ph) * (top - bottom)),
  });
  return {
    l,
    r: l + pw,
    b: t + ph,
    t,
    pw,
    ph,
    project,
    unproject,
    worldX,
    worldY,
    fromX,
    fromY,
    left,
    right,
    bottom,
    top,
    xmin: fromX(left),
    xmax: fromX(right),
    ymin: fromY(bottom),
    ymax: fromY(top),
  };
}
export function zoomView(v, p, factor) {
  const x = v.worldX(p.x),
    y = v.worldY(p.y);
  return {
    xmin: v.fromX(x + (v.left - x) / factor),
    xmax: v.fromX(x + (v.right - x) / factor),
    ymin: v.fromY(y + (v.bottom - y) / factor),
    ymax: v.fromY(y + (v.top - y) / factor),
  };
}
export function panView(v, dx, dy) {
  const x = (-dx / v.pw) * (v.right - v.left),
    y = (dy / v.ph) * (v.top - v.bottom);
  return {
    xmin: v.fromX(v.left + x),
    xmax: v.fromX(v.right + x),
    ymin: v.fromY(v.bottom + y),
    ymax: v.fromY(v.top + y),
  };
}
function tickValues(min, max, log, length, raw, labels) {
  const stripped = String(raw || '').replace(/^\{|\}$/g, '');
  const tickLabels = String(labels || '')
    .replace(/^\{|\}$/g, '')
    .split(',');
  if (stripped) {
    const vals = stripped.split(',').map(Number);
    if (vals.length < 200 && vals.every(Number.isFinite))
      return vals
        .map((value, i) => ({ value, text: tickLabels[i] || pretty(value) }))
        .filter((t) => t.value >= min && t.value <= max);
  }
  const ticks = [];
  if (log) {
    const lo = Math.floor(Math.log10(min)),
      hi = Math.ceil(Math.log10(max));
    for (let n = lo; n <= hi && ticks.length < 200; n += Math.max(1, Math.ceil((hi - lo) / 10)))
      for (const j of hi - lo < 3 ? [1, 2, 5] : [1]) {
        const v = j * 10 ** n;
        if (v >= min * (1 - 1e-10) && v <= max * (1 + 1e-10)) ticks.push({ value: v, text: pretty(v) });
      }
  } else {
    const rough = (max - min) / Math.max(2, Math.floor(length / 66));
    if (!Number.isFinite(rough) || rough <= 0) return [];
    const scale = 10 ** Math.floor(Math.log10(rough)),
      m = rough / scale,
      step = (m > 5 ? 10 : m > 2 ? 5 : m > 1 ? 2 : 1) * scale;
    const first = Math.ceil(min / step - 1e-12);
    for (let n = first; n <= Math.floor(max / step + 1e-12) && ticks.length < 300 && n + 1 !== n; n++) {
      const v = n * step;
      ticks.push({ value: v, text: pretty(v) });
    }
  }
  return ticks;
}
function textAt(layer, x, y, text, attrs = {}) {
  if (!text) return;
  const g = svg('g', { transform: 'translate(' + x + ' ' + y + ')' }, layer);
  if (renderLabel(g, text, { anchor: attrs['text-anchor'] })) return g;
  const t = svg('text', { 'text-anchor': 'middle', 'dominant-baseline': 'middle', ...attrs }, g);
  t.textContent = String(text)
    .replace(/^\$|\$$/g, '')
    .replaceAll('\\pi', 'π');
  return g;
}
const pathData = (points, view, close = false) => {
  let d = '',
    started = false;
  for (const raw of points) {
    const p = view.project(raw);
    if (!finite(p) || Math.abs(p.x) > 1e7 || Math.abs(p.y) > 1e7) {
      started = false;
      continue;
    }
    d += (started ? 'L' : 'M') + Number(p.x.toFixed(3)) + ',' + Number(p.y.toFixed(3));
    started = true;
  }
  return d + (close && d ? 'Z' : '');
};
export function paintPlot(root, axis, config, scene, view, selected, clipId) {
  const v = view;
  root.replaceChildren();
  const defs = svg('defs', {}, root);
  svg('rect', { x: v.l, y: v.t, width: v.pw, height: v.ph }, svg('clipPath', { id: clipId }, defs));
  svg('rect', { class: 'pw-axis-paper', x: v.l, y: v.t, width: v.pw, height: v.ph, rx: 0.2 }, root);
  const xTicks = tickValues(v.xmin, v.xmax, config.xmode === 'log', v.pw, config.xtick, config.xticklabels),
    yTicks = tickValues(v.ymin, v.ymax, config.ymode === 'log', v.ph, config.ytick, config.yticklabels);
  const middle = ['middle', 'center'].includes(config.axisLines || config['axis lines']);
  const cross = v.project({ x: 0, y: 0 }),
    xBase = middle && Number.isFinite(cross.y) ? Math.max(v.t, Math.min(v.b, cross.y)) : v.b,
    yBase = middle && Number.isFinite(cross.x) ? Math.max(v.l, Math.min(v.r, cross.x)) : v.l;
  const line = (g, x1, y1, x2, y2, cls) => svg('line', { x1, y1, x2, y2, class: cls }, g);
  const ticks = svg('g', { class: 'pw-ticks' }, root),
    grid = !!config.grid && config.grid !== 'none';
  for (const a of xTicks) {
    const x = v.project({ x: a.value, y: v.ymin }).x;
    if (grid) line(ticks, x, v.t, x, v.b, 'pw-gridline');
    line(ticks, x, xBase - 3, x, xBase + 3, 'pw-tick');
    textAt(ticks, x, xBase + 13, a.text);
  }
  for (const a of yTicks) {
    const y = v.project({ x: v.xmin, y: a.value }).y;
    if (grid) line(ticks, v.l, y, v.r, y, 'pw-gridline');
    line(ticks, yBase - 3, y, yBase + 3, y, 'pw-tick');
    if (!(middle && a.value === 0)) textAt(ticks, yBase - 8, y, a.text, { 'text-anchor': 'end' });
  }
  line(ticks, v.l, xBase, v.r, xBase, 'pw-axisline');
  line(ticks, yBase, v.t, yBase, v.b, 'pw-axisline');
  textAt(ticks, middle ? v.r - 3 : (v.r + v.l) / 2, middle ? xBase - 14 : v.b + 30, config.xlabel);
  textAt(ticks, middle ? yBase + 12 : v.l - 20, middle ? v.t + 4 : v.t - 12, config.ylabel);
  const art = svg('g', { 'clip-path': 'url(#' + clipId + ')' }, root);
  const regionPaths = new Map(),
    markShapes = new Map(),
    pickSegments = [],
    features = [],
    warnings = [];
  for (const r of axis.regions) {
    try {
      const rings = scene.regions.get(r.id) || [];
      regionPaths.set(r.id, rings);
      const d = rings.map((r) => pathData(r, v, true)).join('');
      if (d)
        svg(
          'path',
          {
            d,
            fill: ink(r.color),
            opacity: r.opacity ?? 0.2,
            'fill-rule': 'evenodd',
            stroke: selected === r.id ? ink(r.color) : 'none',
            'stroke-width': 1.5,
            'data-pw-region': r.id,
          },
          art,
        );
    } catch (e) {
      warnings.push(e.message);
    }
  }
  for (const c of axis.curves) {
    const data = scene.samples.get(c.id);
    if (!data) continue;
    const color = ink(c.color),
      active = c.id === selected;
    let d = '';
    for (const [branch, line] of data.branches.entries()) {
      const onlyDots = c.kind === 'data' && c.style === 'points';
      if (!onlyDots) d += pathData(line, v);
      for (let i = 0; i < line.length; i++) {
        const a = line[i],
          pa = v.project(a);
        if (!finite(pa)) continue;
        if (i === 0 || i === line.length - 1 || onlyDots)
          features.push({
            curveId: c.id,
            branch,
            ...a,
            kind: onlyDots ? 'Measurement' : 'Endpoint',
            pixel: pa,
          });
        if (onlyDots) {
          if (pa.x > v.l - 4 && pa.x < v.r + 4 && pa.y > v.t - 4 && pa.y < v.b + 4)
            svg('circle', { cx: pa.x, cy: pa.y, r: active ? 3.7 : 2.7, fill: color }, art);
          continue;
        }
        if (i === 0) continue;
        const b = line[i - 1],
          pb = v.project(b);
        if (
          finite(pb) &&
          Math.max(pa.x, pb.x) >= v.l - 12 &&
          Math.min(pa.x, pb.x) <= v.r + 12 &&
          Math.max(pa.y, pb.y) >= v.t - 12 &&
          Math.min(pa.y, pb.y) <= v.b + 12
        )
          pickSegments.push({ c, branch, i, a: b, b: a, pa: pb, pb: pa });
      }
    }
    if (d)
      svg(
        'path',
        {
          d,
          fill: 'none',
          stroke: color,
          'stroke-width': active ? 2.8 : 1.8,
          'stroke-dasharray': c.dashed ? '6 4' : null,
          'stroke-linejoin': 'round',
          'data-pw-curve': c.id,
        },
        art,
      );
    for (const q of data.isolated || []) {
      const p = v.project(q);
      if (finite(p)) {
        features.push({
          ...q,
          curveId: c.id,
          branch: 0,
          pixel: p,
          kind: 'Isolated point',
          feature: 'isolated',
        });
        svg('circle', { cx: p.x, cy: p.y, r: 3, fill: color }, art);
      }
    }
    if (c.kind === 'data')
      for (const p of c.points || [])
        for (const dir of ['x', 'y']) {
          const e = p[dir === 'x' ? 'errorX' : 'errorY'];
          if (!e) continue;
          const a = v.project({ ...p, [dir]: p[dir] - e }),
            b = v.project({ ...p, [dir]: p[dir] + e });
          if (!finite(a) || !finite(b)) continue;
          const h = dir === 'x' ? 0 : 3,
            k = dir === 'y' ? 0 : 3;
          svg(
            'path',
            {
              d:
                'M' +
                a.x +
                ',' +
                a.y +
                'L' +
                b.x +
                ',' +
                b.y +
                'M' +
                (a.x - h) +
                ',' +
                (a.y - k) +
                'l' +
                2 * h +
                ',' +
                2 * k +
                'M' +
                (b.x - h) +
                ',' +
                (b.y - k) +
                'l' +
                2 * h +
                ',' +
                2 * k,
              fill: 'none',
              stroke: color,
            },
            art,
          );
        }
  }
  for (const m of axis.marks) {
    try {
      const g = scene.marks.get(m.id);
      if (!g) continue;
      markShapes.set(m.id, g);
      const color = ink(m.color, '#3d3230'),
        active = selected === m.id;
      for (const line of g.paths || []) {
        const d = pathData(line, v);
        if (d)
          svg(
            'path',
            {
              d,
              fill: 'none',
              stroke: color,
              'stroke-width': active ? 2.5 : 1.4,
              'stroke-dasharray': ['projection-x', 'projection-y', 'slope'].includes(m.kind) ? '4 3' : null,
              'data-pw-mark': m.id,
            },
            art,
          );
      }
      if (g.point) {
        const p = v.project(g.point);
        if (finite(p))
          svg(
            'circle',
            {
              cx: p.x,
              cy: p.y,
              r: active ? 4.8 : 3.3,
              fill: color,
              stroke: '#fffdf6',
              'stroke-width': 1.2,
              'data-pw-mark': m.id,
            },
            art,
          );
      }
      if (g.label) {
        const p = v.project(g.label),
          pxPerPt = v.pw / ((config.width * 72.27) / 2.54);
        if (finite(p)) {
          const label = textAt(
            art,
            p.x + (g.label.dxPt ?? 4) * pxPerPt,
            p.y - (g.label.dyPt ?? 4) * pxPerPt,
            g.label.text,
            { 'text-anchor': 'start' },
          );
          label?.setAttribute('data-pw-label', m.id);
        }
      }
    } catch (e) {
      warnings.push(e.message);
    }
  }
  return { pickSegments, features, regionPaths, markShapes, warnings };
}
function projection(p, a, b) {
  const x = b.x - a.x,
    y = b.y - a.y,
    d = x * x + y * y;
  const u = d ? Math.max(0, Math.min(1, ((p.x - a.x) * x + (p.y - a.y) * y) / d)) : 0;
  const q = { x: a.x + x * u, y: a.y + y * u };
  return { u, p: q, d: Math.hypot(q.x - p.x, q.y - p.y) };
}
// Keep distant occurrences of the same curve parameter, as at a node. Collapse
// neighboring sample segments where they describe the same nearby branch.
export function hitsAt(pixel, v, scene, extra = [], radius = 10) {
  const found = [];
  for (const q of [...scene.features, ...extra]) {
    const p = q.pixel || v.project(q),
      d = Math.hypot(pixel.x - p.x, pixel.y - p.y);
    if (d <= radius) found.push({ ...q, d, priority: q.kind === 'Endpoint' ? 2 : 0 });
  }
  for (const [id, g] of scene.markShapes) {
    if (g.point) {
      const p = v.project(g.point),
        d = Math.hypot(p.x - pixel.x, p.y - pixel.y);
      if (d <= radius) found.push({ ...g.point, d, id, kind: 'Point', priority: -1 });
    }
    for (const path of g.paths || [])
      for (let i = 1; i < path.length; i++) {
        const q = projection(pixel, v.project(path[i - 1]), v.project(path[i]));
        if (q.d <= radius) found.push({ ...v.unproject(q.p), id, d: q.d, kind: 'Construction', priority: 2 });
      }
  }
  const candidates = [];
  for (const s of scene.pickSegments) {
    if (
      Math.max(s.pa.x, s.pb.x) + radius < pixel.x ||
      Math.min(s.pa.x, s.pb.x) - radius > pixel.x ||
      Math.max(s.pa.y, s.pb.y) + radius < pixel.y ||
      Math.min(s.pa.y, s.pb.y) - radius > pixel.y
    )
      continue;
    const q = projection(pixel, s.pa, s.pb);
    if (q.d > radius) continue;
    candidates.push({
      ...v.unproject(q.p),
      t: s.a.t + (s.b.t - s.a.t) * q.u,
      curveId: s.c.id,
      branch: s.branch,
      i: s.i,
      d: q.d,
      kind: 'On curve',
      priority: 3,
    });
  }
  candidates.sort((a, b) => a.d - b.d);
  for (const c of candidates) {
    if (
      !found.some(
        (a) =>
          a.curveId === c.curveId &&
          a.branch === c.branch &&
          (Math.abs(a.i - c.i) < 7 || Math.abs(a.t - c.t) < 1e-8),
      )
    )
      found.push(c);
  }
  return found.sort((a, b) => a.priority - b.priority || a.d - b.d);
}
