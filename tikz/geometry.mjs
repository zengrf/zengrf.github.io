import { presetCommands, presetContours } from './shape-presets.mjs';

// Geometry uses centimetres in TikZ coordinates (positive y points upwards).
const EPS = 1e-9;
export const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y });
export const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y });
export const mul = (a, k) => ({ x: a.x * k, y: a.y * k });
export const dot = (a, b) => a.x * b.x + a.y * b.y;
export const cross = (a, b) => a.x * b.y - a.y * b.x;
export const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
export const perp = (a) => ({ x: -a.y, y: a.x });
export const unit = (a) => mul(a, 1 / (Math.hypot(a.x, a.y) || 1));
export const lerp = (a, b, t) => add(a, mul(sub(b, a), t));
export const clamp = (n, min, max) => Math.max(min, Math.min(n, max));
export const start = (o) => ({ x: o.x, y: o.y });
export const end = (o) => ({ x: o.x2, y: o.y2 });
export const isEdge = (o) => ['line', 'arrow', 'curve'].includes(o.type);
export const clone = (data) => structuredClone(data);
export function onEdge(o, t) {
  const a = start(o),
    b = end(o);
  if (o.type !== 'curve') return lerp(a, b, t);
  const p = { x: o.c1x, y: o.c1y },
    q = { x: o.c2x, y: o.c2y };
  return lerp(lerp(lerp(a, p, t), lerp(p, q, t), t), lerp(lerp(p, q, t), lerp(q, b, t), t), t);
}
export function labelPosition(o) {
  if (!isEdge(o)) return add(center(o), { x: o.labelDx || 0, y: o.labelDy || 0 });
  const t = o.labelPos ?? 0.5,
    p = onEdge(o, t),
    v = unit(sub(onEdge(o, t + 0.001), onEdge(o, t - 0.001)));
  return add(p, mul(perp(v), (o.labelSide || 1) * (o.labelOffset ?? 0.28)));
}
export function bounds(o) {
  let points = [start(o)];
  if (o.type === 'circle' || o.type === 'ellipse') {
    const rx = o.rx ?? o.r ?? 0,
      ry = o.ry ?? o.r ?? 0;
    points = [
      { x: o.x - rx, y: o.y - ry },
      { x: o.x + rx, y: o.y + ry },
    ];
  } else if (o.type === 'path' && o.points?.length) points = o.points;
  else if (o.type === 'curve') {
    // Solve the derivative separately on each axis for tight cubic bounds.
    const ts = [0, 1];
    for (const [p, a, b, q] of [
      [o.x, o.c1x, o.c2x, o.x2],
      [o.y, o.c1y, o.c2y, o.y2],
    ]) {
      const A = -p + 3 * a - 3 * b + q,
        B = 2 * (p - 2 * a + b),
        C = a - p;
      if (Math.abs(A) < EPS) {
        if (Math.abs(B) > EPS) ts.push(-C / B);
      } else if (B * B >= 4 * A * C) {
        const d = Math.sqrt(B * B - 4 * A * C);
        ts.push((-B + d) / (2 * A), (-B - d) / (2 * A));
      }
    }
    points = ts.filter((t) => t >= 0 && t <= 1).map((t) => onEdge(o, t));
  } else if (o.type === 'rect' || o.type === 'preset' || isEdge(o)) points.push(end(o));
  else if (o.image) {
    points = [
      { x: o.x - o.image.width / 2, y: o.y - o.image.height / 2 },
      { x: o.x + o.image.width / 2, y: o.y + o.image.height / 2 },
    ];
  } else if (o.type === 'label') {
    const w = Math.max(
      0.22,
      (o.text || '').replace(/\\[a-zA-Z]+/g, 'm').replace(/[$^_{}]/g, '').length * 0.16,
    );
    points = [
      { x: o.x - w / 2, y: o.y - 0.19 },
      { x: o.x + w / 2, y: o.y + 0.19 },
    ];
  }
  return boundsOf(points);
}
export function boundsOf(points) {
  if (!points.length) return null;
  let left = Infinity,
    bottom = Infinity,
    right = -Infinity,
    top = -Infinity;
  for (const p of points) {
    left = Math.min(left, p.x);
    bottom = Math.min(bottom, p.y);
    right = Math.max(right, p.x);
    top = Math.max(top, p.y);
  }
  return {
    left,
    bottom,
    right,
    top,
    width: right - left,
    height: top - bottom,
    x: (left + right) / 2,
    y: (top + bottom) / 2,
  };
}
export function combinedBounds(objects) {
  return boundsOf(
    objects.flatMap((o) => {
      const b = bounds(o);
      return [
        { x: b.left, y: b.bottom },
        { x: b.right, y: b.top },
      ];
    }),
  );
}
export function center(o) {
  const b = bounds(o);
  return { x: b.x, y: b.y };
}
export function translate(o, delta) {
  for (const [x, y] of [
    ['x', 'y'],
    ['x2', 'y2'],
    ['c1x', 'c1y'],
    ['c2x', 'c2y'],
  ]) {
    if (Number.isFinite(o[x])) o[x] += delta.x;
    if (Number.isFinite(o[y])) o[y] += delta.y;
  }
  if (o.points) o.points = o.points.map((p) => add(p, delta));
  return o;
}
// Use the same lines and cubic Béziers as the exported TikZ. Intersections
// and attachment positions must remain stable at every drawing zoom.
const edgeCache = new WeakMap();
function presetEdges(o) {
  const old = edgeCache.get(o);
  if (old && old.id === o.preset && old.x === o.x && old.y === o.y && old.x2 === o.x2 && old.y2 === o.y2)
    return old.edges;
  const edges = [];
  let first, last;
  for (const [op, ...n] of presetCommands(o.preset, o.x, o.y, o.x2, o.y2)) {
    const next = op === 'Z' ? first : { x: n.at(-2), y: n.at(-1) };
    if (op === 'M') first = next;
    else if (op === 'C')
      edges.push({
        type: 'curve',
        ...last,
        c1x: n[0],
        c1y: n[1],
        c2x: n[2],
        c2y: n[3],
        x2: next.x,
        y2: next.y,
      });
    else if (distance(last, next) > EPS) edges.push({ type: 'line', ...last, x2: next.x, y2: next.y });
    last = next;
  }
  edgeCache.set(o, { id: o.preset, x: o.x, y: o.y, x2: o.x2, y2: o.y2, edges });
  return edges;
}

