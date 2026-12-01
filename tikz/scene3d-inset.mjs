import { compileExpression, sampleCurve, clipSegment } from './plot-math.mjs';
import { text, number, hex } from './scene3d-values.mjs';
import { cross3, dot3 } from './scene3d-coordinates.mjs';

const palette = { axis: '#716657', grid: '#d8d1c6', frame: '#a59984' };
export function insetItem(kind) {
  return { opacity: 1, width: 1.2, dashed: false, ...insetShape(kind) };
}
function insetShape(kind) {
  if (kind === 'projection') return { kind, name: 'Projection', sourceId: '', plane: 'xy' };
  if (kind === 'point' || kind === 'label')
    return {
      kind,
      name: kind === 'label' ? 'Label' : 'Point',
      at: [0, 0],
      text: kind === 'label' ? 'A' : '',
      radius: 2.5,
    };
  if (kind === 'path')
    return {
      kind,
      name: 'Path',
      points: [
        [-1, -1],
        [0, 1],
        [1, 0],
      ],
      closed: false,
      arrow: false,
      fill: null,
      fillOpacity: 0.15,
    };
  return { kind: 'curve', name: 'Curve', x: 't', y: 'sin(t)', tmin: -Math.PI, tmax: Math.PI, samples: 96 };
}
export function insetDefaults() {
  return {
    dock: 'right',
    w: 3.6,
    h: 2.5,
    xmin: -Math.PI,
    xmax: Math.PI,
    ymin: -1.5,
    ymax: 1.5,
    axes2d: true,
    grid2d: false,
    frame: true,
    xlabel: '',
    ylabel: '',
    items: [insetItem('curve')],
  };
}
const docks = ['left', 'right', 'above', 'below', 'free'];
const pair = (v) => {
  if (!Array.isArray(v) || v.length !== 2) throw new Error('Enter two plot coordinates.');
  return v.map((n) => number(n, 'plot coordinate', 100000));
};
function normalizeItem(input) {
  if (!input || !['curve', 'path', 'point', 'label', 'projection'].includes(input.kind))
    throw new Error('Unknown inset item.');
  const o = { ...insetItem(input.kind), ...input };
  const out = {
    kind: o.kind,
    name: text(o.name, 'item name', 160),
    width: number(o.width ?? 1.2, 'line width', 40, 0),
    dashed: o.dashed === true,
    opacity: number(o.opacity ?? 1, 'opacity', 1, 0),
  };
  if (o.color != null) out.color = hex(o.color);
  if (o.kind === 'projection') {
    out.sourceId = text(o.sourceId, 'curve identifier', 120);
    if (!out.sourceId || !['xy', 'xz', 'yz'].includes(o.plane))
      throw new Error('Choose a spatial curve and projection plane.');
    out.plane = o.plane;
  } else if (o.kind === 'curve') {
    for (const k of ['x', 'y']) {
      out[k] = text(o[k], 'curve expression', 480);
      if (compileExpression(out[k]).variables.some((v) => v !== 't'))
        throw new Error('Use t for a 2D parametric curve.');
    }
    out.tmin = number(o.tmin, 'domain');
    out.tmax = number(o.tmax, 'domain');
    if (out.tmin >= out.tmax) throw new Error('The curve domain must increase.');
    out.samples = number(o.samples, 'samples', 1024, 16, true);
  } else if (o.kind === 'path') {
    if (!Array.isArray(o.points) || o.points.length < (o.closed ? 3 : 2) || o.points.length > 2048)
      throw new Error('A path needs 2–2048 points, or at least 3 when closed.');
    Object.assign(out, {
      points: o.points.map(pair),
      closed: !!o.closed,
      arrow: !!o.arrow,
      fill: o.fill ? hex(o.fill) : null,
      fillOpacity: number(o.fillOpacity ?? 0.15, 'fill opacity', 1, 0),
    });
  } else
    Object.assign(out, {
      at: pair(o.at),
      text: text(o.text, 'math label', 1024),
      radius: number(o.radius, 'dot radius', 40, 0.1),
    });
  return out;
}
export function normalizeInset(o) {
  if (!docks.includes(o.dock)) throw new Error('Choose a plot placement.');
  if (!Array.isArray(o.items) || o.items.length > 128) throw new Error('A 2D inset accepts up to 128 items.');
  const out = {
    dock: o.dock,
    w: number(o.w, 'plot width', 100, 0.1),
    h: number(o.h, 'plot height', 100, 0.1),
    axes2d: !!o.axes2d,
    grid2d: !!o.grid2d,
    frame: !!o.frame,
    xlabel: text(o.xlabel, 'horizontal label', 120),
    ylabel: text(o.ylabel, 'vertical label', 120),
  };
  for (const key of ['xmin', 'xmax', 'ymin', 'ymax']) out[key] = number(o[key], 'plot range', 100000);
  if (out.xmax - out.xmin < 1e-8 || out.ymax - out.ymin < 1e-8)
    throw new Error('The plot ranges must increase.');
  out.items = o.items.map(normalizeItem);
  return out;
}

