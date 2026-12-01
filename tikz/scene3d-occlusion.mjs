// Split projected strokes against the visible depth of polygonal surfaces.
// Projection is affine, so triangle containment and depth are linear inequalities
// along a segment. Clipping the parameter interval also preserves the original xyz.
const epsilon = 1e-9;
const interpolate = (a, b, t) => (t === 0 ? a : t === 1 ? b : a.map((n, i) => n + (b[i] - n) * t));
const turn = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

// Ear clipping gives concave plane and polygon presets the same silhouette as
// their filled TikZ path. A convex face can be triangulated directly.
function triangulate(vertices, add) {
  let points = vertices.filter((p, i) => !i || p[0] !== vertices[i - 1][0] || p[1] !== vertices[i - 1][1]);
  if (points.length > 2 && points[0][0] === points.at(-1)[0] && points[0][1] === points.at(-1)[1])
    points.pop();
  const signedArea = points.reduce((sum, p, i) => {
    const q = points[(i + 1) % points.length];
    return sum + p[0] * q[1] - p[1] * q[0];
  }, 0);
  if (!signedArea) return;
  const orientation = Math.sign(signedArea);
  const corners = points.filter(
    (p, i) => Math.abs(turn(points.at(i - 1), p, points[(i + 1) % points.length])) > 1e-14,
  );
  if (corners.length < 3) return;
  points = corners;
  if (points.every((p, i) => orientation * turn(points.at(i - 1), p, points[(i + 1) % points.length]) >= 0)) {
    for (let i = 1; i + 1 < points.length; i++) add(points[0], points[i], points[i + 1]);
    return;
  }
  while (points.length > 3) {
    let found = false;
    for (let i = 0; i < points.length; i++) {
      const a = points.at(i - 1),
        b = points[i],
        c = points[(i + 1) % points.length];
      if (orientation * turn(a, b, c) <= 0) continue;
      if (
        points.some(
          (p) =>
            p !== a &&
            p !== b &&
            p !== c &&
            orientation * turn(a, b, p) >= 0 &&
            orientation * turn(b, c, p) >= 0 &&
            orientation * turn(c, a, p) >= 0,
        )
      )
        continue;
      add(a, b, c);
      points.splice(i, 1);
      found = true;
      break;
    }
    if (!found) return; // A self-intersecting path has no unique interior in space.
  }
  add(...points);
}

function coveredInterval(tri, a, b) {
  let low = 0,
    high = 1;
  function clip(left, right) {
    if (left < 0 && right < 0) return false;
    if (left < 0) low = Math.max(low, left / (left - right));
    if (right < 0) high = Math.min(high, left / (left - right));
    return high - low > epsilon;
  }
  const x0 = a[0] - tri.x,
    y0 = a[1] - tri.y,
    x1 = b[0] - tri.x,
    y1 = b[1] - tri.y;
  const u0 = x0 * tri.ux + y0 * tri.uy,
    u1 = x1 * tri.ux + y1 * tri.uy;
  if (!clip(u0, u1)) return null;
  const v0 = x0 * tri.vx + y0 * tri.vy,
    v1 = x1 * tri.vx + y1 * tri.vy;
  if (!clip(v0, v1) || !clip(1 - u0 - v0, 1 - u1 - v1)) return null;
  const z = tri.z - tri.tolerance;
  return clip(z + u0 * tri.zu + v0 * tri.zv - a[2], z + u1 * tri.zu + v1 * tri.zv - b[2])
    ? [low, high]
    : null;
}

