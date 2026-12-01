import { surfaceDefinition, surfaceDefaults, surfacePresets } from './surface-definitions.mjs';
export { surfaceDefaults, surfacePresets, surfacePoint } from './surface-definitions.mjs';

export const surfaceMarker = '% !tikz-studio-surface ';
const fmt = (n) => String(Number(n.toFixed(5)));
const tau = 2 * Math.PI;
const lerp = (a, b, t) => a + (b - a) * t;
const distance2 = (a, b) => a.reduce((s, v, i) => s + (v - b[i]) ** 2, 0);

// An orthonormal, right-handed camera. Its first two rows are exactly the
// three basis vectors supplied to TikZ. Larger depth is nearer the viewer.
function camera(p) {
  const az = (p.azimuth * tau) / 360,
    el = (p.elevation * tau) / 360;
  const ca = Math.cos(az),
    sa = Math.sin(az),
    ce = Math.cos(el),
    se = Math.sin(el);
  const project = ([x, y, z]) => [
    -sa * x + ca * y,
    -ca * se * x - sa * se * y + ce * z,
    ca * ce * x + sa * ce * y + se * z,
  ];
  return {
    project,
    basis: [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ].map((v) => project(v).slice(0, 2)),
  };
}
function limits() {
  return { left: Infinity, right: -Infinity, bottom: Infinity, top: -Infinity };
}
function include(box, x, y) {
  box.left = Math.min(box.left, x);
  box.right = Math.max(box.right, x);
  box.bottom = Math.min(box.bottom, y);
  box.top = Math.max(box.top, y);
}
const style = {
  u: { ink: '#236a70', width: 1.12, dash: null },
  v: { ink: '#517c79', width: 0.88, dash: null },
  outline: { ink: '#184d55', width: 1.45, dash: null },
  back: { ink: '#9caca9', width: 0.65, dash: '2.4 2.6' },
  axis: { ink: '#765640', width: 0.75, dash: null },
};