// Keep the stroke clipped to its original edges; clipping a filled polygon can
// create new boundary edges where there was no original stroke.
function clipArea(poly, axis, bound, sign) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[(i + poly.length - 1) % poly.length],
      b = poly[i],
      da = sign * (a[axis] - bound),
      db = sign * (b[axis] - bound);
    if (da < 0 !== db < 0) out.push(a.map((n, j) => n + ((b[j] - n) * da) / (da - db)));
    if (db >= 0) out.push(b);
  }
  return out;
}
const curveCache = new Map();
function branches(item, o, interactive) {
  const samples = interactive ? Math.min(item.samples, 64) : item.samples;
  const key = JSON.stringify([item.x, item.y, item.tmin, item.tmax, samples, o.xmin, o.xmax, o.ymin, o.ymax]);
  if (curveCache.has(key)) return curveCache.get(key);
  const result = sampleCurve(
    { kind: 'parametric', xExpression: item.x, yExpression: item.y, domain: [item.tmin, item.tmax], samples },
    o,
  ).branches.map((b) => b.map((p) => [p.x, p.y]));
  if (result.reduce((n, row) => n + row.length, 0) <= 4096) {
    if (curveCache.size >= 24) curveCache.delete(curveCache.keys().next().value);
    curveCache.set(key, result);
  }
  return result;
}
// Use the full object data before clipping it to the current axes.
export function fitInsetData(inset, getProjection) {
  let xmin = Infinity,
    ymin = Infinity,
    xmax = -Infinity,
    ymax = -Infinity;
  function include([x, y]) {
    if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > 100000 || Math.abs(y) > 100000) return;
    xmin = Math.min(xmin, x);
    xmax = Math.max(xmax, x);
    ymin = Math.min(ymin, y);
    ymax = Math.max(ymax, y);
  }
  for (const item of inset.items) {
    if (item.at) include(item.at);
    else if (item.points) item.points.forEach(include);
    else if (item.kind === 'projection') getProjection?.(item)?.runs.forEach((run) => run.forEach(include));
    else if (item.kind === 'curve') {
      const x = compileExpression(item.x),
        y = compileExpression(item.y);
      for (let i = 0; i <= item.samples; i++) {
        const t = item.tmin + ((item.tmax - item.tmin) * i) / item.samples;
        include([x.evaluate({ t }), y.evaluate({ t })]);
      }
    }
  }
  if (!Number.isFinite(xmin)) throw new Error('Add a finite point, path or curve to fit the axes.');
  function extent(min, max) {
    const pad = Math.max(0.08 * (max - min), max - min < 1e-7 ? 0.5 : 1e-8);
    return [Math.max(-100000, min - pad), Math.min(100000, max + pad)];
  }
  [xmin, xmax] = extent(xmin, xmax);
  [ymin, ymax] = extent(ymin, ymax);
  return { xmin, xmax, ymin, ymax };
}
function gridStep(range) {
  const unit = 10 ** Math.floor(Math.log10(range / 5));
  return (range / (5 * unit) > 5 ? 10 : range / (5 * unit) > 2 ? 5 : range / (5 * unit) > 1 ? 2 : 1) * unit;
}
export function insetGeometry(o, interactive = false, getProjection) {
  const ink = [],
    { xmin, xmax, ymin, ymax } = o,
    axisColor = palette.axis;
  function path(points, color, width, extra = {}) {
    ink.push({
      points,
      ink: color,
      width,
      opacity: 1,
      fillOpacity: 1,
      fill: null,
      closed: false,
      arrow: false,
      dash: null,
      ...extra,
    });
  }
  function mark(kind, at, color, text, radius, opacity = 1) {
    ink.push({ kind, at, ink: color, text, radius, opacity });
  }
  if (o.grid2d)
    for (const [i, lo, hi] of [
      [0, xmin, xmax],
      [1, ymin, ymax],
    ]) {
      const step = gridStep(hi - lo);
      for (let k = Math.ceil(lo / step); k <= Math.floor(hi / step); k++) {
        const v = k * step;
        if (v <= lo || v >= hi) continue;
        path(
          i
            ? [
                [xmin, v],
                [xmax, v],
              ]
            : [
                [v, ymin],
                [v, ymax],
              ],
          palette.grid,
          0.45,
        );
      }
    }
  if (o.frame)
    path(
      [
        [xmin, ymin],
        [xmax, ymin],
        [xmax, ymax],
        [xmin, ymax],
      ],
      palette.frame,
      0.65,
      { closed: true },
    );
  if (o.axes2d) {
    if (ymin <= 0 && 0 <= ymax) {
      path(
        [
          [xmin, 0],
          [xmax, 0],
        ],
        axisColor,
        0.7,
        { arrow: true },
      );
      if (o.xlabel)
        mark('label', [xmax - (xmax - xmin) * 0.07, 0 + (ymax - ymin) * 0.08], axisColor, o.xlabel, 0);
    }
    if (xmin <= 0 && 0 <= xmax) {
      path(
        [
          [0, ymin],
          [0, ymax],
        ],
        axisColor,
        0.7,
        { arrow: true },
      );
      if (o.ylabel)
        mark('label', [0 + (xmax - xmin) * 0.07, ymax - (ymax - ymin) * 0.08], axisColor, o.ylabel, 0);
    }
  }
  for (const [index, item] of o.items.entries()) {
    const color = item.color || o.color,
      extra = { item: index, opacity: item.opacity * o.opacity, dash: item.dashed ? '4 3' : null };
    if (item.kind === 'label' || item.kind === 'point') {
      const [x, y] = item.at;
      if (x >= xmin && x <= xmax && y >= ymin && y <= ymax) {
        mark(item.kind, item.at, color, item.text, item.radius, extra.opacity);
        ink.at(-1).item = index;
      }
    } else if (item.kind === 'curve') {
      for (const run of branches(item, o, interactive)) path(run, color, item.width, extra);
    } else {
      if (item.kind === 'projection') {
        const projection = getProjection?.(item);
        if (projection) for (const p of projection.runs) clippedPath(p, {}, item.color || projection.ink);
      } else clippedPath(item.points, item, color);
    }
    function clippedPath(p, shape, color) {
      const within = ([x, y]) => x >= xmin && x <= xmax && y >= ymin && y <= ymax;
      if (p.every(within)) {
        path(p, color, item.width, {
          ...extra,
          closed: shape.closed,
          arrow: shape.arrow,
          fill: shape.closed ? shape.fill : null,
          fillOpacity: shape.fillOpacity,
        });
        return;
      }
      if (shape.closed && shape.fill) {
        let poly = p;
        for (const [axis, limit, sign] of [
          [0, xmin, 1],
          [0, xmax, -1],
          [1, ymin, 1],
          [1, ymax, -1],
        ])
          poly = clipArea(poly, axis, limit, sign);
        if (poly.length >= 3)
          path(poly, color, 0, { ...extra, closed: true, fill: shape.fill, fillOpacity: shape.fillOpacity });
      }
      let run = [],
        lastT = -1;
      const edgeCount = shape.closed ? p.length : p.length - 1;
      for (let i = 0; i < edgeCount; i++) {
        const a = p[i],
          b = p[(i + 1) % p.length];
        const cut = clipSegment({ x: a[0], y: a[1], t: i }, { x: b[0], y: b[1], t: i + 1 }, o);
        if (!cut) continue;
        if (!run.length || Math.abs(cut[0].t - lastT) > 1e-10) {
          run = [[cut[0].x, cut[0].y]];
          path(run, color, item.width, extra);
        }
        run.push([cut[1].x, cut[1].y]);
        lastT = cut[1].t;
        if (shape.arrow && lastT === edgeCount) ink.at(-1).arrow = true;
      }
    }
  }
  return ink;
}
export function appendInsets(
  insets,
  camera,
  bounds,
  paths,
  marks,
  paint,
  interactive,
  hasScene,
  getProjection,
) {
  const frames = new Map();
  if (!insets.length) return frames;
  // Lift projected pairs into the camera plane for PGFPlots' axis cs. Native
  // TikZ writes their two explicit page coordinates. This also works for skew bases.
  const [a, b] = camera.screen,
    n = cross3(a, b),
    d = dot3(n, n),
    u = cross3(b, n),
    v = cross3(n, a);
  const lift = ([x, y]) => u.map((q, i) => (q * x + v[i] * y) / d);
  let placed = hasScene;
  for (const o of insets) {
    const { w, h } = o,
      gap = 0.4;
    let cx = (bounds.right + bounds.left) / 2,
      cy = (bounds.top + bounds.bottom) / 2;
    if (!placed || o.dock === 'free') cx = cy = 0;
    else if (o.dock === 'right') cx = bounds.right + gap + w / 2;
    else if (o.dock === 'left') cx = bounds.left - gap - w / 2;
    else if (o.dock === 'above') cy = bounds.top + gap + h / 2;
    else cy = bounds.bottom - gap - h / 2;
    cx += o.origin[0];
    cy += o.origin[1];
    const left = cx - w / 2,
      bottom = cy - h / 2;
    frames.set(o.id, { cx, cy, w, h });
    const toPage = ([x, y]) => [
      left + ((x - o.xmin) / (o.xmax - o.xmin)) * w,
      bottom + ((y - o.ymin) / (o.ymax - o.ymin)) * h,
    ];
    for (const stroke of insetGeometry(o, interactive, getProjection)) {
      const base = { ...stroke, objectId: o.id, page: true };
      if (stroke.points) {
        const points = stroke.points.map(toPage);
        const item = { ...base, kind: 'inset', points, xyz: points.map(lift) };
        paths.push(item);
        paint.push(item);
      } else {
        const [x, y] = toPage(stroke.at),
          item = { ...base, x, y, xyz: lift([x, y]) };
        marks.push(item);
        paint.push(item);
      }
    }
    if (!placed) Object.assign(bounds, { left, right: left + w, bottom, top: bottom + h });
    else {
      bounds.left = Math.min(bounds.left, left);
      bounds.right = Math.max(bounds.right, left + w);
      bounds.bottom = Math.min(bounds.bottom, bottom);
      bounds.top = Math.max(bounds.top, bottom + h);
    }
    placed = true;
  }
  return frames;
}
