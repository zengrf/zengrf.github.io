// Trilinear sampling locates crossing cells. Bracketed refinements on their
// edges evaluate the user's actual equation before a path point is accepted.
import { compileExpression } from './plot-math.mjs';
import { branchRegions } from './surface-definitions.mjs';

function program(expression) {
  const fn = compileExpression(expression);
  if (fn.variables.some((v) => !['x', 'y', 'z'].includes(v)))
    throw new Error('Use x, y and z in the spatial formula.');
  return fn;
}
export function validateSpatialExpression(expression) {
  program(expression);
}
const interp = (a, b, f) => a.map((v, i) => v + (b[i] - v) * f);
export function vectorField(o, interactive, draw) {
  const [fx, fy, fz] = [o.fx, o.fy, o.fz].map(program);
  const count = interactive ? Math.min(o.grid, 5) : o.grid;
  const samples = o.min.map((v, k) =>
    v === o.max[k] ? [v] : Array.from({ length: count }, (_, i) => v + ((o.max[k] - v) * i) / (count - 1)),
  );
  for (const x of samples[0])
    for (const y of samples[1])
      for (const z of samples[2]) {
        const vars = { x, y, z };
        const vector = [fx.evaluate(vars), fy.evaluate(vars), fz.evaluate(vars)];
        const norm = Math.hypot(...vector);
        if (!Number.isFinite(norm) || norm < 1e-12) continue;
        const tail = [x, y, z],
          length = o.factor / (o.unit ? norm : 1);
        const tip = tail.map((v, i) => v + length * vector[i]);
        if (tip.every((v) => Number.isFinite(v) && Math.abs(v) <= 1e5)) draw([tail, tip], { arrow: true });
      }
}