// Use a second, denser triangular mesh only for visibility. The spatial bins
// index projected triangles; depth is interpolated at the actual query point.
function occlusion(meshes, box, tolerance, bins) {
  const store = Array.from({ length: bins * bins }, () => []);
  const bx = (x) =>
    Math.max(0, Math.min(bins - 1, Math.floor(((x - box.left) * bins) / (box.right - box.left || 1))));
  const by = (y) =>
    Math.max(0, Math.min(bins - 1, Math.floor(((y - box.bottom) * bins) / (box.top - box.bottom || 1))));
  function add(a, b, c) {
    if (!a || !b || !c || a.region !== b.region || b.region !== c.region) return;
    const ax = b[0] - a[0],
      ay = b[1] - a[1],
      az = b[2] - a[2],
      cx = c[0] - a[0],
      cy = c[1] - a[1],
      cz = c[2] - a[2];
    const det = ax * cy - ay * cx;
    if (Math.abs(det) < 1e-12) return;
    const tri = { a, ax, ay, az, cx, cy, cz, det };
    const right = bx(Math.max(a[0], b[0], c[0])),
      top = by(Math.max(a[1], b[1], c[1]));
    for (let y = by(Math.min(a[1], b[1], c[1])); y <= top; y++)
      for (let x = bx(Math.min(a[0], b[0], c[0])); x <= right; x++) store[y * bins + x].push(tri);
  }
  for (const m of meshes)
    for (let j = 0; j + 1 < m.length; j++)
      for (let i = 0; i + 1 < m[j].length; i++) {
        const a = m[j][i],
          b = m[j][i + 1],
          c = m[j + 1][i + 1],
          d = m[j + 1][i];
        add(a, b, c);
        add(a, c, d);
      }
  return ([x, y, z]) =>
    store[by(y) * bins + bx(x)].some((t) => {
      const dx = x - t.a[0],
        dy = y - t.a[1];
      const b = (dx * t.cy - dy * t.cx) / t.det,
        c = (t.ax * dy - t.ay * dx) / t.det;
      return b >= -1e-7 && c >= -1e-7 && b + c <= 1.0000001 && t.a[2] + b * t.az + c * t.cz > z + tolerance;
    });
}
// Preserve original 3D sample coordinates and discard only points whose
// distance from the chord is below the physical tolerance (including depth).
function simplify(points, epsilon) {
  if (points.length < 3) return points;
  const out = [points[0]],
    threshold = epsilon * epsilon;
  function span(i, j) {
    const a = points[i],
      b = points[j],
      v = b.map((d, k) => d - a[k]),
      length = distance2(a, b);
    let best = threshold,
      which = -1;
    for (let n = i + 1; n < j; n++) {
      const d = points[n],
        t = length ? Math.max(0, Math.min(1, v.reduce((s, x, k) => s + (d[k] - a[k]) * x, 0) / length)) : 0;
      const err = d.reduce((s, x, k) => s + (x - a[k] - t * v[k]) ** 2, 0);
      if (err > best) {
        best = err;
        which = n;
      }
    }
    if (which !== -1) {
      span(i, which);
      span(which, j);
    } else out.push(b);
  }
  span(0, points.length - 1);
  return out;
}
// Chain the cell crossings of a zero projected Jacobian into smooth apparent
// contours. A change of sign along the sampling lattice marks a silhouette.
function silhouetteCurves(mesh) {
  const ny = mesh.length - 1,
    nx = mesh[0].length - 1;
  const signs = mesh.map((row, j) =>
    row.map((q, i) => {
      const a = row[Math.max(0, i - 1)],
        b = row[Math.min(nx, i + 1)],
        c = mesh[Math.max(0, j - 1)][i],
        d = mesh[Math.min(ny, j + 1)][i];
      if (!q || !a || !b || !c || !d) return NaN;
      return (b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0]);
    }),
  );
  const adjacency = new Map();
  const key = (p) => p.map((n) => Math.round(n * 1e6)).join(',');
  function connect(a, b) {
    const ka = key(a),
      kb = key(b);
    if (ka === kb) return;
    for (const [k, p, other] of [
      [ka, a, kb],
      [kb, b, ka],
    ]) {
      if (!adjacency.has(k)) adjacency.set(k, { p, edges: new Set() });
      adjacency.get(k).edges.add(other);
    }
  }
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const cell = [
          [i, j],
          [i + 1, j],
          [i + 1, j + 1],
          [i, j + 1],
        ],
        intersections = [];
      for (let k = 0; k < 4; k++) {
        const [x, y] = cell[k],
          [u, v] = cell[(k + 1) % 4],
          a = signs[y][x],
          b = signs[v][u];
        if (!Number.isFinite(a) || !Number.isFinite(b) || a < 0 === b < 0) continue;
        const t = a / (a - b);
        intersections.push([lerp(x, u, t) / nx, lerp(y, v, t) / ny]);
      }
      for (let k = 1; k < intersections.length; k += 2) connect(intersections[k - 1], intersections[k]);
    }
  const chains = [];
  function walk(id) {
    const points = [];
    while (id !== undefined) {
      const node = adjacency.get(id);
      points.push(node.p);
      const next = node.edges.values().next().value;
      if (next !== undefined) {
        node.edges.delete(next);
        adjacency.get(next).edges.delete(id);
      }
      id = next;
    }
    if (points.length > 2) chains.push(points);
  }
  for (const [id, n] of adjacency) if (n.edges.size === 1) walk(id);
  for (const [id, n] of adjacency) while (n.edges.size) walk(id);
  return chains;
}