const presetPorts = new Map();
function portsFor(id) {
  if (presetPorts.has(id)) return presetPorts.get(id);
  const edges = presetEdges({ preset: id, x: 0, y: 0, x2: 1, y2: 1 });
  const ports = [];
  for (const [name, dx, dy] of [
    ['east', 1, 0],
    ['west', -1, 0],
    ['north', 0, 1],
    ['south', 0, -1],
  ]) {
    const ray = { type: 'line', x: 0.5, y: 0.5, x2: 0.5 + 2 * dx, y2: 0.5 + 2 * dy };
    const hits = edges.flatMap((edge) => intersections(ray, edge));
    if (hits.length) {
      const p = hits.reduce((best, p) => (distance(ray, p) > distance(ray, best) ? p : best));
      ports.push({ name, ...p });
    }
  }
  let index = 0;
  for (const edge of edges) {
    for (const p of [start(edge), end(edge)]) {
      if (!ports.some((q) => distance(p, q) < 1e-7)) ports.push({ name: 'vertex-' + index++, ...p });
    }
  }
  presetPorts.set(id, ports);
  return ports;
}

export function presetHit(o, p, tolerance) {
  const size = Math.max(Math.abs(o.x2 - o.x), Math.abs(o.y2 - o.y));
  const steps = Math.min(96, Math.max(10, Math.ceil(Math.sqrt(size / Math.max(1e-6, tolerance)))));
  const contours = presetContours(o.preset, o.x, o.y, o.x2, o.y2, steps);
  let winding = 0;
  for (const points of contours) {
    const closed = points.length > 2 && distance(points[0], points.at(-1)) < EPS;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1],
        b = points[i];
      if (distance(p, projected(p, a, b)) <= tolerance) return true;
      if (!closed) continue;
      const side = cross(sub(b, a), sub(p, a));
      if (a.y <= p.y && b.y > p.y && side > 0) winding++;
      else if (a.y > p.y && b.y <= p.y && side < 0) winding--;
    }
  }
  return winding !== 0;
}
export function anchors(o) {
  const b = bounds(o),
    c = { x: b.x, y: b.y };
  const anchor = (id, p) => ({ ...p, ref: { id: o.id, anchor: id }, kind: id });
  if (isEdge(o))
    return [anchor('start', start(o)), anchor('end', end(o)), anchor('mid', onEdge(o, 0.5))];
  if (o.type === 'path') return (o.points || []).map((p, i) => anchor('vertex-' + i, p));
  const result = [anchor('center', c)];
  if (o.type === 'point' || o.type === 'label') return result;
  if (o.type === 'preset') {
    for (const p of portsFor(o.preset))
      result.push(anchor(p.name, { x: b.left + p.x * b.width, y: b.bottom + p.y * b.height }));
    return result;
  }
  for (const [k, p] of [
    ['east', { x: b.right, y: c.y }],
    ['west', { x: b.left, y: c.y }],
    ['north', { x: c.x, y: b.top }],
    ['south', { x: c.x, y: b.bottom }],
  ])
    result.push(anchor(k, p));
  if (o.type === 'rect')
    for (const [k, x, y] of [
      ['north east', b.right, b.top],
      ['north west', b.left, b.top],
      ['south east', b.right, b.bottom],
      ['south west', b.left, b.bottom],
    ])
      result.push(anchor(k, { x, y }));
  return result;
}
export function projected(p, a, b) {
  const v = sub(b, a),
    t = clamp(dot(sub(p, a), v) / (dot(v, v) || 1), 0, 1);
  return { ...lerp(a, b, t), t };
}
export function closestEdge(o, p) {
  if (o.type === 'curve') {
    let best,
      dist = Infinity;
    for (let i = 0; i < 48; i++) {
      const a = onEdge(o, i / 48),
        b = onEdge(o, (i + 1) / 48),
        q = projected(p, a, b),
        d = distance(p, q);
      if (d < dist) {
        dist = d;
        best = { ...q, t: (i + q.t) / 48 };
      }
    }
    return best;
  }
  return projected(p, start(o), end(o));
}
function lineIntersection(a, b, c, d) {
  const v = sub(b, a),
    w = sub(d, c),
    det = cross(v, w);
  if (Math.abs(det) < EPS) return [];
  const diff = sub(c, a),
    t = cross(diff, w) / det,
    u = cross(diff, v) / det;
  return t >= -EPS && t <= 1 + EPS && u >= -EPS && u <= 1 + EPS ? [add(a, mul(v, t))] : [];
}
function circleSegment(o, a, b) {
  const v = sub(b, a),
    w = sub(a, o),
    A = dot(v, v),
    B = 2 * dot(v, w),
    C = dot(w, w) - o.r * o.r;
  if (A < EPS) return [];
  const disc = B * B - 4 * A * C;
  if (disc < -EPS) return [];
  const root = Math.sqrt(Math.max(0, disc));
  return (root < EPS ? [-B / (2 * A)] : [(-B - root) / (2 * A), (-B + root) / (2 * A)])
    .filter((t) => t >= -EPS && t <= 1 + EPS)
    .map((t) => add(a, mul(v, t)));
}
function segments(o) {
  if (['line', 'arrow'].includes(o.type)) return [[start(o), end(o)]];
  if (o.type === 'path' || o.type === 'rect') {
    const b = bounds(o),
      p =
        o.type === 'path'
          ? [...(o.points || [])]
          : [
              { x: b.left, y: b.bottom },
              { x: b.right, y: b.bottom },
              { x: b.right, y: b.top },
              { x: b.left, y: b.top },
            ];
    if ((o.closed || o.type === 'rect') && p.length) p.push(p[0]);
    return p.slice(1).map((q, i) => [p[i], q]);
  }
  return [];
}
// Isolate polynomial roots between consecutive derivative roots. Testing the
// stationary values includes a double root where a curve just touches a shape.
function rootsOnInterval(coefficients, low, high) {
  const magnitude = Math.max(...coefficients.map(Math.abs));
  if (!magnitude) return [];
  const c = coefficients.map((n) => n / magnitude);
  while (c.length > 1 && Math.abs(c.at(-1)) < 1e-13) c.pop();
  if (c.length === 1) return [];
  if (c.length === 2) {
    const t = -c[0] / c[1];
    return t >= low - EPS && t <= high + EPS ? [clamp(t, low, high)] : [];
  }
  const derivative = c.slice(1).map((n, i) => n * (i + 1));
  const stops = [low, ...rootsOnInterval(derivative, low, high), high];
  const at = (t) => c.reduceRight((n, k) => n * t + k, 0);
  const roots = stops.filter((t) => Math.abs(at(t)) < 1e-11);
  for (let i = 1; i < stops.length; i++) {
    let a = stops[i - 1],
      b = stops[i],
      fa = at(a),
      fb = at(b);
    if (fa * fb >= 0) continue;
    for (let j = 0; j < 48; j++) {
      const mid = (a + b) / 2,
        fm = at(mid);
      if (fa * fm > 0) {
        a = mid;
        fa = fm;
      } else {
        b = mid;
      }
    }
    roots.push((a + b) / 2);
  }
  return roots.sort((a, b) => a - b).filter((t, i, all) => !i || t - all[i - 1] > 1e-7);
}
function squaredPolynomial(p) {
  const coefficients = Array(p.length * 2 - 1).fill(0);
  for (let i = 0; i < p.length; i++)
    for (let j = 0; j < p.length; j++) coefficients[i + j] += p[i] * p[j];
  return coefficients;
}
function ellipseIntersections(a, b) {
  const ax = a.rx ?? a.r,
    ay = a.ry ?? a.r,
    bx = b.rx ?? b.r,
    by = b.ry ?? b.r;
  if (Math.min(ax, ay, bx, by) < EPS) return [];
  const dx = a.x - b.x,
    dy = a.y - b.y,
    found = [];
  // Two half-angle charts avoid the infinite parameter at the western endpoint.
  for (const sign of [1, -1]) {
    const px = [dx + sign * ax, 0, dx - sign * ax].map((x) => x / bx);
    const py = [dy, sign * 2 * ay, dy].map((y) => y / by);
    const yy = squaredPolynomial(py),
      den = [1, 0, 2, 0, 1];
    const equation = squaredPolynomial(px).map((v, i) => v + yy[i] - den[i]);
    if (Math.max(...equation.map(Math.abs)) < 1e-13) continue;
    for (const t of rootsOnInterval(equation, -1, 1)) {
      const q = {
        x: a.x + (sign * ax * (1 - t * t)) / (1 + t * t),
        y: a.y + (sign * ay * 2 * t) / (1 + t * t),
      };
      if (!found.some((p) => distance(p, q) < 1e-6)) found.push(q);
    }
  }
  return found;
}
function bezierIntersections(curve, other) {
  const polynomial = (a, b, c, d) => [a, 3 * (b - a), 3 * (a - 2 * b + c), d - a + 3 * (b - c)];
  const xs = polynomial(curve.x, curve.c1x, curve.c2x, curve.x2);
  const ys = polynomial(curve.y, curve.c1y, curve.c2y, curve.y2);
  if (other.type === 'ellipse' || other.type === 'circle') {
    const rx = other.rx ?? other.r,
      ry = other.ry ?? other.r;
    if (Math.min(rx, ry) < EPS) return [];
    xs[0] -= other.x;
    ys[0] -= other.y;
    const xx = squaredPolynomial(xs.map((x) => x / rx)),
      yy = squaredPolynomial(ys.map((y) => y / ry));
    const equation = xx.map((n, i) => n + yy[i]);
    equation[0] -= 1;
    return rootsOnInterval(equation, 0, 1).map((t) => onEdge(curve, t));
  }
  const found = [];
  for (const [a, b] of segments(other)) {
    const v = sub(b, a);
    if (dot(v, v) < EPS) continue;
    const equation = xs.map((x, i) => x * v.y - ys[i] * v.x);
    equation[0] -= cross(a, v);
    for (const t of rootsOnInterval(equation, 0, 1)) {
      const p = onEdge(curve, t);
      if (distance(p, projected(p, a, b)) < 1e-7 && !found.some((q) => distance(p, q) < 1e-7))
        found.push(p);
    }
  }
  return found;
}
export function intersections(a, b) {
  if (a.type === 'preset' || b.type === 'preset') {
    const shape = a.type === 'preset' ? a : b;
    const other = a.type === 'preset' ? b : a;
    const hits = presetEdges(shape).flatMap((edge) => intersections(edge, other));
    return hits.filter((p, i) => hits.findIndex((q) => distance(p, q) < 1e-7) === i);
  }
  if (a.type === 'curve' || b.type === 'curve')
    return a.type === 'curve' ? bezierIntersections(a, b) : bezierIntersections(b, a);
  const conic = (o) => o.type === 'circle' || o.type === 'ellipse';
  if (conic(a) && conic(b) && (a.type === 'ellipse' || b.type === 'ellipse'))
    return ellipseIntersections(a, b);
  if (a.type === 'circle' && b.type === 'circle') {
    const delta = sub(b, a),
      d = Math.hypot(delta.x, delta.y);
    if (d < EPS || d > a.r + b.r + EPS || d < Math.abs(a.r - b.r) - EPS) return [];
    const x = (d * d + a.r * a.r - b.r * b.r) / (2 * d),
      y = Math.sqrt(Math.max(0, a.r * a.r - x * x));
    const v = mul(delta, 1 / d),
      foot = add(a, mul(v, x)),
      s = mul(perp(v), y);
    return y < EPS ? [foot] : [add(foot, s), sub(foot, s)];
  }
  if (b.type === 'circle') return intersections(b, a);
  if (a.type === 'ellipse' || b.type === 'ellipse') {
    const ellipse = a.type === 'ellipse' ? a : b,
      other = ellipse === a ? b : a;
    if (ellipse.rx <= EPS || ellipse.ry <= EPS) return [];
    const local = (p) => ({ x: (p.x - ellipse.x) / ellipse.rx, y: (p.y - ellipse.y) / ellipse.ry });
    const world = (p) => ({ x: ellipse.x + p.x * ellipse.rx, y: ellipse.y + p.y * ellipse.ry });
    const hits = segments(other).flatMap(([p, q]) =>
      circleSegment({ x: 0, y: 0, r: 1 }, local(p), local(q)).map(world),
    );
    return hits.filter((p, i) => hits.findIndex((q) => distance(p, q) < 1e-7) === i);
  }
  const lines = segments(b);
  const found =
    a.type === 'circle'
      ? lines.flatMap(([p, q]) => circleSegment(a, p, q))
      : segments(a).flatMap(([p, q]) => lines.flatMap(([r, s]) => lineIntersection(p, q, r, s)));
  return found.filter((p, i) => found.findIndex((q) => distance(q, p) < 1e-7) === i);
}
export function pointTangents(p, c) {
  const v = sub(p, c),
    d = dot(v, v),
    k = d - c.r * c.r;
  if (d < EPS || k < -EPS) return [];
  const foot = add(c, mul(v, (c.r * c.r) / d)),
    offset = mul(perp(v), (c.r * Math.sqrt(Math.max(0, k))) / d);
  return k < EPS ? [foot] : [add(foot, offset), sub(foot, offset)];
}
export function commonTangents(a, b) {
  const v = sub(b, a),
    d = dot(v, v);
  if (d < EPS) return [];
  const out = [];
  for (const sign of [1, -1]) {
    const dr = a.r - sign * b.r,
      h2 = d - dr * dr;
    if (h2 < -EPS) continue;
    for (const side of Math.abs(h2) < EPS ? [1] : [1, -1]) {
      const n = mul(add(mul(v, dr), mul(perp(v), side * Math.sqrt(Math.max(0, h2)))), 1 / d);
      out.push({
        from: add(a, mul(n, a.r)),
        to: add(b, mul(n, sign * b.r)),
        normal: n,
        side,
        sign,
      });
    }
  }
  return out;
}
export function resolveAnchor(objects, ref) {
  const o = objects.find((v) => v.id === ref?.id);
  if (!o || o.unresolved) return null;
  if (ref.anchor?.startsWith('contact-')) return o.contacts?.[Number(ref.anchor.slice(8))];
  if (ref.anchor === 'boundary')
    return add(o, {
      x: (o.rx ?? o.r) * Math.cos(ref.angle),
      y: (o.ry ?? o.r) * Math.sin(ref.angle),
    });
  if (ref.anchor === 'edge' && isEdge(o)) return onEdge(o, ref.t);
  return anchors(o).find((a) => a.kind === ref.anchor);
}
export function resolveRelations(objects) {
  const lookup = new Map(objects.map((o) => [o.id, o])),
    done = new Set(),
    visiting = new Set();
  function visit(o) {
    if (done.has(o.id)) return;
    if (visiting.has(o.id)) {
      o.unresolved = true;
      return;
    }
    visiting.add(o.id);
    delete o.unresolved;
    const c = o.constraint,
      refs = [o.startRef?.id, o.endRef?.id, o.anchorRef?.id, c?.a, c?.b].filter(Boolean);
    for (const id of refs) {
      const parent = lookup.get(id);
      if (parent) visit(parent);
    }
    const target = (key) => lookup.get(c?.[key]);
    if (c) {
      const a = target('a'),
        b = target('b');
      if (!a || a.unresolved || (c.b && (!b || b.unresolved))) o.unresolved = true;
      else if (c.type === 'intersection') {
        const pts = intersections(a, b),
          p = pts[c.branch] ?? (pts.length === 1 ? pts[0] : null);
        if (p) {
          o.x = p.x;
          o.y = p.y;
        } else o.unresolved = true;
      } else if (c.type === 'common-tangent') {
        const tangents = commonTangents(a, b),
          t =
            tangents.find((v) => v.side === c.side && v.sign === c.sign) ??
            tangents.find((v) => v.sign === c.sign && distance(v.from, v.to) < EPS);
        if (t) {
          // At coalescence both contact points coincide; retain the limiting line.
          const d = distance(t.from, t.to) < EPS ? perp(t.normal) : unit(sub(t.to, t.from));
          const extra = Math.max(0.35, distance(t.from, t.to) * 0.12);
          Object.assign(o, {
            x: t.from.x - d.x * extra,
            y: t.from.y - d.y * extra,
            x2: t.to.x + d.x * extra,
            y2: t.to.y + d.y * extra,
            contacts: [t.from, t.to],
          });
        } else o.unresolved = true;
      } else if (c.type === 'tangent-circle') {
        const radius = c.internal ? Math.abs(a.r - o.r) : a.r + o.r;
        translate(o, sub(add(a, mul({ x: Math.cos(c.angle), y: Math.sin(c.angle) }, radius)), o));
      } else if (c.type === 'align') {
        const p = center(a),
          q = center(o);
        translate(o, c.axis === 'x' ? { x: p.x - q.x, y: 0 } : { x: 0, y: p.y - q.y });
      }
    }
    for (const [key, x, y] of [
      ['startRef', 'x', 'y'],
      ['endRef', 'x2', 'y2'],
      ['anchorRef', 'x', 'y'],
    ]) {
      if (!o[key]) continue;
      const ref = o[key];
      let p;
      if (ref.anchor === 'tangent') {
        const shape = lookup.get(ref.id);
        const reference = key === 'endRef' ? start(o) : end(o);
        const candidates =
          shape?.type === 'circle' && !shape.unresolved ? pointTangents(reference, shape) : [];
        p = candidates[ref.branch] ?? (candidates.length === 1 ? candidates[0] : null);
      } else p = resolveAnchor(objects, ref);
      if (!p) {
        o.unresolved = true;
        continue;
      }
      o[x] = p.x + (o[key].dx || 0);
      o[y] = p.y + (o[key].dy || 0);
    }
    visiting.delete(o.id);
    done.add(o.id);
  }
  for (const o of objects) visit(o);
  return objects;
}