// Emit maximal polylines so a single contour is one editable TikZ path.
function joinSegments(segments, draw) {
  const adj = new Map(),
    used = new Set();
  function add(p, s) {
    if (!adj.has(p)) adj.set(p, []);
    adj.get(p).push(s);
  }
  for (const s of segments) {
    if (s[0] === s[1]) continue;
    add(s[0], s);
    add(s[1], s);
  }
  function walk(p, s) {
    const run = [p];
    while (s && !used.has(s)) {
      used.add(s);
      p = s[0] === p ? s[1] : s[0];
      run.push(p);
      const next = adj.get(p);
      s = next.length === 2 ? next.find((t) => !used.has(t)) : null;
    }
    if (run.length > 1) draw(run);
  }
  for (const [p, edges] of adj) if (edges.length !== 2) for (const s of edges) if (!used.has(s)) walk(p, s);
  for (const [p, edges] of adj) for (const s of edges) if (!used.has(s)) walk(p, s);
}
export function implicitMesh(o, interactive, draw) {
  const fn = program(o.expression),
    regions = branchRegions(o.expression);
  const n = interactive ? Math.min(o.samples, 12) : o.samples,
    g = interactive ? Math.min(o.grid, 8) : o.grid;
  let seq = 0,
    any = false;
  function sample(p) {
    const vars = { x: p[0], y: p[1], z: p[2] };
    return { p, f: fn.evaluate(vars) - o.level, region: regions?.(vars), id: seq++ };
  }
  function crossing(a, b) {
    if (!Number.isFinite(a.f) || !Number.isFinite(b.f) || a.region !== b.region || a.f <= 0 === b.f <= 0)
      return null;
    if (a.f === 0) return a.p;
    if (b.f === 0) return b.p;
    const threshold = Math.max(1e-12, Math.min(Math.abs(a.f), Math.abs(b.f)) * 1e-6);
    let lo = a,
      hi = b,
      best = Math.abs(a.f) < Math.abs(b.f) ? a : b;
    for (let i = 0; i < 18; i++) {
      const t = i % 3 === 2 ? 0.5 : Math.max(0.01, Math.min(0.99, lo.f / (lo.f - hi.f)));
      const m = sample(interp(lo.p, hi.p, t));
      if (!Number.isFinite(m.f) || m.region !== a.region) return null;
      if (Math.abs(m.f) < Math.abs(best.f)) best = m;
      if (Math.abs(m.f) <= threshold) return m.p;
      if (lo.f < 0 === m.f < 0) lo = m;
      else hi = m;
    }
    // A jump or pole can change sign without ever approaching a zero.
    return Math.abs(best.f) < Math.min(Math.abs(a.f), Math.abs(b.f)) * 0.001 ? best.p : null;
  }
  function edges() {
    const cache = new Map();
    return (a, b) => {
      const key = a.id < b.id ? a.id + ',' + b.id : b.id + ',' + a.id;
      if (!cache.has(key)) cache.set(key, crossing(a, b));
      return cache.get(key);
    };
  }
  const coordinate = (k, r) => o.min[k] + (o.max[k] - o.min[k]) * r;
  for (let k = 0; k < 3; k++) {
    const a = (k + 1) % 3,
      b = (k + 2) % 3;
    for (let s = 0; s <= g; s++) {
      const grid = Array.from({ length: n + 1 }, (_, j) =>
        Array.from({ length: n + 1 }, (_, i) => {
          const p = [0, 0, 0];
          p[k] = coordinate(k, s / g);
          p[a] = coordinate(a, i / n);
          p[b] = coordinate(b, j / n);
          return sample(p);
        }),
      );
      const edge = edges(),
        segments = [];
      for (let j = 0; j < n; j++)
        for (let i = 0; i < n; i++) {
          const corners = [grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i]];
          if (corners.some((v) => !Number.isFinite(v.f) || v.region !== corners[0].region)) continue;
          const hits = corners.map((v, q) => edge(v, corners[(q + 1) % 4])).filter(Boolean);
          if (hits.length === 2) segments.push(hits);
          if (hits.length === 4) {
            const mid = sample(interp(corners[0].p, corners[2].p, 0.5));
            if (!Number.isFinite(mid.f) || mid.region !== corners[0].region) continue;
            const [w, x, y, z] = hits;
            if (mid.f <= 0 === corners[0].f <= 0) segments.push([w, x], [y, z]);
            else segments.push([w, z], [x, y]);
          }
        }
      joinSegments(segments, (points) => {
        draw(points);
        any = true;
      });
    }
  }
  if (o.fill) {
    const edge = edges(),
      tets = [
        [0, 1, 3, 7],
        [0, 3, 2, 7],
        [0, 2, 6, 7],
        [0, 6, 4, 7],
        [0, 4, 5, 7],
        [0, 5, 1, 7],
      ];
    const m = interactive ? Math.min(7, n) : Math.min(16, n);
    const layer = (k) =>
      Array.from({ length: m + 1 }, (_, j) =>
        Array.from({ length: m + 1 }, (_, i) =>
          sample([coordinate(0, i / m), coordinate(1, j / m), coordinate(2, k / m)]),
        ),
      );
    let bottom = layer(0);
    for (let k = 0; k < m; k++) {
      const top = layer(k + 1);
      for (let j = 0; j < m; j++)
        for (let i = 0; i < m; i++) {
          const cube = [
            bottom[j][i],
            bottom[j][i + 1],
            bottom[j + 1][i],
            bottom[j + 1][i + 1],
            top[j][i],
            top[j][i + 1],
            top[j + 1][i],
            top[j + 1][i + 1],
          ];
          if (cube.every((v) => v.f <= 0) || cube.every((v) => v.f > 0)) continue;
          for (const indices of tets) {
            const tetra = indices.map((idx) => cube[idx]);
            if (tetra.some((v) => !Number.isFinite(v.f) || v.region !== tetra[0].region)) continue;
            const inside = tetra.filter((v) => v.f <= 0),
              outside = tetra.filter((v) => v.f > 0);
            if (!inside.length || !outside.length) continue;
            const hits =
              inside.length === 2
                ? [
                    edge(inside[0], outside[0]),
                    edge(inside[0], outside[1]),
                    edge(inside[1], outside[1]),
                    edge(inside[1], outside[0]),
                  ]
                : inside.length === 1
                  ? outside.map((v) => edge(inside[0], v))
                  : inside.map((v) => edge(outside[0], v));
            if (hits.every(Boolean) && new Set(hits).size >= 3) {
              draw(hits, { width: 0, closed: true, fill: o.fill });
              any = true;
            }
          }
        }
      bottom = top;
    }
  }
  if (!any) throw new Error('No implicit surface was sampled. Check its level, domain or resolution.');
}