export function surfaceScene(config, options) {
  return surfaceDefinitionScene(surfaceDefinition(config), options);
}
export function surfaceDefinitionScene(
  m,
  { thumbnail = false, interactive = false, orbiting = false, visitWorldMesh } = {},
) {
  const { p, point } = m,
    { project, basis } = camera(p);
  const meshBounds = limits(),
    bounds = limits(),
    worldLow = [Infinity, Infinity, Infinity],
    worldHigh = [-Infinity, -Infinity, -Infinity],
    meshes = [];
  const fast = thumbnail || interactive;
  // During an orbit the displayed camera changes on every frame. Keep the
  // source equations and domain checks at every vertex, with a coarser depth
  // mesh until the editor draws its full-resolution frame on pointer release.
  const n = orbiting ? 10 : fast ? 20 : 40,
    vertical = orbiting ? 7 : fast ? 14 : 28;
  let near = -Infinity,
    far = Infinity;
  for (let part = 0; part < m.patches; part++) {
    const worldMesh = visitWorldMesh && Array.from({ length: vertical + 1 }, () => []);
    const mesh = Array.from({ length: vertical + 1 }, (_, j) =>
      Array.from({ length: n + 1 }, (_, i) => {
        const xyz = point(i / n, j / vertical, part);
        if (worldMesh) worldMesh[j].push(xyz);
        if (!xyz) return null;
        xyz.forEach((v, k) => {
          worldLow[k] = Math.min(worldLow[k], v);
          worldHigh[k] = Math.max(worldHigh[k], v);
        });
        const q = project(xyz);
        if (xyz.region !== undefined) q.region = xyz.region;
        include(meshBounds, q[0], q[1]);
        near = Math.max(near, q[2]);
        far = Math.min(far, q[2]);
        return q;
      }),
    );
    meshes.push(mesh);
    if (visitWorldMesh) visitWorldMesh(worldMesh);
  }
  if (!Number.isFinite(meshBounds.left)) throw new Error('No visible surface in these coordinate ranges.');
  const span = Math.max(
    meshBounds.right - meshBounds.left,
    meshBounds.top - meshBounds.bottom,
    near - far,
    1e-4,
  );
  const hidden = occlusion(meshes, meshBounds, span * (fast ? 0.012 : 0.004), orbiting ? 12 : 32);
  const paths = [],
    axes = [],
    epsilon = span * (thumbnail ? 0.004 : interactive ? 0.002 : 0.00095);
  function append(xyz, kind, back = false) {
    if (xyz.length < 2 || (back && (thumbnail || kind === 'outline'))) return;
    xyz = simplify(xyz, epsilon);
    if (xyz.length === 2 && distance2(xyz[0], xyz[1]) < 1e-14) return;
    const points = xyz.map((v) => project(v).slice(0, 2));
    points.forEach(([x, y]) => include(bounds, x, y));
    const d = points.map(([x, y], i) => (i ? 'L' : 'M') + fmt(x) + ' ' + fmt(y)).join(' ');
    paths.push({ kind, back, ...style[back ? 'back' : kind], xyz, points, d });
  }
  function drawParam(uv, part, kind) {
    let current = [],
      back = false;
    function flush() {
      append(current, kind, back);
      current = [];
    }
    const sample = ([u, v]) => point(u, v, part);
    const custom = p.id === 'custom-graph';
    function segment(a, b, qa, qb, depth) {
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
        qm = sample(mid);
      const acrossPole = qa && qb && qm && (qa.region !== qb.region || qa.region !== qm.region);
      if (
        custom &&
        depth < 4 &&
        (qa || qb || qm) &&
        (!qa || !qb || !qm || acrossPole || Math.abs(qm[2] - (qa[2] + qb[2]) / 2) > (p.zmax - p.zmin) * 0.016)
      ) {
        segment(a, mid, qa, qm, depth + 1);
        segment(mid, b, qm, qb, depth + 1);
        return;
      }
      if (
        !qa ||
        !qb ||
        !qm ||
        acrossPole ||
        (custom && Math.abs(qm[2] - (qa[2] + qb[2]) / 2) > (p.zmax - p.zmin) * 0.12)
      ) {
        flush();
        return;
      }
      const isBack = hidden(project(qm));
      if (current.length && back !== isBack) flush();
      if (!current.length) {
        back = isBack;
        current.push(qa);
      }
      current.push(qb);
    }
    let last = sample(uv[0]);
    for (let i = 1; i < uv.length; i++) {
      const next = sample(uv[i]);
      segment(uv[i - 1], uv[i], last, next, 0);
      last = next;
    }
    flush();
  }
  const density = thumbnail ? 4 : orbiting ? Math.min(6, p.grid) : p.grid;
  for (let part = 0; part < m.patches; part++) {
    for (const fixedU of [true, false]) {
      const periodicFixed = fixedU ? m.wrapU : m.wrapV,
        periodicVary = fixedU ? m.wrapV : m.wrapU;
      const count = density * (periodicFixed ? 2 : 1);
      const authoredSteps = m.samples ?? (periodicVary ? 72 : 48);
      const steps = orbiting ? Math.min(16, authoredSteps) : fast
        ? Math.min(m.samples ? 32 : (periodicVary ? 36 : 24), authoredSteps)
        : authoredSteps;
      for (let k = 0; k <= count - (periodicFixed ? 1 : 0); k++) {
        const border = !periodicFixed && (k === 0 || k === count);
        const uv = Array.from({ length: steps + 1 }, (_, j) =>
          fixedU ? [k / count, j / steps] : [j / steps, k / count],
        );
        drawParam(uv, part, border ? 'outline' : fixedU ? 'u' : 'v');
      }
    }
    for (const uv of silhouetteCurves(meshes[part])) drawParam(uv, part, 'outline');
  }
  if (!paths.length) throw new Error('No visible mesh curves in these coordinate ranges.');
  if (p.axes)
    for (let k = 0; k < 3; k++) {
      const radius = Math.max(Math.abs(worldLow[k]), Math.abs(worldHigh[k]), span * 0.08);
      const tail = [0, 0, 0],
        tip = [0, 0, 0];
      // On a one-sided surface the empty half-axis only needs a short stub.
      tail[k] = Math.min(-radius * 0.12, worldLow[k] * 1.1);
      tip[k] = Math.max(radius * 0.18, worldHigh[k] * 1.14);
      append([tail, tip], 'axis');
      const label = tip.map((v) => v * 1.065),
        [x, y] = project(label);
      axes.push({ label: 'xyz'[k], x, y, xyz: label });
      include(bounds, x, y);
    }
  paths.sort((a, b) => order(a) - order(b));
  return { paths, bounds, axes, basis };
}
function order(p) {
  return p.kind === 'axis' ? 0 : p.back ? 1 : p.kind === 'outline' ? 3 : 2;
}

