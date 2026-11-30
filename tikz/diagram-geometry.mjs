const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const mix = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
const add = (p, v, s) => ({ x: p.x + v.x * s, y: p.y + v.y * s });
const norm = (v) => {
  const d = Math.hypot(v.x, v.y) || 1;
  return { x: v.x / d, y: v.y / d };
};
const left = (v) => ({ x: v.y, y: -v.x });
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const rect = (p, w, h) => ({ x: p.x - w / 2, y: p.y - h / 2, width: w, height: h });
const contains = (r, p) => p.x >= r.x && p.x <= r.x + r.width && p.y >= r.y && p.y <= r.y + r.height;
const inflate = (r, g) => ({ x: r.x - g, y: r.y - g, width: r.width + 2 * g, height: r.height + 2 * g });
const intersects = (a, b) =>
  a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
function lengthInPixels(raw) {
  const m = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*(em|ex|pt|pc|bp|dd|cc|sp|mm|cm|in|px)$/.exec(raw);
  const pt = 2.21;
  return m
    ? Number(m[1]) *
        {
          em: 22.1,
          ex: 9.53,
          pt,
          pc: 12 * pt,
          bp: (pt * 72.27) / 72,
          dd: (pt * 1238) / 1157,
          cc: (12 * pt * 1238) / 1157,
          sp: pt / 65536,
          mm: (pt * 72.27) / 25.4,
          cm: (pt * 72.27) / 2.54,
          in: pt * 72.27,
          px: 1,
        }[m[2]]
    : null;
}
function separation(raw, horizontal) {
  const presets = { tiny: 0.25, small: 0.5, scriptsize: 0.75, normal: 1, large: 1.5, huge: 2 };
  const parts = String(raw ?? '')
    .trim()
    .replace(/[{}]/g, '')
    .split(',');
  const s = parts[0].trim(),
    def = (horizontal ? 2.4 : 1.8) * 22.1;
  return {
    gap: clamp(Object.hasOwn(presets, s) ? def * presets[s] : (lengthInPixels(s) ?? def), 2, 1600),
    fixed: parts.some((part) => part.trim() === 'between origins'),
  };
}
function gridAxis(sizes, defaultSize, { gap, fixed }) {
  if (fixed) return { position: (i) => i * gap, nearest: (x) => Math.round(x / gap) };
  const pitch = defaultSize + gap,
    keys = [...sizes.keys()].sort((a, b) => a - b),
    prefix = [0];
  for (const k of keys) prefix.push(prefix.at(-1) + Math.max(0, sizes.get(k) - defaultSize));
  const base = (i) => {
    let lo = 0,
      hi = keys.length;
    while (lo < hi) {
      const m = Math.floor((lo + hi) / 2);
      if (keys[m] < i) lo = m + 1;
      else hi = m;
    }
    return i * pitch + prefix[lo] + (keys[lo] === i ? (prefix[lo + 1] - prefix[lo]) / 2 : 0);
  };
  const zero = base(0),
    position = (i) => base(i) - zero;
  function nearest(x) {
    let lo = Math.floor((x + zero - prefix.at(-1)) / pitch) - 1,
      hi = Math.ceil((x + zero) / pitch) + 1;
    while (hi - lo > 1) {
      const m = Math.floor((lo + hi) / 2);
      if (position(m) < x) lo = m;
      else hi = m;
    }
    return x - position(lo) <= position(hi) - x ? lo : hi;
  }
  return { position, nearest };
}
function cubic(c, t) {
  const u = 1 - t,
    p = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t],
    v = [-3 * u * u, 3 * u * (u - 2 * t), 3 * t * (2 * u - t), 3 * t * t];
  let x = 0,
    y = 0,
    dx = 0,
    dy = 0;
  for (let i = 0; i < 4; i++) {
    x += p[i] * c[i].x;
    y += p[i] * c[i].y;
    dx += v[i] * c[i].x;
    dy += v[i] * c[i].y;
  }
  return { x, y, dx, dy };
}
function cut(c, a, b) {
  const p = cubic(c, a),
    q = cubic(c, b),
    h = (b - a) / 3;
  return [p, { x: p.x + p.dx * h, y: p.y + p.dy * h }, { x: q.x - q.dx * h, y: q.y - q.dy * h }, q];
}
// Clip the actual Bézier to the glyph's padded box, including on self-loops.
function exitTime(c, box, backwards) {
  const start = backwards ? 1 : 0,
    direction = backwards ? -1 : 1;
  if (!contains(box, cubic(c, start))) return start;
  let a = start;
  for (let i = 1; i <= 36; i++) {
    let b = start + (direction * i) / 36;
    if (!contains(box, cubic(c, b))) {
      for (let j = 0; j < 16; j++) {
        const m = (a + b) / 2;
        if (contains(box, cubic(c, m))) a = m;
        else b = m;
      }
      return (a + b) / 2;
    }
    a = b;
  }
  return backwards ? 0 : 1;
}
const fmt = (n) => Number(n.toFixed(3));
const pair = (p) => fmt(p.x) + ' ' + fmt(p.y);
export const cubicPath = (c) => 'M' + pair(c[0]) + ' C' + pair(c[1]) + ' ' + pair(c[2]) + ' ' + pair(c[3]);
function parametric(c) {
  const count = 32,
    lengths = [0];
  let before = c[0];
  for (let i = 1; i <= count; i++) {
    const p = cubic(c, i / count);
    lengths[i] = lengths[i - 1] + dist(before, p);
    before = p;
  }
  function time(fraction) {
    const target = clamp(Number(fraction) || 0, 0, 1) * lengths[count];
    let lo = 0,
      hi = count;
    while (hi - lo > 1) {
      const mid = (hi + lo) >> 1;
      if (lengths[mid] < target) lo = mid;
      else hi = mid;
    }
    return (lo + (target - lengths[lo]) / (lengths[hi] - lengths[lo] || 1)) / count;
  }
  return {
    c,
    d: cubicPath(c),
    at: (t) => cubic(c, time(t)),
    subcurve: (a, b) => cut(c, time(a), time(b)),
    length: lengths[count],
  };
}
function route(from, to, a, loop) {
  let c;
  if (loop) {
    const rotation = (-(Number.isFinite(Number(a.loopAngle)) ? Number(a.loopAngle) : 90) * Math.PI) / 180;
    const alone = { x: Math.cos(rotation), y: Math.sin(rotation) },
      side = left(alone),
      p = from.p;
    const reach =
      (Math.abs(alone.x) * from.box.width) / 2 +
      (Math.abs(alone.y) * from.box.height) / 2 +
      (lengthInPixels(a.loopDistance) ?? 56);
    const wing = 33 + Math.min(29, Math.max(from.box.width, from.box.height) * 0.27);
    const tip = add(p, alone, reach);
    c = [p, add(tip, side, wing), add(tip, side, -wing), p];
  } else {
    const length = dist(from.p, to.p);
    if (length < 0.01) return null;
    const axis = norm({ x: to.p.x - from.p.x, y: to.p.y - from.p.y }),
      normal = left(axis);
    const offset = clamp(Number(a.shift) || 0, -15, 15) * 5;
    const p = add(from.p, normal, offset),
      q = add(to.p, normal, offset);
    const bend = (clamp(Number(a.bend) || 0, -150, 150) * Math.PI) / 180;
    const controlLength = length / (3 * Math.max(0.55, Math.cos(bend)));
    const exactHeight = Number.isFinite(a.curveHeightPt);
    const along = exactHeight ? length * 0.35 : controlLength * Math.cos(bend),
      rise = exactHeight ? -2.21 * a.curveHeightPt : controlLength * Math.sin(bend);
    c = [p, add(add(p, axis, along), normal, rise), add(add(q, axis, -along), normal, rise), q];
  }
  const start = exitTime(c, inflate(from.box, 2), false),
    end = exitTime(c, inflate(to.box, 2), true);
  if (end <= start + 0.001) return null;
  const visible = parametric(cut(c, start, end));
  const f = clamp(
    (Number(a.shortenStart) || 0) / 100 + (2.21 * (Number(a.shortenStartPt) || 0)) / visible.length,
    0,
    0.99,
  );
  const g = clamp(
    1 - (Number(a.shortenEnd) || 0) / 100 - (2.21 * (Number(a.shortenEndPt) || 0)) / visible.length,
    0.01,
    1,
  );
  return f >= g ? null : f || g !== 1 ? parametric(visible.subcurve(f, g)) : visible;
}
export function diagramLayout(model, measure) {
  const rows = new Map(),
    cols = new Map(),
    boxes = new Map(),
    nodes = new Map(),
    routes = new Map(),
    labels = [];
  const byId = new Map(model.arrows.map((a) => [a.id, a]));
  for (const n of model.nodes) {
    const m = measure(n.label || '', 'node');
    const w = Math.max(16, m.width + 10),
      h = Math.max(21, m.height + 9);
    rows.set(n.row, Math.max(rows.get(n.row) || 0, h + 2 * Math.abs(m.axisOffset || 0)));
    cols.set(n.col, Math.max(cols.get(n.col) || 0, w));
    nodes.set(n.id, { metrics: m, n, w, h });
  }
  const x = gridAxis(cols, 20, separation(model.colSep, true)),
    y = gridAxis(rows, 24, separation(model.rowSep, false));
  const gridPoint = (row, col) => ({ x: x.position(col), y: y.position(row) });
  const cellAt = (cx, cy) => ({ row: y.nearest(cy), col: x.nearest(cx) });
  let minX = Infinity,
    maxX = -Infinity,
    minY = Infinity,
    maxY = -Infinity;
  const include = (r) => {
    minX = Math.min(minX, r.x);
    minY = Math.min(minY, r.y);
    maxX = Math.max(maxX, r.x + r.width);
    maxY = Math.max(maxY, r.y + r.height);
  };
  for (const [id, n] of nodes) {
    n.p = gridPoint(n.n.row, n.n.col);
    // tikz-cd aligns the math axes of objects in a row. Descenders and
    // superscripts can move a glyph's visible center away from that axis.
    n.center = { x: n.p.x, y: n.p.y + (n.metrics.axisOffset || 0) };
    const box = rect(n.center, n.w, n.h);
    boxes.set(id, box);
    include(box);
  }
  const visiting = new Set();
  function endpoint(id, pos) {
    const node = nodes.get(id);
    if (node) return { p: node.p, box: boxes.get(id) };
    const edge = shape(id);
    if (!edge) return null;
    const p = edge.at(Number.isFinite(pos) ? pos : 0.5);
    return { p, box: rect(p, 2, 2) };
  }
  function shape(id) {
    if (routes.has(id)) return routes.get(id);
    if (visiting.has(id) || visiting.size > 100) return null;
    const a = byId.get(id);
    if (!a) return null;
    visiting.add(id);
    const from = endpoint(a.from, a.fromPosition),
      to = endpoint(a.to, a.toPosition);
    visiting.delete(id);
    const geom = from && to ? route(from, to, a, a.from === a.to) : null;
    routes.set(id, geom);
    if (geom)
      for (let i = 0; i <= 24; i++) {
        const p = geom.at(i / 24);
        include(rect(p, 11, 11));
      }
    return geom;
  }
  model.arrows.forEach((a) => shape(a.id));
  const occupied = [...boxes.values()];
  for (const a of model.arrows) {
    const shape = routes.get(a.id);
    if (!shape) continue;
    for (const [index, label] of [a, ...(a.extraLabels || [])].entries()) {
      if (!label.label) continue;
      const m = measure(label.label, a.style === 'phantom' ? 'node' : 'arrow'),
        t = Number.isFinite(label.position) ? clamp(label.position, 0.01, 0.99) : 0.5;
      const p = shape.at(t),
        n = left(norm({ x: p.dx, y: p.dy }));
      const side = a.style === 'phantom' || label.side === 'center' ? 0 : label.side === 'right' ? -1 : 1;
      let center = p,
        box = rect(p, m.width + 4, m.height + 3);
      if (side) {
        // Distance from the shaft to the near corner of an upright math label.
        const extent = (Math.abs(n.x) * m.width) / 2 + (Math.abs(n.y) * m.height) / 2;
        for (const padding of [5.5, 10.5, 16, 23, 31]) {
          center = add(p, n, side * (extent + padding));
          box = rect(center, m.width + 4, m.height + 3);
          if (!occupied.some((r) => intersects(box, r))) break;
        }
      }
      labels.push({ arrow: a, index, label, metrics: m, center, box });
      occupied.push(box);
      include(box);
    }
  }
  if (!Number.isFinite(minX)) {
    minX = minY = -20;
    maxX = maxY = 20;
  }
  return {
    nodes,
    routes,
    labels,
    gridPoint,
    cellAt,
    nodeBox: (id) => boxes.get(id),
    pointOf: (id) => nodes.get(id)?.p || routes.get(id)?.at(0.5),
    edgeAt: (id, t) => routes.get(id)?.at(t),
    bounds: { x: minX - 18, y: minY - 18, width: maxX - minX + 36, height: maxY - minY + 36 },
  };
}