export function sceneOccluders() {
  const triangles = [],
    owners = new Set(),
    selfOccluding = new Set();
  let left = Infinity,
    right = -Infinity,
    bottom = Infinity,
    top = -Infinity;
  function add(owner, a, b, c, curved = false) {
    const ax = b[0] - a[0],
      ay = b[1] - a[1],
      cx = c[0] - a[0],
      cy = c[1] - a[1];
    const det = ax * cy - ay * cx;
    if (Math.abs(det) < 1e-14) return;
    const minX = Math.min(a[0], b[0], c[0]),
      maxX = Math.max(a[0], b[0], c[0]);
    const minY = Math.min(a[1], b[1], c[1]),
      maxY = Math.max(a[1], b[1], c[1]);
    const zu = b[2] - a[2],
      zv = c[2] - a[2];
    // A mesh facet can sit just above its analytic surface. Correct for the
    // viewing angle so an attached curve stays solid up to the silhouette.
    let tolerance = epsilon;
    if (curved) {
      const edge = Math.max(Math.hypot(ax, ay, zu), Math.hypot(cx, cy, zv));
      const cosine = Math.abs(det) / Math.hypot(ay * zv - zu * cy, zu * cx - ax * zv, det);
      tolerance += (edge * 0.026) / Math.max(0.025, cosine);
    }
    triangles.push({
      owner,
      x: a[0],
      y: a[1],
      z: a[2],
      ux: cy / det,
      uy: -cx / det,
      vx: -ay / det,
      vy: ax / det,
      zu,
      zv,
      tolerance,
      minX,
      maxX,
      minY,
      maxY,
      visited: 0,
    });
    owners.add(owner);
    left = Math.min(left, minX);
    right = Math.max(right, maxX);
    bottom = Math.min(bottom, minY);
    top = Math.max(top, maxY);
  }
  function grid(owner, mesh, project) {
    const rows = mesh.map((row) => row.map((p) => p && project(p)));
    for (let j = 0; j + 1 < rows.length; j++)
      for (let i = 0; i + 1 < rows[j].length; i++) {
        const a = mesh[j][i],
          b = mesh[j][i + 1],
          c = mesh[j + 1][i + 1],
          d = mesh[j + 1][i];
        if (a && b && c && a.region === b.region && a.region === c.region)
          add(owner, rows[j][i], rows[j][i + 1], rows[j + 1][i + 1], true);
        if (a && c && d && a.region === c.region && a.region === d.region)
          add(owner, rows[j][i], rows[j + 1][i + 1], rows[j + 1][i], true);
      }
  }
  function polygon(owner, points, project, self = false, curved = false) {
    triangulate(points.map(project), (a, b, c) => add(owner, a, b, c, curved));
    if (self) selfOccluding.add(owner);
  }
  function split(paths, project, mute) {
    if (!triangles.length) return paths;
    const size = Math.min(48, Math.max(6, Math.ceil(Math.sqrt(triangles.length / 2))));
    const bins = Array.from({ length: size * size }, () => []);
    const ix = (x) => Math.max(0, Math.min(size - 1, Math.floor(((x - left) * size) / (right - left))));
    const iy = (y) => Math.max(0, Math.min(size - 1, Math.floor(((y - bottom) * size) / (top - bottom))));
    for (const t of triangles)
      for (let j = iy(t.minY); j <= iy(t.maxY); j++)
        for (let i = ix(t.minX); i <= ix(t.maxX); i++) bins[j * size + i].push(t);
    let stamp = 0;
    function covered(owner, a, b) {
      const minX = Math.min(a[0], b[0]),
        maxX = Math.max(a[0], b[0]),
        minY = Math.min(a[1], b[1]),
        maxY = Math.max(a[1], b[1]);
      const ranges = [];
      if (maxX < left || minX > right || maxY < bottom || minY > top) return ranges;
      ++stamp;
      for (let j = iy(minY); j <= iy(maxY); j++)
        for (let i = ix(minX); i <= ix(maxX); i++)
          for (const t of bins[j * size + i]) {
            if (t.visited === stamp) continue;
            t.visited = stamp;
            if (
              (owner === t.owner && !selfOccluding.has(owner)) ||
              t.minX > maxX ||
              t.maxX < minX ||
              t.minY > maxY ||
              t.maxY < minY
            )
              continue;
            const cut = coveredInterval(t, a, b);
            if (cut) ranges.push(cut);
          }
      ranges.sort((m, n) => m[0] - n[0]);
      const union = [];
      for (const cut of ranges) {
        const tail = union.at(-1);
        if (tail && tail[1] >= cut[0] - epsilon) tail[1] = Math.max(tail[1], cut[1]);
        else union.push(cut);
      }
      return union;
    }
    const out = [];
    for (const p of paths) {
      if (
        p.width === 0 ||
        p.kind === 'back' ||
        (owners.size === 1 && owners.has(p.objectId) && !selfOccluding.has(p.objectId))
      ) {
        out.push(p);
        continue;
      }
      const xyz = p.closed ? [...p.xyz, p.xyz[0]] : p.xyz;
      const projected = xyz.map(project);
      const ranges = xyz.slice(1).map((_, i) => covered(p.objectId, projected[i], projected[i + 1]));
      if (ranges.every((parts) => !parts.length)) {
        out.push(p);
        continue;
      }
      let active = null;
      function append(isHidden, a, b, qa, qb, arrow) {
        if (!active || !!active.hidden !== isHidden) {
          active = { ...p, closed: false, xyz: [a], points: [qa.slice(0, 2)], arrow: false };
          if (isHidden)
            Object.assign(active, { hidden: true, width: p.width * 0.68, ink: mute(p.ink), dash: '2.4 2.6' });
          out.push(active);
        }
        active.xyz.push(b);
        active.points.push(qb.slice(0, 2));
        active.arrow = arrow;
      }
      ranges.forEach((pieces, i) => {
        const interval = (low, high, hidden) => {
          if (high - low <= epsilon) return;
          append(
            hidden,
            interpolate(xyz[i], xyz[i + 1], low),
            interpolate(xyz[i], xyz[i + 1], high),
            interpolate(projected[i], projected[i + 1], low),
            interpolate(projected[i], projected[i + 1], high),
            !!p.arrow && i === ranges.length - 1 && high === 1,
          );
        };
        let t = 0;
        for (const [a, b] of pieces) {
          interval(t, a, false);
          interval(a, b, true);
          t = b;
        }
        interval(t, 1, false);
      });
    }
    return out;
  }
  return { grid, polygon, split };
}
