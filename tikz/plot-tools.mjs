import * as math from './plot-math.mjs';
import { refineCrossing } from './plot-crossing.mjs';
import { fmt } from './plot-tex.mjs';

const finite = (p) => p && Number.isFinite(p.x) && Number.isFinite(p.y);
export const parameterValues = (axis) =>
  Object.fromEntries((axis.parameters || []).map((p) => [p.name, Number(p.value)]));
export function scalar(value, parameters = {}, angleUnit = 'rad') {
  if (typeof value === 'number') return value;
  if (value == null || value === '') return NaN;
  try {
    return math.compileExpression(String(value)).evaluate(parameters, angleUnit);
  } catch {
    return NaN;
  }
}
const sampleCache = new WeakMap();
function sampledCurve(axis, curve) {
  const parameters = parameterValues(axis),
    key = JSON.stringify([axis.config, curve, parameters]);
  const hit = sampleCache.get(curve);
  if (hit?.key === key) return hit.value;
  const value = math.sampleCurve(curve, axis.config, {
    parameters,
    angleUnit: curve.angleUnit,
    samples: curve.samples || 180,
    tolerance: curve.tolerance,
  });
  sampleCache.set(curve, { key, value });
  return value;
}
export function resolvePlotAnchor(axis, anchor, seen = new Set()) {
  if (!anchor) return null;
  if (anchor.mode === 'mark') {
    if (seen.has(anchor.markId)) return null;
    seen.add(anchor.markId);
    return resolvePlotAnchor(axis, axis.marks.find((m) => m.id === anchor.markId)?.anchor, seen);
  }
  const parameters = parameterValues(axis),
    resolve = (v) => scalar(v, parameters, anchor.angleUnit);
  if (anchor.mode === 'xy' || !anchor.curveId) {
    const p = { x: resolve(anchor.x), y: resolve(anchor.y) };
    return finite(p) ? p : null;
  }
  const curve = axis.curves.find((c) => c.id === anchor.curveId);
  if (!curve) return null;
  try {
    const sampled = sampledCurve(axis, curve);
    const options = { parameters, angleUnit: curve.angleUnit, sampled };
    const mode = { t: 'parameter', branch: 'nearest' }[anchor.mode] || anchor.mode;
    const ref = {
      ...anchor,
      mode,
      value: resolve(anchor.value ?? anchor.t ?? (mode === 'x' ? anchor.x : null)),
      t: resolve(anchor.t),
      x: resolve(anchor.x),
      y: resolve(anchor.y),
    };
    let p;
    if (anchor.mode === 'feature') {
      let candidates;
      if (anchor.feature === 'self') {
        const crossing = refineCrossing(curve, ref.t, resolve(anchor.otherT), options);
        candidates = crossing ? [{ ...crossing, branch: anchor.branch, segment: anchor.segment }] : [];
      } else if (anchor.feature === 'intersection') {
        const other = axis.curves.find((c) => c.id === anchor.otherId);
        if (!other) return null;
        candidates = math.curveIntersections(curve, other, axis.config, {
          ...options,
          sampledA: sampled,
          sampledB: sampledCurve(axis, other),
        });
      } else if (anchor.feature === 'isolated') candidates = sampled.isolated;
      else {
        const features = math.curveFeatures(curve, axis.config, options);
        candidates = anchor.feature === 'root' ? features.roots : features.extrema;
      }
      const filtered = (candidates || []).filter(
        (v) => anchor.branch == null || v.branch == null || v.branch === anchor.branch,
      );
      const score = (v) =>
        Number.isFinite(ref.t) && Number.isFinite(v.t)
          ? Math.abs(v.t - ref.t)
          : Math.hypot(v.x - ref.x, v.y - ref.y);
      p = filtered.sort((a, b) => score(a) - score(b))[0];
    } else p = math.resolveAnchor(curve, ref, axis.config, options);
    if (!finite(p)) return null;
    const frame = math.frameAt(curve, p, options);
    return { ...p, tangent: frame?.direction, normal: frame?.normal };
  } catch {
    return null;
  }
}
function clipLine(p, d, c) {
  let min = -Infinity,
    max = Infinity;
  for (const [axis, lo, hi] of [
    ['x', c.xmin, c.xmax],
    ['y', c.ymin, c.ymax],
  ]) {
    if (Math.abs(d[axis]) < 1e-15) {
      if (p[axis] < lo || p[axis] > hi) return [];
    } else {
      const a = (lo - p[axis]) / d[axis],
        b = (hi - p[axis]) / d[axis];
      min = Math.max(min, Math.min(a, b));
      max = Math.min(max, Math.max(a, b));
    }
  }
  return min <= max && Number.isFinite(min + max)
    ? [min, max].map((k) => ({ x: p.x + d.x * k, y: p.y + d.y * k }))
    : [];
}
const lerp = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
export function markGeometry(axis, mark) {
  const refs = mark.anchors?.length ? mark.anchors : [mark.anchor];
  const points = refs.map((a) => resolvePlotAnchor(axis, a));
  if (!points.length || points.some((p) => !finite(p))) return { paths: [], unresolved: true };
  const [p, q, r] = points,
    c = axis.config,
    paths = [];
  let point,
    labelAt = p,
    caption = mark.text;
  switch (mark.kind) {
    case 'point':
      point = p;
      break;
    case 'label':
      break;
    case 'normal':
    case 'tangent': {
      const d = mark.kind === 'normal' ? p.normal : p.tangent;
      if (!d) return { paths: [], unresolved: true };
      const segment = clipLine(p, d, c);
      if (segment.length) paths.push(segment);
      break;
    }
    case 'projection-x':
      paths.push([p, { x: p.x, y: c.ymode === 'log' ? c.ymin : 0 }]);
      break;
    case 'projection-y':
      paths.push([p, { x: c.xmode === 'log' ? c.xmin : 0, y: p.y }]);
      break;
    case 'slope': {
      if (!p.tangent) return { paths: [], unresolved: true };
      const d = p.tangent,
        s = Math.min(
          ((c.xmax - c.xmin) * 0.15) / Math.max(1e-12, Math.abs(d.x)),
          ((c.ymax - c.ymin) * 0.15) / Math.max(1e-12, Math.abs(d.y)),
        );
      const end = { x: p.x + d.x * s, y: p.y + d.y * s };
      paths.push([p, { x: end.x, y: p.y }, end, p]);
      labelAt = lerp(p, end, 0.55);
      caption ??= Math.abs(d.x) < 1e-10 ? 'vertical' : fmt(d.y / d.x);
      break;
    }
    case 'distance': {
      if (!q) return { paths: [], unresolved: true };
      paths.push([p, q]);
      labelAt = lerp(p, q, 0.5);
      caption ||= fmt(Math.hypot(q.x - p.x, q.y - p.y));
      break;
    }
    case 'angle': {
      if (!q || !r) return { paths: [], unresolved: true };
      const a = Math.atan2(p.y - q.y, p.x - q.x),
        b = Math.atan2(r.y - q.y, r.x - q.x);
      const delta = Math.atan2(Math.sin(b - a), Math.cos(b - a));
      const radius =
        Math.min(
          Math.hypot(p.x - q.x, p.y - q.y),
          Math.hypot(r.x - q.x, r.y - q.y),
          (c.xmax - c.xmin) * 0.26,
          (c.ymax - c.ymin) * 0.26,
        ) * 0.38;
      if (!radius) return { paths: [], unresolved: true };
      paths.push(
        [p, q, r],
        Array.from({ length: 25 }, (_, i) => ({
          x: q.x + radius * Math.cos(a + (delta * i) / 24),
          y: q.y + radius * Math.sin(a + (delta * i) / 24),
        })),
      );
      labelAt = {
        x: q.x + radius * 1.25 * Math.cos(a + delta / 2),
        y: q.y + radius * 1.25 * Math.sin(a + delta / 2),
      };
      caption ||= '$' + Number(((Math.abs(delta) * 180) / Math.PI).toFixed(2)) + '^\\circ$';
      break;
    }
  }
  return {
    point,
    paths,
    label: caption
      ? { ...labelAt, text: caption, dxPt: Number(mark.dxPt ?? 3), dyPt: Number(mark.dyPt ?? 4) }
      : undefined,
  };
}
function inside(p, ring) {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i],
      b = ring[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) hit = !hit;
  }
  return hit;
}
function area(ring) {
  return (
    ring.reduce((sum, a, i) => {
      const b = ring[(i + 1) % ring.length];
      return sum + a.x * b.y - b.x * a.y;
    }, 0) / 2
  );
}
function enclosed(axis, region) {
  const seed = region.seed;
  const c = axis.config,
    span = Math.max(c.xmax - c.xmin, c.ymax - c.ymin);
  const eps = Math.max(1e-11, span * 1e-8),
    key = (p) => Math.round(p.x / eps) + ',' + Math.round(p.y / eps);
  const segments = [];
  for (const curve of axis.curves) {
    if (!curve.kind || curve.kind === 'opaque' || (curve.kind === 'data' && curve.style === 'points'))
      continue;
    let branches;
    try {
      branches = sampledCurve(axis, curve).branches;
    } catch {
      continue;
    }
    for (const branch of branches) {
      for (let i = 1; i < branch.length; i++) {
        const a = branch[i - 1],
          b = branch[i];
        if (finite(a) && finite(b) && key(a) !== key(b)) segments.push({ a, b, ts: [0, 1] });
      }
    }
  }
  if (segments.length > 3000)
    throw new Error('Narrow the view or reduce curve samples to select this region.');
  // Split all crossings before walking the faces of the embedded planar graph.
  const sorted = [...segments].sort((u, v) => Math.min(u.a.x, u.b.x) - Math.min(v.a.x, v.b.x));
  for (let i = 0; i < sorted.length; i++) {
    const u = sorted[i],
      dx = u.b.x - u.a.x,
      dy = u.b.y - u.a.y;
    for (let j = i + 1; j < sorted.length; j++) {
      const v = sorted[j];
      if (Math.min(v.a.x, v.b.x) > Math.max(u.a.x, u.b.x) + eps) break;
      if (
        Math.min(v.a.y, v.b.y) > Math.max(u.a.y, u.b.y) + eps ||
        Math.max(v.a.y, v.b.y) < Math.min(u.a.y, u.b.y) - eps
      )
        continue;
      const ex = v.b.x - v.a.x,
        ey = v.b.y - v.a.y,
        det = dx * ey - dy * ex;
      if (Math.abs(det) <= 1e-15 * Math.hypot(dx, dy) * Math.hypot(ex, ey)) continue;
      const px = v.a.x - u.a.x,
        py = v.a.y - u.a.y,
        t = (px * ey - py * ex) / det,
        s = (px * dy - py * dx) / det;
      if (t >= -1e-9 && t <= 1 + 1e-9 && s >= -1e-9 && s <= 1 + 1e-9) {
        u.ts.push(Math.max(0, Math.min(1, t)));
        v.ts.push(Math.max(0, Math.min(1, s)));
      }
    }
  }
  const nodes = new Map();
  function node(p) {
    const k = key(p);
    if (!nodes.has(k)) nodes.set(k, { ...p, k, to: new Set() });
    return nodes.get(k);
  }
  for (const { a, b, ts } of segments) {
    const list = [...new Set(ts)].sort((a, b) => a - b).map((t) => node(lerp(a, b, t)));
    for (let i = 1; i < list.length; i++)
      if (list[i - 1] !== list[i]) {
        list[i - 1].to.add(list[i]);
        list[i].to.add(list[i - 1]);
      }
  }
  for (const p of nodes.values())
    p.to = [...p.to].sort((a, b) => Math.atan2(a.y - p.y, a.x - p.x) - Math.atan2(b.y - p.y, b.x - p.x));
  const used = new Set(),
    faces = [];
  for (const p of nodes.values())
    for (const q of p.to) {
      if (used.has(p.k + ':' + q.k)) continue;
      const ring = [];
      let a = p,
        b = q;
      while (!used.has(a.k + ':' + b.k)) {
        used.add(a.k + ':' + b.k);
        ring.push({ x: a.x, y: a.y });
        const n = b.to.length,
          next = b.to[(b.to.indexOf(a) + n - 1) % n];
        a = b;
        b = next;
      }
      if (a === p && b === q && ring.length >= 3 && area(ring) > eps * eps) faces.push(ring);
    }
  if (!seed) return faces;
  const face = faces.filter((f) => inside(seed, f)).sort((a, b) => area(a) - area(b))[0];
  if (!face) return [];
  // Test just inside a half-edge, not directly on a vertex shared with an
  // adjacent face. The boundary walk has positive (counterclockwise) area.
  const interior = (f) => {
    const a = f[0],
      b = f[1],
      len = Math.hypot(b.x - a.x, b.y - a.y);
    return { x: (a.x + b.x) / 2 - ((b.y - a.y) * eps) / len, y: (a.y + b.y) / 2 + ((b.x - a.x) * eps) / len };
  };
  const holes = faces.filter(
    (f) => f !== face && area(f) < area(face) && inside(interior(f), face) && !inside(seed, f),
  );
  return [
    face,
    ...holes.filter((f) => !holes.some((h) => h !== f && area(h) > area(f) && inside(interior(f), h))),
  ];
}
function inequality(axis, curve, region) {
  const c = axis.config,
    p = parameterValues(axis),
    expr = math.curveExpressions(curve);
  const op = region.inequality || expr.operator || '<=',
    sign = op.includes('>') || op === '≥' ? -1 : 1;
  const value = (x, y) =>
    sign *
    (expr.implicit
      ? expr.implicit.evaluate({ ...p, x, y }, curve.angleUnit)
      : curve.kind === 'sideways'
        ? x - expr.x.evaluate({ ...p, t: y }, curve.angleUnit)
        : y - expr.y.evaluate({ ...p, t: x }, curve.angleUnit));
  const nx = 64,
    ny = 64,
    edges = new Map();
  const key = (p) =>
    Math.round((1e10 * (p.x - c.xmin)) / (c.xmax - c.xmin)) +
    ',' +
    Math.round((1e10 * (p.y - c.ymin)) / (c.ymax - c.ymin));
  function boundary(poly) {
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i],
        b = poly[(i + 1) % poly.length],
        ka = key(a),
        kb = key(b);
      if (ka === kb) continue;
      if (!edges.delete(kb + ':' + ka)) edges.set(ka + ':' + kb, { a, b, ka, kb });
    }
  }
  const samples = Array.from({ length: ny + 1 }, (_, j) =>
    Array.from({ length: nx + 1 }, (_, i) => {
      const x = c.xmin + ((c.xmax - c.xmin) * i) / nx,
        y = c.ymin + ((c.ymax - c.ymin) * j) / ny;
      return { x, y, f: value(x, y) };
    }),
  );
  function clip(t) {
    if (t.some((v) => !Number.isFinite(v.f))) return;
    const poly = [];
    for (let i = 0; i < 3; i++) {
      const a = t[i],
        b = t[(i + 1) % 3];
      if (a.f <= 0) poly.push(a);
      if ((a.f < 0 && b.f > 0) || (a.f > 0 && b.f < 0)) poly.push(lerp(a, b, a.f / (a.f - b.f)));
    }
    if (poly.length >= 3) boundary(poly);
  }
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const [a, b] = samples[j].slice(i, i + 2),
        [d, e] = samples[j + 1].slice(i, i + 2);
      clip([a, b, e]);
      clip([a, e, d]);
    }
  const next = new Map(),
    result = [];
  for (const edge of edges.values()) {
    if (!next.has(edge.ka)) next.set(edge.ka, []);
    next.get(edge.ka).push(edge);
  }
  for (const edge of edges.values()) {
    if (edge.used) continue;
    const ring = [];
    let e = edge;
    let closed = false;
    while (e && !e.used) {
      ring.push({ x: e.a.x, y: e.a.y });
      e.used = true;
      if (e.kb === edge.ka) {
        closed = true;
        break;
      }
      e = next.get(e.kb)?.find((v) => !v.used);
    }
    if (closed && ring.length >= 3) result.push(ring);
  }
  return result;
}
export function regionGeometry(axis, region) {
  const curve = axis.curves.find((c) => c.id === region.curveId);
  if (region.kind === 'enclosed') return enclosed(axis, region);
  if (!curve) return [];
  if (region.kind === 'inequality') return inequality(axis, curve, region);
  if (curve.kind !== 'function') return [];
  const other = axis.curves.find((c) => c.id === region.otherId);
  if (region.kind === 'between' && other?.kind !== 'function') return [];
  const c = axis.config,
    params = parameterValues(axis);
  let lo = Math.max(c.xmin, scalar(region.xmin ?? c.xmin, params)),
    hi = Math.min(c.xmax, scalar(region.xmax ?? c.xmax, params));
  if (region.boundsFrom) {
    const options = { parameters: params, angleUnit: curve.angleUnit, sampled: sampledCurve(axis, curve) };
    const cuts =
      region.boundsFrom.kind === 'roots'
        ? math.curveFeatures(curve, c, options).roots
        : other
          ? math.curveIntersections(curve, other, c, {
              ...options,
              sampledA: options.sampled,
              sampledB: sampledCurve(axis, other),
            })
          : [];
    const xs = cuts
      .map((p) => p.x)
      .filter(Number.isFinite)
      .sort((a, b) => a - b);
    const seed = scalar(region.boundsFrom.seedX, params);
    lo = xs.filter((x) => x < seed).at(-1);
    hi = xs.find((x) => x > seed);
    if (lo == null || hi == null) return [];
  }
  if (!(hi > lo)) return [];
  const a = sampledCurve(axis, curve).branches,
    b = other
      ? sampledCurve(axis, other).branches
      : [
          [
            { x: lo, y: 0 },
            { x: hi, y: 0 },
          ],
        ];
  const rings = [];
  for (const top of a)
    for (const bottom of b) {
      if (top.length < 2 || bottom.length < 2) continue;
      const left = Math.max(lo, Math.min(top[0].x, top.at(-1).x), Math.min(bottom[0].x, bottom.at(-1).x));
      const right = Math.min(hi, Math.max(top[0].x, top.at(-1).x), Math.max(bottom[0].x, bottom.at(-1).x));
      if (right <= left) continue;
      const xs = [
        ...new Set(
          [left, right, ...top.map((p) => p.x), ...bottom.map((p) => p.x)].filter(
            (x) => x >= left && x <= right,
          ),
        ),
      ].sort((a, b) => a - b);
      const upper = [],
        lower = [];
      for (const x of xs) {
        const p = math.curvePoint(curve, x, { parameters: params, angleUnit: curve.angleUnit });
        const q = other
          ? math.curvePoint(other, x, { parameters: params, angleUnit: other.angleUnit })
          : { x, y: 0 };
        if (finite(p) && finite(q)) {
          upper.push(p);
          lower.push(q);
        }
      }
      if (upper.length >= 2) rings.push([...upper, ...lower.reverse()]);
    }
  return rings;
}