const colors = { u: '236A70', v: '517C79', outline: '184D55', back: '9CACA9', axis: '765640' };
const widths = { u: 0.84, v: 0.66, outline: 1.09, back: 0.49, axis: 0.56 };
function nativeStyle(name) {
  const rgb = colors[name].match(/../g).map((s) => parseInt(s, 16));
  const opts = [
    'draw={rgb,255:red,' + rgb[0] + ';green,' + rgb[1] + ';blue,' + rgb[2] + '}',
    'line width=' + widths[name] + 'pt',
  ];
  if (name === 'back') opts.push('dash pattern=on 1.8pt off 1.95pt');
  if (name === 'axis') opts.push('->');
  return 'ms' + name + '/.style={' + opts.join(',') + '}';
}
function checksum(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}
export function surfaceTeX(config) {
  const { p } = surfaceDefinition(config),
    scene = surfaceScene(p);
  const span = Math.max(scene.bounds.right - scene.bounds.left, scene.bounds.top - scene.bounds.bottom, 1e-4),
    scale = Math.min(2, 5.7 / span);
  const basis = scene.basis.map(
    ([x, y], i) => 'xyz'[i] + '={(' + fmt(x * scale) + 'cm,' + fmt(y * scale) + 'cm)}',
  );
  const frame =
    '\\begin{tikzpicture}[' +
    [...basis, 'line cap=round', 'line join=round', ...Object.keys(colors).map(nativeStyle)].join(',\n  ') +
    ']\n';
  const triple = (xyz) => '(' + xyz.map(fmt).join(',') + ')';
  const lines = scene.paths.map(
    (path) => '\\draw[ms' + (path.back ? 'back' : path.kind) + '] ' + path.xyz.map(triple).join(' -- ') + ';',
  );
  for (const axis of scene.axes) lines.push('\\node at ' + triple(axis.xyz) + ' {$' + axis.label + '$};');
  const body = lines.join('\n') + '\n\\end{tikzpicture}',
    meta = JSON.stringify(p);
  return frame + surfaceMarker + checksum(meta + '\n' + frame + body) + ' ' + meta + '\n' + body + '\n';
}
export function readSurface(input) {
  if (typeof input !== 'string' || !input.includes(surfaceMarker)) return null;
  const text = input.trim().replace(/\r\n?/g, '\n');
  const match = /^% !tikz-studio-surface ([a-z0-9]+) ([^\n]{1,1400})\n/m.exec(text);
  if (!match) return null;
  const original = text.slice(0, match.index) + text.slice(match.index + match[0].length);
  if (checksum(match[2] + '\n' + original) !== match[1]) return null;
  try {
    return surfaceDefinition(JSON.parse(match[2])).p;
  } catch {
    return null;
  }
}

let schematicCache;
export function surfaceShapePresets() {
  if (schematicCache) return schematicCache;
  schematicCache = surfacePresets
    .filter((s) => s.id !== 'custom-graph')
    .map((record) => {
      const { paths, bounds } = surfaceScene(
        { ...surfaceDefaults(record.id), axes: false },
        { thumbnail: true },
      );
      const w = bounds.right - bounds.left,
        h = bounds.top - bounds.bottom;
      const outline = paths
        .map((path) =>
          path.points
            .map(
              ([x, y], i) =>
                (i ? 'L' : 'M') +
                ' ' +
                fmt((2 * (x - bounds.left)) / w - 1) +
                ' ' +
                fmt((2 * (y - bounds.bottom)) / h - 1),
            )
            .join(' '),
        )
        .join(' ');
      return {
        id: 'wire-' + record.id,
        label: record.label + ' mesh',
        aspect: w / h,
        outline,
        keywords: record.keywords + ' surface wireframe grid',
      };
    });
  return schematicCache;
}
